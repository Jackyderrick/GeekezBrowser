import { respondError } from './json-responses.js'
import { verifyAccessToken } from './jwt-token.js'

const readBearerToken = (authorizationHeaderValue) => {
  const bearerMatch = String(authorizationHeaderValue || '').match(/^Bearer\s+(.+)$/i)
  return bearerMatch ? bearerMatch[1].trim() : ''
}

export const requireAuthenticatedUser = async (context, next) => {
  const accessToken = readBearerToken(context.req.header('Authorization'))
  if (!accessToken) return respondError(context, 'TOKEN_INVALID', '缺少访问令牌', 401)

  const verificationResult = await verifyAccessToken(context.env.JWT_SECRET, accessToken)
  if (verificationResult.state === 'invalid') {
    return respondError(context, 'TOKEN_INVALID', '访问令牌无效', 401)
  }
  if (verificationResult.state === 'expired') {
    return respondError(context, 'TOKEN_EXPIRED', '访问令牌已过期', 401)
  }

  const tokenClaims = verificationResult.payload
  const deviceRow = await context.env.DB
    .prepare('SELECT id, device_id, revoked FROM devices WHERE user_id = ? AND device_id = ?')
    .bind(tokenClaims.sub, tokenClaims.deviceId)
    .first()
  if (!deviceRow || Number(deviceRow.revoked) === 1) {
    return respondError(context, 'TOKEN_INVALID', '设备已被注销', 401)
  }

  const userRow = await context.env.DB
    .prepare('SELECT id, email, role, status, created_at FROM users WHERE id = ?')
    .bind(tokenClaims.sub)
    .first()
  if (!userRow) return respondError(context, 'TOKEN_INVALID', '用户不存在', 401)
  if (userRow.status === 'banned') return respondError(context, 'USER_BANNED', '账号已被封禁', 403)

  context.set('currentUser', userRow)
  context.set('currentDeviceId', deviceRow.device_id)
  await next()
}

export const requireAdministrator = async (context, next) => {
  const currentUser = context.get('currentUser')
  if (!currentUser || currentUser.role !== 'admin') {
    return respondError(context, 'FORBIDDEN', '需要管理员权限', 403)
  }
  await next()
}
