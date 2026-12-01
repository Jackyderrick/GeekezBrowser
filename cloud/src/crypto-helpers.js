export const bytesToBase64 = (bytes) => {
  const byteArray = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binaryString = ''
  for (let index = 0; index < byteArray.length; index += 1) {
    binaryString += String.fromCharCode(byteArray[index])
  }
  return btoa(binaryString)
}

export const base64ToBytes = (base64Value) => {
  const binaryString = atob(String(base64Value || ''))
  const bytes = new Uint8Array(binaryString.length)
  for (let index = 0; index < binaryString.length; index += 1) {
    bytes[index] = binaryString.charCodeAt(index)
  }
  return bytes
}

export const bytesToBase64Url = (bytes) =>
  bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')

export const base64UrlToBytes = (base64UrlValue) => {
  const normalized = String(base64UrlValue || '').replace(/-/g, '+').replace(/_/g, '/')
  const paddingLength = (4 - (normalized.length % 4)) % 4
  return base64ToBytes(normalized + '='.repeat(paddingLength))
}

export const randomBytes = (byteLength) => crypto.getRandomValues(new Uint8Array(byteLength))

export const randomHex = (byteLength) =>
  Array.from(randomBytes(byteLength))
    .map((byteValue) => byteValue.toString(16).padStart(2, '0'))
    .join('')

export const sha256Hex = async (textValue) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(textValue)))
  return Array.from(new Uint8Array(digest))
    .map((byteValue) => byteValue.toString(16).padStart(2, '0'))
    .join('')
}

export const constantTimeEqual = (leftValue, rightValue) => {
  const left = String(leftValue)
  const right = String(rightValue)
  let difference = left.length === right.length ? 0 : 1
  const comparisonLength = Math.max(left.length, right.length)
  for (let index = 0; index < comparisonLength; index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0)
  }
  return difference === 0
}
