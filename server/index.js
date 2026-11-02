const http = require('node:http')
const config = require('./config')
const db = require('./lib/db')
const router = require('./router')
const { sendOk, sendError } = require('./lib/http')
const authRoutes = require('./routes/auth')
const userRoutes = require('./routes/user')
const favoriteRoutes = require('./routes/favorites')
const recognitionRoutes = require('./routes/recognitions')

function health(req, res) {
	sendOk(res, {
		ok: true,
		version: config.VERSION,
		time: Date.now(),
		db: db.healthCheck() ? 'ok' : 'error'
	})
}

function registerRoutes() {
	router.add('GET', '/api/health', health)

	router.add('POST', '/api/auth/register', authRoutes.register)
	router.add('POST', '/api/auth/login', authRoutes.login)
	router.add('GET', '/api/auth/me', authRoutes.me)
	router.add('POST', '/api/auth/logout', authRoutes.logout)
	router.add('GET', '/api/auth/check-username', authRoutes.checkUsername)

	router.add('PATCH', '/api/user/profile', userRoutes.profile)
	router.add('GET', '/api/user/stats', userRoutes.stats)
	router.add('POST', '/api/user/password', userRoutes.password)

	router.add('GET', '/api/user/favorites', favoriteRoutes.list)
	router.add('PUT', '/api/user/favorites/:speciesId', favoriteRoutes.add)
	router.add('DELETE', '/api/user/favorites/:speciesId', favoriteRoutes.remove)

	router.add('POST', '/api/user/recognitions', recognitionRoutes.create)
	router.add('GET', '/api/user/recognitions', recognitionRoutes.list)
	router.add('DELETE', '/api/user/recognitions', recognitionRoutes.clear)
	router.add('DELETE', '/api/user/recognitions/:id', recognitionRoutes.remove)
}

function createServer() {
	const server = http.createServer((req, res) => {
		const startedAt = Date.now()
		const pathname = String(req.url || '').split('?')[0]
		res.on('finish', () => {
			console.log(`[http] ${req.method} ${pathname} ${res.statusCode} ${Date.now() - startedAt}ms`)
		})
		router.handle(req, res).catch((error) => {
			sendError(res, error)
		})
	})
	server.on('error', (error) => {
		if (error && error.code === 'EADDRINUSE') {
			console.error(`[server] 端口 ${config.PORT} 已被占用，请设置 PORT 环境变量换一个端口`)
		} else {
			console.error('[server]', error)
		}
		process.exitCode = 1
	})
	return server
}

function main() {
	db.init()
	registerRoutes()
	const server = createServer()

	server.listen(config.PORT, config.HOST, () => {
		console.log(`[server] listening on http://${config.HOST}:${config.PORT}`)
		console.log(`[server] db: ${config.DB_PATH}`)
		console.log('[server] demo account: 2502580009 / cxk123456')
	})

	let closing = false
	function shutdown(signal) {
		if (closing) return
		closing = true
		console.log(`\n[server] ${signal}, shutting down...`)
		server.close(() => {
			db.close()
			process.exit(0)
		})
		setTimeout(() => process.exit(0), 2000).unref()
	}

	process.on('SIGINT', () => shutdown('SIGINT'))
	process.on('SIGTERM', () => shutdown('SIGTERM'))
	process.on('unhandledRejection', (error) => {
		console.error('[server] unhandledRejection:', error)
	})
}

main()
