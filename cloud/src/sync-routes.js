import { Hono } from 'hono'
import { requireAuthenticatedUser } from './auth-middleware.js'
import { writeAuditLog } from './audit-logger.js'
import { loadEntitlement } from './entitlement-resolver.js'
import { respondError, respondSuccess } from './json-responses.js'
import { parseIntegerValue } from './request-validators.js'
import { createPresignedObjectUrl, PRESIGN_URL_EXPIRES_SECONDS, resolveR2Configuration } from './r2-presigner.js'
import { buildTenantObjectKey, isValidObjectKey } from './sync-key-guard.js'
import { collectTenantUsage, removeExpiredUploadReservations, reserveUploadQuota, toPublicSyncObject } from './sync-usage-store.js'

const MAXIMUM_OBJECT_BYTES = 33554432
const ALLOWED_PRESIGN_METHODS = ['GET', 'PUT', 'DELETE']
const BYTES_PER_MEGABYTE = 1024 * 1024

export const syncRoutes = new Hono()

syncRoutes.use('/api/sync/*', requireAuthenticatedUser)

const readJsonBody = async (context) => {
  try {
    return await context.req.json()
  } catch (parseError) {
    return null
  }
}

const readClientIp = (context) =>
  context.req.header('CF-Connecting-IP') || context.req.header('X-Forwarded-For') || null

const resolveQuotaBytes = (entitlement) => Number(entitlement.storageQuotaMb ?? 0) * BYTES_PER_MEGABYTE

const requirePlatformSyncEntitlement = async (context) => {
  const entitlement = await loadEntitlement(context.env.DB, context.get('currentUser').id)
  if (!entitlement || entitlement.allowPlatformR2 !== true) {
    return {
      errorResponse: respondError(context, 'PLAN_REQUIRED', '当前套餐不支持平台同步存储', 403),
      entitlement: null
    }
  }
  return { errorResponse: null, entitlement }
}

const requireR2Configuration = (context) => {
  const r2Configuration = resolveR2Configuration(context.env)
  if (!r2Configuration || !context.env.SYNC_BUCKET) {
    return {
      errorResponse: respondError(context, 'INTERNAL_ERROR', '同步存储未配置', 500),
      r2Configuration: null
    }
  }
  return { errorResponse: null, r2Configuration }
}

syncRoutes.get('/api/sync/objects', async (context) => {
  const entitlementResult = await requirePlatformSyncEntitlement(context)
  if (entitlementResult.errorResponse) return entitlementResult.errorResponse
  const configurationResult = requireR2Configuration(context)
  if (configurationResult.errorResponse) return configurationResult.errorResponse

  const currentUser = context.get('currentUser')
  const usageCollection = await collectTenantUsage(context.env.SYNC_BUCKET, context.env.DB, currentUser.id)
  const quotaBytes = resolveQuotaBytes(entitlementResult.entitlement)

  return respondSuccess(context, {
    objects: usageCollection.objectRows.map((objectRow) => toPublicSyncObject(currentUser.id, objectRow)),
    usage: { ...usageCollection.usageSummary, quotaBytes }
  })
})

syncRoutes.get('/api/sync/usage', async (context) => {
  const entitlementResult = await requirePlatformSyncEntitlement(context)
  if (entitlementResult.errorResponse) return entitlementResult.errorResponse
  const configurationResult = requireR2Configuration(context)
  if (configurationResult.errorResponse) return configurationResult.errorResponse

  const currentUser = context.get('currentUser')
  const usageCollection = await collectTenantUsage(context.env.SYNC_BUCKET, context.env.DB, currentUser.id)

  return respondSuccess(context, {
    objectCount: usageCollection.usageSummary.objectCount,
    totalBytes: usageCollection.usageSummary.totalBytes,
    quotaBytes: resolveQuotaBytes(entitlementResult.entitlement)
  })
})

syncRoutes.post('/api/sync/presign', async (context) => {
  const entitlementResult = await requirePlatformSyncEntitlement(context)
  if (entitlementResult.errorResponse) return entitlementResult.errorResponse
  const configurationResult = requireR2Configuration(context)
  if (configurationResult.errorResponse) return configurationResult.errorResponse

  const requestBody = await readJsonBody(context)
  const httpMethod = String(requestBody?.method ?? '').trim().toUpperCase()
  const objectKey = requestBody?.key
  if (!ALLOWED_PRESIGN_METHODS.includes(httpMethod) || !isValidObjectKey(objectKey)) {
    return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  const currentUser = context.get('currentUser')
  const quotaBytes = resolveQuotaBytes(entitlementResult.entitlement)
  const fullObjectKey = buildTenantObjectKey(currentUser.id, objectKey)
  let contentLength = null

  if (httpMethod === 'PUT') {
    contentLength = parseIntegerValue(requestBody?.contentLength)
    if (contentLength === null || contentLength <= 0 || contentLength > MAXIMUM_OBJECT_BYTES) {
      return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
    }

    const nowSeconds = Math.floor(Date.now() / 1000)
    await removeExpiredUploadReservations(context.env.DB, currentUser.id, nowSeconds)
    const existingObjectMetadata = await context.env.SYNC_BUCKET.head(fullObjectKey)
    const existingObjectBytes = existingObjectMetadata ? Number(existingObjectMetadata.size ?? 0) : 0
    const reservedDeltaBytes = Math.max(0, contentLength - existingObjectBytes)

    const reservationAccepted = await reserveUploadQuota(context.env.DB, {
      userId: currentUser.id,
      objectKey: fullObjectKey,
      reservedBytes: reservedDeltaBytes,
      expiresAt: nowSeconds + PRESIGN_URL_EXPIRES_SECONDS,
      createdAt: nowSeconds,
      nowSeconds,
      quotaBytes
    })
    if (!reservationAccepted) {
      return respondError(context, 'QUOTA_EXCEEDED', '存储配额不足', 403)
    }
  }

  const presignedUrl = await createPresignedObjectUrl(
    configurationResult.r2Configuration,
    httpMethod,
    fullObjectKey,
    contentLength
  )

  await writeAuditLog(context.env.DB, {
    userId: currentUser.id,
    action: 'sync_presign',
    ip: readClientIp(context),
    detail: { method: httpMethod, key: objectKey, contentLength }
  })

  return respondSuccess(context, {
    url: presignedUrl,
    method: httpMethod,
    key: objectKey,
    expiresInSeconds: PRESIGN_URL_EXPIRES_SECONDS
  })
})
