const FREE_PLAN_ID = 'free'

const FREE_PLAN_FALLBACK_ROW = Object.freeze({
  plan_id: FREE_PLAN_ID,
  plan_name: '免费版',
  max_profiles: 3,
  max_devices: 1,
  allow_platform_r2: 0,
  allow_byoc_r2: 1,
  storage_quota_mb: 0
})

const planEntitlementColumns =
  'p.id AS plan_id, p.name AS plan_name, p.max_profiles, p.max_devices, p.allow_platform_r2, p.allow_byoc_r2, p.storage_quota_mb'

const toEntitlement = (planRow, expiresAt, subscriptionStatus) => ({
  planId: planRow.plan_id,
  planName: planRow.plan_name,
  maxProfiles: Number(planRow.max_profiles),
  maxDevices: Number(planRow.max_devices),
  allowPlatformR2: Number(planRow.allow_platform_r2) === 1,
  allowByocR2: Number(planRow.allow_byoc_r2) === 1,
  storageQuotaMb: Number(planRow.storage_quota_mb),
  expiresAt: expiresAt ?? null,
  subscriptionStatus
})

export const loadSubscriptionSummary = async (database, userId) => {
  const subscriptionRow = await database
    .prepare('SELECT user_id, plan_id, status, expires_at, updated_at FROM subscriptions WHERE user_id = ?')
    .bind(userId)
    .first()
  if (!subscriptionRow) return null
  return {
    planId: subscriptionRow.plan_id,
    status: subscriptionRow.status,
    expiresAt: subscriptionRow.expires_at ?? null,
    updatedAt: subscriptionRow.updated_at
  }
}

export const loadEntitlement = async (database, userId, nowSeconds = Math.floor(Date.now() / 1000)) => {
  const subscriptionRow = await database
    .prepare(
      `SELECT ${planEntitlementColumns}, s.status AS subscription_status, s.expires_at AS subscription_expires_at
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.user_id = ?`
    )
    .bind(userId)
    .first()
  if (!subscriptionRow) {
    return toEntitlement(FREE_PLAN_FALLBACK_ROW, null, 'active')
  }

  const expiresAt = subscriptionRow.subscription_expires_at
  const hasExpired = expiresAt !== null && expiresAt !== undefined && Number(expiresAt) < nowSeconds
  if (!hasExpired) {
    return toEntitlement(subscriptionRow, expiresAt, subscriptionRow.subscription_status)
  }

  const freePlanRow = await database
    .prepare(`SELECT ${planEntitlementColumns} FROM plans p WHERE p.id = ?`)
    .bind(FREE_PLAN_ID)
    .first()
  return {
    ...toEntitlement(freePlanRow || FREE_PLAN_FALLBACK_ROW, null, 'expired'),
    replacedPlanId: subscriptionRow.plan_id
  }
}
