import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { fail } from './errors.js'

const freeStatuses = new Set(['available', 'expired', 'released'])
const itemStatuses = new Set(['available', 'reserved', 'active', 'expired', 'released'])
const reservationStatuses = new Set(['reserved', 'activated', 'expired', 'released'])
const allocationStatuses = new Set(['active', 'expired', 'released'])

function identifier(prefix) {
  return `${prefix}_${crypto.randomUUID()}`
}

function asDate(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) fail(500, 'CLOCK_INVALID', 'clock returned an invalid date')
  return date
}

function iso(value) {
  return asDate(value).toISOString()
}

function isExpired(value, now) {
  return new Date(value).getTime() <= now.getTime()
}

function validateText(value, field, maximum = 200) {
  if (typeof value !== 'string' || value.trim() === '' || value.length > maximum) {
    fail(400, 'INVALID_INPUT', `${field} must be a non-empty string`)
  }
  return value.trim()
}

function validateDays(value) {
  if (!Number.isInteger(value) || value < 1 || value > 3650) fail(400, 'INVALID_INPUT', 'days must be an integer from 1 to 3650')
  return value
}

function validateSku(value, allowedSkus) {
  const sku = validateText(value, 'sku', 120)
  if (!allowedSkus.includes(sku)) fail(404, 'SKU_NOT_FOUND', 'sku is not configured')
  return sku
}

export class InventoryStore {
  constructor(config) {
    this.config = config
    this.state = null
    this.queue = Promise.resolve()
  }

  async load() {
    await fs.mkdir(path.dirname(this.config.dataFile), { recursive: true })
    try {
      const content = await fs.readFile(this.config.dataFile, 'utf8')
      this.state = this.normalize(JSON.parse(content))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      this.state = this.createEmptyState()
      await this.persist()
    }
    return this
  }

  createEmptyState() {
    return { version: 1, items: [], reservations: {}, allocations: {}, renewals: {} }
  }

  normalize(input) {
    if (!input || input.version !== 1 || !Array.isArray(input.items) || typeof input.reservations !== 'object' || typeof input.allocations !== 'object') {
      throw new Error('invalid inventory data')
    }
    for (const item of input.items) {
      if (!item.id || !item.sku || !itemStatuses.has(item.status)) throw new Error('invalid inventory item')
    }
    for (const reservation of Object.values(input.reservations)) {
      if (!reservation.id || !reservationStatuses.has(reservation.status)) throw new Error('invalid reservation')
    }
    for (const allocation of Object.values(input.allocations)) {
      if (!allocation.id || !allocationStatuses.has(allocation.status)) throw new Error('invalid allocation')
    }
    input.renewals ??= {}
    return input
  }

  async persist() {
    const directory = path.dirname(this.config.dataFile)
    await fs.mkdir(directory, { recursive: true })
    const temporaryFile = path.join(directory, `.${path.basename(this.config.dataFile)}.${crypto.randomUUID()}.tmp`)
    const content = `${JSON.stringify(this.state, null, 2)}\n`
    await fs.writeFile(temporaryFile, content, { encoding: 'utf8', mode: 0o600 })
    await fs.rename(temporaryFile, this.config.dataFile)
  }

  async transact(operation) {
    const run = this.queue.then(async () => {
      if (!this.state) await this.load()
      const now = asDate(this.config.now())
      this.expireUnsafe(now)
      let result
      let operationError
      try {
        result = await operation(this.state, now)
      } catch (error) {
        operationError = error
      }
      try {
        await this.persist()
      } catch (persistError) {
        if (!operationError) throw persistError
      }
      if (operationError) throw operationError
      return result
    })
    this.queue = run.catch(() => undefined)
    return run
  }

  expireUnsafe(now) {
    for (const reservation of Object.values(this.state.reservations)) {
      if (reservation.status !== 'reserved' || !isExpired(reservation.expiresAt, now)) continue
      reservation.status = 'expired'
      reservation.endedAt = now.toISOString()
      const item = this.state.items.find(candidate => candidate.id === reservation.itemId)
      if (item && item.reservationId === reservation.id) {
        item.status = 'expired'
        item.expiresAt = null
        item.reservationId = null
        item.updatedAt = now.toISOString()
      }
    }
    for (const allocation of Object.values(this.state.allocations)) {
      if (allocation.status !== 'active' || !isExpired(allocation.expiresAt, now)) continue
      allocation.status = 'expired'
      allocation.graceUntil = new Date(new Date(allocation.expiresAt).getTime() + this.config.demoGraceHours * 3600_000).toISOString()
      allocation.endedAt = now.toISOString()
      const item = this.state.items.find(candidate => candidate.id === allocation.itemId)
      if (item && item.allocationId === allocation.id) {
        item.status = 'expired'
        item.expiresAt = null
        item.allocationId = null
        item.updatedAt = now.toISOString()
      }
    }
  }

  findReservation(id) {
    const reservationId = validateText(id, 'reservationId', 180)
    const reservation = this.state.reservations[reservationId]
    if (!reservation) fail(404, 'RESERVATION_NOT_FOUND', 'reservation was not found')
    return reservation
  }

  findAllocation(id) {
    const allocationId = validateText(id, 'allocationId', 180)
    const allocation = this.state.allocations[allocationId]
    if (!allocation) fail(404, 'ALLOCATION_NOT_FOUND', 'allocation was not found')
    return allocation
  }

  findFreeItem(sku) {
    return this.state.items.filter(item => item.sku === sku && freeStatuses.has(item.status)).sort((left, right) => left.id.localeCompare(right.id))[0]
  }

  async stock(skuValue) {
    return this.transact(async state => {
      const sku = validateSku(skuValue, this.config.allowedSkus)
      return { available: state.items.filter(item => item.sku === sku && freeStatuses.has(item.status)).length }
    })
  }

  async readAllocations(input) {
    return this.transact(state => {
      const userId = validateText(input.userId, 'userId')
      if (!Array.isArray(input.allocationIds) || input.allocationIds.length > 100) fail(400, 'INVALID_INPUT', 'invalid allocation list')
      const allocations = []
      for (const id of input.allocationIds) {
        const item = state.allocations[validateText(id, 'allocationId', 128)]
        if (item?.userId !== userId) continue
        allocations.push({ allocationId: item.id, userId, sku: item.sku, status: item.status, expiresAt: item.expiresAt })
      }
      return { allocations }
    })
  }

  async reserve(input) {
    return this.transact(async (state, now) => {
      const sku = validateSku(input?.sku, this.config.allowedSkus)
      const orderId = validateText(input?.orderId, 'orderId')
      const lineId = validateText(input?.lineId, 'lineId')
      const userId = validateText(input?.userId, 'userId')
      if (state.renewals[`renew:${lineId}`]) fail(409, 'IDEMPOTENCY_CONFLICT', 'line was already used for renewal')
      const idempotencyKey = lineId
      const previous = Object.values(state.reservations).find(reservation => reservation.idempotencyKey === idempotencyKey)
      if (previous) {
        if (previous.sku !== sku || previous.orderId !== orderId || previous.userId !== userId) fail(409, 'IDEMPOTENCY_CONFLICT', 'lineId was already used with different reservation data')
        if (previous.status === 'reserved' || previous.status === 'activated') return { reservationId: previous.id, expiresAt: previous.expiresAt }
        if (previous.status !== 'expired') fail(409, 'RESERVATION_NOT_AVAILABLE', 'the previous reservation has already ended')
      }
      const item = this.findFreeItem(sku)
      if (!item) fail(409, 'STOCK_UNAVAILABLE', 'no inventory is available for this sku')
      const reservationId = previous?.id ?? identifier('res')
      const expiresAt = new Date(now.getTime() + this.config.reservationMinutes * 60_000).toISOString()
      item.status = 'reserved'
      item.expiresAt = expiresAt
      item.reservationId = reservationId
      item.allocationId = null
      item.updatedAt = now.toISOString()
      state.reservations[reservationId] = {
        id: reservationId,
        idempotencyKey,
        itemId: item.id,
        sku,
        orderId,
        lineId,
        userId,
        status: 'reserved',
        expiresAt,
        allocationId: null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      }
      return { reservationId, expiresAt }
    })
  }

  async activate(input) {
    return this.transact(async (state, now) => {
      const reservation = this.findReservation(input?.reservationId)
      const userId = validateText(input?.userId, 'userId')
      const lineId = validateText(input?.lineId, 'lineId')
      const days = validateDays(input?.days)
      if (reservation.userId !== userId || reservation.lineId !== lineId) fail(403, 'OWNERSHIP_MISMATCH', 'reservation does not belong to this user or line')
      if (reservation.status === 'activated') {
        const allocation = state.allocations[reservation.allocationId]
        if (!allocation) fail(500, 'STATE_CORRUPT', 'activated reservation has no allocation')
        if (allocation.status !== 'active') fail(409, 'ALLOCATION_NOT_AVAILABLE', 'allocation has expired or was released')
        return { allocationId: allocation.id, expiresAt: allocation.expiresAt }
      }
      if (reservation.status !== 'reserved') fail(409, 'RESERVATION_NOT_AVAILABLE', 'reservation is no longer available')
      const item = state.items.find(candidate => candidate.id === reservation.itemId)
      if (!item || item.status !== 'reserved' || item.reservationId !== reservation.id) fail(409, 'RESERVATION_NOT_AVAILABLE', 'reservation is no longer available')
      const allocationId = identifier('alloc')
      const expiresAt = new Date(now.getTime() + days * 86_400_000).toISOString()
      item.status = 'active'
      item.expiresAt = expiresAt
      item.reservationId = null
      item.allocationId = allocationId
      item.updatedAt = now.toISOString()
      reservation.status = 'activated'
      reservation.allocationId = allocationId
      reservation.updatedAt = now.toISOString()
      state.allocations[allocationId] = {
        id: allocationId,
        itemId: item.id,
        reservationId: reservation.id,
        sku: reservation.sku,
        userId,
        lineId,
        status: 'active',
        expiresAt,
        graceUntil: null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      }
      return { allocationId, expiresAt }
    })
  }

  async renew(input) {
    return this.transact(async (state, now) => {
      const allocation = this.findAllocation(input?.allocationId)
      const userId = validateText(input?.userId, 'userId')
      const lineId = validateText(input?.lineId, 'lineId')
      const days = validateDays(input?.days)
      if (allocation.userId !== userId) fail(403, 'OWNERSHIP_MISMATCH', 'allocation does not belong to this user')
      if (allocation.status === 'released') fail(409, 'ALLOCATION_NOT_AVAILABLE', 'allocation was released')
      const renewKey = `renew:${lineId}`
      const previous = state.renewals[renewKey]
      if (previous) {
        if (previous.allocationId !== allocation.id || previous.days !== days) fail(409, 'IDEMPOTENCY_CONFLICT', 'renewal line data does not match')
        return { allocationId: allocation.id, expiresAt: previous.expiresAt }
      }
      const original = Object.values(state.reservations).find(reservation => reservation.lineId === lineId)
      if (original && original.allocationId !== allocation.id) fail(403, 'OWNERSHIP_MISMATCH', 'line belongs to another reservation')
      let item = state.items.find(candidate => candidate.id === allocation.itemId)
      if (allocation.status === 'expired') {
        if (!allocation.graceUntil || isExpired(allocation.graceUntil, now)) fail(409, 'ALLOCATION_GRACE_EXPIRED', 'allocation renewal grace has expired')
        item = this.findFreeItem(allocation.sku)
        if (!item) fail(409, 'STOCK_UNAVAILABLE', 'no inventory is available for renewal')
        allocation.itemId = item.id
        allocation.status = 'active'
        allocation.graceUntil = null
        item.status = 'active'
        item.reservationId = null
        item.allocationId = allocation.id
      }
      if (!item || item.status !== 'active' || item.allocationId !== allocation.id) fail(409, 'ALLOCATION_NOT_AVAILABLE', 'allocation is no longer available')
      const base = Math.max(now.getTime(), new Date(allocation.expiresAt).getTime())
      const expiresAt = new Date(base + days * 86_400_000).toISOString()
      item.expiresAt = expiresAt
      item.updatedAt = now.toISOString()
      allocation.status = 'active'
      allocation.expiresAt = expiresAt
      allocation.updatedAt = now.toISOString()
      state.renewals[renewKey] = { allocationId: allocation.id, days, expiresAt }
      return { allocationId: allocation.id, expiresAt }
    })
  }

  async release(input) {
    return this.transact(async (state, now) => {
      const reservation = this.findReservation(input?.reservationId)
      const lineId = validateText(input?.lineId, 'lineId')
      if (reservation.lineId !== lineId) fail(403, 'OWNERSHIP_MISMATCH', 'reservation does not belong to this line')
      if (reservation.status === 'released' || reservation.status === 'expired') return { ok: true }
      const item = state.items.find(candidate => candidate.id === reservation.itemId)
      if (reservation.allocationId) {
        const allocation = state.allocations[reservation.allocationId]
        if (allocation && allocation.status !== 'released') {
          allocation.status = 'released'
          allocation.graceUntil = null
          allocation.updatedAt = now.toISOString()
        }
        if (item && item.allocationId === reservation.allocationId) {
          item.status = 'released'
          item.expiresAt = null
          item.allocationId = null
          item.updatedAt = now.toISOString()
        }
      } else if (item && item.reservationId === reservation.id) {
        item.status = 'released'
        item.expiresAt = null
        item.reservationId = null
        item.updatedAt = now.toISOString()
      }
      reservation.status = 'released'
      reservation.expiresAt = null
      reservation.updatedAt = now.toISOString()
      return { ok: true }
    })
  }

  async adminList() {
    return this.transact(async state => {
      const counts = { available: 0, reserved: 0, active: 0, expired: 0, released: 0 }
      const items = state.items.map(item => {
        counts[item.status] += 1
        return { id: item.id, sku: item.sku, status: item.status, expiresAt: item.expiresAt || null }
      })
      return { items, counts }
    })
  }

  async adminCreate(skuValue, quantityValue) {
    return this.transact(async (state, now) => {
      const sku = validateSku(skuValue, this.config.allowedSkus)
      if (!Number.isInteger(quantityValue) || quantityValue < 1 || quantityValue > 100_000) fail(400, 'INVALID_INPUT', 'quantity must be an integer from 1 to 100000')
      for (let index = 0; index < quantityValue; index += 1) {
        state.items.push({
          id: identifier('inv'),
          sku,
          status: 'available',
          expiresAt: null,
          reservationId: null,
          allocationId: null,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString()
        })
      }
      return { created: quantityValue }
    })
  }

  async sweep() {
    return this.transact(async () => ({ ok: true }))
  }
}

export { asDate, freeStatuses, iso, validateDays, validateSku, validateText }
