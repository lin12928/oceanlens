/**
 * "记住密码"的本地混淆存储。
 *
 * 做什么：用每台设备一个的随机密钥，把密码按 UTF-8 字节异或后 Base64 编码，
 * 存成 `v1:<base64>`，`rememberLogin` 里不再出现明文密码。
 *
 * 不做什么：这不是加密存储。密钥和密文都在同一台设备的 Storage 里，
 * 能读到 Storage 的人就能还原。它只解决"打开开发者工具一眼看到明文密码"，
 * 安全性依赖系统沙箱；真实项目应改用系统钥匙串或只记住账号。
 */
import { KEYS, read, readJSON, write, writeJSON } from '@/utils/storage.js'

const PREFIX = 'v1:'
const KEY_LENGTH = 16

/** 明文密码 → UTF-8 字节（不依赖 TextEncoder，小程序端也有） */
function utf8Encode(text) {
	const bytes = []
	for (let i = 0; i < text.length; i++) {
		let code = text.charCodeAt(i)
		// 合并代理对，emoji 之类的四字节字符才不会被拆坏
		if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
			const next = text.charCodeAt(i + 1)
			if (next >= 0xdc00 && next <= 0xdfff) {
				code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00)
				i++
			}
		}
		if (code < 0x80) {
			bytes.push(code)
		} else if (code < 0x800) {
			bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
		} else if (code < 0x10000) {
			bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
		} else {
			bytes.push(
				0xf0 | (code >> 18),
				0x80 | ((code >> 12) & 0x3f),
				0x80 | ((code >> 6) & 0x3f),
				0x80 | (code & 0x3f)
			)
		}
	}
	return bytes
}

function utf8Decode(bytes) {
	let out = ''
	let i = 0
	while (i < bytes.length) {
		const first = bytes[i++]
		let code
		if (first < 0x80) {
			code = first
		} else if ((first & 0xe0) === 0xc0) {
			code = ((first & 0x1f) << 6) | (bytes[i++] & 0x3f)
		} else if ((first & 0xf0) === 0xe0) {
			code = ((first & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)
		} else if ((first & 0xf8) === 0xf0) {
			code = ((first & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) |
				((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)
		} else {
			code = 0xfffd
		}
		if (code > 0xffff) {
			const rest = code - 0x10000
			out += String.fromCharCode(0xd800 + (rest >> 10), 0xdc00 + (rest & 0x3ff))
		} else {
			out += String.fromCharCode(code)
		}
	}
	return out
}

function randomKey() {
	let key = ''
	for (let i = 0; i < KEY_LENGTH; i++) {
		key += Math.floor(Math.random() * 256).toString(16).padStart(2, '0')
	}
	return key
}

/** 设备密钥：首次使用时生成，之后一直复用；重置它等于让旧密文失效 */
function deviceKeyBytes() {
	let hex = read(KEYS.DEVICE_KEY, '')
	if (typeof hex !== 'string' || hex.length !== KEY_LENGTH * 2) {
		hex = randomKey()
		write(KEYS.DEVICE_KEY, hex)
	}
	const bytes = []
	for (let i = 0; i < hex.length; i += 2) {
		bytes.push(parseInt(hex.slice(i, i + 2), 16) || 0)
	}
	return bytes
}

function xorBytes(bytes) {
	const key = deviceKeyBytes()
	return bytes.map((byte, index) => byte ^ key[index % key.length])
}

/** 明文 → `v1:<base64>` */
export function encodeSecret(plain) {
	const bytes = xorBytes(utf8Encode(String(plain === undefined || plain === null ? '' : plain)))
	return PREFIX + uni.arrayBufferToBase64(new Uint8Array(bytes).buffer)
}

/** `v1:<base64>` → 明文；格式不对或解不开返回空串，不让页面报错 */
export function decodeSecret(cipher) {
	const raw = String(cipher === undefined || cipher === null ? '' : cipher)
	if (raw.indexOf(PREFIX) !== 0) return ''
	try {
		const buffer = uni.base64ToArrayBuffer(raw.slice(PREFIX.length))
		const bytes = Array.prototype.slice.call(new Uint8Array(buffer))
		return utf8Decode(xorBytes(bytes))
	} catch (e) {
		return ''
	}
}

/**
 * 读取"记住密码"记录：`{ username, password }`。
 * 旧版本存的是明文 password，读到后立刻改写成新格式，之后 Storage 里就只剩密文。
 */
export function readRemembered() {
	const saved = readJSON(KEYS.REMEMBER, null)
	if (!saved || typeof saved !== 'object' || !saved.username) return null

	if (typeof saved.password === 'string' && saved.password !== '') {
		const username = String(saved.username)
		writeJSON(KEYS.REMEMBER, { username: username, secret: encodeSecret(saved.password) })
		return { username: username, password: saved.password }
	}

	return { username: String(saved.username), password: decodeSecret(saved.secret) }
}

/** 写入"记住密码"记录：Storage 里只有 `{ username, secret }` */
export function saveRemembered(username, password) {
	return writeJSON(KEYS.REMEMBER, {
		username: String(username === undefined || username === null ? '' : username),
		secret: encodeSecret(password)
	})
}
