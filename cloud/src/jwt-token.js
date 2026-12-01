import { base64UrlToBytes, bytesToBase64Url, constantTimeEqual } from './crypto-helpers.js'

const JWT_SIGNING_ALGORITHM = 'HS256'
export const ACCESS_TOKEN_TTL_SECONDS = 900

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

const importSigningKey = (secretValue) =>
  crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secretValue),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )

const encodeJsonSegment = (valueObject) =>
  bytesToBase64Url(textEncoder.encode(JSON.stringify(valueObject)))

const createSignature = async (secretValue, signingInput) => {
  const signingKey = await importSigningKey(secretValue)
  const signature = await crypto.subtle.sign('HMAC', signingKey, textEncoder.encode(signingInput))
  return bytesToBase64Url(new Uint8Array(signature))
}

export const signAccessToken = async (secretValue, tokenClaims) => {
  const issuedAtSeconds = Math.floor(Date.now() / 1000)
  const headerSegment = encodeJsonSegment({ alg: JWT_SIGNING_ALGORITHM, typ: 'JWT' })
  const payloadSegment = encodeJsonSegment({
    sub: tokenClaims.userId,
    role: tokenClaims.role,
    deviceId: tokenClaims.deviceId,
    iat: issuedAtSeconds,
    exp: issuedAtSeconds + ACCESS_TOKEN_TTL_SECONDS
  })
  const signingInput = `${headerSegment}.${payloadSegment}`
  const signatureSegment = await createSignature(secretValue, signingInput)
  return `${signingInput}.${signatureSegment}`
}

export const verifyAccessToken = async (secretValue, accessToken) => {
  if (!secretValue) return { state: 'invalid', payload: null }
  const tokenSegments = String(accessToken || '').split('.')
  if (tokenSegments.length !== 3) return { state: 'invalid', payload: null }
  const [headerSegment, payloadSegment, signatureSegment] = tokenSegments
  let header
  try {
    header = JSON.parse(textDecoder.decode(base64UrlToBytes(headerSegment)))
  } catch (headerDecodeError) {
    return { state: 'invalid', payload: null }
  }
  if (!header || header.alg !== JWT_SIGNING_ALGORITHM) return { state: 'invalid', payload: null }
  const expectedSignature = await createSignature(secretValue, `${headerSegment}.${payloadSegment}`)
  if (!constantTimeEqual(expectedSignature, signatureSegment)) {
    return { state: 'invalid', payload: null }
  }
  let payload
  try {
    payload = JSON.parse(textDecoder.decode(base64UrlToBytes(payloadSegment)))
  } catch (decodeError) {
    return { state: 'invalid', payload: null }
  }
  if (!payload || typeof payload.sub !== 'string' || typeof payload.deviceId !== 'string') {
    return { state: 'invalid', payload: null }
  }
  const nowSeconds = Math.floor(Date.now() / 1000)
  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
    return { state: 'expired', payload }
  }
  return { state: 'valid', payload }
}
