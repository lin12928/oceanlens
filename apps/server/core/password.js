const crypto = require('node:crypto')

const KEY_LENGTH = 64

/**
 * 密码只存 scrypt 哈希 + 随机盐，不存明文。
 * scrypt 默认参数（N=16384, r=8, p=1）对课程作业足够。
 */
function hashPassword(password) {
	const salt = crypto.randomBytes(16).toString('hex')
	const hash = crypto.scryptSync(String(password), salt, KEY_LENGTH).toString('hex')
	return { salt, hash }
}

function verifyPassword(password, salt, expectedHash) {
	const expected = Buffer.from(String(expectedHash || ''), 'hex')
	if (!expected.length) return false
	const actual = crypto.scryptSync(String(password), String(salt || ''), KEY_LENGTH)
	return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

module.exports = { hashPassword, verifyPassword }
