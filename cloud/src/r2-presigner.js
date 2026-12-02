import { AwsClient } from 'aws4fetch'

const PRESIGN_URL_EXPIRES_SECONDS = 300
const R2_SIGNING_SERVICE = 's3'
const R2_SIGNING_REGION = 'auto'
const R2_STORAGE_HOST_SUFFIX = 'r2.cloudflarestorage.com'

export { PRESIGN_URL_EXPIRES_SECONDS }

export const resolveR2Configuration = (environment) => {
  const accountId = String(environment.R2_ACCOUNT_ID ?? '').trim()
  const accessKeyId = String(environment.R2_ACCESS_KEY_ID ?? '').trim()
  const secretAccessKey = String(environment.R2_SECRET_ACCESS_KEY ?? '').trim()
  const bucketName = String(environment.R2_BUCKET_NAME ?? '').trim()
  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) return null
  return { accountId, accessKeyId, secretAccessKey, bucketName }
}

const encodeObjectKeyPath = (fullKey) =>
  fullKey
    .split('/')
    .map((keySegment) => encodeURIComponent(keySegment))
    .join('/')

export const buildR2ObjectUrl = (r2Configuration, fullKey) =>
  new URL(
    `https://${r2Configuration.accountId}.${R2_STORAGE_HOST_SUFFIX}/${r2Configuration.bucketName}/${encodeObjectKeyPath(fullKey)}`
  )

export const createPresignedObjectUrl = async (r2Configuration, httpMethod, fullKey, contentLength) => {
  const signingClient = new AwsClient({
    accessKeyId: r2Configuration.accessKeyId,
    secretAccessKey: r2Configuration.secretAccessKey,
    service: R2_SIGNING_SERVICE,
    region: R2_SIGNING_REGION
  })
  const objectUrl = buildR2ObjectUrl(r2Configuration, fullKey)
  objectUrl.searchParams.set('X-Amz-Expires', String(PRESIGN_URL_EXPIRES_SECONDS))
  const lockedContentLength =
    httpMethod === 'PUT' && Number.isInteger(contentLength) && contentLength > 0 ? String(contentLength) : null
  const signedRequest = await signingClient.sign(objectUrl.toString(), {
    method: httpMethod,
    headers: lockedContentLength ? { 'Content-Length': lockedContentLength } : undefined,
    aws: { signQuery: true, allHeaders: lockedContentLength !== null }
  })
  return signedRequest.url
}
