import { buildTenantKeyPrefix } from './sync-key-guard.js'

const LIST_PAGE_SIZE = 1000

const UPLOAD_RESERVATION_INSERT_QUERY = `INSERT INTO sync_upload_reservations (id, user_id, object_key, reserved_bytes, expires_at, created_at)
SELECT ?, ?, ?, ?, ?, ?
WHERE COALESCE((SELECT total_bytes FROM sync_usage WHERE user_id = ?), 0)
  + COALESCE((SELECT SUM(reserved_bytes) FROM sync_upload_reservations WHERE user_id = ? AND expires_at > ?), 0)
  + ? <= ?`

const listTenantObjects = async (bucketBinding, tenantPrefix) => {
  const collectedObjects = []
  let pageCursor
  let pageRemains = true

  while (pageRemains) {
    const listPage = await bucketBinding.list({ prefix: tenantPrefix, cursor: pageCursor, limit: LIST_PAGE_SIZE })
    const pageObjects = listPage.objects || []
    collectedObjects.push(...pageObjects)
    pageCursor = listPage.truncated ? listPage.cursor : undefined
    pageRemains = Boolean(listPage.truncated) && Boolean(pageCursor)
  }

  return collectedObjects
}

const sumObjectBytes = (objectRows) =>
  objectRows.reduce((byteTotal, objectRow) => byteTotal + Number(objectRow.size ?? 0), 0)

const persistSyncUsage = async (database, userId, usageSummary) => {
  await database
    .prepare(
      `INSERT INTO sync_usage (user_id, object_count, total_bytes, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET object_count = excluded.object_count,
       total_bytes = excluded.total_bytes, updated_at = excluded.updated_at`
    )
    .bind(userId, usageSummary.objectCount, usageSummary.totalBytes, Math.floor(Date.now() / 1000))
    .run()
}

export const removeExpiredUploadReservations = async (database, userId, nowSeconds) => {
  await database
    .prepare('DELETE FROM sync_upload_reservations WHERE user_id = ? AND expires_at <= ?')
    .bind(userId, nowSeconds)
    .run()
}

export const reserveUploadQuota = async (database, reservation) => {
  const insertResult = await database
    .prepare(UPLOAD_RESERVATION_INSERT_QUERY)
    .bind(
      crypto.randomUUID(),
      reservation.userId,
      reservation.objectKey,
      reservation.reservedBytes,
      reservation.expiresAt,
      reservation.createdAt,
      reservation.userId,
      reservation.userId,
      reservation.nowSeconds,
      reservation.reservedBytes,
      reservation.quotaBytes
    )
    .run()
  return Number(insertResult.meta?.changes ?? 0) === 1
}

export const collectTenantUsage = async (bucketBinding, database, userId) => {
  await removeExpiredUploadReservations(database, userId, Math.floor(Date.now() / 1000))
  const objectRows = await listTenantObjects(bucketBinding, buildTenantKeyPrefix(userId))
  const usageSummary = { objectCount: objectRows.length, totalBytes: sumObjectBytes(objectRows) }
  await persistSyncUsage(database, userId, usageSummary)
  return { objectRows, usageSummary }
}

export const toPublicSyncObject = (userId, objectRow) => ({
  key: String(objectRow.key).slice(buildTenantKeyPrefix(userId).length),
  size: Number(objectRow.size ?? 0),
  etag: objectRow.etag ?? null,
  uploaded: objectRow.uploaded instanceof Date ? objectRow.uploaded.toISOString() : objectRow.uploaded ?? null
})
