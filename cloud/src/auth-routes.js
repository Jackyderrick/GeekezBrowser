import { Hono } from 'hono'
import { writeAuditLog } from './audit-logger.js'
import { toPublicUser } from './entity-presenters.js'
import { loadEntitlement } from './entitlement-resolver.js'
import { respondError, respondSuccess } from './json-responses.js'
import { signAccessToken } from './jwt-token.js'
import { hashPassword, verifyPassword } from './password-hash.js'
import { createRefreshToken, hashRefreshToken } from './refresh-token.js'
import {
  isValidDeviceId,
  isValidEmail,
  isValidPassword,
  normalizeDeviceId,
  normalizeDeviceName,
  normalizeEmail,
  normalizeOperatingSystem
} from './request-validators.js'

const FREE_PLAN_ID = 'free'

const COUNT_ACTIVE_DEVICES_SUBQUERY = (databaseUserIdPlaceholder, maxDevicesPlaceholder) =>
  `(SELECT COUNT(*) FROM devices WHERE user_id = ${databaseUserIdPlaceholder} AND revoked = 0) < ${maxDevicesPlaceholder}`

const CONDITIONAL_DEVICE_ACTIVATION_QUERY = `UPDATE devices
SET device_name = ?, os = ?, refresh_token_hash = ?, last_seen_at = ?, revoked = 0
WHERE id = ? AND (revoked = 0 OR ${COUNT_ACTIVE_DEVICES_SUBQUERY('?', '?')})`

const CONDITIONAL_DEVICE_INSERT_QUERY = `INSERT INTO devices (id, user_id, device_id, device_name, os, refresh_token_hash, last_seen_at, revoked)
SELECT ?, ?, ?, ?, ?, ?, ?, 0
WHERE ${COUNT_ACTIVE_DEVICES_SUBQUERY('?', '?')}`

const CONDITIONAL_REFRESH_ROTATION_QUERY =
  'UPDATE devices SET refresh_token_hash = ?, last_seen_at = ? WHERE id = ? AND refresh_token_hash = ? AND revoked = 0'

export const authRoutes = new Hono()

const readJsonBody = async (context) => {
  try {
    return await context.req.json()
  } catch (parseError) {
    return null
  }
}

const readClientIp = (context) =>
  context.req.header('CF-Connecting-IP') || context.req.header('X-Forwarded-For') || null

const buildSessionTokens = async (environment, sessionIdentity) => {
  const refreshToken = createRefreshToken()
  const refreshTokenHash = await hashRefreshToken(refreshToken)
  const accessToken = await signAccessToken(environment.JWT_SECRET, sessionIdentity)
  return { accessToken, refreshToken, refreshTokenHash }
}

const requireJwtSecret = (context) => {
  if (context.env.JWT_SECRET) return null
  return respondError(context, 'INTERNAL_ERROR', '服务未配置 JWT 密钥', 500)
}

const findDeviceRecordId = async (database, userId, deviceId) => {
  const deviceRow = await database
    .prepare('SELECT id FROM devices WHERE user_id = ? AND device_id = ?')
    .bind(userId, deviceId)
    .first()
  return deviceRow?.id ?? null
}

const activateExistingDeviceSession = async (database, deviceRecordId, deviceSession) => {
  const updateResult = await database
    .prepare(CONDITIONAL_DEVICE_ACTIVATION_QUERY)
    .bind(
      deviceSession.deviceName,
      deviceSession.operatingSystem,
      deviceSession.refreshTokenHash,
      deviceSession.lastSeenAt,
      deviceRecordId,
      deviceSession.userId,
      deviceSession.maxDevices
    )
    .run()
  return Number(updateResult.meta?.changes ?? 0) === 1
}

const insertNewDeviceSession = async (database, deviceSession) => {
  try {
    const insertResult = await database
      .prepare(CONDITIONAL_DEVICE_INSERT_QUERY)
      .bind(
        crypto.randomUUID(),
        deviceSession.userId,
        deviceSession.deviceId,
        deviceSession.deviceName,
        deviceSession.operatingSystem,
        deviceSession.refreshTokenHash,
        deviceSession.lastSeenAt,
        deviceSession.userId,
        deviceSession.maxDevices
      )
      .run()
    return { inserted: Number(insertResult.meta?.changes ?? 0) === 1, uniqueConflict: false }
  } catch (insertError) {
    if (/UNIQUE constraint failed/i.test(String(insertError?.message ?? ''))) {
      return { inserted: false, uniqueConflict: true }
    }
    throw insertError
  }
}

authRoutes.post('/api/auth/register', async (context) => {
  const secretError = requireJwtSecret(context)
  if (secretError) return secretError

  const requestBody = await readJsonBody(context)
  const email = normalizeEmail(requestBody?.email)
  const password = requestBody?.password
  const deviceId = normalizeDeviceId(requestBody?.deviceId)
  if (!isValidEmail(email) || !isValidPassword(password) || !isValidDeviceId(deviceId)) {
    return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  const database = context.env.DB
  const existingUserRow = await database.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()
  if (existingUserRow) return respondError(context, 'EMAIL_EXISTS', '邮箱已注册', 409)

  const nowSeconds = Math.floor(Date.now() / 1000)
  const userId = crypto.randomUUID()
  const deviceRecordId = crypto.randomUUID()
  const passwordHash = await hashPassword(password)
  const sessionTokens = await buildSessionTokens(context.env, { userId, role: 'user', deviceId })

  try {
    await database.batch([
      database
        .prepare(
          'INSERT INTO users (id, email, password_hash, status, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(userId, email, passwordHash, 'active', 'user', nowSeconds, nowSeconds),
      database
        .prepare('INSERT INTO subscriptions (user_id, plan_id, status, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .bind(userId, FREE_PLAN_ID, 'active', null, nowSeconds),
      database
        .prepare(
          'INSERT INTO devices (id, user_id, device_id, device_name, os, refresh_token_hash, last_seen_at, revoked) VALUES (?, ?, ?, ?, ?, ?, ?, 0)'
        )
        .bind(
          deviceRecordId,
          userId,
          deviceId,
          normalizeDeviceName(requestBody?.deviceName),
          normalizeOperatingSystem(requestBody?.os),
          sessionTokens.refreshTokenHash,
          nowSeconds
        )
    ])
  } catch (insertError) {
    return respondError(context, 'EMAIL_EXISTS', '邮箱已注册', 409)
  }

  const entitlement = await loadEntitlement(database, userId)
  await writeAuditLog(database, {
    userId,
    action: 'user_register',
    ip: readClientIp(context),
    detail: { email, deviceId }
  })

  return respondSuccess(context, {
    accessToken: sessionTokens.accessToken,
    refreshToken: sessionTokens.refreshToken,
    user: toPublicUser({ id: userId, email, role: 'user', status: 'active', created_at: nowSeconds }),
    entitlement
  })
})

authRoutes.post('/api/auth/login', async (context) => {
  const secretError = requireJwtSecret(context)
  if (secretError) return secretError

  const requestBody = await readJsonBody(context)
  const email = normalizeEmail(requestBody?.email)
  const password = requestBody?.password
  const deviceId = normalizeDeviceId(requestBody?.deviceId)
  if (!isValidEmail(email) || !isValidPassword(password) || !isValidDeviceId(deviceId)) {
    return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  const database = context.env.DB
  const userRow = await database
    .prepare('SELECT id, email, password_hash, role, status, created_at FROM users WHERE email = ?')
    .bind(email)
    .first()
  if (!userRow) return respondError(context, 'INVALID_CREDENTIALS', '邮箱或密码错误', 401)

  const passwordMatches = await verifyPassword(password, userRow.password_hash)
  if (!passwordMatches) return respondError(context, 'INVALID_CREDENTIALS', '邮箱或密码错误', 401)
  if (userRow.status === 'banned') return respondError(context, 'USER_BANNED', '账号已被封禁', 403)

  const entitlement = await loadEntitlement(database, userRow.id)
  const nowSeconds = Math.floor(Date.now() / 1000)
  const sessionTokens = await buildSessionTokens(context.env, {
    userId: userRow.id,
    role: userRow.role,
    deviceId
  })

  const deviceSession = {
    userId: userRow.id,
    deviceId,
    deviceName: normalizeDeviceName(requestBody?.deviceName),
    operatingSystem: normalizeOperatingSystem(requestBody?.os),
    refreshTokenHash: sessionTokens.refreshTokenHash,
    lastSeenAt: nowSeconds,
    maxDevices: Number(entitlement.maxDevices)
  }

  const existingDeviceRecordId = await findDeviceRecordId(database, userRow.id, deviceId)
  if (existingDeviceRecordId) {
    if (!(await activateExistingDeviceSession(database, existingDeviceRecordId, deviceSession))) {
      return respondError(context, 'DEVICE_LIMIT_EXCEEDED', '设备数量已达套餐上限', 403)
    }
  } else {
    const insertionOutcome = await insertNewDeviceSession(database, deviceSession)
    if (!insertionOutcome.inserted) {
      if (!insertionOutcome.uniqueConflict) {
        return respondError(context, 'DEVICE_LIMIT_EXCEEDED', '设备数量已达套餐上限', 403)
      }
      const concurrentDeviceRecordId = await findDeviceRecordId(database, userRow.id, deviceId)
      if (
        !concurrentDeviceRecordId ||
        !(await activateExistingDeviceSession(database, concurrentDeviceRecordId, deviceSession))
      ) {
        return respondError(context, 'DEVICE_LIMIT_EXCEEDED', '设备数量已达套餐上限', 403)
      }
    }
  }

  await writeAuditLog(database, {
    userId: userRow.id,
    action: 'user_login',
    ip: readClientIp(context),
    detail: { email, deviceId }
  })

  return respondSuccess(context, {
    accessToken: sessionTokens.accessToken,
    refreshToken: sessionTokens.refreshToken,
    user: toPublicUser(userRow),
    entitlement
  })
})

authRoutes.post('/api/auth/refresh', async (context) => {
  const secretError = requireJwtSecret(context)
  if (secretError) return secretError

  const requestBody = await readJsonBody(context)
  const deviceId = normalizeDeviceId(requestBody?.deviceId)
  const refreshToken = String(requestBody?.refreshToken ?? '').trim()
  if (!isValidDeviceId(deviceId) || refreshToken.length === 0) {
    return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  const database = context.env.DB
  const refreshTokenHash = await hashRefreshToken(refreshToken)
  const deviceSessionRow = await database
    .prepare(
      `SELECT d.id AS device_record_id, d.user_id, d.device_id, d.revoked, u.role, u.status
       FROM devices d JOIN users u ON u.id = d.user_id
       WHERE d.device_id = ? AND d.refresh_token_hash = ?`
    )
    .bind(deviceId, refreshTokenHash)
    .first()
  if (!deviceSessionRow || Number(deviceSessionRow.revoked) === 1) {
    return respondError(context, 'TOKEN_INVALID', '刷新令牌无效', 401)
  }
  if (deviceSessionRow.status === 'banned') {
    return respondError(context, 'USER_BANNED', '账号已被封禁', 403)
  }

  const sessionTokens = await buildSessionTokens(context.env, {
    userId: deviceSessionRow.user_id,
    role: deviceSessionRow.role,
    deviceId: deviceSessionRow.device_id
  })
  const rotationResult = await database
    .prepare(CONDITIONAL_REFRESH_ROTATION_QUERY)
    .bind(
      sessionTokens.refreshTokenHash,
      Math.floor(Date.now() / 1000),
      deviceSessionRow.device_record_id,
      refreshTokenHash
    )
    .run()
  if (Number(rotationResult.meta?.changes ?? 0) !== 1) {
    return respondError(context, 'TOKEN_INVALID', '刷新令牌无效', 401)
  }

  const entitlement = await loadEntitlement(database, deviceSessionRow.user_id)
  return respondSuccess(context, {
    accessToken: sessionTokens.accessToken,
    refreshToken: sessionTokens.refreshToken,
    entitlement
  })
})
