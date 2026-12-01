import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const API_BASE_URL = process.env.API_BASE_URL || 'http://127.0.0.1:8787'
const testDirectory = path.dirname(fileURLToPath(import.meta.url))
const devVarsPath = path.join(testDirectory, '..', '.dev.vars')
const runSuffix = Date.now().toString(36)

const MAXIMUM_OBJECT_BYTES = 33554432
const PRO_QUOTA_BYTES = 512 * 1024 * 1024

let failureCount = 0
let checkCount = 0

const parseDevVars = (devVarsText) => {
  const parsedValues = {}
  for (const rawLine of devVarsText.split(/\r?\n/)) {
    const trimmedLine = rawLine.trim()
    if (!trimmedLine || trimmedLine.startsWith('#')) continue
    const separatorIndex = trimmedLine.indexOf('=')
    if (separatorIndex === -1) continue
    const key = trimmedLine.slice(0, separatorIndex).trim()
    const value = trimmedLine.slice(separatorIndex + 1).trim().replace(/^"|"$/g, '')
    parsedValues[key] = value
  }
  return parsedValues
}

const devVars = fs.existsSync(devVarsPath) ? parseDevVars(fs.readFileSync(devVarsPath, 'utf8')) : {}
const bootstrapToken = process.env.ADMIN_BOOTSTRAP_TOKEN || devVars.ADMIN_BOOTSTRAP_TOKEN || ''
const r2AccountId = devVars.R2_ACCOUNT_ID || ''
const r2BucketName = devVars.R2_BUCKET_NAME || ''

const reportCheck = (passed, label, detail) => {
  checkCount += 1
  if (!passed) failureCount += 1
  const statusText = passed ? 'PASS' : 'FAIL'
  console.log(`${statusText} | ${label}${detail ? ` | ${detail}` : ''}`)
}

const expectStatus = (label, actualStatus, expectedStatus, responseBody) => {
  const detail = `expected=${expectedStatus} actual=${actualStatus} body=${JSON.stringify(responseBody).slice(0, 300)}`
  reportCheck(actualStatus === expectedStatus, label, detail)
}

const expectValue = (label, actualValue, expectedValue) => {
  reportCheck(
    actualValue === expectedValue,
    label,
    `expected=${JSON.stringify(expectedValue)} actual=${JSON.stringify(actualValue)}`
  )
}

const expectErrorCode = (label, responseBody, expectedCode) => {
  reportCheck(
    responseBody?.error?.code === expectedCode,
    label,
    `expected=${expectedCode} actual=${responseBody?.error?.code}`
  )
}

const callApi = async (httpMethod, requestPath, options = {}) => {
  const requestHeaders = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  if (options.token) requestHeaders.Authorization = `Bearer ${options.token}`
  const response = await fetch(`${API_BASE_URL}${requestPath}`, {
    method: httpMethod,
    headers: requestHeaders,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  })
  const responseText = await response.text()
  let responseBody = null
  try {
    responseBody = JSON.parse(responseText)
  } catch (parseError) {
    responseBody = responseText
  }
  return { status: response.status, body: responseBody, contentType: response.headers.get('content-type') || '' }
}

const userEmail = `wb-t3-user-${runSuffix}@example.com`
const administratorEmail = `wb-t3-admin-${runSuffix}@example.com`
const userPassword = 'UserPassw0rd!'
const administratorPassword = 'AdminPassw0rd!'
const userDeviceId = `device-sync-${runSuffix}`
const administratorDeviceId = `device-sync-admin-${runSuffix}`
const objectKey = `profiles/demo-${runSuffix}.json`

const main = async () => {
  console.log(`API_BASE_URL=${API_BASE_URL}`)
  console.log(`bootstrapTokenConfigured=${bootstrapToken.length > 0}`)
  console.log(`r2ConfigurationLoaded=${Boolean(r2AccountId && r2BucketName)}`)

  const healthResponse = await callApi('GET', '/api/health')
  expectStatus('health returns 200', healthResponse.status, 200, healthResponse.body)

  const registerResponse = await callApi('POST', '/api/auth/register', {
    body: {
      email: userEmail,
      password: userPassword,
      deviceId: userDeviceId,
      deviceName: 'Sync Test Device',
      os: 'Windows 11'
    }
  })
  expectStatus('register sync user returns 200', registerResponse.status, 200, registerResponse.body)
  const userId = registerResponse.body?.data?.user?.id
  const userAccessToken = registerResponse.body?.data?.accessToken
  reportCheck(Boolean(userId && userAccessToken), 'register sync user returns identity')

  const freeObjectsResponse = await callApi('GET', '/api/sync/objects', { token: userAccessToken })
  expectStatus('free user sync objects returns 403', freeObjectsResponse.status, 403, freeObjectsResponse.body)
  expectErrorCode('free user sync objects error code', freeObjectsResponse.body, 'PLAN_REQUIRED')

  const freePresignResponse = await callApi('POST', '/api/sync/presign', {
    token: userAccessToken,
    body: { method: 'PUT', key: objectKey, contentLength: 1024 }
  })
  expectStatus('free user presign returns 403', freePresignResponse.status, 403, freePresignResponse.body)
  expectErrorCode('free user presign error code', freePresignResponse.body, 'PLAN_REQUIRED')

  const bootstrapResponse = await callApi('POST', '/api/admin/bootstrap', {
    headers: { 'X-Admin-Bootstrap-Token': bootstrapToken },
    body: { email: administratorEmail, password: administratorPassword }
  })
  expectStatus('admin bootstrap returns 200', bootstrapResponse.status, 200, bootstrapResponse.body)

  const administratorLoginResponse = await callApi('POST', '/api/auth/login', {
    body: {
      email: administratorEmail,
      password: administratorPassword,
      deviceId: administratorDeviceId,
      deviceName: 'Sync Administrator Device',
      os: 'Windows 11'
    }
  })
  expectStatus('administrator login returns 200', administratorLoginResponse.status, 200, administratorLoginResponse.body)
  const administratorAccessToken = administratorLoginResponse.body?.data?.accessToken

  const codeGenerationResponse = await callApi('POST', '/api/admin/codes', {
    token: administratorAccessToken,
    body: { planId: 'pro', days: 30, count: 1 }
  })
  expectStatus('generate pro code returns 200', codeGenerationResponse.status, 200, codeGenerationResponse.body)
  const redeemCode = codeGenerationResponse.body?.data?.codes?.[0]

  const redeemResponse = await callApi('POST', '/api/subscription/redeem', {
    token: userAccessToken,
    body: { code: redeemCode }
  })
  expectStatus('redeem pro code returns 200', redeemResponse.status, 200, redeemResponse.body)
  expectValue('plan after redeem is pro', redeemResponse.body?.data?.entitlement?.planId, 'pro')

  const paidObjectsResponse = await callApi('GET', '/api/sync/objects', { token: userAccessToken })
  expectStatus('pro user sync objects returns 200', paidObjectsResponse.status, 200, paidObjectsResponse.body)
  expectValue('pro user quotaBytes is 512 MB', paidObjectsResponse.body?.data?.usage?.quotaBytes, PRO_QUOTA_BYTES)
  expectValue('pro user object list is empty', paidObjectsResponse.body?.data?.objects?.length, 0)

  const usageResponse = await callApi('GET', '/api/sync/usage', { token: userAccessToken })
  expectStatus('pro user sync usage returns 200', usageResponse.status, 200, usageResponse.body)
  expectValue('usage quotaBytes is 512 MB', usageResponse.body?.data?.quotaBytes, PRO_QUOTA_BYTES)
  expectValue('usage objectCount is 0', usageResponse.body?.data?.objectCount, 0)

  const traversalPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: userAccessToken,
    body: { method: 'GET', key: '../other/secret' }
  })
  expectStatus('path traversal key returns 400', traversalPresignResponse.status, 400, traversalPresignResponse.body)
  expectErrorCode('path traversal error code', traversalPresignResponse.body, 'INVALID_INPUT')

  const invalidMethodResponse = await callApi('POST', '/api/sync/presign', {
    token: userAccessToken,
    body: { method: 'POST', key: objectKey }
  })
  expectStatus('invalid method returns 400', invalidMethodResponse.status, 400, invalidMethodResponse.body)
  expectErrorCode('invalid method error code', invalidMethodResponse.body, 'INVALID_INPUT')

  const oversizedPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: userAccessToken,
    body: { method: 'PUT', key: objectKey, contentLength: MAXIMUM_OBJECT_BYTES + 1 }
  })
  expectStatus('oversized contentLength returns 400', oversizedPresignResponse.status, 400, oversizedPresignResponse.body)
  expectErrorCode('oversized contentLength error code', oversizedPresignResponse.body, 'INVALID_INPUT')

  const expectedObjectPrefix = `https://${r2AccountId}.r2.cloudflarestorage.com/${r2BucketName}/users/${userId}/${objectKey}`

  const putPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: userAccessToken,
    body: { method: 'PUT', key: objectKey, contentLength: 2048 }
  })
  expectStatus('put presign returns 200', putPresignResponse.status, 200, putPresignResponse.body)
  const putPresignedUrl = String(putPresignResponse.body?.data?.url || '')
  expectValue('put presign method echoes PUT', putPresignResponse.body?.data?.method, 'PUT')
  expectValue('put presign expiresInSeconds is 300', putPresignResponse.body?.data?.expiresInSeconds, 300)
  reportCheck(putPresignedUrl.startsWith(expectedObjectPrefix), 'put presigned url targets tenant object path', putPresignedUrl.slice(0, 160))
  reportCheck(putPresignedUrl.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'), 'put presigned url carries algorithm')
  reportCheck(putPresignedUrl.includes('X-Amz-Expires=300'), 'put presigned url carries expiry')
  reportCheck(putPresignedUrl.includes('X-Amz-Signature='), 'put presigned url carries signature')

  const getPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: userAccessToken,
    body: { method: 'GET', key: objectKey }
  })
  expectStatus('get presign returns 200', getPresignResponse.status, 200, getPresignResponse.body)
  reportCheck(
    String(getPresignResponse.body?.data?.url || '').startsWith(expectedObjectPrefix),
    'get presigned url targets tenant object path'
  )

  const deletePresignResponse = await callApi('POST', '/api/sync/presign', {
    token: userAccessToken,
    body: { method: 'DELETE', key: objectKey }
  })
  expectStatus('delete presign returns 200', deletePresignResponse.status, 200, deletePresignResponse.body)
  reportCheck(
    String(deletePresignResponse.body?.data?.url || '').startsWith(expectedObjectPrefix),
    'delete presigned url targets tenant object path'
  )

  const adminPageResponse = await callApi('GET', '/admin')
  expectStatus('admin page returns 200', adminPageResponse.status, 200, adminPageResponse.body)
  reportCheck(
    adminPageResponse.contentType.includes('text/html'),
    'admin page content type is html',
    adminPageResponse.contentType
  )
  reportCheck(
    typeof adminPageResponse.body === 'string' && adminPageResponse.body.includes('geekezAdminAccessToken'),
    'admin page stores token in sessionStorage key'
  )

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exitCode = 1
}

main().catch((unexpectedError) => {
  console.error('UNEXPECTED |', unexpectedError && unexpectedError.stack ? unexpectedError.stack : unexpectedError)
  process.exitCode = 1
})
