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
	'.webp': 'image/webp',
	'.gif': 'image/gif',
	'.svg': 'image/svg+xml',
	'.json': 'application/json; charset=utf-8',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.ttf': 'font/ttf'
}

const MEDIA_PREFIX = '/media/'
const MEDIA_NAME_RE = /^[A-Za-z0-9._-]+$/
const MEDIA_CACHE = 'public, max-age=604800, immutable'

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

/* ==================== 知识库配图 /media ==================== */

function isMediaRequest(req, pathname) {
	if (pathname.indexOf(MEDIA_PREFIX) !== 0) return false
	return req.method === 'GET' || req.method === 'HEAD'
}

/**
 * 托管 ${SEED_DIR}/media 下的配图。
 * 文件名白名单 + resolve 后前缀校验，双重防穿越；非法/不存在一律 404。
 */
async function serveMedia(req, res, pathname) {
	let name
	try {
		name = decodeURIComponent(pathname.slice(MEDIA_PREFIX.length))
	} catch (error) {
		send404(res)
		return
	}

	if (!MEDIA_NAME_RE.test(name) || name === '.' || name === '..' || name.indexOf('..') >= 0) {
		send404(res)
		return
	}

	const root = path.join(config.SEED_DIR, 'media')
	const target = path.resolve(root, name)
	if (!target.startsWith(root + path.sep)) {
		send404(res)
		return
	}

	const stat = await fs.promises.stat(target).catch(() => null)
	if (!stat || !stat.isFile()) {
		send404(res)
		return
	}

	const ext = path.extname(target).toLowerCase()
	res.writeHead(200, {
		'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
		'Content-Length': stat.size,
		'Cache-Control': MEDIA_CACHE,
		'Access-Control-Allow-Origin': '*',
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

/* ==================== H5 构建产物 ==================== */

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
	const pathname = String(req.url || '/').split('?')[0]

	// /media/ 与 PUBLIC_DIR 无关，永远优先处理
	if (isMediaRequest(req, pathname)) {
		serveMedia(req, res, pathname).catch((error) => {
			console.error('[static]', error)
			if (!res.writableEnded) sendPlain(res, 500, 'Internal Server Error')
		})
		return true
	}

	if (!shouldHandle(req)) return false
	serve(req, res).catch((error) => {
		console.error('[static]', error)
		if (!res.writableEnded) sendPlain(res, 500, 'Internal Server Error')
	})
	return true
}

module.exports = { handle }
