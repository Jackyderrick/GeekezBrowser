const MAXIMUM_OBJECT_KEY_LENGTH = 256
const CONTROL_CODE_POINT_LIMIT = 32
const DELETE_CODE_POINT = 127

export { MAXIMUM_OBJECT_KEY_LENGTH }

const containsControlCharacter = (keyText) => {
  for (let index = 0; index < keyText.length; index += 1) {
    const codePoint = keyText.charCodeAt(index)
    if (codePoint < CONTROL_CODE_POINT_LIMIT || codePoint === DELETE_CODE_POINT) return true
  }
  return false
}

export const isValidObjectKey = (keyValue) => {
  if (typeof keyValue !== 'string') return false
  if (keyValue.length === 0) return false
  if (keyValue.length > MAXIMUM_OBJECT_KEY_LENGTH) return false
  if (keyValue.includes('..')) return false
  if (keyValue.includes('\\')) return false
  if (keyValue.startsWith('/')) return false
  if (containsControlCharacter(keyValue)) return false
  return true
}

export const buildTenantKeyPrefix = (userId) => `users/${userId}/`

export const buildTenantObjectKey = (userId, objectKey) => `${buildTenantKeyPrefix(userId)}${objectKey}`

export const stripTenantKeyPrefix = (userId, fullKey) => fullKey.slice(buildTenantKeyPrefix(userId).length)
