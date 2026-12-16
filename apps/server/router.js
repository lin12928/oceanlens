const { applyCors, sendError, sendOptions } = require('./core/http')
const { HttpError, CODES } = require('./core/errors')

const routes = []

function add(method, path, handler) {
	routes.push({ method: String(method).toUpperCase(), path, handler })
}

function matchPath(pattern, pathname) {
	const expected = pattern.split('/')
	const actual = pathname.split('/')
	if (expected.length !== actual.length) return null

	const params = {}
	for (let i = 0; i < expected.length; i++) {
		const part = expected[i]
		if (part.startsWith(':')) {
			let value
			try {
				value = decodeURIComponent(actual[i] || '')
			} catch (error) {
				// 非法百分号编码（如 %E0%A4%A）是客户端请求问题，不能落到 500。
				throw new HttpError(CODES.PARAM, '请求路径编码不正确', 400)
			}
			params[part.slice(1)] = value
			continue
		}
		if (part !== actual[i]) return null
	}
	return params
}

function findRoute(method, pathname) {
	let pathExists = false
	for (const route of routes) {
		const params = matchPath(route.path, pathname)
		if (!params) continue
		pathExists = true
		if (route.method === method) return { route, params }
	}
	return pathExists ? { methodNotAllowed: true } : null
}

async function handle(req, res) {
	applyCors(req, res)

	if (req.method === 'OPTIONS') {
		sendOptions(req, res)
		return
	}

	let url
	try {
		url = new URL(req.url, 'http://localhost')
	} catch (error) {
		throw new HttpError(CODES.PARAM, '请求地址不正确', 400)
	}

	const found = findRoute(req.method, url.pathname)
	if (!found) {
		throw new HttpError(CODES.ROUTE_NOT_FOUND, '接口不存在', 404)
	}
	if (found.methodNotAllowed) {
		throw new HttpError(CODES.ROUTE_NOT_FOUND, '请求方法不允许', 405)
	}

	await found.route.handler(req, res, { params: found.params, url })
}

module.exports = { add, handle, sendError }
