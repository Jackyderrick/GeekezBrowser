import crypto from 'node:crypto'
import { createRequire } from 'node:module'

const requireModule = createRequire(import.meta.url)
const { PlatformR2Store, ByocR2Store } = requireModule('../../src/main/r2-store.js')

const API_BASE_URL = String(process.env.API_BASE_URL || 'https://geekez-cloud-api.power.workers.dev').replace(/\/+$/, '')
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'wb-t2-admin-mx5bj42u@example.com'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminPassw0rd!'
const ADMIN_DEVICE_ID = process.env.ADMIN_DEVICE_ID || 'device-admin-mx5bj42u'
const R2_ACCOUNT_ID = String(process.env.R2_ACCOUNT_ID || '')
const R2_BUCKET_NAME = String(process.env.R2_BUCKET_NAME || '')
const R2_ACCESS_KEY_ID = String(process.env.R2_ACCESS_KEY_ID || '')
const R2_SECRET_ACCESS_KEY = String(process.env.R2_SECRET_ACCESS_KEY || '')
const RUN_SUFFIX = Date.now().toString(36)
const USER_PASSWORD = 'RealPassw0rd!'

let checkCount = 0
let failureCount = 0

const reportCheck = (passed, label, detail) => {
  checkCount += 1
  if (!passed) failureCount += 1
  console.log(`${passed ? 'PASS' : 'FAIL'} | ${label}${detail ? ` | ${detail}` : ''}`)
}

const reportValue = (label, actualValue, expectedValue) =>
  reportCheck(
    actualValue === expectedValue,
    label,
    `expected=${JSON.stringify(expectedValue)} actual=${JSON.stringify(actualValue)}`
  )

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

const registerUser = async (emailPrefix, deviceId) => {
  const email = `${emailPrefix}-${RUN_SUFFIX}@example.com`
  const response = await callApi('POST', '/api/auth/register', {
    body: { email, password: USER_PASSWORD, deviceId, deviceName: 'Real Integration Device', os: 'Windows 11' }
  })
  reportValue(`${emailPrefix} register returns 200`, response.status, 200)
  return { email, accessToken: response.body?.data?.accessToken, userId: response.body?.data?.user?.id }
}

const issueRedeemCode = async (administratorToken) => {
  const response = await callApi('POST', '/api/admin/codes', {
    token: administratorToken,
    body: { planId: 'pro', days: 30, count: 1 }
  })
  reportValue('administrator issues pro code', response.status, 200)
  return response.body?.data?.codes?.[0]
}

const main = async () => {
  console.log(`API_BASE_URL=${API_BASE_URL}`)
  console.log(`r2CredentialsConfigured=${Boolean(R2_ACCOUNT_ID && R2_BUCKET_NAME && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY)}`)

  const healthResponse = await callApi('GET', '/api/health')
  reportValue('health returns 200', healthResponse.status, 200)

  const userA = await registerUser('wb-real-a', `device-real-a-${RUN_SUFFIX}`)

  const administratorLoginResponse = await callApi('POST', '/api/auth/login', {
    body: {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      deviceId: ADMIN_DEVICE_ID,
      deviceName: 'Real Integration Administrator',
      os: 'Windows 11'
    }
  })
  reportValue('administrator login returns 200', administratorLoginResponse.status, 200)
  const administratorToken = administratorLoginResponse.body?.data?.accessToken
  if (!administratorToken) {
    console.log('SUMMARY | administrator login failed, remaining checks skipped')
    process.exitCode = 1
    return
  }

  const userACode = await issueRedeemCode(administratorToken)
  const userARedeemResponse = await callApi('POST', '/api/subscription/redeem', {
    token: userA.accessToken,
    body: { code: userACode }
  })
  reportValue('user A redeem returns 200', userARedeemResponse.status, 200)
  reportValue('user A plan is pro', userARedeemResponse.body?.data?.entitlement?.planId, 'pro')

  const emptyListResponse = await callApi('GET', '/api/sync/objects', { token: userA.accessToken })
  reportValue('user A sync list returns 200', emptyListResponse.status, 200)
  reportValue('user A initial object count is 0', emptyListResponse.body?.data?.objects?.length, 0)
  reportValue('user A quota bytes is 512 MB', emptyListResponse.body?.data?.usage?.quotaBytes, 512 * 1024 * 1024)

  const objectKey = `profiles/real-${RUN_SUFFIX}.json`
  const objectPayload = Buffer.from(JSON.stringify({ marker: RUN_SUFFIX, size: 4096, generatedAt: new Date().toISOString() }))

  const putPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: userA.accessToken,
    body: { method: 'PUT', key: objectKey, contentLength: objectPayload.length }
  })
  reportValue('put presign returns 200', putPresignResponse.status, 200)
  const putPresignedUrl = String(putPresignResponse.body?.data?.url || '')
  reportCheck(
    putPresignedUrl.startsWith(`https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET_NAME}/users/${userA.userId}/`),
    'put presigned url targets real tenant path',
    putPresignedUrl.slice(0, 140)
  )

  const putUploadResponse = await fetch(putPresignedUrl, { method: 'PUT', body: objectPayload })
  reportValue('upload to real R2 returns 200', putUploadResponse.status, 200)

  const listAfterUploadResponse = await callApi('GET', '/api/sync/objects', { token: userA.accessToken })
  const uploadedRow = (listAfterUploadResponse.body?.data?.objects || []).find((row) => row.key === objectKey)
  reportCheck(Boolean(uploadedRow), 'uploaded object appears in real binding listing', JSON.stringify(uploadedRow || null))
  reportValue('uploaded object byte size matches', uploadedRow?.size, objectPayload.length)

  const usageResponse = await callApi('GET', '/api/sync/usage', { token: userA.accessToken })
  reportValue('usage total bytes matches upload', usageResponse.body?.data?.totalBytes, objectPayload.length)

  const getPresignResponse = await callApi('POST', '/api/sync/presign', {
    token: userA.accessToken,
    body: { method: 'GET', key: objectKey }
  })
  reportValue('get presign returns 200', getPresignResponse.status, 200)
  const downloadResponse = await fetch(String(getPresignResponse.body?.data?.url || ''))
  reportValue('download from real R2 returns 200', downloadResponse.status, 200)
  const downloadedBytes = Buffer.from(await downloadResponse.arrayBuffer())
  reportCheck(downloadedBytes.equals(objectPayload), 'downloaded bytes equal uploaded bytes', `bytes=${downloadedBytes.length}`)

  const userB = await registerUser('wb-real-b', `device-real-b-${RUN_SUFFIX}`)
  const userBCode = await issueRedeemCode(administratorToken)
  await callApi('POST', '/api/subscription/redeem', { token: userB.accessToken, body: { code: userBCode } })
  const userBListResponse = await callApi('GET', '/api/sync/objects', { token: userB.accessToken })
  reportValue('user B sees no objects from user A', userBListResponse.body?.data?.objects?.length, 0)

  const traversalResponse = await callApi('POST', '/api/sync/presign', {
    token: userA.accessToken,
    body: { method: 'GET', key: '../tenant-b/secret' }
  })
  reportValue('path traversal key returns 400', traversalResponse.status, 400)

  const cloudAuthStub = {
    getValidAccessToken: async () => userA.accessToken,
    getState: () => ({ apiBaseUrl: API_BASE_URL })
  }
  const platformStore = new PlatformR2Store({ cloudAuth: cloudAuthStub, folder: 'GeekEZ-Sync' })
  await platformStore.test()
  reportCheck(true, 'PlatformR2Store test round trip against real Worker and R2')

  const platformName = `platform-${RUN_SUFFIX}.bin`
  const platformPayload = crypto.randomBytes(2048)
  await platformStore.putVerified(platformName, platformPayload)
  const platformEcho = await platformStore.get(platformName)
  reportCheck(Boolean(platformEcho?.data?.equals(platformPayload)), 'PlatformR2Store verified read matches write')
  reportCheck((await platformStore.list()).has(platformName), 'PlatformR2Store list contains written object')
  await platformStore.remove(platformName)
  reportCheck(!(await platformStore.list()).has(platformName), 'PlatformR2Store remove clears object')

  if (R2_ACCOUNT_ID && R2_BUCKET_NAME && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY) {
    const byocStore = new ByocR2Store({
      r2AccountId: R2_ACCOUNT_ID,
      r2BucketName: R2_BUCKET_NAME,
      r2AccessKeyId: R2_ACCESS_KEY_ID,
      r2SecretAccessKey: R2_SECRET_ACCESS_KEY,
      folder: 'Byoc-Real'
    })
    await byocStore.test()
    reportCheck(true, 'ByocR2Store test round trip against real R2')
    const byocName = `byoc-${RUN_SUFFIX}.bin`
    const byocPayload = crypto.randomBytes(4096)
    await byocStore.putVerified(byocName, byocPayload)
    const byocEcho = await byocStore.get(byocName)
    reportCheck(Boolean(byocEcho?.data?.equals(byocPayload)), 'ByocR2Store verified read matches write')
    reportCheck((await byocStore.list()).has(byocName), 'ByocR2Store list contains written object')
    await byocStore.remove(byocName)
    reportCheck(!(await byocStore.list()).has(byocName), 'ByocR2Store remove clears object')
    reportValue('ByocR2Store missing object returns null', await byocStore.get(`absent-${RUN_SUFFIX}`), null)
  } else {
    console.log('SKIP | ByocR2Store real checks require R2 access key environment variables')
  }

  const deletePresignResponse = await callApi('POST', '/api/sync/presign', {
    token: userA.accessToken,
    body: { method: 'DELETE', key: objectKey }
  })
  reportValue('delete presign returns 200', deletePresignResponse.status, 200)
  const deleteResponse = await fetch(String(deletePresignResponse.body?.data?.url || ''), { method: 'DELETE' })
  reportValue('delete on real R2 returns 204', deleteResponse.status, 204)

  const listAfterDeleteResponse = await callApi('GET', '/api/sync/objects', { token: userA.accessToken })
  reportValue('object removed from real listing', listAfterDeleteResponse.body?.data?.objects?.length, 0)

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exitCode = 1
}

main().catch((unexpectedError) => {
  console.error('UNEXPECTED |', unexpectedError && unexpectedError.stack ? unexpectedError.stack : unexpectedError)
  process.exitCode = 1
})
