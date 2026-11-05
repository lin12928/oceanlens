const fs = require('node:fs')
const path = require('node:path')
const config = require('../config')

const MIME_TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.svg': 'image/svg+xml',
	'.json': 'application/json; charset=utf-8',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.ttf': 'font/ttf'
}

function sendPlain(res, status, text) {
	if (res.writableEnded) return
	res.writeHead(status, {
		'Content-Type': 'text/plain; charset=utf-8',
		'Content-Length': Buffer.byteLength(text),
		'Cache-Control': 'no-cache',
		'X-Content-Type-Options': 'nosniff'
	})
	res.end(text)
}

function send404(res) {
	sendPlain(res, 404, 'Not Found')
}

function shouldHandle(req) {
	if (!config.PUBLIC_DIR) return false
	if (req.method !== 'GET' && req.method !== 'HEAD') return false
	const pathname = String(req.url || '/').split('?')[0]
	return !(pathname === '/api' || pathname.indexOf('/api/') === 0)
}

/** 带 hash 的构建产物长缓存，index.html 不缓存，其余按天缓存。 */
function cacheControlFor(relative, ext) {
	if (ext === '.html') return 'no-cache'
	if (relative.indexOf('assets/') === 0) return 'public, max-age=31536000, immutable'
	return 'public, max-age=86400'
}

async function serve(req, res) {
	const pathname = String(req.url || '/').split('?')[0]
	let decoded
	try {
		decoded = decodeURIComponent(pathname)
	} catch (error) {
		send404(res)
		return
	}

	const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
	const root = config.PUBLIC_DIR.endsWith(path.sep) ? config.PUBLIC_DIR : config.PUBLIC_DIR + path.sep
	let target = path.resolve(config.PUBLIC_DIR, relative)
	// 解析后必须仍在 PUBLIC_DIR 内，挡掉 ../ 与绝对路径穿越。
	if (target !== config.PUBLIC_DIR && !target.startsWith(root)) {
		send404(res)
		return
	}

	let stat = await fs.promises.stat(target).catch(() => null)
	if (stat && stat.isDirectory()) {
		target = path.join(target, 'index.html')
		stat = await fs.promises.stat(target).catch(() => null)
	}
	if (!stat || !stat.isFile()) {
		send404(res)
		return
	}

	const ext = path.extname(target).toLowerCase()
	res.writeHead(200, {
		'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
		'Content-Length': stat.size,
		'Cache-Control': cacheControlFor(relative, ext),
		'X-Content-Type-Options': 'nosniff'
	})

	if (req.method === 'HEAD') {
		res.end()
		return
	}

	await new Promise((resolve) => {
		const stream = fs.createReadStream(target)
		stream.on('error', () => {
			if (!res.writableEnded) res.destroy()
			resolve()
		})
		stream.on('end', resolve)
		stream.pipe(res)
	})
}

/**
 * 静态托管入口：返回 true 表示请求已被本模块接管（含 404），
 * false 表示不归它管，交给接口路由。
 */
function handle(req, res) {
	if (!shouldHandle(req)) return false
	serve(req, res).catch((error) => {
		console.error('[static]', error)
		if (!res.writableEnded) sendPlain(res, 500, 'Internal Server Error')
	})
	return true
}

module.exports = { handle }
