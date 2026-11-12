const zlib = require('node:zlib')
const config = require('../config')
const { CODES, HttpError } = require('./errors')

const BODY_LIMIT = 64 * 1024
const GZIP_MIN_BYTES = 1024

function acceptsGzip(res) {
	const req = res.req
	if (!req) return false
	return /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))
}

function appendVary(res, value) {
	const current = String(res.getHeader('Vary') || '')
	const parts = current.split(',').map((item) => item.trim()).filter(Boolean)
	if (!parts.some((item) => item.toLowerCase() === value.toLowerCase())) parts.push(value)
	res.setHeader('Vary', parts.join(', '))
}

function applyCors(req, res) {
	const origin = req.headers.origin
	if (origin && config.CORS_ORIGINS.includes(origin)) {
		res.setHeader('Access-Control-Allow-Origin', origin)
		res.setHeader('Vary', 'Origin')
	}
	res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
	res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS')
	res.setHeader('Access-Control-Max-Age', '86400')
}

function sendJSON(res, status, payload) {
	if (res.writableEnded) return
	const raw = JSON.stringify(payload)
	let body = Buffer.from(raw, 'utf8')
	const headers = {
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-store',
		'X-Content-Type-Options': 'nosniff'
	}

	// JSON 大于 1KB 且客户端支持时启用 gzip，减少移动网络传输体积
	if (body.length > GZIP_MIN_BYTES && acceptsGzip(res)) {
		body = zlib.gzipSync(body)
		headers['Content-Encoding'] = 'gzip'
		appendVary(res, 'Accept-Encoding')
	}
	headers['Content-Length'] = body.length

	res.writeHead(status, headers)
	res.end(body)
}

function sendOk(res, data) {
	sendJSON(res, 200, {
		code: CODES.OK,
		message: 'ok',
		data: data === undefined ? null : data
	})
}

function sendError(res, error) {
	if (res.writableEnded) return
	const known = error instanceof HttpError
	if (!known) console.error('[server]', error)
	const status = known ? error.status : 500
	const code = known ? error.code : CODES.SERVER
	const message = known ? error.message : '服务开小差了，请稍后再试'
	sendJSON(res, status, { code, message, data: null })
}

function sendOptions(req, res) {
	res.writeHead(204)
	res.end()
}

/**
 * 取客户端 IP。
 * TRUST_PROXY=1 时以 X-Forwarded-For 第一段为准（Nginx 反代场景）；
 * 否则只看 socket 地址，避免客户端自己伪造该头绕过登录限流。
 */
function clientIp(req) {
	if (config.TRUST_PROXY) {
		const forwarded = String(req.headers['x-forwarded-for'] || '')
		const first = forwarded.split(',')[0].trim()
		if (first) return first
	}
	const raw = String(req.socket.remoteAddress || '')
	return raw.replace(/^::ffff:/, '')
}

/**
 * 把 Node fetch 的网络错误翻译成好读的原因，供上游 1011 的错误消息使用。
 */
function describeNetworkError(error) {
	const cause = error && error.cause
	const code = String((cause && (cause.code || cause.errno)) || '')
	if (code === 'ECONNREFUSED') return '连接被拒绝'
	if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return '域名解析失败'
	if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return '连接超时'
	if (code === 'ECONNRESET') return '连接被重置'
	if (code) return code
	const causeMessage = String((cause && cause.message) || '')
	if (/bad port/i.test(causeMessage)) return '端口被禁用'
	if (causeMessage) return causeMessage
	return String((error && error.message) || '网络异常')
}

function readBody(req, limit = BODY_LIMIT) {
	return new Promise((resolve, reject) => {
		const declared = Number(req.headers['content-length'] || 0)
		if (declared > limit) {
			reject(new HttpError(CODES.PARAM, '请求体过大', 413))
			return
		}

		let size = 0
		let done = false
		const chunks = []

		req.on('data', (chunk) => {
			if (done) return
			size += chunk.length
			if (size > limit) {
				done = true
				reject(new HttpError(CODES.PARAM, '请求体过大', 413))
				req.destroy()
				return
			}
			chunks.push(chunk)
		})
		req.on('end', () => {
			if (done) return
			const raw = Buffer.concat(chunks).toString('utf8').trim()
			if (!raw) {
				resolve({})
				return
			}
			try {
				const parsed = JSON.parse(raw)
				if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
					reject(new HttpError(CODES.PARAM, '请求体必须是 JSON 对象', 400))
					return
				}
				resolve(parsed)
			} catch (e) {
				reject(new HttpError(CODES.PARAM, '请求体不是合法 JSON', 400))
			}
		})
		req.on('error', (e) => {
			if (!done) reject(e)
		})
	})
}

module.exports = {
	applyCors,
	sendJSON,
	sendOk,
	sendError,
	sendOptions,
	clientIp,
	describeNetworkError,
	readBody,
	acceptsGzip,
	appendVary
}
