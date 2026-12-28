const INVENTORY_TIMEOUT_MS = 5000
const unavailable = () => new InventoryAdapterError('INVENTORY_UNAVAILABLE', '库存服务不可用', 503)
const invalidResponse = () => new InventoryAdapterError('INVENTORY_INVALID_RESPONSE', '库存服务返回无效响应', 502)

export class InventoryAdapterError extends Error {
  constructor(code, message, status) {
    super(message)
    this.code = code
    this.status = status
  }
}

const inventoryChannel = (environment) => {
  const binding = environment.INVENTORY_SERVICE ?? environment.INVENTORY_MTLS
  const internalAuth = String(environment.INVENTORY_INTERNAL_AUTH ?? '').trim()
  let url
  try {
    url = new URL(environment.INVENTORY_BASE_URL)
  } catch {
    throw unavailable()
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      url.pathname !== '/' || url.hostname === 'localhost' || url.hostname.endsWith('.localhost') ||
      url.hostname.startsWith('[') || /^[0-9.]+$/.test(url.hostname) ||
      !internalAuth || internalAuth.startsWith('REPLACE_WITH_') || typeof binding?.fetch !== 'function') {
    throw unavailable()
  }
  return { binding, origin: url.origin, internalAuth }
}

export const isInventoryConfigured = (environment) => {
  try {
    inventoryChannel(environment)
    return true
  } catch {
    return false
  }
}

const callInventory = async (environment, path, body) => {
  const { binding, origin, internalAuth } = inventoryChannel(environment)
  let response
  let result
  try {
    response = await binding.fetch(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Internal-Auth': internalAuth },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(INVENTORY_TIMEOUT_MS)
    })
    if (response.headers.get('X-Inventory-Mode') === 'synthetic' && environment.INVENTORY_DEMO_ENABLED !== 'true') throw unavailable()
    result = await response.json()
  } catch {
    throw unavailable()
  }
  if (!response.ok) {
    if (response.status === 409 && result?.error === 'STOCK_UNAVAILABLE') {
      throw new InventoryAdapterError('OUT_OF_STOCK', '库存不足', 409)
    }
    if (response.status === 409 && result?.error === 'RESERVATION_NOT_AVAILABLE') {
      throw new InventoryAdapterError('RESERVATION_NOT_AVAILABLE', '预留已失效', 409)
    }
    throw unavailable()
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw invalidResponse()
  return result
}

const validateTimedResult = (record, id) => {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
      typeof record.expiresAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(record.expiresAt) ||
      !Number.isFinite(Date.parse(record.expiresAt))) throw invalidResponse()
  return { ...record, expiresAt: new Date(record.expiresAt).toISOString() }
}

export const readInventoryStock = async (environment, sku) => {
  const { available } = await callInventory(environment, `/internal/stock?sku=${encodeURIComponent(sku)}`)
  if (!Number.isSafeInteger(available) || available < 0) throw invalidResponse()
  return available
}

export const readInventoryAllocations = async (environment, userId, allocationIds, includeLink = false) => {
  const records = new Map()
  if (!allocationIds.length) return records
  const { allocations } = await callInventory(environment, '/internal/allocations', { userId, allocationIds, includeLink })
  if (!Array.isArray(allocations) || allocations.length > allocationIds.length) throw invalidResponse()
  for (const item of allocations) {
    if (item?.userId !== userId || item.sku !== 'us_res_static' || !allocationIds.includes(item.allocationId) ||
        records.has(item.allocationId) || !['active', 'expired', 'released'].includes(item.status)) throw invalidResponse()
    records.set(item.allocationId, validateTimedResult(item, item.allocationId))
  }
  return records
}

export const reserveInventory = async (environment, reservation) => {
  const result = await callInventory(environment, '/internal/reserve', reservation)
  return validateTimedResult(result, result.reservationId)
}

export const activateInventory = async (environment, activation) => {
  const result = await callInventory(environment, '/internal/activate', activation)
  return validateTimedResult(result, result.allocationId)
}

export const renewInventory = async (environment, renewal) => {
  const result = await callInventory(environment, '/internal/renew', renewal)
  if (result.allocationId !== renewal.allocationId) throw invalidResponse()
  return validateTimedResult(result, result.allocationId)
}

export const releaseInventory = async (environment, release) => {
  const result = await callInventory(environment, '/internal/release', release)
  if (result.ok !== true) throw invalidResponse()
}
