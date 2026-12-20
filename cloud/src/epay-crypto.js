import { constantTimeEqual } from './crypto-helpers.js'

const addUnsigned32 = (left, right) => (left + right) & 0xffffffff

const rotateLeft32 = (value, shiftBits) => (value << shiftBits) | (value >>> (32 - shiftBits))

const md5Step = (combineResult, target, source, wordValue, shiftBits, sineConstant) =>
  addUnsigned32(rotateLeft32(addUnsigned32(addUnsigned32(target, combineResult), addUnsigned32(wordValue, sineConstant)), shiftBits), source)

const md5RoundF = (a, b, c, d, x, s, t) => md5Step((b & c) | (~b & d), a, b, x, s, t)
const md5RoundG = (a, b, c, d, x, s, t) => md5Step((b & d) | (c & ~d), a, b, x, s, t)
const md5RoundH = (a, b, c, d, x, s, t) => md5Step(b ^ c ^ d, a, b, x, s, t)
const md5RoundI = (a, b, c, d, x, s, t) => md5Step(c ^ (b | ~d), a, b, x, s, t)

const processMd5Block = (state, block) => {
  let a = state[0]
  let b = state[1]
  let c = state[2]
  let d = state[3]

  a = md5RoundF(a, b, c, d, block[0], 7, -680876936)
  d = md5RoundF(d, a, b, c, block[1], 12, -389564586)
  c = md5RoundF(c, d, a, b, block[2], 17, 606105819)
  b = md5RoundF(b, c, d, a, block[3], 22, -1044525330)
  a = md5RoundF(a, b, c, d, block[4], 7, -176418897)
  d = md5RoundF(d, a, b, c, block[5], 12, 1200080426)
  c = md5RoundF(c, d, a, b, block[6], 17, -1473231341)
  b = md5RoundF(b, c, d, a, block[7], 22, -45705983)
  a = md5RoundF(a, b, c, d, block[8], 7, 1770035416)
  d = md5RoundF(d, a, b, c, block[9], 12, -1958414417)
  c = md5RoundF(c, d, a, b, block[10], 17, -42063)
  b = md5RoundF(b, c, d, a, block[11], 22, -1990404162)
  a = md5RoundF(a, b, c, d, block[12], 7, 1804603682)
  d = md5RoundF(d, a, b, c, block[13], 12, -40341101)
  c = md5RoundF(c, d, a, b, block[14], 17, -1502002290)
  b = md5RoundF(b, c, d, a, block[15], 22, 1236535329)

  a = md5RoundG(a, b, c, d, block[1], 5, -165796510)
  d = md5RoundG(d, a, b, c, block[6], 9, -1069501632)
  c = md5RoundG(c, d, a, b, block[11], 14, 643717713)
  b = md5RoundG(b, c, d, a, block[0], 20, -373897302)
  a = md5RoundG(a, b, c, d, block[5], 5, -701558691)
  d = md5RoundG(d, a, b, c, block[10], 9, 38016083)
  c = md5RoundG(c, d, a, b, block[15], 14, -660478335)
  b = md5RoundG(b, c, d, a, block[4], 20, -405537848)
  a = md5RoundG(a, b, c, d, block[9], 5, 568446438)
  d = md5RoundG(d, a, b, c, block[14], 9, -1019803690)
  c = md5RoundG(c, d, a, b, block[3], 14, -187363961)
  b = md5RoundG(b, c, d, a, block[8], 20, 1163531501)
  a = md5RoundG(a, b, c, d, block[13], 5, -1444681467)
  d = md5RoundG(d, a, b, c, block[2], 9, -51403784)
  c = md5RoundG(c, d, a, b, block[7], 14, 1735328473)
  b = md5RoundG(b, c, d, a, block[12], 20, -1926607734)

  a = md5RoundH(a, b, c, d, block[5], 4, -378558)
  d = md5RoundH(d, a, b, c, block[8], 11, -2022574463)
  c = md5RoundH(c, d, a, b, block[11], 16, 1839030562)
  b = md5RoundH(b, c, d, a, block[14], 23, -35309556)
  a = md5RoundH(a, b, c, d, block[1], 4, -1530992060)
  d = md5RoundH(d, a, b, c, block[4], 11, 1272893353)
  c = md5RoundH(c, d, a, b, block[7], 16, -155497632)
  b = md5RoundH(b, c, d, a, block[10], 23, -1094730640)
  a = md5RoundH(a, b, c, d, block[13], 4, 681279174)
  d = md5RoundH(d, a, b, c, block[0], 11, -358537222)
  c = md5RoundH(c, d, a, b, block[3], 16, -722521979)
  b = md5RoundH(b, c, d, a, block[6], 23, 76029189)
  a = md5RoundH(a, b, c, d, block[9], 4, -640364487)
  d = md5RoundH(d, a, b, c, block[12], 11, -421815835)
  c = md5RoundH(c, d, a, b, block[15], 16, 530742520)
  b = md5RoundH(b, c, d, a, block[2], 23, -995338651)

  a = md5RoundI(a, b, c, d, block[0], 6, -198630844)
  d = md5RoundI(d, a, b, c, block[7], 10, 1126891415)
  c = md5RoundI(c, d, a, b, block[14], 15, -1416354905)
  b = md5RoundI(b, c, d, a, block[5], 21, -57434055)
  a = md5RoundI(a, b, c, d, block[12], 6, 1700485571)
  d = md5RoundI(d, a, b, c, block[3], 10, -1894986606)
  c = md5RoundI(c, d, a, b, block[10], 15, -1051523)
  b = md5RoundI(b, c, d, a, block[1], 21, -2054922799)
  a = md5RoundI(a, b, c, d, block[8], 6, 1873313359)
  d = md5RoundI(d, a, b, c, block[15], 10, -30611744)
  c = md5RoundI(c, d, a, b, block[6], 15, -1560198380)
  b = md5RoundI(b, c, d, a, block[13], 21, 1309151649)
  a = md5RoundI(a, b, c, d, block[4], 6, -145523070)
  d = md5RoundI(d, a, b, c, block[11], 10, -1120210379)
  c = md5RoundI(c, d, a, b, block[2], 15, 718787259)
  b = md5RoundI(b, c, d, a, block[9], 21, -343485551)

  state[0] = addUnsigned32(state[0], a)
  state[1] = addUnsigned32(state[1], b)
  state[2] = addUnsigned32(state[2], c)
  state[3] = addUnsigned32(state[3], d)
}

export const md5Hex = (textValue) => {
  const bytes = Array.from(new TextEncoder().encode(String(textValue ?? '')))
  const bitLength = bytes.length * 8
  bytes.push(0x80)
  while (bytes.length % 64 !== 56) bytes.push(0)
  for (let index = 0; index < 8; index += 1) {
    bytes.push(Math.floor(bitLength / 2 ** (8 * index)) & 0xff)
  }
  const state = [1732584193, -271733879, -1732584194, 271733878]
  for (let offset = 0; offset < bytes.length; offset += 64) {
    const block = new Array(16)
    for (let wordIndex = 0; wordIndex < 16; wordIndex += 1) {
      const baseIndex = offset + wordIndex * 4
      block[wordIndex] =
        bytes[baseIndex] |
        (bytes[baseIndex + 1] << 8) |
        (bytes[baseIndex + 2] << 16) |
        (bytes[baseIndex + 3] << 24)
    }
    processMd5Block(state, block)
  }
  return state
    .flatMap((word) => [word & 0xff, (word >>> 8) & 0xff, (word >>> 16) & 0xff, (word >>> 24) & 0xff])
    .map((byteValue) => byteValue.toString(16).padStart(2, '0'))
    .join('')
}

export const buildEpaySignature = (parameters, paymentKey) => {
  const canonicalQuery = Object.entries(parameters || {})
    .filter(([key, value]) => key !== 'sign' && key !== 'sign_type' && value !== null && value !== undefined && String(value) !== '')
    .sort(([leftKey], [rightKey]) => (leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('&')
  return md5Hex(`${canonicalQuery}${String(paymentKey ?? '')}`)
}

export const verifyEpaySignature = (parameters, paymentKey) => {
  const providedSign = String(parameters?.sign ?? '').trim().toLowerCase()
  if (!providedSign) return false
  const expectedSign = buildEpaySignature(parameters, paymentKey)
  return constantTimeEqual(providedSign, expectedSign)
}
