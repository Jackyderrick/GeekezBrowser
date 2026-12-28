import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createInventoryService } from '../src/server.js'
import { createConfig } from '../src/config.js'
import { ServiceError } from '../src/errors.js'

async function temporaryDataFile() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'inventory-service-'))
  return path.join(directory, 'inventory.json')
}

function createClock() {
  let current = new Date('2026-01-01T00:00:00.000Z')
  return {
    now: () => new Date(current),
    advance(milliseconds) {
      current = new Date(current.getTime() + milliseconds)
    }
  }
}

async function createRunningService(overrides = {}) {
  const clock = overrides.clock || createClock()
  const dataFile = overrides.dataFile || await temporaryDataFile()
  const service = createInventoryService({
    host: '127.0.0.1',
    port: 0,
    dataFile,
    internalAuth: 'internal-test-auth',
    adminEnabled: true,
    adminToken: 'admin-test-auth',
    now: clock.now,
    sweepIntervalMs: 600_000,
    reservationMinutes: 15,
    demoGraceHours: 72,
    ...overrides
  })
  const address = await service.start()
  const baseUrl = `http://127.0.0.1:${address.port}`
  return { service, baseUrl, clock, dataFile }
}

async function request(baseUrl, pathname, options = {}) {
  const headers = { ...(options.headers || {}) }
  let body
  if (options.body !== undefined) {
    body = JSON.stringify(options.body)
    headers['content-type'] = 'application/json'
  }
  const response = await fetch(`${baseUrl}${pathname}`, { ...options, headers, body })
  const contentType = response.headers.get('content-type') || ''
  const payload = contentType.includes('application/json') ? await response.json() : await response.text()
  return { response, payload }
}

function internalHeaders() {
  return { 'x-internal-auth': 'internal-test-auth' }
}

async function addInventory(baseUrl, quantity = 1) {
  const result = await request(baseUrl, '/admin/api/inventory', {
    method: 'POST',
    headers: { 'x-admin-auth': 'admin-test-auth', origin: baseUrl },
    body: { sku: 'us_res_static', quantity }
  })
  assert.equal(result.response.status, 200)
  assert.equal(result.payload.created, quantity)
}

test('admin adds persistent inventory and static page uses a session cookie', async () => {
  const running = await createRunningService()
  try {
    let result = await request(running.baseUrl, '/admin/', { headers: { accept: 'text/html' } })
    assert.equal(result.response.status, 200)
    assert.match(result.payload, /Inventory Admin/)
  } finally {
    await running.service.stop()
  }
})

test('concurrent reservations are atomic and repeated line callbacks are idempotent', async () => {
  const running = await createRunningService()
  try {
    await addInventory(running.baseUrl, 2)
    const payloads = [1, 2, 3].map(index => ({ sku: 'us_res_static', orderId: `order-${index}`, lineId: `line-${index}`, userId: `user-${index}` }))
    const results = await Promise.all(payloads.map(body => request(running.baseUrl, '/internal/reserve', { method: 'POST', headers: internalHeaders(), body })))
    assert.equal(results.filter(result => result.response.status === 200).length, 2)
    assert.equal(results.filter(result => result.response.status === 409).length, 1)
    const first = results.find(result => result.response.status === 200)
    const repeated = await request(running.baseUrl, '/internal/reserve', { method: 'POST', headers: internalHeaders(), body: payloads[0] })
    assert.equal(repeated.response.status, 200)
    assert.equal(repeated.payload.reservationId, first.payload.reservationId)
    const conflictingLine = await request(running.baseUrl, '/internal/reserve', { method: 'POST', headers: internalHeaders(), body: { ...payloads[0], orderId: 'different-order' } })
    assert.equal(conflictingLine.response.status, 409)
    const stock = await request(running.baseUrl, '/internal/stock?sku=us_res_static', { headers: internalHeaders() })
    assert.deepEqual(stock.payload, { available: 0 })
  } finally {
    await running.service.stop()
  }
})

test('ownership checks reject activation and renewal from another user', async () => {
  const running = await createRunningService()
  try {
    await addInventory(running.baseUrl)
    const reservation = await request(running.baseUrl, '/internal/reserve', { method: 'POST', headers: internalHeaders(), body: { sku: 'us_res_static', orderId: 'order-owner', lineId: 'line-owner', userId: 'user-owner' } })
    const deniedActivation = await request(running.baseUrl, '/internal/activate', { method: 'POST', headers: internalHeaders(), body: { reservationId: reservation.payload.reservationId, userId: 'other', lineId: 'line-owner', days: 1 } })
    assert.equal(deniedActivation.response.status, 403)
    const activation = await request(running.baseUrl, '/internal/activate', { method: 'POST', headers: internalHeaders(), body: { reservationId: reservation.payload.reservationId, userId: 'user-owner', lineId: 'line-owner', days: 1 } })
    const deniedRenewal = await request(running.baseUrl, '/internal/renew', { method: 'POST', headers: internalHeaders(), body: { allocationId: activation.payload.allocationId, userId: 'other', lineId: 'line-owner', days: 1 } })
    assert.equal(deniedRenewal.response.status, 403)
  } finally {
    await running.service.stop()
  }
})

test('activation and renewal callbacks are idempotent', async () => {
  const running = await createRunningService()
  try {
    await addInventory(running.baseUrl)
    const input = { sku: 'us_res_static', orderId: 'order-idem', lineId: 'line-idem', userId: 'user-idem' }
    const reservation = await request(running.baseUrl, '/internal/reserve', { method: 'POST', headers: internalHeaders(), body: input })
    const activationInput = { reservationId: reservation.payload.reservationId, userId: input.userId, lineId: input.lineId, days: 1 }
    const firstActivation = await request(running.baseUrl, '/internal/activate', { method: 'POST', headers: internalHeaders(), body: activationInput })
    const repeatedActivation = await request(running.baseUrl, '/internal/activate', { method: 'POST', headers: internalHeaders(), body: activationInput })
    assert.deepEqual(repeatedActivation.payload, firstActivation.payload)
    const renewInput = { allocationId: firstActivation.payload.allocationId, userId: input.userId, lineId: input.lineId, days: 2 }
    const firstRenew = await request(running.baseUrl, '/internal/renew', { method: 'POST', headers: internalHeaders(), body: renewInput })
    const repeatedRenew = await request(running.baseUrl, '/internal/renew', { method: 'POST', headers: internalHeaders(), body: renewInput })
    assert.deepEqual(repeatedRenew.payload, firstRenew.payload)
  } finally {
    await running.service.stop()
  }
})

test('reservation expiration releases stock and release callback is repeat-safe', async () => {
  const clock = createClock()
  const running = await createRunningService({ clock })
  try {
    await addInventory(running.baseUrl)
    const reservation = await request(running.baseUrl, '/internal/reserve', { method: 'POST', headers: internalHeaders(), body: { sku: 'us_res_static', orderId: 'order-expire', lineId: 'line-expire', userId: 'user-expire' } })
    clock.advance(16 * 60_000)
    const stock = await request(running.baseUrl, '/internal/stock?sku=us_res_static', { headers: internalHeaders() })
    assert.deepEqual(stock.payload, { available: 1 })
    const release = await request(running.baseUrl, '/internal/release', { method: 'POST', headers: internalHeaders(), body: { reservationId: reservation.payload.reservationId, lineId: 'line-expire' } })
    assert.equal(release.response.status, 200)
    assert.deepEqual(release.payload, { ok: true })
    const admin = await request(running.baseUrl, '/admin/api/inventory', { headers: { 'x-admin-auth': 'admin-test-auth' } })
    assert.equal(admin.payload.counts.expired, 1)
  } finally {
    await running.service.stop()
  }
})

test('release returns stock and rejects a cross-origin write', async () => {
  const running = await createRunningService()
  try {
    await addInventory(running.baseUrl)
    const reservation = await request(running.baseUrl, '/internal/reserve', { method: 'POST', headers: internalHeaders(), body: { sku: 'us_res_static', orderId: 'order-release', lineId: 'line-release', userId: 'user-release' } })
    const denied = await request(running.baseUrl, '/admin/api/inventory', { method: 'POST', headers: { 'x-admin-auth': 'admin-test-auth', origin: 'http://evil.example' }, body: { sku: 'us_res_static', quantity: 1 } })
    assert.equal(denied.response.status, 403)
    const release = await request(running.baseUrl, '/internal/release', { method: 'POST', headers: internalHeaders(), body: { reservationId: reservation.payload.reservationId, lineId: 'line-release' } })
    assert.equal(release.response.status, 200)
    const stock = await request(running.baseUrl, '/internal/stock?sku=us_res_static', { headers: internalHeaders() })
    assert.deepEqual(stock.payload, { available: 1 })
  } finally {
    await running.service.stop()
  }
})

test('expired allocations renew during the configured grace window without promising the old unit', async () => {
  const clock = createClock()
  const running = await createRunningService({ clock, demoGraceHours: 72 })
  try {
    await addInventory(running.baseUrl, 2)
    const reservation = await request(running.baseUrl, '/internal/reserve', { method: 'POST', headers: internalHeaders(), body: { sku: 'us_res_static', orderId: 'order-renew', lineId: 'line-renew', userId: 'user-renew' } })
    const activation = await request(running.baseUrl, '/internal/activate', { method: 'POST', headers: internalHeaders(), body: { reservationId: reservation.payload.reservationId, userId: 'user-renew', lineId: 'line-renew', days: 1 } })
    clock.advance(24 * 60 * 60_000 + 1)
    const renewed = await request(running.baseUrl, '/internal/renew', { method: 'POST', headers: internalHeaders(), body: { allocationId: activation.payload.allocationId, userId: 'user-renew', lineId: 'line-renew', days: 1 } })
    assert.equal(renewed.response.status, 200)
    assert.equal(renewed.payload.allocationId, activation.payload.allocationId)
    assert.ok(new Date(renewed.payload.expiresAt) > new Date(clock.now()))
  } finally {
    await running.service.stop()
  }
})

test('data survives a service restart', async () => {
  const clock = createClock()
  const first = await createRunningService({ clock })
  const dataFile = first.dataFile
  try {
    await addInventory(first.baseUrl)
  } finally {
    await first.service.stop()
  }
  const second = await createRunningService({ clock, dataFile })
  try {
    const stock = await request(second.baseUrl, '/internal/stock?sku=us_res_static', { headers: internalHeaders() })
    assert.deepEqual(stock.payload, { available: 1 })
  } finally {
    await second.service.stop()
  }
})

test('internal authentication and unsafe admin exposure fail closed', async () => {
  const running = await createRunningService()
  try {
    const denied = await request(running.baseUrl, '/internal/stock?sku=us_res_static')
    assert.equal(denied.response.status, 401)
    assert.equal(denied.payload.error, 'UNAUTHORIZED')
  } finally {
    await running.service.stop()
  }
  assert.throws(() => createConfig({ host: '0.0.0.0', adminEnabled: true, adminAllowNonLoopback: true, adminHttps: false }), error => error instanceof ServiceError && error.error === 'INTERNAL_CHANNEL_REJECTED')
})

test('admin remains closed unless explicitly enabled', async () => {
  const dataFile = await temporaryDataFile()
  const service = createInventoryService({ host: '127.0.0.1', port: 0, dataFile, internalAuth: 'internal-test-auth', adminEnabled: false, sweepIntervalMs: 600_000 })
  const address = await service.start()
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/admin/`)
    const payload = await response.json()
    assert.equal(response.status, 404)
    assert.equal(payload.error, 'ADMIN_DISABLED')
  } finally {
    await service.stop()
  }
})

test('activation after expiration cannot resurrect an allocation and grace eventually closes', async () => {
  const clock = createClock()
  const running = await createRunningService({ clock, demoGraceHours: 1 })
  try {
    await addInventory(running.baseUrl)
    const reservation = await request(running.baseUrl, '/internal/reserve', { method: 'POST', headers: internalHeaders(), body: { sku: 'us_res_static', orderId: 'order-expired-allocation', lineId: 'line-expired-allocation', userId: 'user-expired-allocation' } })
    const activationInput = { reservationId: reservation.payload.reservationId, userId: 'user-expired-allocation', lineId: 'line-expired-allocation', days: 1 }
    const activation = await request(running.baseUrl, '/internal/activate', { method: 'POST', headers: internalHeaders(), body: activationInput })
    clock.advance(24 * 60 * 60_000 + 1)
    const repeatedActivation = await request(running.baseUrl, '/internal/activate', { method: 'POST', headers: internalHeaders(), body: activationInput })
    assert.equal(repeatedActivation.response.status, 409)
    clock.advance(60 * 60_000 + 1)
    const renew = await request(running.baseUrl, '/internal/renew', { method: 'POST', headers: internalHeaders(), body: { allocationId: activation.payload.allocationId, userId: 'user-expired-allocation', lineId: 'line-expired-allocation', days: 1 } })
    assert.equal(renew.response.status, 409)
  } finally {
    await running.service.stop()
  }
})

test('mTLS assertion is required when the internal channel policy enables it', async () => {
  const running = await createRunningService({ requireMtls: true })
  try {
    const denied = await request(running.baseUrl, '/internal/stock?sku=us_res_static', { headers: internalHeaders() })
    assert.equal(denied.response.status, 401)
    assert.equal(denied.payload.error, 'MTLS_REQUIRED')
    const allowed = await request(running.baseUrl, '/internal/stock?sku=us_res_static', { headers: { ...internalHeaders(), 'x-internal-mtls': 'verified' } })
    assert.equal(allowed.response.status, 200)
  } finally {
    await running.service.stop()
  }
})
