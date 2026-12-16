const CODES = Object.freeze({
	OK: 0,
	PARAM: 1001,
	EXISTS: 1002,
	BAD_CREDENTIALS: 1003,
	UNAUTHORIZED: 1004,
	USER_NOT_FOUND: 1005,
	SERVER: 1006,
	ROUTE_NOT_FOUND: 1008,
	RATE_LIMIT: 1009,
	AI_NOT_CONFIGURED: 1010,
	UPSTREAM: 1011,
	UPSTREAM_TIMEOUT: 1012
})

class HttpError extends Error {
	constructor(code, message, status = 400, extra = {}) {
		super(message || '请求失败')
		this.name = 'HttpError'
		this.code = Number(code) || CODES.SERVER
		this.status = Number(status) || 400
		const opts = extra && typeof extra === 'object' ? extra : {}
		this.data = opts.data !== undefined ? opts.data : null
		this.errors = Array.isArray(opts.errors) && opts.errors.length ? opts.errors : null
	}
}

module.exports = { CODES, HttpError }
