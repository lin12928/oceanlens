const { verifyToken } = require('./token')
const { HttpError, CODES } = require('./errors')
const db = require('./db')

function getBearer(req) {
	const header = String(req.headers.authorization || '')
	const match = header.match(/^Bearer\s+(.+)$/i)
	return match ? match[1].trim() : ''
}

/**
 * 校验 Bearer token + 数据库里的 token_version。
 * 退出登录 / 改密码后 version++，旧 token 立即失效。
 */
function requireUser(req) {
	const token = getBearer(req)
	if (!token) {
		throw new HttpError(CODES.UNAUTHORIZED, '请先登录', 401)
	}

	const payload = verifyToken(token)
	const user = db.findById(payload.uid)
	if (!user || Number(user.token_version) !== payload.version) {
		throw new HttpError(CODES.UNAUTHORIZED, '登录已过期，请重新登录', 401)
	}
	return user
}

module.exports = { getBearer, requireUser }
