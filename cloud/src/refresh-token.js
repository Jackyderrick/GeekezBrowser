import { randomHex, sha256Hex } from './crypto-helpers.js'

const REFRESH_TOKEN_BYTE_LENGTH = 32

export const createRefreshToken = () => randomHex(REFRESH_TOKEN_BYTE_LENGTH)

export const hashRefreshToken = (refreshToken) => sha256Hex(refreshToken)
