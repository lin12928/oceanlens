const http = require('node:http')
const os = require('node:os')
const config = require('./config')
const db = require('./lib/db')
const router = require('./router')
const staticFiles = require('./lib/static')
const wsServer = require('./lib/ws')
const { sendOk, sendError } = require('./lib/http')
const authRoutes = require('./routes/auth')
const userRoutes = require('./routes/user')
const favoriteRoutes = require('./routes/favorites')
const recognitionRoutes = require('./routes/recognitions')
const aiRoutes = require('./routes/ai')
const aiWsRoutes = require('./routes/ai-ws')
const speciesRoutes = require('./routes/species')
const feedbackRoutes = require('./routes/feedback')
const adminRoutes = require('./routes/admin')

function health(req, res) {
	sendOk(res, {
		ok: true,
		version: config.VERSION,
		time: Date.now(),
		db: db.healthCheck() ? 'ok' : 'error',
		ws: true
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
	router.add('DELETE', '/api/user/account', userRoutes.deleteAccount)

	router.add('GET', '/api/user/favorites', favoriteRoutes.list)
	router.add('DELETE', '/api/user/favorites', favoriteRoutes.clear)
	router.add('PUT', '/api/user/favorites/:speciesId', favoriteRoutes.add)
	router.add('DELETE', '/api/user/favorites/:speciesId', favoriteRoutes.remove)

	router.add('POST', '/api/user/recognitions', recognitionRoutes.create)
	router.add('GET', '/api/user/recognitions', recognitionRoutes.list)
	router.add('DELETE', '/api/user/recognitions', recognitionRoutes.clear)
	router.add('DELETE', '/api/user/recognitions/:id', recognitionRoutes.remove)

	router.add('GET', '/api/ai/models', aiRoutes.models)
	router.add('POST', '/api/ai/chat', aiRoutes.chat)
	router.add('POST', '/api/ai/identify', aiRoutes.identify)
	router.add('GET', '/api/ai/tts', aiRoutes.tts)
	router.add('POST', '/api/ai/tts', aiRoutes.tts)
	router.add('POST', '/api/ai/provider-models', aiRoutes.providerModels)
	router.add('POST', '/api/ai/provider-test', aiRoutes.providerTest)

	// groups / home / articles / biomes / feed 必须排在 :id 之前，否则会被当成物种 id
	router.add('GET', '/api/species/groups', speciesRoutes.groups)
	router.add('GET', '/api/species/home', speciesRoutes.home)
	router.add('GET', '/api/species/biomes', speciesRoutes.biomes)
	router.add('GET', '/api/species/biomes/:key', speciesRoutes.biomeDetail)
	router.add('GET', '/api/species/feed', speciesRoutes.feed)
	router.add('GET', '/api/species/articles', speciesRoutes.articles)
	router.add('GET', '/api/species/articles/:id', speciesRoutes.articleDetail)
	router.add('GET', '/api/species', speciesRoutes.list)
	router.add('GET', '/api/species/:id', speciesRoutes.detail)

	router.add('POST', '/api/feedback', feedbackRoutes.create)

	// 独立管理后台 API（Bearer 管理员 Token）
	router.add('POST', '/api/admin/login', adminRoutes.login)
	router.add('GET', '/api/admin/overview', adminRoutes.overview)
	router.add('GET', '/api/admin/feedbacks', adminRoutes.feedbacks)
	router.add('PATCH', '/api/admin/feedbacks/:id', adminRoutes.updateFeedback)
	router.add('GET', '/api/admin/users', adminRoutes.users)
	router.add('GET', '/api/admin/invites', adminRoutes.invites)
	router.add('GET', '/api/admin/telemetry', adminRoutes.telemetry)
	router.add('GET', '/api/admin/ai-logs', adminRoutes.aiLogs)
}

/** 本机所有非回环的 IPv4 地址，供 HOST=0.0.0.0 时真机联调使用。 */
function lanAddresses() {
	const list = []
	const interfaces = os.networkInterfaces()
	for (const name of Object.keys(interfaces)) {
		for (const info of interfaces[name] || []) {
			if (info.family !== 'IPv4' || info.internal) continue
			list.push({ address: info.address, name })
		}
	}
	return list
}

function createServer() {
	const server = http.createServer((req, res) => {
		const startedAt = Date.now()
		const pathname = String(req.url || '').split('?')[0]
		// HEAD 复用 GET 路由：Node 会自动丢弃响应体，只保留头，方便 curl -I 测 gzip/ETag
		if (req.method === 'HEAD' && pathname.indexOf('/api/') === 0) req.method = 'GET'
		res.on('finish', () => {
			console.log(`[http] ${req.method} ${pathname} ${res.statusCode} ${Date.now() - startedAt}ms`)
		})
		// 设置了 PUBLIC_DIR 时先尝试托管 H5 构建产物，其余请求交给接口路由。
		if (staticFiles.handle(req, res)) return
		router.handle(req, res).catch((error) => {
			sendError(res, error)
		})
	})

	// WebSocket 升级：只接受 /api/ai/ws，其余路径明确 404
	server.on('upgrade', (req, socket, head) => {
		const pathname = String(req.url || '').split('?')[0]
		if (pathname !== '/api/ai/ws') {
			socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
			socket.destroy()
			return
		}
		wsServer.handleUpgrade(req, socket, head, aiWsRoutes.onConnection)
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
		if (config.HOST === '0.0.0.0' || config.HOST === '::') {
			const addresses = lanAddresses()
			if (addresses.length) {
				console.log('[server] 局域网地址（真机 / 同网段设备填这里）：')
				for (const item of addresses) {
					console.log(`[server]   http://${item.address}:${config.PORT}  (${item.name})`)
				}
			} else {
				console.log('[server] 没有检测到局域网 IPv4 地址，请确认已联网')
			}
		}
		console.log(`[server] db: ${config.DB_PATH}`)
		if (config.PUBLIC_DIR) console.log(`[server] static: ${config.PUBLIC_DIR}`)
	})

	let closing = false
	function shutdown(signal) {
		if (closing) return
		closing = true
		console.log(`\n[server] ${signal}, shutting down...`)
		wsServer.closeAll(1001, 'server shutting down')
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
