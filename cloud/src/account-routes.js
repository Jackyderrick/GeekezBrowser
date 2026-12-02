import { Hono } from 'hono'
import { requireAuthenticatedUser } from './auth-middleware.js'
import { writeAuditLog } from './audit-logger.js'
import { toPublicDevice, toPublicUser } from './entity-presenters.js'
import { loadEntitlement, loadSubscriptionSummary } from './entitlement-resolver.js'
import { respondError, respondSuccess } from './json-responses.js'
import { isValidDeviceId, normalizeDeviceId } from './request-validators.js'

const SECONDS_PER_DAY = 86400

const REDEEM_CODE_CLAIM_UPDATE_QUERY =
  'UPDATE redeem_codes SET used_by = ?, used_at = ? WHERE code = ? AND used_by IS NULL'

const REDEEM_SUBSCRIPTION_UPSERT_QUERY = `INSERT INTO subscriptions (user_id, plan_id, status, expires_at, updated_at)
SELECT ?, rc.plan_id, 'active',
  CASE WHEN s.plan_id = rc.plan_id AND s.expires_at IS NOT NULL AND s.expires_at > ?
    THEN s.expires_at + rc.days * ${SECONDS_PER_DAY}
    ELSE ? + rc.days * ${SECONDS_PER_DAY} END,
  ?
FROM redeem_codes rc LEFT JOIN subscriptions s ON s.user_id = ?
WHERE rc.code = ? AND rc.used_by = ? AND rc.used_at = ?
ON CONFLICT(user_id) DO UPDATE SET plan_id = excluded.plan_id, status = excluded.status,
expires_at = excluded.expires_at, updated_at = excluded.updated_at`

let lastRedeemClaimTimestamp = 0

const nextRedeemClaimTimestamp = () => {
  const candidateTimestamp = Date.now()
  lastRedeemClaimTimestamp =
    candidateTimestamp > lastRedeemClaimTimestamp ? candidateTimestamp : lastRedeemClaimTimestamp + 1
  return lastRedeemClaimTimestamp
}

const readBatchChanges = (batchResults, statementIndex) => Number(batchResults?.[statementIndex]?.meta?.changes ?? 0)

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
    .prepare('SELECT code, plan_id, days FROM redeem_codes WHERE code = ?')
    .bind(redeemCode)
    .first()
  if (!codeRow) return respondError(context, 'CODE_INVALID', '卡密无效或已被使用', 400)

  const nowSeconds = Math.floor(Date.now() / 1000)
  const claimTimestamp = nextRedeemClaimTimestamp()

  const redemptionBatchResults = await database.batch([
    database
      .prepare(REDEEM_CODE_CLAIM_UPDATE_QUERY)
      .bind(currentUser.id, claimTimestamp, redeemCode),
    database
      .prepare(REDEEM_SUBSCRIPTION_UPSERT_QUERY)
      .bind(
        currentUser.id,
        nowSeconds,
        nowSeconds,
        nowSeconds,
        currentUser.id,
        redeemCode,
        currentUser.id,
        claimTimestamp
      )
  ])

  if (readBatchChanges(redemptionBatchResults, 0) !== 1) {
    return respondError(context, 'CODE_INVALID', '卡密无效或已被使用', 400)
  }
  if (readBatchChanges(redemptionBatchResults, 1) < 1) {
    return respondError(context, 'INTERNAL_ERROR', '订阅写入失败', 500)
  }

  const subscriptionSummary = await loadSubscriptionSummary(database, currentUser.id)

  await writeAuditLog(database, {
    userId: currentUser.id,
    action: 'redeem_code',
    ip: readClientIp(context),
    detail: {
      code: redeemCode,
      planId: codeRow.plan_id,
      days: codeRow.days,
      expiresAt: subscriptionSummary?.expiresAt ?? null
    }
  })

  return respondSuccess(context, {
    subscription: subscriptionSummary,
    entitlement: await loadEntitlement(database, currentUser.id)
  })
})
