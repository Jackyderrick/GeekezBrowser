import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { requireIntegrationEnv } from './real-integration-env.mjs'

const API_BASE_URL = requireIntegrationEnv('API_BASE_URL').trim().replace(/\/+$/, '')
const ADMIN_EMAIL = requireIntegrationEnv('ADMIN_EMAIL')
const ADMIN_PASSWORD = requireIntegrationEnv('ADMIN_PASSWORD')
const ADMIN_DEVICE_ID = requireIntegrationEnv('ADMIN_DEVICE_ID')
const USER_PASSWORD = requireIntegrationEnv('USER_PASSWORD')
const R2_ACCOUNT_ID = requireIntegrationEnv('R2_ACCOUNT_ID')
const R2_BUCKET_NAME = requireIntegrationEnv('R2_BUCKET_NAME')
const R2_ACCESS_KEY_ID = requireIntegrationEnv('R2_ACCESS_KEY_ID')
const R2_SECRET_ACCESS_KEY = requireIntegrationEnv('R2_SECRET_ACCESS_KEY')
const SYNC_PASSPHRASE = requireIntegrationEnv('SYNC_PASSPHRASE')

const requireModule = createRequire(import.meta.url)
const { WebDavSync } = requireModule('../../src/main/webdav-sync.js')
const { ByocR2Store } = requireModule('../../src/main/r2-store.js')

const RUN_SUFFIX = Date.now().toString(36)
const PLATFORM_FOLDER = `Engine-${RUN_SUFFIX}`
const BYOC_FOLDER = `Byoc-Engine-${RUN_SUFFIX}`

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

const buildSettingsRecord = () => ({
  version: 1,
  kind: 'settings',
  settings: {
    defaultPasswords: [],
    defaultBookmarks: [],
    preProxies: [],
    subscriptions: [],
    defaultBookmarkScope: { mode: 'all', tags: [] },
    defaultPasswordScope: { mode: 'all', tags: [] }
  }
})

const buildProfileRecord = (profileId, profileName) => ({
  version: 1,
  kind: 'profile',
  profile: { id: profileId, name: profileName, proxyStr: '', tags: [] },
  passwords: [],
  bookmarks: {}
})

const safeStorageStub = {
  isAsyncEncryptionAvailable: async () => true,
  getSelectedStorageBackend: () => 'dpapi',
  encryptStringAsync: async (value) => Buffer.from(value)
}

const createEngine = async (directory, cloudAuth, initialRecords) => {
  const localState = { records: initialRecords, busy: [], appliedKeys: [] }
  const engine = new WebDavSync({
    directory,
    safeStorage: safeStorageStub,
    cloudAuth,
    readSnapshot: async () => ({ records: localState.records, busy: localState.busy }),
    applyRecords: async (downloads) => {
      for (const download of downloads) {
        localState.records[download.key] = download.record
        localState.appliedKeys.push(download.key)
      }
    }
  })
  await engine.init()
  return { engine, localState }
}

const removeFolderObjects = async (store) => {
  const names = await store.list()
  for (const name of names) await store.remove(name)
  return names.size
}

const main = async () => {
  console.log(`platformFolder=${PLATFORM_FOLDER}`)
  console.log(`byocFolder=${BYOC_FOLDER}`)

  const email = `wb-real-engine-${RUN_SUFFIX}@example.com`
  const registerResponse = await callApi('POST', '/api/auth/register', {
    body: { email, password: USER_PASSWORD, deviceId: `device-engine-${RUN_SUFFIX}`, deviceName: 'Engine Device', os: 'Windows 11' }
  })
  reportValue('engine user register returns 200', registerResponse.status, 200)
  const userAccessToken = registerResponse.body?.data?.accessToken

  const administratorLoginResponse = await callApi('POST', '/api/auth/login', {
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, deviceId: ADMIN_DEVICE_ID, deviceName: 'Administrator', os: 'Windows 11' }
  })
  reportValue('administrator login returns 200', administratorLoginResponse.status, 200)
  const administratorToken = administratorLoginResponse.body?.data?.accessToken

  const codeResponse = await callApi('POST', '/api/admin/codes', {
    token: administratorToken,
    body: { planId: 'pro', days: 30, count: 1 }
  })
  const redeemResponse = await callApi('POST', '/api/subscription/redeem', {
    token: userAccessToken,
    body: { code: codeResponse.body?.data?.codes?.[0] }
  })
  reportValue('engine user plan is pro', redeemResponse.body?.data?.entitlement?.planId, 'pro')

  const cloudAuth = {
    getValidAccessToken: async () => userAccessToken,
    getState: () => ({ apiBaseUrl: API_BASE_URL })
  }

  const profileId = crypto.randomUUID()
  const rootDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'geekez-real-engine-'))
  const deviceOneDirectory = path.join(rootDirectory, 'device-one')
  const deviceTwoDirectory = path.join(rootDirectory, 'device-two')
  const byocDirectory = path.join(rootDirectory, 'byoc-device')

  const deviceOne = await createEngine(deviceOneDirectory, cloudAuth, {
    settings: buildSettingsRecord(),
    [`profile:${profileId}`]: buildProfileRecord(profileId, 'Real Profile One')
  })

  await deviceOne.engine.saveConfig({
    provider: 'platform-r2',
    folder: PLATFORM_FOLDER,
    passphrase: SYNC_PASSPHRASE,
    automatic: false,
    remember: false
  })
  reportValue('platform saveConfig reports provider', deviceOne.engine.config.provider, 'platform-r2')

  const testStatus = await deviceOne.engine.test()
  reportValue('platform connection test reaches connected', testStatus.phase, 'connected')

  const firstPreview = await deviceOne.engine.preview()
  reportValue('first preview lists two records', firstPreview.rows.length, 2)
  reportCheck(
    firstPreview.rows.every((row) => row.action === 'upload'),
    'first preview marks all records as upload',
    firstPreview.rows.map((row) => `${row.key}:${row.action}`).join(',')
  )

  const firstSync = await deviceOne.engine.sync(firstPreview.id)
  reportValue('first sync uploads two records', firstSync.uploaded, 2)
  reportValue('first sync leaves no conflicts', firstSync.conflicts, 0)
  reportValue('engine status after first sync', deviceOne.engine.getStatus().phase, 'synced')

  const deviceTwo = await createEngine(deviceTwoDirectory, cloudAuth, {})
  await deviceTwo.engine.saveConfig({
    provider: 'platform-r2',
    folder: PLATFORM_FOLDER,
    passphrase: SYNC_PASSPHRASE,
    automatic: false,
    remember: false
  })
  const secondPreview = await deviceTwo.engine.preview()
  reportCheck(
    secondPreview.rows.every((row) => row.action === 'download'),
    'second device preview marks all records as download',
    secondPreview.rows.map((row) => `${row.key}:${row.action}`).join(',')
  )
  const secondSync = await deviceTwo.engine.sync(secondPreview.id)
  reportValue('second device downloads two records', secondSync.downloaded, 2)
  reportValue('second device applied two records', deviceTwo.localState.appliedKeys.length, 2)
  reportCheck(
    deviceTwo.localState.records[`profile:${profileId}`]?.profile?.name === 'Real Profile One',
    'downloaded profile name matches source'
  )
  reportValue('second device settings applied', Boolean(deviceTwo.localState.records.settings), true)

  const platformStore = deviceOne.engine.store()
  const platformNames = await platformStore.list()
  reportCheck(platformNames.size >= 2, 'platform folder holds snapshot and revision files', `objects=${platformNames.size}`)

  deviceTwo.localState.records[`profile:${profileId}`] = buildProfileRecord(profileId, 'Real Profile Two')
  const thirdPreview = await deviceTwo.engine.preview()
  const thirdSync = await deviceTwo.engine.sync(thirdPreview.id)
  reportValue('third sync uploads changed profile', thirdSync.uploaded, 1)

  const fourthPreview = await deviceOne.engine.preview()
  const fourthSync = await deviceOne.engine.sync(fourthPreview.id)
  reportValue('first device pulls remote change', fourthSync.downloaded, 1)
  reportValue(
    'first device sees updated profile name',
    deviceOne.localState.records[`profile:${profileId}`]?.profile?.name,
    'Real Profile Two'
  )

  const byocDevice = await createEngine(byocDirectory, cloudAuth, {
    settings: buildSettingsRecord(),
    [`profile:${profileId}`]: buildProfileRecord(profileId, 'Byoc Profile')
  })
  await byocDevice.engine.saveConfig({
    provider: 'byoc-r2',
    folder: BYOC_FOLDER,
    passphrase: SYNC_PASSPHRASE,
    r2AccountId: R2_ACCOUNT_ID,
    r2BucketName: R2_BUCKET_NAME,
    r2AccessKeyId: R2_ACCESS_KEY_ID,
    r2SecretAccessKey: R2_SECRET_ACCESS_KEY,
    automatic: false,
    remember: false
  })
  const byocTestStatus = await byocDevice.engine.test()
  reportValue('byoc connection test reaches connected', byocTestStatus.phase, 'connected')
  const byocPreview = await byocDevice.engine.preview()
  const byocSync = await byocDevice.engine.sync(byocPreview.id)
  reportValue('byoc engine uploads two records', byocSync.uploaded, 2)

  const byocStore = new ByocR2Store({
    r2AccountId: R2_ACCOUNT_ID,
    r2BucketName: R2_BUCKET_NAME,
    r2AccessKeyId: R2_ACCESS_KEY_ID,
    r2SecretAccessKey: R2_SECRET_ACCESS_KEY,
    folder: BYOC_FOLDER
  })
  const byocNames = await byocStore.list()
  reportCheck(byocNames.size >= 2, 'byoc folder holds snapshot and revision files', `objects=${byocNames.size}`)

  await deviceOne.engine.disconnect()
  reportValue('disconnect resets provider', deviceOne.engine.config.provider, 'webdav')
  reportValue('disconnect clears credentials', deviceOne.engine.credentials, null)

  const removedPlatformObjects = await removeFolderObjects(platformStore)
  reportCheck(removedPlatformObjects >= 2, 'platform test objects removed', `removed=${removedPlatformObjects}`)
  const removedByocObjects = await removeFolderObjects(byocStore)
  reportCheck(removedByocObjects >= 2, 'byoc test objects removed', `removed=${removedByocObjects}`)

  await fs.rm(rootDirectory, { recursive: true, force: true })

  const remainingResponse = await callApi('GET', '/api/sync/objects', { token: userAccessToken })
  reportValue('tenant listing is empty after cleanup', remainingResponse.body?.data?.objects?.length, 0)

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exitCode = 1
}

main().catch((unexpectedError) => {
  console.error('UNEXPECTED |', unexpectedError && unexpectedError.stack ? unexpectedError.stack : unexpectedError)
  process.exitCode = 1
})
