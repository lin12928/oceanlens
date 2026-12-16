/**
 * 演示用口令散列（FNV-1a 双轮）。
 *
 * 目的只有一个：本地 mock 用户表里不出现明文密码。
 * 它没有慢哈希、没有足够熵，不能用于真实系统；
 * 接真实后端时应由服务端用 scrypt / bcrypt / argon2 处理。
 */
function fnv1a(input) {
	let hash = 0x811c9dc5
	for (let i = 0; i < input.length; i++) {
		hash ^= input.charCodeAt(i)
		hash = Math.imul(hash, 0x01000193) >>> 0
	}
	return hash >>> 0
}

export function randomSalt(length = 8) {
	const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
	let salt = ''
	for (let i = 0; i < length; i++) {
		salt += chars[Math.floor(Math.random() * chars.length)]
	}
	return salt
}

export function hashPassword(password, salt) {
	const raw = String(salt || '') + '#' + String(password || '')
	const first = fnv1a(raw).toString(16).padStart(8, '0')
	const second = fnv1a(raw + '#' + first).toString(16).padStart(8, '0')
	return first + second
}

export function verifyPassword(password, salt, expected) {
	return hashPassword(password, salt) === String(expected || '')
}
