import { Hono } from 'hono'
import { requireAuthenticatedUser } from './auth-middleware.js'
import { writeAuditLog } from './audit-logger.js'
import { toPublicDevice, toPublicUser } from './entity-presenters.js'
import { loadEntitlement, loadSubscriptionSummary } from './entitlement-resolver.js'
import { respondError, respondSuccess } from './json-responses.js'
import { isValidDeviceId, normalizeDeviceId } from './request-validators.js'

const SECONDS_PER_DAY = 86400

export const accountRoutes = new Hono()

accountRoutes.use('/api/me', requireAuthenticatedUser)
accountRoutes.use('/api/devices', requireAuthenticatedUser)
accountRoutes.use('/api/devices/*', requireAuthenticatedUser)
accountRoutes.use('/api/subscription/redeem', requireAuthenticatedUser)

const readJsonBody = async (context) => {
  try {
    return await context.req.json()
  } catch (parseError) {
    return null
  }
}

const readClientIp = (context) =>
  context.req.header('CF-Connecting-IP') || context.req.header('X-Forwarded-For') || null

accountRoutes.get('/api/me', async (context) => {
  const currentUser = context.get('currentUser')
  const database = context.env.DB
  const activeDeviceRow = await database
    .prepare('SELECT COUNT(*) AS active_device_count FROM devices WHERE user_id = ? AND revoked = 0')
    .bind(currentUser.id)
    .first()

  return respondSuccess(context, {
    user: toPublicUser(currentUser),
    subscription: await loadSubscriptionSummary(database, currentUser.id),
    entitlement: await loadEntitlement(database, currentUser.id),
    activeDeviceCount: Number(activeDeviceRow?.active_device_count ?? 0)
  })
})

accountRoutes.get('/api/devices', async (context) => {
  const currentUser = context.get('currentUser')
  const deviceRows = await context.env.DB
    .prepare(
      'SELECT device_id, device_name, os, last_seen_at, revoked FROM devices WHERE user_id = ? ORDER BY last_seen_at DESC'
    )
    .bind(currentUser.id)
    .all()
  const deviceList = (deviceRows.results || []).map(toPublicDevice)
  return respondSuccess(context, { devices: deviceList })
})

accountRoutes.delete('/api/devices/:deviceId', async (context) => {
  const currentUser = context.get('currentUser')
  const targetDeviceId = normalizeDeviceId(context.req.param('deviceId'))
  if (!isValidDeviceId(targetDeviceId)) {
    return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  const database = context.env.DB
  const revokeResult = await database
    .prepare('UPDATE devices SET revoked = 1 WHERE user_id = ? AND device_id = ? AND revoked = 0')
    .bind(currentUser.id, targetDeviceId)
    .run()
  if (Number(revokeResult.meta?.changes ?? 0) !== 1) {
    return respondError(context, 'NOT_FOUND', '设备不存在或已注销', 404)
  }

  await writeAuditLog(database, {
    userId: currentUser.id,
    action: 'device_revoke',
    ip: readClientIp(context),
    detail: { deviceId: targetDeviceId }
  })

  return respondSuccess(context, { deviceId: targetDeviceId, revoked: true })
})

accountRoutes.post('/api/subscription/redeem', async (context) => {
  const currentUser = context.get('currentUser')
  const requestBody = await readJsonBody(context)
  const redeemCode = String(requestBody?.code ?? '').trim().toUpperCase()
  if (redeemCode.length === 0) return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)

  const database = context.env.DB
  const codeRow = await database
    .prepare('SELECT code, plan_id, days, used_by FROM redeem_codes WHERE code = ?')
    .bind(redeemCode)
    .first()
  if (!codeRow || codeRow.used_by) return respondError(context, 'CODE_INVALID', '卡密无效或已被使用', 400)

  const nowSeconds = Math.floor(Date.now() / 1000)
  const currentSubscriptionRow = await database
    .prepare('SELECT plan_id, status, expires_at FROM subscriptions WHERE user_id = ?')
    .bind(currentUser.id)
    .first()

  const addedSeconds = Number(codeRow.days) * SECONDS_PER_DAY
  const currentExpiresAt = Number(currentSubscriptionRow?.expires_at)
  const canStackOnCurrentExpiry =
    currentSubscriptionRow &&
    currentSubscriptionRow.plan_id === codeRow.plan_id &&
    Number.isFinite(currentExpiresAt) &&
    currentExpiresAt > nowSeconds

  const nextExpiresAt = canStackOnCurrentExpiry ? currentExpiresAt + addedSeconds : nowSeconds + addedSeconds

  const claimResult = await database
    .prepare('UPDATE redeem_codes SET used_by = ?, used_at = ? WHERE code = ? AND used_by IS NULL')
    .bind(currentUser.id, nowSeconds, redeemCode)
    .run()
  if (Number(claimResult.meta?.changes ?? 0) !== 1) {
    return respondError(context, 'CODE_INVALID', '卡密无效或已被使用', 400)
  }

  await database
    .prepare(
      `INSERT INTO subscriptions (user_id, plan_id, status, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET plan_id = excluded.plan_id, status = excluded.status,
       expires_at = excluded.expires_at, updated_at = excluded.updated_at`
    )
    .bind(currentUser.id, codeRow.plan_id, 'active', nextExpiresAt, nowSeconds)
    .run()

  await writeAuditLog(database, {
    userId: currentUser.id,
    action: 'redeem_code',
    ip: readClientIp(context),
    detail: { code: redeemCode, planId: codeRow.plan_id, days: codeRow.days, expiresAt: nextExpiresAt }
  })

  return respondSuccess(context, {
    subscription: await loadSubscriptionSummary(database, currentUser.id),
    entitlement: await loadEntitlement(database, currentUser.id)
  })
})
