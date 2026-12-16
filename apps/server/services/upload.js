const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const config = require('../config')
const { CODES, HttpError } = require('../core/errors')

const DEFAULT_UPLOAD_MAX_MB = 5
const MULTIPART_HEADER_RESERVE_BYTES = 64 * 1024

const EXT_TO_TYPE = Object.freeze({
	'.jpg': 'jpeg',
	'.jpeg': 'jpeg',
	'.png': 'png',
	'.webp': 'webp'
})

const TYPE_TO_MIME = Object.freeze({
	jpeg: 'image/jpeg',
	png: 'image/png',
	webp: 'image/webp'
})

const SAFE_UPLOAD_REL_RE = /^\d{6}\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i

function buildError(status, message, { code, errors = null, data = null } = {}) {
	const err = new HttpError(code || status, message, status)
	err.data = data
	if (errors) err.errors = errors
	return err
}

function getUploadDir() {
	const raw = String(process.env.UPLOAD_DIR || config.UPLOAD_DIR || '').trim()
	return raw ? path.resolve(config.ROOT, raw) : path.join(config.ROOT, 'uploads')
}

function getUploadMaxMb() {
	const envVal = Number(process.env.UPLOAD_MAX_MB)
	if (Number.isFinite(envVal) && envVal > 0) return envVal
	const cfgVal = Number(config.UPLOAD_MAX_MB)
	if (Number.isFinite(cfgVal) && cfgVal > 0) return cfgVal
	return DEFAULT_UPLOAD_MAX_MB
}

function getUploadMaxBytes() {
	return Math.round(getUploadMaxMb() * 1024 * 1024)
}

/**
 * 读取二进制流前 16 字节魔数（Magic Bytes），识别真实图片格式。
 */
function detectImageType(buffer) {
	if (!Buffer.isBuffer(buffer) || buffer.length < 3) return ''
	const head = buffer.subarray(0, 16)

	// JPEG: FF D8 FF
	if (head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF) {
		return 'jpeg'
	}

	// PNG: 89 50 4E 47 0D 0A 1A 0A
	if (
		head.length >= 8 &&
		head[0] === 0x89 &&
		head[1] === 0x50 &&
		head[2] === 0x4E &&
		head[3] === 0x47 &&
		head[4] === 0x0D &&
		head[5] === 0x0A &&
		head[6] === 0x1A &&
		head[7] === 0x0A
	) {
		return 'png'
	}

	// WebP: "RIFF" + 4 字节大小 + "WEBP"
	if (
		head.length >= 12 &&
		head[0] === 0x52 &&
		head[1] === 0x49 &&
		head[2] === 0x46 &&
		head[3] === 0x46 &&
		head[8] === 0x57 &&
		head[9] === 0x45 &&
		head[10] === 0x42 &&
		head[11] === 0x50
	) {
		return 'webp'
	}

	return ''
}

function verifyMagicBytes(buffer, expectedType) {
	const detected = detectImageType(buffer)
	return Boolean(detected && detected === expectedType)
}

function extractBoundary(contentType) {
	const raw = String(contentType || '')
	if (!/multipart\/form-data/i.test(raw)) return ''
	const match = raw.match(/;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i)
	if (!match) return ''
	return (match[1] || match[2] || '').trim()
}

function parseDispositionHeader(headerText) {
	const lines = String(headerText || '').split(/\r?\n/)
	let dispositionLine = ''
	let partContentType = ''
	for (const line of lines) {
		if (/^content-disposition\s*:/i.test(line)) {
			dispositionLine = line
		} else if (/^content-type\s*:/i.test(line)) {
			partContentType = line.replace(/^content-type\s*:/i, '').trim()
		}
	}
	if (!dispositionLine) return null

	const nameMatch = dispositionLine.match(/;\s*name="([^"]*)"/i)
	if (!nameMatch) return null

	let filename = ''
	const starMatch = dispositionLine.match(/;\s*filename\*=UTF-8''([^;\r\n]+)/i)
	if (starMatch) {
		try {
			filename = decodeURIComponent(starMatch[1].trim().replace(/^"|"$/g, ''))
		} catch (e) {
			filename = ''
		}
	}
	if (!filename) {
		const fileMatch = dispositionLine.match(/;\s*filename="([^"]*)"/i)
		if (fileMatch) filename = fileMatch[1]
	}

	return {
		name: nameMatch[1],
		filename,
		contentType: partContentType
	}
}

/**
 * 纯 Buffer 操作解析 multipart/form-data，绝不把二进制图片转为 UTF-8 字符串。
 */
function parseMultipartBuffer(rawBuffer, boundary, fieldName = 'file') {
	if (!Buffer.isBuffer(rawBuffer) || !boundary) return null

	const delimiter = Buffer.from('--' + boundary, 'utf8')
	const headerSep = Buffer.from('\r\n\r\n', 'utf8')
	const crlf = Buffer.from('\r\n', 'utf8')

	let cursor = rawBuffer.indexOf(delimiter)
	while (cursor !== -1) {
		const afterBoundary = cursor + delimiter.length
		// 结束标记 --boundary--
		if (
			afterBoundary + 1 < rawBuffer.length &&
			rawBuffer[afterBoundary] === 0x2D &&
			rawBuffer[afterBoundary + 1] === 0x2D
		) {
			break
		}

		// 跳过边界后的 \r\n
		let partStart = afterBoundary
		if (
			partStart + 1 < rawBuffer.length &&
			rawBuffer[partStart] === 0x0D &&
			rawBuffer[partStart + 1] === 0x0A
		) {
			partStart += 2
		} else if (partStart < rawBuffer.length && rawBuffer[partStart] === 0x0A) {
			partStart += 1
		} else {
			break
		}

		const headerEnd = rawBuffer.indexOf(headerSep, partStart)
		if (headerEnd === -1) break

		const headerText = rawBuffer.subarray(partStart, headerEnd).toString('utf8')
		const bodyStart = headerEnd + headerSep.length

		const nextBoundary = rawBuffer.indexOf(delimiter, bodyStart)
		if (nextBoundary === -1) break

		let bodyEnd = nextBoundary
		if (
			bodyEnd >= bodyStart + 2 &&
			rawBuffer[bodyEnd - 2] === crlf[0] &&
			rawBuffer[bodyEnd - 1] === crlf[1]
		) {
			bodyEnd -= 2
		}

		const meta = parseDispositionHeader(headerText)
		if (meta && meta.name === fieldName) {
			return {
				fieldName: meta.name,
				filename: meta.filename,
				contentType: meta.contentType,
				buffer: rawBuffer.subarray(bodyStart, bodyEnd)
			}
		}

		cursor = nextBoundary
	}

	return null
}

/**
 * 从 HTTP 请求流读取 multipart/form-data 并提取目标文件字段。
 */
function parseMultipartRequest(req, fieldName = 'file') {
	return new Promise((resolve, reject) => {
		const boundary = extractBoundary(req.headers['content-type'])
		if (!boundary) {
			reject(
				buildError(400, '请求头 Content-Type 必须为 multipart/form-data 且包含 boundary', {
					code: 400,
					errors: [{ field: 'file', message: '请使用 multipart/form-data 上传文件' }]
				})
			)
			return
		}

		const maxFileBytes = getUploadMaxBytes()
		const maxBodyBytes = maxFileBytes + MULTIPART_HEADER_RESERVE_BYTES
		const maxMb = getUploadMaxMb()
		const declaredLength = Number(req.headers['content-length'] || 0)
		if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
			reject(
				buildError(413, `上传文件超过 ${maxMb}MB 大小限制`, {
					code: 413,
					errors: [{ field: 'file', message: `文件体积不能超过 ${maxMb}MB` }]
				})
			)
			return
		}

		let received = 0
		let settled = false
		const chunks = []

		req.on('data', (chunk) => {
			if (settled) return
			received += chunk.length
			if (received > maxBodyBytes) {
				settled = true
				req.destroy()
				reject(
					buildError(413, `上传文件超过 ${maxMb}MB 大小限制`, {
						code: 413,
						errors: [{ field: 'file', message: `文件体积不能超过 ${maxMb}MB` }]
					})
				)
				return
			}
			chunks.push(chunk)
		})

		req.on('end', () => {
			if (settled) return
			settled = true
			const fullBuffer = Buffer.concat(chunks)
			const part = parseMultipartBuffer(fullBuffer, boundary, fieldName)
			resolve(part)
		})

		req.on('error', (error) => {
			if (settled) return
			settled = true
			reject(error)
		})
	})
}

function formatYearMonth(date = new Date()) {
	const year = date.getFullYear()
	const month = String(date.getMonth() + 1).padStart(2, '0')
	return `${year}${month}`
}

/**
 * 四道安全安检门校验与落盘：
 * 1. 非空校验 (400)
 * 2. 扩展名白名单校验 (415)
 * 3. 文件体积上限校验，超限不落盘 (413)
 * 4. 文件头 Magic Bytes 魔数校验 + UUID 重命名落盘 (415)
 */
async function validateAndSaveUpload(filePart, options = {}) {
	const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : getUploadMaxBytes()
	const maxMb = Math.round((maxBytes / (1024 * 1024)) * 100) / 100
	const uploadDir = options.uploadDir ? path.resolve(options.uploadDir) : getUploadDir()

	// 关 1：缺文件或空文件 -> 400
	if (!filePart || !Buffer.isBuffer(filePart.buffer) || filePart.buffer.length === 0) {
		throw buildError(400, '请选择要上传的非空图片文件', {
			code: 400,
			errors: [{ field: 'file', message: '文件不能为空' }]
		})
	}

	// 关 2：扩展名白名单 -> 415
	const originalBase = path.basename(String(filePart.filename || '').trim())
	const ext = path.extname(originalBase).toLowerCase()
	if (!ext || !Object.prototype.hasOwnProperty.call(EXT_TO_TYPE, ext)) {
		throw buildError(415, '仅支持 .jpg、.jpeg、.png、.webp 图片格式', {
			code: 415,
			errors: [{ field: 'file', message: '不支持的图片扩展名' }]
		})
	}
	const expectedType = EXT_TO_TYPE[ext]

	// 关 3：体积上限 -> 413（绝不写磁盘）
	if (filePart.buffer.length > maxBytes) {
		throw buildError(413, `图片大小不能超过 ${maxMb}MB`, {
			code: 413,
			errors: [{ field: 'file', message: `图片大小不能超过 ${maxMb}MB` }]
		})
	}

	// 关 4：文件头 Magic Bytes 魔数校验 -> 415（绝不写磁盘）
	if (!verifyMagicBytes(filePart.buffer, expectedType)) {
		throw buildError(415, '文件内容与图片扩展名不匹配，已拒绝上传', {
			code: 415,
			errors: [{ field: 'file', message: '文件魔数校验未通过' }]
		})
	}

	// 丢弃原始文件名，使用随机 UUID 重命名写入 /uploads/YYYYMM/
	const ym = formatYearMonth()
	const monthDir = path.resolve(uploadDir, ym)
	const rootPrefix = uploadDir.endsWith(path.sep) ? uploadDir : uploadDir + path.sep
	if (!monthDir.startsWith(rootPrefix)) {
		throw buildError(400, '非法上传目标目录', { code: CODES.PARAM })
	}

	await fs.promises.mkdir(monthDir, { recursive: true })
	const storedName = crypto.randomUUID().replace(/-/g, '') + ext
	const targetPath = path.resolve(monthDir, storedName)
	if (!targetPath.startsWith(monthDir + path.sep)) {
		throw buildError(400, '非法上传文件路径', { code: CODES.PARAM })
	}

	await fs.promises.writeFile(targetPath, filePart.buffer, { flag: 'wx', mode: 0o644 })

	return {
		url: `/uploads/${ym}/${storedName}`,
		filename: storedName,
		size: filePart.buffer.length,
		mimeType: TYPE_TO_MIME[expectedType]
	}
}

async function handleUploadRequest(req, options = {}) {
	const filePart = await parseMultipartRequest(req, options.fieldName || 'file')
	return validateAndSaveUpload(filePart, options)
}

function sendUploadText(req, res, status, text) {
	if (res.writableEnded) return
	const requestId = req.requestId || String(req.headers['x-request-id'] || '') || crypto.randomUUID()
	const body = Buffer.from(text, 'utf8')
	res.writeHead(status, {
		'Content-Type': 'text/plain; charset=utf-8',
		'Content-Length': body.length,
		'Cache-Control': 'no-cache',
		'X-Request-Id': requestId,
		'X-Content-Type-Options': 'nosniff',
		'X-Frame-Options': 'DENY',
		'Referrer-Policy': 'strict-origin-when-cross-origin'
	})
	if (req.method === 'HEAD') {
		res.end()
		return
	}
	res.end(body)
}

/**
 * 只读安全托管 /uploads/YYYYMM/<uuid>.<ext>，校验 path.resolve 与 realpath 防穿越。
 * 返回 true 表示请求已由本模块接管，false 表示非 /uploads/ 路径。
 */
function handleUploadStatic(req, res) {
	const pathname = String(req.url || '/').split('?')[0]
	if (!pathname.startsWith('/uploads/')) return false

	if (req.method !== 'GET' && req.method !== 'HEAD') {
		sendUploadText(req, res, 405, 'Method Not Allowed')
		return true
	}

	serveUploadFile(req, res, pathname).catch(() => {
		if (!res.writableEnded) sendUploadText(req, res, 404, 'Not Found')
	})
	return true
}

async function serveUploadFile(req, res, pathname) {
	let decoded
	try {
		decoded = decodeURIComponent(pathname.slice('/uploads/'.length))
	} catch (e) {
		sendUploadText(req, res, 404, 'Not Found')
		return
	}

	if (
		!decoded ||
		decoded.includes('\0') ||
		decoded.includes('\\') ||
		decoded.includes('..') ||
		!SAFE_UPLOAD_REL_RE.test(decoded)
	) {
		sendUploadText(req, res, 404, 'Not Found')
		return
	}

	const uploadRoot = path.resolve(getUploadDir())
	const rootPrefix = uploadRoot.endsWith(path.sep) ? uploadRoot : uploadRoot + path.sep
	const targetPath = path.resolve(uploadRoot, decoded)
	if (!targetPath.startsWith(rootPrefix)) {
		sendUploadText(req, res, 404, 'Not Found')
		return
	}

	const realRoot = await fs.promises.realpath(uploadRoot).catch(() => null)
	const realTarget = await fs.promises.realpath(targetPath).catch(() => null)
	if (!realRoot || !realTarget) {
		sendUploadText(req, res, 404, 'Not Found')
		return
	}
	const realRootPrefix = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep
	if (!realTarget.startsWith(realRootPrefix)) {
		sendUploadText(req, res, 404, 'Not Found')
		return
	}

	const stat = await fs.promises.stat(realTarget).catch(() => null)
	if (!stat || !stat.isFile()) {
		sendUploadText(req, res, 404, 'Not Found')
		return
	}

	const ext = path.extname(realTarget).toLowerCase()
	const fileType = EXT_TO_TYPE[ext]
	const contentType = TYPE_TO_MIME[fileType] || 'application/octet-stream'
	const requestId = req.requestId || String(req.headers['x-request-id'] || '') || crypto.randomUUID()

	res.writeHead(200, {
		'Content-Type': contentType,
		'Content-Length': stat.size,
		'Cache-Control': 'public, max-age=86400',
		'Access-Control-Allow-Origin': '*',
		'Access-Control-Expose-Headers': 'X-Request-Id',
		'X-Request-Id': requestId,
		'X-Content-Type-Options': 'nosniff',
		'X-Frame-Options': 'DENY',
		'Referrer-Policy': 'strict-origin-when-cross-origin'
	})

	if (req.method === 'HEAD') {
		res.end()
		return
	}

	await new Promise((resolve) => {
		const stream = fs.createReadStream(realTarget)
		stream.on('error', () => {
			if (!res.writableEnded) res.destroy()
			resolve()
		})
		stream.on('end', resolve)
		stream.pipe(res)
	})
}

module.exports = {
	EXT_TO_TYPE,
	TYPE_TO_MIME,
	getUploadDir,
	getUploadMaxMb,
	getUploadMaxBytes,
	detectImageType,
	verifyMagicBytes,
	extractBoundary,
	parseMultipartBuffer,
	parseMultipartRequest,
	validateAndSaveUpload,
	handleUploadRequest,
	handleUploadStatic
}
