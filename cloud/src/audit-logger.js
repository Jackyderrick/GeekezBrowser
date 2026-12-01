const toAuditDetail = (detailValue) => {
  if (detailValue === null || detailValue === undefined) return null
  if (typeof detailValue === 'string') return detailValue.slice(0, 1000)
  return JSON.stringify(detailValue).slice(0, 1000)
}

export const writeAuditLog = async (database, auditEntry) => {
  try {
    await database
      .prepare('INSERT INTO audit_logs (user_id, action, ip, detail, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(
        auditEntry.userId ?? null,
        auditEntry.action,
        auditEntry.ip ?? null,
        toAuditDetail(auditEntry.detail),
        Math.floor(Date.now() / 1000)
      )
      .run()
  } catch (writeError) {
    console.error('[geekez-cloud-api] audit log write failed:', writeError)
  }
}
