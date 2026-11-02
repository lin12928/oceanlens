const crypto = require('node:crypto')
const { SECRET, TOKEN_TTL } = require('../config')
const { HttpError, CODES } = require('./errors')

/**
 * token 结构：uid.version.expiresAt.signature
 * 签名用 HMAC-SHA256，篡改任意一段都会校验失败。
 */
function signToken(uid, version) {
	const expiresAt = Date.now() + TOKEN_TTL
	const payload = `${uid}.${version}.${expiresAt}`
	const signature = crypto.createHmac('sha256', SECRET).update(payload).digest('hex')
	return { token: `${payload}.${signature}`, expiresAt }
}

function verifyToken(token) {
	const parts = String(token || '').split('.')
	if (parts.length !== 4) {
		throw new HttpError(CODES.UNAUTHORIZED, '登录已过期，请重新登录', 401)
	}

	const [uid, version, expiresAt, signature] = parts
	const exp = Number(expiresAt)
	if (!uid || !Number.isFinite(exp) || exp <= Date.now()) {
		throw new HttpError(CODES.UNAUTHORIZED, '登录已过期，请重新登录', 401)
	}

	const payload = `${uid}.${version}.${expiresAt}`
	const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('hex')
	const expectedBuffer = Buffer.from(expected, 'hex')
	const actualBuffer = Buffer.from(signature, 'hex')
	if (expectedBuffer.length !== actualBuffer.length || !crypto.timingSafeEqual(expectedBuffer, actualBuffer)) {
		throw new HttpError(CODES.UNAUTHORIZED, '登录状态无效，请重新登录', 401)
	}

	return { uid, version: Number(version), expiresAt: exp }
}

module.exports = { signToken, verifyToken }
