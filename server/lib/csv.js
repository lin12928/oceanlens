const crypto = require('node:crypto')

const UTF8_BOM = Buffer.from('\uFEFF', 'utf8')
const FORMULA_TRIGGER_RE = /^[\t\r]|^[\s\u0000-\u001F]*[=+\-@]/
const RFC4180_NEED_QUOTE_RE = /[",\r\n]/

/**
 * CSV 单元格安全转义：
 * 1. 防公式注入：以 =、+、-、@ 开头（含前导空白/制表符/回车变体）统一前置单引号 '；
 * 2. RFC 4180：包含双引号、逗号或换行时用双引号包裹，内部双引号写成 ""。
 */
function csvSafe(val) {
	if (val === null || val === undefined) return ''
	let str = String(val)
	if (FORMULA_TRIGGER_RE.test(str)) {
		str = "'" + str
	}
	if (RFC4180_NEED_QUOTE_RE.test(str)) {
		return '"' + str.replace(/"/g, '""') + '"'
	}
	return str
}

function buildCsvRow(cells) {
	return (Array.isArray(cells) ? cells : []).map(csvSafe).join(',')
}

/**
 * 构建带 UTF-8 BOM (EF BB BF) 的完整 CSV Buffer，适配 Windows Excel 中文无乱码打开。
 */
function buildCsvBuffer(headers, rows) {
	const lines = []
	if (Array.isArray(headers) && headers.length > 0) {
		lines.push(buildCsvRow(headers))
	}
	for (const row of Array.isArray(rows) ? rows : []) {
		lines.push(buildCsvRow(row))
	}
	const contentBuf = Buffer.from(lines.join('\r\n') + '\r\n', 'utf8')
	return Buffer.concat([UTF8_BOM, contentBuf])
}

/**
 * 生成 RFC 5987 兼容的 Content-Disposition 头，兼顾 ASCII 回退文件名与 UTF-8 中文文件名。
 */
function buildContentDisposition(asciiFilename = 'export.csv', utf8Filename = '') {
	const safeAscii = String(asciiFilename || 'export.csv')
		.replace(/[^A-Za-z0-9._-]/g, '_')
		.replace(/^_+/, '') || 'export.csv'
	const displayName = String(utf8Filename || safeAscii).replace(/[\r\n"/\\]/g, '_')
	const encoded = encodeURIComponent(displayName)
		.replace(/['()*!]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
	return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encoded}`
}

function formatTimestamp(ms) {
	const num = Number(ms)
	if (!Number.isFinite(num) || num <= 0) return ''
	const d = new Date(num)
	const pad = (n) => String(n).padStart(2, '0')
	return (
		`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
		`${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
	)
}

function sendCsv(req, res, { asciiFilename = 'export.csv', filename = '', headers = [], rows = [] } = {}) {
	if (res.writableEnded) return
	const body = buildCsvBuffer(headers, rows)
	const requestId = req.requestId || String(req.headers['x-request-id'] || '') || crypto.randomUUID()
	const disposition = buildContentDisposition(asciiFilename, filename || asciiFilename)

	res.writeHead(200, {
		'Content-Type': 'text/csv; charset=utf-8',
		'Content-Length': body.length,
		'Content-Disposition': disposition,
		'Cache-Control': 'no-store',
		'Access-Control-Expose-Headers': 'Content-Disposition, X-Request-Id',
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

module.exports = {
	UTF8_BOM,
	csvSafe,
	buildCsvRow,
	buildCsvBuffer,
	buildContentDisposition,
	formatTimestamp,
	sendCsv
}
