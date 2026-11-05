/**
 * 表单校验规则。
 * 统一返回 boolean，错误文案由页面决定，避免这里耦合 UI。
 */
// 账号 3–20 位，只允许数字 / 字母 / 下划线 / 点（试卷 F6-1 要求"账号不少于3位"）
const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/

export function isUsername(value) {
	return USERNAME_RE.test(String(value || '').trim())
}

export function isPassword(value) {
	const password = String(value || '')
	return password.length >= 6 && password.length <= 20 && !/\s/.test(password)
}

/** 注册密码要求：同时包含字母和数字 */
export function hasLetterAndDigit(value) {
	const password = String(value || '')
	return /[A-Za-z]/.test(password) && /\d/.test(password)
}

export function isNickname(value) {
	const length = Array.from(String(value || '').trim()).length
	return length >= 2 && length <= 12
}

export function isBio(value) {
	return Array.from(String(value || '')).length <= 60
}

export function passwordStrength(value) {
	const password = String(value || '')
	if (!password) return { level: 0, label: '' }
	let score = 0
	if (password.length >= 6) score++
	if (password.length >= 10) score++
	if (/[A-Za-z]/.test(password) && /\d/.test(password)) score++
	if (/[^A-Za-z0-9]/.test(password)) score++
	if (score <= 1) return { level: 1, label: '弱' }
	if (score <= 3) return { level: 2, label: '中' }
	return { level: 3, label: '强' }
}
