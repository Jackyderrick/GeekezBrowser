import workerApp from '../src/index.js'

const BASE_URL = 'https://geekez-cloud-api.example'
const KERNEL_ID = 'fingerprint-chromium-148.0.7778.215-win32-x64'
const KERNEL_R2_KEY = 'releases/kernels/fingerprint-chromium-148.0.7778.215-win32-x64.zip'
const KERNEL_SHA256 = '9ef3f471b7a6641b4224532522b29141ce3746e27d55788d88e2fd951f362579'
const KERNEL_SIZE_BYTES = 189767686

let checkCount = 0
let failureCount = 0

const reportCheck = (passed, label, detail) => {
  checkCount += 1
  if (!passed) failureCount += 1
  console.log(`${passed ? 'PASS' : 'FAIL'} | ${label}${detail ? ` | ${detail}` : ''}`)
}

const expectValue = (label, actualValue, expectedValue) => {
  reportCheck(
    actualValue === expectedValue,
    label,
    `expected=${JSON.stringify(expectedValue)} actual=${JSON.stringify(actualValue)}`
  )
}

const buildObjectBody = (buffer) => new ReadableStream({
  start(controller) {
    controller.enqueue(new Uint8Array(buffer))
    controller.close()
  }
})

const createBucketStub = (objects) => ({
  async head(key) {
    const stored = objects.get(key)
    if (!stored) return null
    return { key, size: stored.length, etag: 'stub-etag', httpEtag: '"stub-etag"' }
  },
  async get(key, options) {
    const stored = objects.get(key)
    if (!stored) return null
    const range = options ? options.range : null
    if (range && Number.isInteger(range.offset)) {
      const length = Number.isInteger(range.length) ? range.length : stored.length - range.offset
      const slice = stored.subarray(range.offset, range.offset + length)
      return { key, size: slice.length, body: buildObjectBody(slice), etag: 'stub-etag', httpEtag: '"stub-etag"' }
    }
    return { key, size: stored.length, body: buildObjectBody(stored), etag: 'stub-etag', httpEtag: '"stub-etag"' }
  }
})

const seedBuffer = Buffer.alloc(1024)
for (let index = 0; index < seedBuffer.length; index += 1) seedBuffer[index] = index % 251

const existingBucket = createBucketStub(new Map([[KERNEL_R2_KEY, seedBuffer]]))
const emptyBucket = createBucketStub(new Map())

const fetchRoute = async (pathname, options = {}) => {
  const request = new Request(`${BASE_URL}${pathname}`, {
    method: options.method || 'GET',
    headers: options.headers || {}
  })
  const response = await workerApp.fetch(request, options.env === undefined ? { SYNC_BUCKET: existingBucket } : options.env)
  const contentType = response.headers.get('content-type') || ''
  const body = Buffer.from(await response.arrayBuffer())
  const json = contentType.includes('application/json') && body.length > 0
    ? JSON.parse(body.toString('utf8'))
    : null
  return {
    status: response.status,
    headers: response.headers,
    json,
    body,
    contentType
  }
}

const expectHeader = (label, result, headerName, expectedValue) => {
  const actualValue = result.headers.get(headerName)
  expectValue(label, actualValue, expectedValue)
}

const main = async () => {
  const manifestResult = await fetchRoute('/api/kernels/manifest')
  expectValue('manifest status', manifestResult.status, 200)
  expectValue('manifest ok flag', manifestResult.json?.ok, true)
  expectHeader('manifest disables cache', manifestResult, 'cache-control', 'no-store, no-cache, must-revalidate')
  expectValue('manifest default platform', manifestResult.json?.data?.platform, 'win32')
  expectValue('manifest default arch', manifestResult.json?.data?.arch, 'x64')
  expectValue('manifest default kernel id', manifestResult.json?.data?.defaultKernelId, KERNEL_ID)
  expectValue('manifest kernel count', manifestResult.json?.data?.kernels?.length, 1)
  const manifestKernel = manifestResult.json?.data?.kernels?.[0]
  expectValue('manifest kernel engine', manifestKernel?.engine, 'fingerprint-chromium')
  expectValue('manifest kernel version', manifestKernel?.version, '148.0.7778.215')
  expectValue('manifest kernel major', manifestKernel?.major, 148)
  expectValue('manifest kernel sha256', manifestKernel?.sha256, KERNEL_SHA256)
  expectValue('manifest kernel sizeBytes', manifestKernel?.sizeBytes, KERNEL_SIZE_BYTES)
  expectValue('manifest primary url uses request origin', manifestKernel?.urls?.[0], `${BASE_URL}/api/kernels/download/${KERNEL_ID}`)
  expectValue('manifest fallback url present', manifestKernel?.urls?.[1], 'https://github.com/adryfish/fingerprint-chromium/releases/download/148.0.7778.215/ungoogled-chromium_148.0.7778.215-1.1_windows_x64.zip')
  expectValue('manifest hides r2 key', Object.prototype.hasOwnProperty.call(manifestKernel || {}, 'r2Key'), false)
  expectValue('manifest hides fallback field', Object.prototype.hasOwnProperty.call(manifestKernel || {}, 'fallbackUrls'), false)

  const upperCaseManifest = await fetchRoute('/api/kernels/manifest?platform=WIN32&arch=X64')
  expectValue('manifest lowercases platform token', upperCaseManifest.json?.data?.platform, 'win32')
  expectValue('manifest lowercases arch token', upperCaseManifest.json?.data?.arch, 'x64')
  expectValue('manifest uppercase query still matches', upperCaseManifest.json?.data?.kernels?.length, 1)

  const unsupportedManifest = await fetchRoute('/api/kernels/manifest?platform=darwin&arch=arm64')
  expectValue('unsupported platform status', unsupportedManifest.status, 200)
  expectValue('unsupported platform default kernel id', unsupportedManifest.json?.data?.defaultKernelId, null)
  expectValue('unsupported platform kernel list empty', unsupportedManifest.json?.data?.kernels?.length, 0)

  const sanitizedManifest = await fetchRoute('/api/kernels/manifest?platform=win%2032%2F..')
  expectValue('invalid platform token falls back to default', sanitizedManifest.json?.data?.platform, 'win32')
  expectValue('invalid platform token keeps default kernel', sanitizedManifest.json?.data?.kernels?.length, 1)

  const unknownKernel = await fetchRoute(`/api/kernels/download/${encodeURIComponent('unknown-kernel-id')}`)
  expectValue('unknown kernel status', unknownKernel.status, 404)
  expectValue('unknown kernel error code', unknownKernel.json?.error?.code, 'KERNEL_NOT_FOUND')

  const traversalKernel = await fetchRoute('/api/kernels/download/%2E%2E%2F%2E%2E%2Fsecret.zip')
  expectValue('encoded traversal is rejected', traversalKernel.status, 404)

  const traversalPlain = await fetchRoute('/api/kernels/download/../../secret.zip')
  expectValue('plain traversal is rejected', traversalPlain.status, 404)

  const missingBucket = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { env: {} })
  expectValue('missing bucket status', missingBucket.status, 503)
  expectValue('missing bucket error code', missingBucket.json?.error?.code, 'KERNEL_STORAGE_UNAVAILABLE')

  const missingObjectHead = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { method: 'HEAD', env: { SYNC_BUCKET: emptyBucket } })
  expectValue('missing object head status', missingObjectHead.status, 404)

  const missingObjectGet = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { env: { SYNC_BUCKET: emptyBucket } })
  expectValue('missing object get status', missingObjectGet.status, 404)
  expectValue('missing object get error code', missingObjectGet.json?.error?.code, 'KERNEL_ARCHIVE_NOT_FOUND')

  const headResult = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { method: 'HEAD' })
  expectValue('seed head status', headResult.status, 200)
  expectHeader('seed head content type', headResult, 'content-type', 'application/zip')
  expectHeader('seed head content length', headResult, 'content-length', String(seedBuffer.length))
  expectHeader('seed head accepts ranges', headResult, 'accept-ranges', 'bytes')
  expectHeader('seed head etag', headResult, 'etag', '"stub-etag"')
  expectHeader('seed head kernel sha256', headResult, 'x-kernel-sha256', KERNEL_SHA256)
  expectHeader('seed head cache control', headResult, 'cache-control', 'public, max-age=3600')

  const fullResult = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`)
  expectValue('seed get status', fullResult.status, 200)
  expectHeader('seed get content length', fullResult, 'content-length', String(seedBuffer.length))
  expectHeader('seed get accepts ranges', fullResult, 'accept-ranges', 'bytes')
  expectValue('seed get bytes match archive', fullResult.body.equals(seedBuffer), true)

  const firstRange = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { headers: { Range: 'bytes=0-99' } })
  expectValue('first range status', firstRange.status, 206)
  expectHeader('first range content range', firstRange, 'content-range', `bytes 0-99/${seedBuffer.length}`)
  expectHeader('first range content length', firstRange, 'content-length', '100')
  expectValue('first range bytes match archive', firstRange.body.equals(seedBuffer.subarray(0, 100)), true)

  const openRange = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { headers: { Range: 'bytes=100-' } })
  expectValue('open range status', openRange.status, 206)
  expectHeader('open range content range', openRange, 'content-range', `bytes 100-${seedBuffer.length - 1}/${seedBuffer.length}`)
  expectValue('open range bytes match archive', openRange.body.equals(seedBuffer.subarray(100)), true)

  const suffixRange = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { headers: { Range: 'bytes=-50' } })
  expectValue('suffix range status', suffixRange.status, 206)
  expectHeader('suffix range content range', suffixRange, 'content-range', `bytes ${seedBuffer.length - 50}-${seedBuffer.length - 1}/${seedBuffer.length}`)
  expectValue('suffix range bytes match archive', suffixRange.body.equals(seedBuffer.subarray(seedBuffer.length - 50)), true)

  const oversizedRange = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { headers: { Range: 'bytes=0-999999' } })
  expectValue('oversized range clamps to archive size', oversizedRange.status, 206)
  expectHeader('oversized range content range', oversizedRange, 'content-range', `bytes 0-${seedBuffer.length - 1}/${seedBuffer.length}`)

  const reversedRange = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { headers: { Range: 'bytes=500-400' } })
  expectValue('reversed range status', reversedRange.status, 416)
  expectHeader('reversed range content range', reversedRange, 'content-range', `bytes */${seedBuffer.length}`)

  const beyondRange = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { headers: { Range: 'bytes=4096-' } })
  expectValue('range beyond archive status', beyondRange.status, 416)
  expectHeader('range beyond archive content range', beyondRange, 'content-range', `bytes */${seedBuffer.length}`)

  const malformedRange = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { headers: { Range: 'bytes=abc-def' } })
  expectValue('malformed range status', malformedRange.status, 416)

  const emptySuffixRange = await fetchRoute(`/api/kernels/download/${KERNEL_ID}`, { headers: { Range: 'bytes=-0' } })
  expectValue('zero suffix range status', emptySuffixRange.status, 416)

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error('FAIL | kernel routes test crashed', error)
  process.exitCode = 1
})
