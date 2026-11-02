const { applyCors, sendError, sendOptions } = require('./lib/http')
const { HttpError, CODES } = require('./lib/errors')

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
			params[part.slice(1)] = decodeURIComponent(actual[i] || '')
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

	const url = new URL(req.url, 'http://localhost')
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
