import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const API_BASE_URL = process.env.API_BASE_URL || 'http://127.0.0.1:8787'
const testDirectory = path.dirname(fileURLToPath(import.meta.url))
const cloudDirectory = path.resolve(testDirectory, '..')
const wranglerCliPath = path.join(cloudDirectory, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
const runSuffix = Date.now().toString(36).toUpperCase()

const BYTES_PER_MEGABYTE = 1024 * 1024
const QUOTA_PROBE_BYTES = 32 * BYTES_PER_MEGABYTE
const ACCEPTED_PROBE_COUNT = 15
const SECONDS_PER_DAY = 86400
const EXPIRY_TOLERANCE_SECONDS = 5

let failureCount = 0
let checkCount = 0

const reportCheck = (passed, label, detail) => {
  checkCount += 1
  if (!passed) failureCount += 1
  console.log(`${passed ? 'PASS' : 'FAIL'} | ${label}${detail ? ` | ${detail}` : ''}`)
}

const expectStatus = (label, actualStatus, expectedStatus, responseBody) => {
  reportCheck(
    actualStatus === expectedStatus,
    label,
    `expected=${expectedStatus} actual=${actualStatus} body=${JSON.stringify(responseBody).slice(0, 300)}`
  )
}

const expectErrorCode = (label, responseBody, expectedCode) => {
  reportCheck(
    responseBody?.error?.code === expectedCode,
    label,
    `expected=${expectedCode} actual=${responseBody?.error?.code}`
  )
}

const expectExpirySeconds = (label, actualExpiresAt, expectedExpiresAt) => {
  const delta = Math.abs(Number(actualExpiresAt) - expectedExpiresAt)
  reportCheck(
    Number.isFinite(Number(actualExpiresAt)) && delta <= EXPIRY_TOLERANCE_SECONDS,
    label,
    `expected=${expectedExpiresAt} actual=${actualExpiresAt} delta=${delta}`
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

const executeLocalSql = (sqlStatement) => {
  const commandOutput = execFileSync(
    process.execPath,
    [wranglerCliPath, 'd1', 'execute', 'DB', '--local', '--json', '--command', sqlStatement],
    { cwd: cloudDirectory, encoding: 'utf8' }
  )
  return JSON.parse(commandOutput)
}

const readLocalSqlRows = (sqlStatement) => executeLocalSql(sqlStatement)[0]?.results || []

const insertRedeemCodes = (codeList, planId, days) => {
  const valueClauses = codeList
    .map((redeemCode) => `('${redeemCode}', '${planId}', ${days}, NULL, NULL, strftime('%s','now'))`)
    .join(', ')
  executeLocalSql(`INSERT INTO redeem_codes (code, plan_id, days, used_by, used_at, created_at) VALUES ${valueClauses}`)
}

const currentUnixSeconds = () => Math.floor(Date.now() / 1000)

const registerUser = async (email, deviceId, deviceName) => {
  const registerResponse = await callApi('POST', '/api/auth/register', {
    body: { email, password: 'UserPassw0rd!', deviceId, deviceName, os: 'Windows 11' }
  })
  expectStatus(`register ${deviceName} returns 200`, registerResponse.status, 200, registerResponse.body)
  return registerResponse.body?.data || {}
}

const main = async () => {
  console.log(`API_BASE_URL=${API_BASE_URL}`)
  console.log(`runSuffix=${runSuffix}`)

  const healthResponse = await callApi('GET', '/api/health')
  expectStatus('health returns 200', healthResponse.status, 200, healthResponse.body)

  const redeemUserEmail = `wb-t8-redeem-${runSuffix}@example.com`
  const redeemUserDeviceId = `device-t8-redeem-${runSuffix}`
  const redeemUserRegistration = await registerUser(redeemUserEmail, redeemUserDeviceId, 'T8 Redeem Device')
  const redeemUserAccessToken = redeemUserRegistration.accessToken

  const twoCodeNames = [`T8-${runSuffix}-A`, `T8-${runSuffix}-B`]
  insertRedeemCodes(twoCodeNames, 'pro', 30)
  const twoCodeRequestStart = currentUnixSeconds()
  const concurrentRedeemResults = await Promise.all(
    twoCodeNames.map((redeemCode) =>
      callApi('POST', '/api/subscription/redeem', { token: redeemUserAccessToken, body: { code: redeemCode } })
    )
  )
  expectStatus('first concurrent code redeem returns 200', concurrentRedeemResults[0].status, 200, concurrentRedeemResults[0].body)
  expectStatus('second concurrent code redeem returns 200', concurrentRedeemResults[1].status, 200, concurrentRedeemResults[1].body)

  const afterDoubleRedeemMe = await callApi('GET', '/api/me', { token: redeemUserAccessToken })
  expectStatus('me after double redeem returns 200', afterDoubleRedeemMe.status, 200, afterDoubleRedeemMe.body)
  expectExpirySeconds(
    'double redeem stacks exactly 60 days',
    afterDoubleRedeemMe.body?.data?.subscription?.expiresAt,
    twoCodeRequestStart + 2 * 30 * SECONDS_PER_DAY
  )

  const duplicateCodeName = `T8-${runSuffix}-C`
  insertRedeemCodes([duplicateCodeName], 'pro', 30)
  const expiresBeforeDuplicateRedeem = Number(afterDoubleRedeemMe.body?.data?.subscription?.expiresAt)
  const duplicateRedeemResults = await Promise.all([
    callApi('POST', '/api/subscription/redeem', { token: redeemUserAccessToken, body: { code: duplicateCodeName } }),
    callApi('POST', '/api/subscription/redeem', { token: redeemUserAccessToken, body: { code: duplicateCodeName } })
  ])
  const duplicateSuccessCount = duplicateRedeemResults.filter((result) => result.status === 200).length
  const duplicateFailureResults = duplicateRedeemResults.filter((result) => result.status === 400)
  reportCheck(duplicateSuccessCount === 1, 'same code concurrent redeem succeeds once', `successCount=${duplicateSuccessCount}`)
  reportCheck(duplicateFailureResults.length === 1, 'same code concurrent redeem rejects once', `rejectedCount=${duplicateFailureResults.length}`)
  if (duplicateFailureResults.length === 1) {
    expectErrorCode('same code rejection error code', duplicateFailureResults[0].body, 'CODE_INVALID')
  }

  const afterDuplicateMe = await callApi('GET', '/api/me', { token: redeemUserAccessToken })
  expectExpirySeconds(
    'same code adds 30 days only once',
    afterDuplicateMe.body?.data?.subscription?.expiresAt,
    expiresBeforeDuplicateRedeem + 30 * SECONDS_PER_DAY
  )

  const quotaUserEmail = `wb-t8-quota-${runSuffix}@example.com`
  const quotaUserDeviceId = `device-t8-quota-${runSuffix}`
  const quotaUserRegistration = await registerUser(quotaUserEmail, quotaUserDeviceId, 'T8 Quota Device')
  const quotaUserAccessToken = quotaUserRegistration.accessToken
  const quotaCodeName = `T8-${runSuffix}-Q`
  insertRedeemCodes([quotaCodeName], 'pro', 30)
  const quotaRedeemResponse = await callApi('POST', '/api/subscription/redeem', {
    token: quotaUserAccessToken,
    body: { code: quotaCodeName }
  })
  expectStatus('quota user redeem returns 200', quotaRedeemResponse.status, 200, quotaRedeemResponse.body)
  reportCheck(
    quotaRedeemResponse.body?.data?.entitlement?.storageQuotaMb === 512,
    'quota user entitlement is 512 MB',
    `storageQuotaMb=${quotaRedeemResponse.body?.data?.entitlement?.storageQuotaMb}`
  )

  const signedLengthPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: quotaUserAccessToken,
    body: { method: 'PUT', key: `profiles/signed-${runSuffix}.json`, contentLength: 1024 }
  })
  expectStatus('put presign returns 200', signedLengthPresignResponse.status, 200, signedLengthPresignResponse.body)
  const signedPresignedUrl = String(signedLengthPresignResponse.body?.data?.url || '')
  const signedHeaderNames = new URL(signedPresignedUrl).searchParams.get('X-Amz-SignedHeaders') || ''
  reportCheck(
    signedHeaderNames.split(';').includes('content-length'),
    'put presigned url signs content-length',
    `signedHeaders=${signedHeaderNames}`
  )

  const readPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: quotaUserAccessToken,
    body: { method: 'GET', key: `profiles/signed-${runSuffix}.json` }
  })
  expectStatus('get presign returns 200', readPresignResponse.status, 200, readPresignResponse.body)
  const readSignedHeaderNames =
    new URL(String(readPresignResponse.body?.data?.url || '')).searchParams.get('X-Amz-SignedHeaders') || ''
  reportCheck(
    !readSignedHeaderNames.split(';').includes('content-length'),
    'get presigned url omits content-length',
    `signedHeaders=${readSignedHeaderNames}`
  )

  let acceptedProbeCount = 0
  for (let probeIndex = 0; probeIndex < ACCEPTED_PROBE_COUNT; probeIndex += 1) {
    const probeResponse = await callApi('POST', '/api/sync/presign', {
      token: quotaUserAccessToken,
      body: { method: 'PUT', key: `profiles/probe-${runSuffix}-${probeIndex}.json`, contentLength: QUOTA_PROBE_BYTES }
    })
    if (probeResponse.status === 200) acceptedProbeCount += 1
  }
  reportCheck(
    acceptedProbeCount === ACCEPTED_PROBE_COUNT,
    'quota probes below the limit are accepted',
    `accepted=${acceptedProbeCount} expected=${ACCEPTED_PROBE_COUNT}`
  )

  const overQuotaPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: quotaUserAccessToken,
    body: { method: 'PUT', key: `profiles/overflow-${runSuffix}.json`, contentLength: QUOTA_PROBE_BYTES }
  })
  expectStatus('presign beyond quota returns 403', overQuotaPresignResponse.status, 403, overQuotaPresignResponse.body)
  expectErrorCode('presign beyond quota error code', overQuotaPresignResponse.body, 'QUOTA_EXCEEDED')

  executeLocalSql(
    `UPDATE sync_upload_reservations SET expires_at = 1 WHERE user_id = '${quotaUserRegistration.user?.id}'`
  )
  const recycledPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: quotaUserAccessToken,
    body: { method: 'PUT', key: `profiles/recycled-${runSuffix}.json`, contentLength: QUOTA_PROBE_BYTES }
  })
  expectStatus('presign after reservation expiry returns 200', recycledPresignResponse.status, 200, recycledPresignResponse.body)

  const deviceUserEmail = `wb-t8-device-${runSuffix}@example.com`
  const deviceUserFirstDeviceId = `device-t8-first-${runSuffix}`
  const deviceUserRegistration = await registerUser(deviceUserEmail, deviceUserFirstDeviceId, 'T8 First Device')
  const deviceUserAccessToken = deviceUserRegistration.accessToken
  const deviceUserRevokeResponse = await callApi('DELETE', `/api/devices/${deviceUserFirstDeviceId}`, {
    token: deviceUserAccessToken
  })
  expectStatus('revoke first device returns 200', deviceUserRevokeResponse.status, 200, deviceUserRevokeResponse.body)

  const competingDeviceIds = [`device-t8-race-a-${runSuffix}`, `device-t8-race-b-${runSuffix}`]
  const competingLoginResults = await Promise.all(
    competingDeviceIds.map((deviceId) =>
      callApi('POST', '/api/auth/login', {
        body: { email: deviceUserEmail, password: 'UserPassw0rd!', deviceId, deviceName: deviceId, os: 'Windows 11' }
      })
    )
  )
  const successfulLoginResults = competingLoginResults.filter((result) => result.status === 200)
  const rejectedLoginResults = competingLoginResults.filter((result) => result.status === 403)
  reportCheck(successfulLoginResults.length === 1, 'device race accepts exactly one login', `accepted=${successfulLoginResults.length}`)
  reportCheck(rejectedLoginResults.length === 1, 'device race rejects exactly one login', `rejected=${rejectedLoginResults.length}`)
  if (rejectedLoginResults.length === 1) {
    expectErrorCode('device race rejection error code', rejectedLoginResults[0].body, 'DEVICE_LIMIT_EXCEEDED')
  }

  const activeDeviceCountRows = readLocalSqlRows(
    `SELECT COUNT(*) AS active_device_count FROM devices WHERE user_id = '${deviceUserRegistration.user?.id}' AND revoked = 0`
  )
  reportCheck(
    Number(activeDeviceCountRows[0]?.active_device_count) === 1,
    'active device count stays at one',
    `activeDeviceCount=${activeDeviceCountRows[0]?.active_device_count}`
  )

  const winningLoginIndex = competingLoginResults.findIndex((result) => result.status === 200)
  const winningLogin = competingLoginResults[winningLoginIndex]?.body?.data || {}
  const winningAccessToken = winningLogin.accessToken
  const winningDeviceId = competingDeviceIds[winningLoginIndex] || ''
  reportCheck(winningLoginIndex >= 0, 'winning login index is known', `winningLoginIndex=${winningLoginIndex}`)

  const refreshRaceResults = await Promise.all([
    callApi('POST', '/api/auth/refresh', {
      body: { deviceId: winningDeviceId, refreshToken: winningLogin.refreshToken }
    }),
    callApi('POST', '/api/auth/refresh', {
      body: { deviceId: winningDeviceId, refreshToken: winningLogin.refreshToken }
    })
  ])
  const successfulRefreshResults = refreshRaceResults.filter((result) => result.status === 200)
  const rejectedRefreshResults = refreshRaceResults.filter((result) => result.status === 401)
  reportCheck(successfulRefreshResults.length === 1, 'refresh race succeeds exactly once', `success=${successfulRefreshResults.length}`)
  reportCheck(rejectedRefreshResults.length === 1, 'refresh race rejects exactly once', `rejected=${rejectedRefreshResults.length}`)
  if (rejectedRefreshResults.length === 1) {
    expectErrorCode('refresh race rejection error code', rejectedRefreshResults[0].body, 'TOKEN_INVALID')
  }

  const rotatedRefreshToken = successfulRefreshResults[0]?.body?.data?.refreshToken
  if (rotatedRefreshToken) {
    const rotatedRefreshResponse = await callApi('POST', '/api/auth/refresh', {
      body: { deviceId: winningDeviceId, refreshToken: rotatedRefreshToken }
    })
    expectStatus('rotated refresh token works again', rotatedRefreshResponse.status, 200, rotatedRefreshResponse.body)
  }

  const finalMeResponse = await callApi('GET', '/api/me', { token: winningAccessToken })
  expectStatus('winning device me returns 200', finalMeResponse.status, 200, finalMeResponse.body)
  reportCheck(
    finalMeResponse.body?.data?.activeDeviceCount === 1,
    'winning device reports one active device',
    `activeDeviceCount=${finalMeResponse.body?.data?.activeDeviceCount}`
  )

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exitCode = 1
}

main().catch((unexpectedError) => {
  console.error('UNEXPECTED |', unexpectedError && unexpectedError.stack ? unexpectedError.stack : unexpectedError)
  process.exitCode = 1
})
