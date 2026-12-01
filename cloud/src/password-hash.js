import { base64ToBytes, bytesToBase64, constantTimeEqual, randomBytes } from './crypto-helpers.js'

const PBKDF2_ITERATION_COUNT = 100000
const SALT_BYTE_LENGTH = 16
const DERIVED_KEY_BIT_LENGTH = 256

const importPasswordMaterial = (password) =>
  crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])

const derivePasswordBits = async (password, saltBytes, iterationCount) => {
  const keyMaterial = await importPasswordMaterial(password)
  const derivedBits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: iterationCount, hash: 'SHA-256' },
    keyMaterial,
    DERIVED_KEY_BIT_LENGTH
  )
  return new Uint8Array(derivedBits)
}

export const hashPassword = async (password) => {
  const saltBytes = randomBytes(SALT_BYTE_LENGTH)
  const derivedBits = await derivePasswordBits(password, saltBytes, PBKDF2_ITERATION_COUNT)
  return `pbkdf2$${PBKDF2_ITERATION_COUNT}$${bytesToBase64(saltBytes)}$${bytesToBase64(derivedBits)}`
}

export const verifyPassword = async (password, storedPasswordHash) => {
  const hashSegments = String(storedPasswordHash || '').split('$')
  if (hashSegments.length !== 4 || hashSegments[0] !== 'pbkdf2') return false
  const iterationCount = Number(hashSegments[1])
  if (!Number.isInteger(iterationCount) || iterationCount <= 0) return false
  const saltBytes = base64ToBytes(hashSegments[2])
  if (saltBytes.length === 0) return false
  const derivedBits = await derivePasswordBits(password, saltBytes, iterationCount)
  return constantTimeEqual(bytesToBase64(derivedBits), hashSegments[3])
}
