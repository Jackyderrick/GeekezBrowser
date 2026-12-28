const LOCAL_INVENTORY_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])
const INVENTORY_TIMEOUT_MS = 5000

export class InventoryAdapterError extends Error {
  constructor(code, message, status = 502) {
    super(message)
    this.name = 'InventoryAdapterError'
    this.code = code
    this.status = status
  }
}

export const resolveInventoryBaseUrl = (environment) => String(environment?.INVENTORY_BASE_URL ?? '').trim().replace(/\/+$/, '')

const resolveInventoryUrl = (environment, path) => {
  const baseUrl = resolveInventoryBaseUrl(environment)
  if (!baseUrl) throw new InventoryAdapterError('INVENTORY_UNAVAILABLE', '库存服务未配置', 503)
  let parsedUrl
  try {
    parsedUrl = new URL(baseUrl)
  } catch (error) {
    throw new InventoryAdapterError('INVENTORY_UNAVAILABLE', '库存服务地址无效', 503)
  }
  const isLocalHost = LOCAL_INVENTORY_HOSTS.has(parsedUrl.hostname)
  const allowLocalHttp = String(environment?.INVENTORY_ALLOW_INSECURE_LOCALHOST ?? '').toLowerCase() === 'true'
  if (parsedUrl.protocol !== 'https:' && !(isLocalHost && allowLocalHttp)) {
    throw new InventoryAdapterError('INVENTORY_UNAVAILABLE', '库存服务必须使用受信 HTTPS 通道', 503)
  }
  return `${baseUrl}${path}`
}

const callInventory = async (environment, path, method, body) => {
  const internalAuth = String(environment?.INVENTORY_INTERNAL_AUTH ?? '').trim()
  if (!internalAuth) throw new InventoryAdapterError('INVENTORY_UNAVAILABLE', '库存服务内部认证未配置', 503)
  const requestHeaders = { 'Content-Type': 'application/json', 'X-Internal-Auth': internalAuth }
  const mtlsHeader = String(environment?.INVENTORY_MTLS_HEADER ?? '').trim()
  const mtlsValue = String(environment?.INVENTORY_MTLS_VALUE ?? '').trim()
  if (mtlsHeader && mtlsValue) requestHeaders[mtlsHeader] = mtlsValue
  let response
  try {
    response = await fetch(resolveInventoryUrl(environment, path), {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(INVENTORY_TIMEOUT_MS)
    })
  } catch (error) {
    throw new InventoryAdapterError('INVENTORY_UNAVAILABLE', '库存服务暂时不可用', 503)
  }
  const responseText = await response.text()
  let responseBody
  try {
    responseBody = responseText ? JSON.parse(responseText) : null
  } catch (error) {
    responseBody = null
  }
  if (!response.ok) {
    throw new InventoryAdapterError(
      responseBody?.error || 'INVENTORY_REJECTED',
      responseBody?.message || '库存服务拒绝请求',
      response.status >= 500 ? 503 : 409
    )
  }
  if (!responseBody || typeof responseBody !== 'object') {
    throw new InventoryAdapterError('INVENTORY_INVALID_RESPONSE', '库存服务返回无效响应', 502)
  }
  return responseBody
}

export const readInventoryStock = (environment, sku) => callInventory(environment, `/internal/stock?sku=${encodeURIComponent(sku)}`, 'GET')

export const reserveInventory = (environment, reservation) => callInventory(environment, '/internal/reserve', 'POST', reservation)

export const activateInventory = (environment, activation) => callInventory(environment, '/internal/activate', 'POST', activation)

export const renewInventory = (environment, renewal) => callInventory(environment, '/internal/renew', 'POST', renewal)

export const releaseInventory = (environment, release) => callInventory(environment, '/internal/release', 'POST', release)
