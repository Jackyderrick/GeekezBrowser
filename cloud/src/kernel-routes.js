import { Hono } from 'hono'
import { respondError, respondSuccess } from './json-responses.js'

const MANIFEST_CACHE_CONTROL = 'no-store, no-cache, must-revalidate'
const ARCHIVE_CACHE_CONTROL = 'public, max-age=3600'
const PLATFORM_TOKEN_PATTERN = /^[a-z0-9_-]{1,16}$/
const DEFAULT_PLATFORM = 'win32'
const DEFAULT_ARCH = 'x64'
const ARCHIVE_CONTENT_TYPE = 'application/zip'
const DOWNLOAD_PATH_PREFIX = '/api/kernels/download/'

const KERNEL_CATALOG = [
  {
    id: 'fingerprint-chromium-148.0.7778.215-win32-x64',
    engine: 'fingerprint-chromium',
    version: '148.0.7778.215',
    major: 148,
    platform: 'win32',
    arch: 'x64',
    sha256: '9ef3f471b7a6641b4224532522b29141ce3746e27d55788d88e2fd951f362579',
    sizeBytes: 189767686,
    r2Key: 'releases/kernels/fingerprint-chromium-148.0.7778.215-win32-x64.zip',
    fallbackUrls: [
      'https://github.com/adryfish/fingerprint-chromium/releases/download/148.0.7778.215/ungoogled-chromium_148.0.7778.215-1.1_windows_x64.zip'
    ]
  }
]

const kernelCatalogById = new Map(KERNEL_CATALOG.map((entry) => [entry.id, entry]))

const normalizeToken = (value, fallback) => {
  const text = value === undefined || value === null ? '' : String(value).trim().toLowerCase()
  if (!text) return fallback
  return PLATFORM_TOKEN_PATTERN.test(text) ? text : fallback
}

const resolveRequestOrigin = (context) => {
  try {
    return new URL(context.req.url).origin
  } catch (error) {
    return ''
  }
}

const buildPublicKernelEntry = (entry, origin) => ({
  id: entry.id,
  engine: entry.engine,
  version: entry.version,
  major: entry.major,
  platform: entry.platform,
  arch: entry.arch,
  sha256: entry.sha256,
  sizeBytes: entry.sizeBytes,
  urls: [`${origin}${DOWNLOAD_PATH_PREFIX}${encodeURIComponent(entry.id)}`, ...entry.fallbackUrls]
})

const applyManifestHeaders = (context) => {
  context.header('Cache-Control', MANIFEST_CACHE_CONTROL)
  context.header('Pragma', 'no-cache')
}

const buildArchiveHeaders = (entry, objectMeta) => ({
  'Content-Type': ARCHIVE_CONTENT_TYPE,
  'Content-Length': String(objectMeta.size),
  'Accept-Ranges': 'bytes',
  ETag: objectMeta.httpEtag || objectMeta.etag || '',
  'X-Kernel-Sha256': entry.sha256,
  'Cache-Control': ARCHIVE_CACHE_CONTROL
})

const parseSingleByteRange = (rangeHeader, objectSize) => {
  const matched = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader || '').trim())
  if (!matched || objectSize <= 0) return null
  const [, startText, endText] = matched
  if (!startText && !endText) return null
  let start
  let end
  if (!startText) {
    const suffixLength = Number(endText)
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return null
    start = Math.max(objectSize - suffixLength, 0)
    end = objectSize - 1
  } else {
    start = Number(startText)
    end = endText ? Number(endText) : objectSize - 1
    if (!Number.isInteger(start) || !Number.isInteger(end)) return null
    if (start > end) return null
  }
  if (start < 0 || start >= objectSize) return null
  if (end > objectSize - 1) end = objectSize - 1
  return { start, end, length: end - start + 1 }
}

const respondArchiveNotFound = (context) => respondError(context, 'KERNEL_ARCHIVE_NOT_FOUND', '内核归档不存在', 404)

const respondRangeNotSatisfiable = (context, objectSize) => {
  context.header('Content-Range', `bytes */${objectSize}`)
  return respondError(context, 'KERNEL_RANGE_NOT_SATISFIABLE', '请求的字节范围无效', 416)
}

export const kernelRoutes = new Hono()

kernelRoutes.get('/api/kernels/manifest', (context) => {
  applyManifestHeaders(context)
  const platform = normalizeToken(context.req.query('platform'), DEFAULT_PLATFORM)
  const arch = normalizeToken(context.req.query('arch'), DEFAULT_ARCH)
  const origin = resolveRequestOrigin(context)
  const kernels = KERNEL_CATALOG
    .filter((entry) => entry.platform === platform && entry.arch === arch)
    .map((entry) => buildPublicKernelEntry(entry, origin))
  return respondSuccess(context, {
    platform,
    arch,
    defaultKernelId: kernels.length > 0 ? kernels[0].id : null,
    kernels
  })
})

kernelRoutes.on(['HEAD', 'GET'], '/api/kernels/download/:kernelId', async (context) => {
  const requestedKernelId = String(context.req.param('kernelId') || '')
  const entry = kernelCatalogById.get(requestedKernelId)
  if (!entry) return respondError(context, 'KERNEL_NOT_FOUND', '内核不存在', 404)

  const bucket = context.env ? context.env.SYNC_BUCKET : null
  if (!bucket) return respondError(context, 'KERNEL_STORAGE_UNAVAILABLE', '内核存储不可用', 503)

  const rangeHeader = context.req.header('range')
  if (!rangeHeader && context.req.method === 'HEAD') {
    const headMeta = await bucket.head(entry.r2Key)
    if (!headMeta) return respondArchiveNotFound(context)
    return context.body(null, 200, buildArchiveHeaders(entry, headMeta))
  }

  if (!rangeHeader) {
    const objectBody = await bucket.get(entry.r2Key)
    if (!objectBody) return respondArchiveNotFound(context)
    return context.body(objectBody.body, 200, buildArchiveHeaders(entry, objectBody))
  }

  const headMeta = await bucket.head(entry.r2Key)
  if (!headMeta) return respondArchiveNotFound(context)
  const byteRange = parseSingleByteRange(rangeHeader, headMeta.size)
  if (!byteRange) return respondRangeNotSatisfiable(context, headMeta.size)

  if (context.req.method === 'HEAD') {
    return context.body(null, 206, {
      'Content-Type': ARCHIVE_CONTENT_TYPE,
      'Content-Length': String(byteRange.length),
      'Content-Range': `bytes ${byteRange.start}-${byteRange.end}/${headMeta.size}`,
      'Accept-Ranges': 'bytes',
      ETag: headMeta.httpEtag || headMeta.etag || '',
      'X-Kernel-Sha256': entry.sha256,
      'Cache-Control': ARCHIVE_CACHE_CONTROL
    })
  }

  const rangedObject = await bucket.get(entry.r2Key, {
    range: { offset: byteRange.start, length: byteRange.length }
  })
  if (!rangedObject) return respondArchiveNotFound(context)
  return context.body(rangedObject.body, 206, {
    'Content-Type': ARCHIVE_CONTENT_TYPE,
    'Content-Length': String(byteRange.length),
    'Content-Range': `bytes ${byteRange.start}-${byteRange.end}/${headMeta.size}`,
    'Accept-Ranges': 'bytes',
    ETag: headMeta.httpEtag || headMeta.etag || '',
    'X-Kernel-Sha256': entry.sha256,
    'Cache-Control': ARCHIVE_CACHE_CONTROL
  })
})
