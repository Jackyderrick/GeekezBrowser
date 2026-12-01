import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const API_BASE_URL = process.env.API_BASE_URL || 'http://127.0.0.1:8787'
const testDirectory = path.dirname(fileURLToPath(import.meta.url))
const devVarsPath = path.join(testDirectory, '..', '.dev.vars')
const runSuffix = Date.now().toString(36)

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

const reportCheck = (passed, label, detail) => {
  checkCount += 1
  if (!passed) failureCount += 1
  const statusText = passed ? 'PASS' : 'FAIL'
  console.log(`${statusText} | ${label}${detail ? ` | ${detail}` : ''}`)
}

const expectStatus = (label, actualStatus, expectedStatus, responseBody) => {
  const detail = `expected=${expectedStatus} actual=${actualStatus} body=${JSON.stringify(responseBody)}`
  reportCheck(actualStatus === expectedStatus, label, detail)
}

const expectValue = (label, actualValue, expectedValue) => {
  reportCheck(
    actualValue === expectedValue,
    label,
    `expected=${JSON.stringify(expectedValue)} actual=${JSON.stringify(actualValue)}`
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
  return { status: response.status, body: responseBody }
}

const userEmail = `wb-t2-user-${runSuffix}@example.com`
const administratorEmail = `wb-t2-admin-${runSuffix}@example.com`
const userPassword = 'UserPassw0rd!'
const administratorPassword = 'AdminPassw0rd!'
const firstDeviceId = `device-first-${runSuffix}`
const secondDeviceId = `device-second-${runSuffix}`
const administratorDeviceId = `device-admin-${runSuffix}`

const main = async () => {
  console.log(`API_BASE_URL=${API_BASE_URL}`)
  console.log(`bootstrapTokenConfigured=${bootstrapToken.length > 0}`)

  const healthResponse = await callApi('GET', '/api/health')
  expectStatus('health returns 200', healthResponse.status, 200, healthResponse.body)
  expectValue('health plansCount is 3', healthResponse.body?.data?.plansCount, 3)

  const registerResponse = await callApi('POST', '/api/auth/register', {
    body: {
      email: userEmail,
      password: userPassword,
      deviceId: firstDeviceId,
      deviceName: 'First Test Device',
      os: 'Windows 11'
    }
  })
  expectStatus('register user A returns 200', registerResponse.status, 200, registerResponse.body)
  const userId = registerResponse.body?.data?.user?.id
  const firstDeviceAccessToken = registerResponse.body?.data?.accessToken
  const firstDeviceRefreshToken = registerResponse.body?.data?.refreshToken
  expectValue('registered user plan is free', registerResponse.body?.data?.entitlement?.planId, 'free')
  reportCheck(Boolean(userId && firstDeviceAccessToken && firstDeviceRefreshToken), 'register returns tokens and user id')

  const duplicateRegisterResponse = await callApi('POST', '/api/auth/register', {
    body: {
      email: userEmail,
      password: userPassword,
      deviceId: `device-duplicate-${runSuffix}`,
      deviceName: 'Duplicate Device',
      os: 'Windows 11'
    }
  })
  expectStatus('duplicate register returns 409', duplicateRegisterResponse.status, 409, duplicateRegisterResponse.body)
  expectValue('duplicate register error code', duplicateRegisterResponse.body?.error?.code, 'EMAIL_EXISTS')

  const unsignedTokenHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
  const validTokenSegments = String(firstDeviceAccessToken || '').split('.')
  const unsignedAccessToken = `${unsignedTokenHeader}.${validTokenSegments[1]}.${validTokenSegments[2]}`
  const unsignedTokenResponse = await callApi('GET', '/api/me', { token: unsignedAccessToken })
  expectStatus('token with alg none returns 401', unsignedTokenResponse.status, 401, unsignedTokenResponse.body)
  expectValue('token with alg none error code', unsignedTokenResponse.body?.error?.code, 'TOKEN_INVALID')

  const secondDeviceLoginResponse = await callApi('POST', '/api/auth/login', {
    body: {
      email: userEmail,
      password: userPassword,
      deviceId: secondDeviceId,
      deviceName: 'Second Test Device',
      os: 'macOS 15'
    }
  })
  expectStatus(
    'free plan second device login returns 403',
    secondDeviceLoginResponse.status,
    403,
    secondDeviceLoginResponse.body
  )
  expectValue('device limit error code', secondDeviceLoginResponse.body?.error?.code, 'DEVICE_LIMIT_EXCEEDED')

  const bootstrapResponse = await callApi('POST', '/api/admin/bootstrap', {
    headers: { 'X-Admin-Bootstrap-Token': bootstrapToken },
    body: { email: administratorEmail, password: administratorPassword }
  })
  expectStatus('admin bootstrap returns 200', bootstrapResponse.status, 200, bootstrapResponse.body)

  const repeatedBootstrapResponse = await callApi('POST', '/api/admin/bootstrap', {
    headers: { 'X-Admin-Bootstrap-Token': bootstrapToken },
    body: { email: `wb-t2-admin2-${runSuffix}@example.com`, password: administratorPassword }
  })
  expectStatus(
    'repeated bootstrap returns 403',
    repeatedBootstrapResponse.status,
    403,
    repeatedBootstrapResponse.body
  )
  expectValue('repeated bootstrap error code', repeatedBootstrapResponse.body?.error?.code, 'FORBIDDEN')

  const administratorLoginResponse = await callApi('POST', '/api/auth/login', {
    body: {
      email: administratorEmail,
      password: administratorPassword,
      deviceId: administratorDeviceId,
      deviceName: 'Administrator Device',
      os: 'Windows 11'
    }
  })
  expectStatus('administrator login returns 200', administratorLoginResponse.status, 200, administratorLoginResponse.body)
  const administratorAccessToken = administratorLoginResponse.body?.data?.accessToken
  expectValue('administrator role', administratorLoginResponse.body?.data?.user?.role, 'admin')

  const codeGenerationResponse = await callApi('POST', '/api/admin/codes', {
    token: administratorAccessToken,
    body: { planId: 'pro', days: 30, count: 1 }
  })
  expectStatus('generate pro redeem code returns 200', codeGenerationResponse.status, 200, codeGenerationResponse.body)
  const redeemCode = codeGenerationResponse.body?.data?.codes?.[0]
  reportCheck(typeof redeemCode === 'string' && /^GK(-[A-Z0-9]{4}){3}$/.test(redeemCode), 'redeem code format', redeemCode)

  const redeemResponse = await callApi('POST', '/api/subscription/redeem', {
    token: firstDeviceAccessToken,
    body: { code: redeemCode }
  })
  expectStatus('redeem pro code returns 200', redeemResponse.status, 200, redeemResponse.body)
  expectValue('plan after redeem is pro', redeemResponse.body?.data?.entitlement?.planId, 'pro')
  expectValue('max devices after redeem is 3', redeemResponse.body?.data?.entitlement?.maxDevices, 3)

  const secondDeviceRetryResponse = await callApi('POST', '/api/auth/login', {
    body: {
      email: userEmail,
      password: userPassword,
      deviceId: secondDeviceId,
      deviceName: 'Second Test Device',
      os: 'macOS 15'
    }
  })
  expectStatus('second device login after upgrade returns 200', secondDeviceRetryResponse.status, 200, secondDeviceRetryResponse.body)
  const secondDeviceAccessToken = secondDeviceRetryResponse.body?.data?.accessToken
  const secondDeviceRefreshToken = secondDeviceRetryResponse.body?.data?.refreshToken

  const secondDeviceMeResponse = await callApi('GET', '/api/me', { token: secondDeviceAccessToken })
  expectStatus('second device /api/me before revoke returns 200', secondDeviceMeResponse.status, 200, secondDeviceMeResponse.body)
  expectValue('active device count is 2', secondDeviceMeResponse.body?.data?.activeDeviceCount, 2)

  const deviceRevokeResponse = await callApi('DELETE', `/api/devices/${secondDeviceId}`, {
    token: firstDeviceAccessToken
  })
  expectStatus('revoke second device returns 200', deviceRevokeResponse.status, 200, deviceRevokeResponse.body)

  const revokedDeviceMeResponse = await callApi('GET', '/api/me', { token: secondDeviceAccessToken })
  expectStatus('revoked device /api/me returns 401', revokedDeviceMeResponse.status, 401, revokedDeviceMeResponse.body)
  expectValue('revoked device /api/me error code', revokedDeviceMeResponse.body?.error?.code, 'TOKEN_INVALID')

  const revokedDeviceRefreshResponse = await callApi('POST', '/api/auth/refresh', {
    body: { deviceId: secondDeviceId, refreshToken: secondDeviceRefreshToken }
  })
  expectStatus(
    'revoked device refresh returns 401',
    revokedDeviceRefreshResponse.status,
    401,
    revokedDeviceRefreshResponse.body
  )
  expectValue('revoked device refresh error code', revokedDeviceRefreshResponse.body?.error?.code, 'TOKEN_INVALID')

  const downgradeToFreeResponse = await callApi('PATCH', `/api/admin/users/${userId}`, {
    token: administratorAccessToken,
    body: { planId: 'free' }
  })
  expectStatus(
    'admin downgrade user A to free returns 200',
    downgradeToFreeResponse.status,
    200,
    downgradeToFreeResponse.body
  )
  expectValue('plan after downgrade is free', downgradeToFreeResponse.body?.data?.user?.planId, 'free')

  const reactivateRevokedDeviceResponse = await callApi('POST', '/api/auth/login', {
    body: {
      email: userEmail,
      password: userPassword,
      deviceId: secondDeviceId,
      deviceName: 'Second Test Device',
      os: 'macOS 15'
    }
  })
  expectStatus(
    'revoked device re-login at device limit returns 403',
    reactivateRevokedDeviceResponse.status,
    403,
    reactivateRevokedDeviceResponse.body
  )
  expectValue(
    'revoked device re-login error code',
    reactivateRevokedDeviceResponse.body?.error?.code,
    'DEVICE_LIMIT_EXCEEDED'
  )

  const deviceListResponse = await callApi('GET', '/api/devices', { token: firstDeviceAccessToken })
  expectStatus('device list after rejected re-login returns 200', deviceListResponse.status, 200, deviceListResponse.body)
  const secondDeviceEntry = (deviceListResponse.body?.data?.devices || []).find(
    (deviceEntry) => deviceEntry.deviceId === secondDeviceId
  )
  expectValue('second device stays revoked after rejected re-login', secondDeviceEntry?.revoked, true)

  const banUserResponse = await callApi('PATCH', `/api/admin/users/${userId}`, {
    token: administratorAccessToken,
    body: { status: 'banned' }
  })
  expectStatus('ban user A returns 200', banUserResponse.status, 200, banUserResponse.body)
  expectValue('user A status is banned', banUserResponse.body?.data?.user?.status, 'banned')

  const bannedUserMeResponse = await callApi('GET', '/api/me', { token: firstDeviceAccessToken })
  expectStatus('banned user /api/me returns 403', bannedUserMeResponse.status, 403, bannedUserMeResponse.body)
  expectValue('banned user error code', bannedUserMeResponse.body?.error?.code, 'USER_BANNED')

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exitCode = 1
}

main().catch((unexpectedError) => {
  console.error('UNEXPECTED |', unexpectedError && unexpectedError.stack ? unexpectedError.stack : unexpectedError)
  process.exitCode = 1
})
