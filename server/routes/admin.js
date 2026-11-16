const crypto = require('node:crypto')
const config = require('../config')
const db = require('../lib/db')
const telemetryLib = require('../lib/telemetry')
const rate = require('../lib/rate-limit')
const tokenLib = require('../lib/token')
const { clientIp, readBody, sendOk } = require('../lib/http')
const { CODES, HttpError } = require('../lib/errors')
const { asString } = require('../lib/validate')

const RATE_WINDOW = 60 * 1000

function safeEqual(left, right) {
	const a = Buffer.from(String(left))
	const b = Buffer.from(String(right))
	if (a.length !== b.length) return false
	return crypto.timingSafeEqual(a, b)
}

/**
 * 管理员 Token：当前 token 结构为 uid.version.expiresAt.signature，没有独立 role 字段。
 * 这里用保留 uid 'admin' 表示管理员身份（普通用户 id 均为 u_*，无法伪造碰撞）；
 * requireAdmin 验签后再确认 uid，普通用户 Token 会得到 403。
 */
function requireAdmin(req) {
	const header = String(req.headers.authorization || '')
	const match = header.match(/^Bearer\s+(.+)$/i)
	if (!match) {
		throw new HttpError(CODES.UNAUTHORIZED, '请先登录管理后台', 401)
	}
	let payload
	try {
		payload = tokenLib.verifyToken(match[1].trim())
	} catch (error) {
		throw new HttpError(CODES.UNAUTHORIZED, '管理员登录已过期，请重新登录', 401)
	}
	if (payload.uid !== 'admin') {
		throw new HttpError(CODES.UNAUTHORIZED, '当前账号没有管理后台权限', 403)
	}
	return { uid: 'admin', role: 'admin', version: payload.version }
}

async function login(req, res) {
	const ip = clientIp(req)
	const key = 'admin-login:' + ip
	if (rate.tooMany(key, 5, RATE_WINDOW)) {
		throw new HttpError(CODES.RATE_LIMIT, '登录尝试过多，请 1 分钟后再试', 429)
	}

	const body = await readBody(req)
	const username = asString(body.username).trim()
	const password = asString(body.password)
	const okUser = safeEqual(username, config.ADMIN_USER)
	const okPass = safeEqual(password, config.ADMIN_PASS)
	if (!okUser || !okPass) {
		rate.record(key)
		throw new HttpError(CODES.BAD_CREDENTIALS, '管理员账号或密码错误', 401)
	}

	rate.reset(key)
	const { token, expiresAt } = tokenLib.signToken('admin', 1)
	sendOk(res, {
		token: token,
		expiresAt: expiresAt,
		admin: { username: config.ADMIN_USER, role: 'admin' }
	})
}

async function overview(req, res) {
	requireAdmin(req)
	sendOk(res, db.getAdminOverview())
}

async function feedbacks(req, res, ctx) {
	requireAdmin(req)
	const params = ctx.url.searchParams
	const status = String(params.get('status') || '').trim()
	const page = Math.max(1, Number(params.get('page')) || 1)
	const pageSize = Math.min(100, Math.max(1, Number(params.get('pageSize')) || 20))
	const result = db.listFeedbacksAdmin({
		status: status,
		limit: pageSize,
		offset: (page - 1) * pageSize
	})
	sendOk(res, {
		list: result.list,
		total: result.total,
		page: page,
		pageSize: pageSize,
		hasMore: (page - 1) * pageSize + result.list.length < result.total
	})
}

async function updateFeedback(req, res, ctx) {
	requireAdmin(req)
	const rawId = String(ctx.params.id || '')
	if (!/^\d+$/.test(rawId)) {
		throw new HttpError(CODES.USER_NOT_FOUND, '未找到该反馈', 404)
	}
	const body = await readBody(req)
	const patch = {}
	if (body.status !== undefined) patch.status = asString(body.status).trim()
	if (body.adminReply !== undefined) patch.adminReply = asString(body.adminReply)
	const updated = db.updateFeedbackAdmin(Number(rawId), patch)
	if (!updated) {
		throw new HttpError(CODES.USER_NOT_FOUND, '未找到该反馈', 404)
	}
	sendOk(res, { feedback: updated })
}

async function users(req, res, ctx) {
	requireAdmin(req)
	const limit = Math.min(200, Math.max(1, Number(ctx.url.searchParams.get('limit')) || 50))
	const list = db.listUsersAdmin(limit)
	sendOk(res, { list: list, total: list.length })
}

async function invites(req, res) {
	requireAdmin(req)
	const list = db.listInvitesAdmin()
	sendOk(res, { list: list, total: list.length })
}

async function telemetry(req, res) {
	requireAdmin(req)
	sendOk(res, telemetryLib.getSystemTelemetry())
}

async function aiLogs(req, res, ctx) {
	requireAdmin(req)
	const params = ctx.url.searchParams
	const kind = String(params.get('kind') || '').trim()
	const status = String(params.get('status') || '').trim()
	const model = String(params.get('model') || '').trim()
	const page = Math.max(1, Number(params.get('page')) || 1)
	const pageSize = Math.min(100, Math.max(1, Number(params.get('pageSize')) || 20))
	const result = db.listAiCallLogsAdmin({
		kind: kind,
		status: status,
		model: model,
		limit: pageSize,
		offset: (page - 1) * pageSize
	})
	sendOk(res, {
		list: result.list,
		total: result.total,
		page: page,
		pageSize: pageSize,
		hasMore: (page - 1) * pageSize + result.list.length < result.total
	})
}

module.exports = {
	login,
	overview,
	feedbacks,
	updateFeedback,
	users,
	invites,
	telemetry,
	aiLogs,
	requireAdmin
}
