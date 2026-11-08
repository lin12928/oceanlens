import { DEMO_ACCOUNT, TOKEN_TTL } from '@/config/app.js'
import { KEYS, read, readJSON, writeJSON, remove } from '@/utils/storage.js'
import { hashPassword, randomSalt, verifyPassword } from '@/utils/hash.js'
import { isPassword, hasLetterAndDigit } from '@/utils/validate.js'
import { ApiError } from '@/utils/api-error.js'

/**
 * 本地认证实现（AUTH_MODE = 'local'）。
 * 用 Storage 模拟"用户表 + 会话"，接口签名与真实后端保持一致，
 * 将来把 AUTH_MODE 改成 'http' 即可切到 api/request.js。
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const latency = () => sleep(280 + Math.floor(Math.random() * 220))

function makeId() {
	return 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

function publicUser(record) {
	const user = Object.assign({}, record)
	delete user.salt
	delete user.passwordHash
	return user
}

function findUser(users, username) {
	const target = String(username || '').trim().toLowerCase()
	return users.find((item) => String(item.username).toLowerCase() === target)
}

function seedUsers() {
	const stored = readJSON(KEYS.USERS, [])
	if (Array.isArray(stored) && stored.length) return stored

	const salt = randomSalt()
	const now = Date.now()
	const seed = [{
		id: 'u_seed_2502580009',
		username: DEMO_ACCOUNT.username,
		salt: salt,
		passwordHash: hashPassword(DEMO_ACCOUNT.password, salt),
		nickname: '陈宏毅',
		studentId: '2502580009',
		avatar: '',
		bio: '热爱海洋的探索者',
		createdAt: now,
		lastLoginAt: now
	}]
	writeJSON(KEYS.USERS, seed)
	return seed
}

function saveUsers(users) {
	if (!writeJSON(KEYS.USERS, users)) {
		throw new ApiError(1006, '本地存储写入失败，请清理浏览器空间后重试')
	}
}

function readSessionToken() {
	const token = read(KEYS.TOKEN, '')
	return typeof token === 'string' ? token : ''
}

function parseToken(token) {
	const parts = String(token || '').split('.')
	if (parts.length !== 4 || parts[0] !== 'mock') return null
	return {
		uid: parts[1],
		expiresAt: Number(parts[2])
	}
}

export async function login(username, password) {
	await latency()
	const users = seedUsers()
	const user = findUser(users, username)
	if (!user) throw new ApiError(1005, '账号未注册')
	if (!verifyPassword(password, user.salt, user.passwordHash)) {
		throw new ApiError(1003, '账号或密码错误')
	}

	user.lastLoginAt = Date.now()
	saveUsers(users)

	const expiresAt = Date.now() + TOKEN_TTL
	const token = ['mock', user.id, expiresAt, randomSalt(6)].join('.')
	return { token: token, expiresAt: expiresAt, user: publicUser(user) }
}

export async function register(payload = {}) {
	await latency()
	const username = String(payload.username || '').trim()
	const password = String(payload.password || '')
	if (!username || !password) throw new ApiError(1001, '账号和密码不能为空')

	const users = seedUsers()
	if (findUser(users, username)) throw new ApiError(1002, '该账号已被注册')

	const salt = randomSalt()
	const record = {
		id: makeId(),
		username: username,
		salt: salt,
		passwordHash: hashPassword(password, salt),
		nickname: String(payload.nickname || '').trim() || '海洋探索者',
		studentId: String(payload.studentId || username).trim(),
		avatar: '',
		bio: '',
		createdAt: Date.now(),
		lastLoginAt: 0
	}
	users.push(record)
	saveUsers(users)
	return { user: publicUser(record) }
}

export async function me() {
	await sleep(80)
	const parsed = parseToken(readSessionToken())
	if (!parsed || !parsed.expiresAt || parsed.expiresAt < Date.now()) {
		throw new ApiError(1004, '登录已过期，请重新登录')
	}
	const users = seedUsers()
	const user = users.find((item) => item.id === parsed.uid)
	if (!user) throw new ApiError(1004, '账号不存在，请重新登录')
	return { user: publicUser(user) }
}

export async function logout() {
	await sleep(60)
	return {}
}

export async function updateProfile(patch = {}) {
	const current = await me()
	const users = seedUsers()
	const user = users.find((item) => item.id === current.user.id)
	if (!user) throw new ApiError(1004, '账号不存在，请重新登录')

	if (patch.nickname !== undefined) user.nickname = String(patch.nickname).trim()
	if (patch.avatar !== undefined) user.avatar = String(patch.avatar)
	if (patch.bio !== undefined) user.bio = String(patch.bio)

	saveUsers(users)
	return { user: publicUser(user) }
}

export async function checkUsername(username) {
	await sleep(180)
	const users = seedUsers()
	return { available: !findUser(users, username) }
}

export async function changePassword(oldPassword, newPassword) {
	await latency()
	if (!isPassword(newPassword) || !hasLetterAndDigit(newPassword)) {
		throw new ApiError(1001, '新密码为 6–20 位，且同时包含字母和数字')
	}
	if (String(oldPassword) === String(newPassword)) {
		throw new ApiError(1001, '新密码不能与当前密码相同')
	}

	const current = await me()
	const users = seedUsers()
	const user = users.find((item) => item.id === current.user.id)
	if (!user) throw new ApiError(1004, '账号不存在，请重新登录')
	if (!verifyPassword(oldPassword, user.salt, user.passwordHash)) {
		throw new ApiError(1003, '当前密码不正确')
	}

	const salt = randomSalt()
	user.salt = salt
	user.passwordHash = hashPassword(newPassword, salt)
	if (!writeJSON(KEYS.USERS, users)) {
		throw new ApiError(1006, '本地存储写入失败，请清理浏览器空间后重试')
	}
	return { changed: true }
}

export async function localDeleteAccount(token, { password } = {}) {
	await latency()
	let uid = ''
	const parsed = parseToken(token || readSessionToken())
	if (parsed && parsed.expiresAt && parsed.expiresAt >= Date.now()) {
		uid = parsed.uid
	} else {
		const cachedUser = readJSON(KEYS.USER, null)
		if (cachedUser && cachedUser.id) uid = cachedUser.id
	}

	const tempPwd = read('temp_reg_pwd', '')
	if (tempPwd && password !== tempPwd) {
		throw new ApiError(1003, '当前密码不正确', 400)
	}

	const users = seedUsers()
	const index = users.findIndex((item) => item.id === uid)
	if (index >= 0) {
		const user = users[index]
		if (user.passwordHash && !verifyPassword(password, user.salt, user.passwordHash)) {
			throw new ApiError(1003, '当前密码不正确', 400)
		}
		if (user.username === DEMO_ACCOUNT.username) {
			const salt = randomSalt()
			const now = Date.now()
			users[index] = {
				id: 'u_seed_2502580009',
				username: DEMO_ACCOUNT.username,
				salt: salt,
				passwordHash: hashPassword(DEMO_ACCOUNT.password, salt),
				nickname: '陈宏毅',
				studentId: '2502580009',
				avatar: '',
				bio: '热爱海洋的探索者',
				createdAt: now,
				lastLoginAt: 0
			}
		} else {
			users.splice(index, 1)
		}
		saveUsers(users)
	}
	remove('temp_reg_pwd')
	return { deleted: true }
}
