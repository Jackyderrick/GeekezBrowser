import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createConfig, isLoopback } from './config.js'
import { ServiceError, fail } from './errors.js'
import { InventoryStore } from './store.js'

const adminDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'inventory-admin')
const staticFiles = new Map([
  ['/admin/', ['index.html', 'text/html; charset=utf-8']],
  ['/admin/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/admin/styles.css', ['styles.css', 'text/css; charset=utf-8']]
])

function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || Buffer.byteLength(left) !== Buffer.byteLength(right)) return false
  return crypto.timingSafeEqual(Buffer.from(left), Buffer.from(right))
}

function headerValue(request, name) {
  const value = request.headers[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}

function parseCookies(request) {
  const header = headerValue(request, 'cookie') || ''
  const cookies = {}
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    cookies[part.slice(0, separator).trim()] = decodeURIComponent(part.slice(separator + 1).trim())
  }
  return cookies
}

function requestRemoteAddress(request) {
  const value = request.socket.remoteAddress || ''
  return value.startsWith('::ffff:') ? value.slice(7) : value
}

function sendJson(response, status, body, headers = {}) {
  const payload = JSON.stringify(body)
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers })
  response.end(payload)
}

function sendError(response, error) {
  const serviceError = error instanceof ServiceError ? error : new ServiceError(500, 'INTERNAL_ERROR', 'internal server error')
  sendJson(response, serviceError.status, { error: serviceError.error, message: serviceError.message })
}

async function readBody(request, maximumBytes) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maximumBytes) fail(413, 'PAYLOAD_TOO_LARGE', 'request body is too large')
    chunks.push(chunk)
  }
  if (size === 0) fail(400, 'INVALID_JSON', 'request body must be a JSON object')
  let value
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    fail(400, 'INVALID_JSON', 'request body must be valid JSON')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'INVALID_JSON', 'request body must be a JSON object')
  return value
}

function validateInternalRequest(request, config) {
  if (!config.internalAuth) fail(503, 'CONFIGURATION_MISSING', 'internal authentication is not configured')
  const provided = headerValue(request, 'x-internal-auth') || ''
  if (!constantTimeEqual(provided, config.internalAuth)) fail(401, 'UNAUTHORIZED', 'internal authentication failed')
  if (config.requireMtls) {
    const mtls = headerValue(request, config.mtlsHeader) || ''
    if (!constantTimeEqual(mtls, config.mtlsValue)) fail(401, 'MTLS_REQUIRED', 'a verified internal mTLS channel is required')
  }
}

function sameOrigin(request) {
  const origin = headerValue(request, 'origin')
  const referer = headerValue(request, 'referer')
  const host = headerValue(request, 'host')
  for (const candidate of [origin, referer]) {
    if (!candidate) continue
    try {
      const url = new URL(candidate)
      if (url.host !== host || !['http:', 'https:'].includes(url.protocol)) return false
    } catch {
      return false
    }
  }
  return true
}

export function createInventoryService(options = {}) {
  const config = createConfig(options)
  if (!config.demoEnabled) fail(503, 'DEMO_DISABLED', 'synthetic inventory requires explicit local demo mode')
  const store = options.store || new InventoryStore(config)
  const adminSessions = new Map()
  let sweepTimer
  let server

  function adminSessionValid(request) {
    const session = parseCookies(request).inventory_admin_session
    if (!session) return false
    const expiry = adminSessions.get(session)
    if (!expiry || expiry <= Date.now()) {
      adminSessions.delete(session)
      return false
    }
    return true
  }

  function adminTokenValid(request) {
    if (!config.adminToken) return false
    return constantTimeEqual(headerValue(request, 'x-admin-auth') || '', config.adminToken)
  }

  function validateAdminRequest(request, write = false) {
    if (!config.adminEnabled) fail(404, 'ADMIN_DISABLED', 'admin is disabled')
    if (!adminTokenValid(request) && !adminSessionValid(request)) fail(401, 'UNAUTHORIZED', 'admin authentication failed')
    const remoteAddress = requestRemoteAddress(request)
    if (!isLoopback(remoteAddress) && !config.adminAllowNonLoopback) fail(403, 'ADMIN_LOCAL_ONLY', 'admin is restricted to loopback clients')
    if (write && !sameOrigin(request)) fail(403, 'INVALID_ADMIN_SOURCE', 'admin write requests must use the same origin')
  }

  async function serveStatic(request, response, pathname) {
    const descriptor = staticFiles.get(pathname)
    if (!descriptor) {
      if (pathname === '/admin') {
        response.writeHead(308, { location: '/admin/' })
        response.end()
        return true
      }
      return false
    }
    if (!config.adminEnabled) {
      sendError(response, new ServiceError(404, 'ADMIN_DISABLED', 'admin is disabled'))
      return true
    }
    if (pathname === '/admin/' || pathname === '/admin/index.html') {
      const remoteAddress = requestRemoteAddress(request)
      if (!isLoopback(remoteAddress) && !adminTokenValid(request)) {
        sendError(response, new ServiceError(403, 'ADMIN_LOCAL_ONLY', 'admin is restricted to loopback clients'))
        return true
      }
      const session = crypto.randomUUID()
      adminSessions.set(session, Date.now() + 30 * 60_000)
      const content = await fs.readFile(path.join(adminDirectory, descriptor[0]))
      response.writeHead(200, {
        'content-type': descriptor[1],
        'cache-control': 'no-store',
        'set-cookie': `inventory_admin_session=${encodeURIComponent(session)}; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=1800`
      })
      response.end(content)
      return true
    }
    const content = await fs.readFile(path.join(adminDirectory, descriptor[0]))
    response.writeHead(200, { 'content-type': descriptor[1], 'cache-control': 'no-store' })
    response.end(content)
    return true
  }

  async function route(request, response) {
    const url = new URL(request.url || '/', `http://${headerValue(request, 'host') || 'localhost'}`)
    const pathname = url.pathname
    if (pathname.startsWith('/admin')) {
      if (pathname === '/admin/api/inventory' && request.method === 'GET') {
        validateAdminRequest(request)
        sendJson(response, 200, await store.adminList())
        return
      }
      if (pathname === '/admin/api/inventory' && request.method === 'POST') {
        validateAdminRequest(request, true)
        const body = await readBody(request, config.maxBodyBytes)
        sendJson(response, 200, await store.adminCreate(body.sku, body.quantity))
        return
      }
      if (request.method === 'GET' && await serveStatic(request, response, pathname)) return
      fail(404, 'NOT_FOUND', 'route was not found')
    }
    if (pathname.startsWith('/internal/')) response.setHeader('X-Inventory-Mode', 'synthetic')
    if (pathname === '/internal/allocations' && request.method === 'POST') {
      validateInternalRequest(request, config)
      sendJson(response, 200, await store.readAllocations(await readBody(request, config.maxBodyBytes)))
      return
    }
    if (pathname === '/internal/stock' && request.method === 'GET') {
      validateInternalRequest(request, config)
      sendJson(response, 200, await store.stock(url.searchParams.get('sku')))
      return
    }
    if (pathname === '/internal/reserve' && request.method === 'POST') {
      validateInternalRequest(request, config)
      sendJson(response, 200, await store.reserve(await readBody(request, config.maxBodyBytes)))
      return
    }
    if (pathname === '/internal/activate' && request.method === 'POST') {
      validateInternalRequest(request, config)
      sendJson(response, 200, await store.activate(await readBody(request, config.maxBodyBytes)))
      return
    }
    if (pathname === '/internal/renew' && request.method === 'POST') {
      validateInternalRequest(request, config)
      sendJson(response, 200, await store.renew(await readBody(request, config.maxBodyBytes)))
      return
    }
    if (pathname === '/internal/release' && request.method === 'POST') {
      validateInternalRequest(request, config)
      sendJson(response, 200, await store.release(await readBody(request, config.maxBodyBytes)))
      return
    }
    fail(404, 'NOT_FOUND', 'route was not found')
  }

  server = http.createServer(async (request, response) => {
    try {
      await route(request, response)
    } catch (error) {
      sendError(response, error)
    }
  })

  async function start() {
    await store.load()
    await new Promise((resolve, reject) => {
      const onError = error => {
        server.off('listening', onListening)
        reject(error)
      }
      const onListening = () => {
        server.off('error', onError)
        resolve()
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(config.port, config.host)
    })
    sweepTimer = setInterval(() => {
      store.sweep().catch(() => undefined)
    }, config.sweepIntervalMs)
    sweepTimer.unref()
    return server.address()
  }

  async function stop() {
    if (sweepTimer) clearInterval(sweepTimer)
    if (!server.listening) return
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }

  return { config, store, server, start, stop }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const service = createInventoryService()
    const address = await service.start()
    process.stdout.write(`inventory-service listening on ${address.address}:${address.port}\n`)
    const shutdown = () => service.stop()
    process.once('SIGINT', shutdown)
    process.once('SIGTERM', shutdown)
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    process.exitCode = 1
  }
}
