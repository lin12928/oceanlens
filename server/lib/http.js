const config = require('../config')
const { CODES, HttpError } = require('./errors')

const BODY_LIMIT = 64 * 1024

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
	const body = JSON.stringify(payload)
	res.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8',
		'Content-Length': Buffer.byteLength(body),
		'Cache-Control': 'no-store',
		'X-Content-Type-Options': 'nosniff'
	})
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
	readBody
}
