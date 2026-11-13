const crypto = require('node:crypto')
const fs = require('node:fs')

/**
 * 内测邀请码工具：规范化、生成、读取种子。
 * 纯函数模块，不依赖数据库，方便 db.js 与 CLI 共用。
 */

// 去掉 0/O/1/I/L 等易混淆字符，方便手机端手输
const CHARSET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const CODE_PATTERN = /^GHSW-[A-Z0-9]{4}-[A-Z0-9]{4}$/

/**
 * 允许用户输入 ghswabcd1234 / GHSW-ABCD-1234 / 带空格的小写形式，
 * 统一规范成 GHSW-XXXX-XXXX。
 */
function normalizeInviteCode(raw) {
	const text = String(raw || '').trim().toUpperCase()
	const compact = text.replace(/[^A-Z0-9]/g, '')
	if (/^GHSW[A-Z0-9]{8}$/.test(compact)) {
		return 'GHSW-' + compact.slice(4, 8) + '-' + compact.slice(8, 12)
	}
	return text
}

function isValidInviteCode(code) {
	return CODE_PATTERN.test(String(code || ''))
}

function randomBlock(length) {
	let out = ''
	while (out.length < length) {
		const bytes = crypto.randomBytes(length * 2)
		for (const byte of bytes) {
			// 31 字符集：256 - (256 % 31) = 248，拒绝 248~255 避免取模偏差
			if (byte >= 248) continue
			out += CHARSET[byte % CHARSET.length]
			if (out.length === length) break
		}
	}
	return out
}

/** 生成一个 GHSW-XXXX-XXXX 高熵邀请码 */
function generateInviteCode() {
	return 'GHSW-' + randomBlock(4) + '-' + randomBlock(4)
}

/** 批量生成去重后的邀请码对象数组 */
function generateInviteCodes(count = 20, batch = 'batch1') {
	const total = Math.max(1, Math.min(500, Number(count) || 20))
	const batchName = String(batch || 'batch1').trim() || 'batch1'
	const seen = new Set()
	const out = []
	while (out.length < total) {
		const code = generateInviteCode()
		if (seen.has(code)) continue
		seen.add(code)
		out.push({ code: code, batch: batchName, maxUses: 1 })
	}
	return out
}

/**
 * 读取邀请码种子文件：
 * - ["GHSW-XXXX-XXXX", ...]
 * - [{ code, batch, maxUses }, ...]
 * 非法项静默跳过，避免一条脏数据阻塞整个启动。
 */
function readInviteSeed(file) {
	if (!file || !fs.existsSync(file)) return []
	let raw
	try {
		raw = JSON.parse(fs.readFileSync(file, 'utf8'))
	} catch (error) {
		console.error('[invites] 读取邀请码种子失败：' + ((error && error.message) || error))
		return []
	}
	if (!Array.isArray(raw)) return []

	const out = []
	const seen = new Set()
	for (const item of raw) {
		const source = typeof item === 'string' ? { code: item } : (item || {})
		const code = normalizeInviteCode(source.code)
		if (!isValidInviteCode(code) || seen.has(code)) continue
		seen.add(code)
		out.push({
			code: code,
			batch: String(source.batch || 'batch1'),
			maxUses: Math.max(1, Number(source.maxUses) || 1)
		})
	}
	return out
}

module.exports = {
	CHARSET,
	normalizeInviteCode,
	isValidInviteCode,
	generateInviteCode,
	generateInviteCodes,
	readInviteSeed
}
