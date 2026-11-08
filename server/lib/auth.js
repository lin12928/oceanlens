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

/**
 * 游客接口用：没带 token 返回 null；带了 token 就按登录态严格校验。
 * 失效 token 仍然抛 401，前端才能按 N4 清会话并跳登录页。
 */
function optionalUser(req) {
	if (!getBearer(req)) return null
	return requireUser(req)
}

module.exports = { getBearer, requireUser, optionalUser }
