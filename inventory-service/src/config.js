import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fail } from './errors.js'

const serviceDirectory = path.dirname(fileURLToPath(import.meta.url))
const defaultDataFile = path.resolve(serviceDirectory, '..', 'data', 'inventory.json')

function parseBoolean(value, fallback) {
  if (value === undefined) return fallback
  return value === '1' || value === 'true' || value === 'yes'
}

function parsePositiveInteger(value, fallback) {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

function isLoopback(host) {
  if (host === 'localhost' || host === '::1' || host === '0:0:0:0:0:0:0:1') return true
  return net.isIP(host) === 4 && host.startsWith('127.')
}

export function createConfig(overrides = {}) {
  const environment = overrides.environment || process.env
  const host = overrides.host || environment.INVENTORY_HOST || '127.0.0.1'
  const demoEnabled = overrides.demoEnabled ?? parseBoolean(environment.INVENTORY_DEMO_ENABLED, false)
  const adminEnabled = overrides.adminEnabled ?? parseBoolean(environment.INVENTORY_ADMIN_ENABLED, false)
  const adminAllowNonLoopback = overrides.adminAllowNonLoopback ?? parseBoolean(environment.INVENTORY_ADMIN_ALLOW_NON_LOOPBACK, false)
  const adminHttps = overrides.adminHttps ?? parseBoolean(environment.INVENTORY_ADMIN_HTTPS, false)
  const requireMtls = overrides.requireMtls ?? parseBoolean(environment.INVENTORY_REQUIRE_MTLS, false)
  const serviceBinding = overrides.serviceBinding ?? parseBoolean(environment.INVENTORY_SERVICE_BINDING, false)
  if (!isLoopback(host) && !requireMtls && !serviceBinding) {
    fail(500, 'INTERNAL_CHANNEL_REJECTED', 'non-loopback service requires mTLS or a trusted service binding')
  }
  if (adminEnabled && !isLoopback(host) && (!adminAllowNonLoopback || !adminHttps)) {
    fail(500, 'ADMIN_EXPOSURE_REJECTED', 'admin requires a loopback host or explicit HTTPS non-loopback settings')
  }
  const allowedSkus = overrides.allowedSkus || String(environment.INVENTORY_ALLOWED_SKUS || 'us_res_static').split(',').map(value => value.trim()).filter(Boolean)
  return {
    host,
    demoEnabled: demoEnabled === true && environment.NODE_ENV !== 'production' && isLoopback(host),
    port: overrides.port ?? parsePositiveInteger(environment.INVENTORY_PORT, 0),
    dataFile: overrides.dataFile || environment.INVENTORY_DATA_FILE || defaultDataFile,
    internalAuth: overrides.internalAuth ?? (environment.INVENTORY_INTERNAL_AUTH || ''),
    requireMtls,
    mtlsHeader: overrides.mtlsHeader || environment.INVENTORY_MTLS_HEADER || 'X-Internal-MTLS',
    mtlsValue: overrides.mtlsValue || environment.INVENTORY_MTLS_VALUE || 'verified',
    reservationMinutes: overrides.reservationMinutes ?? parsePositiveInteger(environment.INVENTORY_RESERVATION_MINUTES, 15),
    demoGraceHours: overrides.demoGraceHours ?? parsePositiveInteger(environment.INVENTORY_DEMO_GRACE_HOURS, 72),
    maxBodyBytes: overrides.maxBodyBytes ?? parsePositiveInteger(environment.INVENTORY_MAX_BODY_BYTES, 64 * 1024),
    adminEnabled,
    adminToken: overrides.adminToken ?? (environment.INVENTORY_ADMIN_TOKEN || ''),
    adminAllowNonLoopback,
    adminHttps,
    serviceBinding,
    allowedSkus,
    sweepIntervalMs: overrides.sweepIntervalMs ?? parsePositiveInteger(environment.INVENTORY_SWEEP_INTERVAL_MS, 30_000),
    now: overrides.now || (() => new Date())
  }
}

export { defaultDataFile, isLoopback }
