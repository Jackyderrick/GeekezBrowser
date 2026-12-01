import { buildTenantKeyPrefix } from './sync-key-guard.js'

const LIST_PAGE_SIZE = 1000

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

export const collectTenantUsage = async (bucketBinding, database, userId) => {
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
