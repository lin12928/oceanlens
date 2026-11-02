import { reactive } from 'vue'
import * as auth from '@/api/auth.js'
import { KEYS, read, readJSON, write, writeJSON, remove } from '@/utils/storage.js'

/**
 * 登录态单例。
 * 页面只读 userState / 调这里的方法，不直接碰 auth_token、auth_user。
 */
export const userState = reactive({
	token: '',
	user: null,
	ready: false
})

function setSession(session) {
	userState.token = session.token
	userState.user = session.user
	write(KEYS.TOKEN, session.token)
	writeJSON(KEYS.USER, session.user)
}

export function clearSession() {
	userState.token = ''
	userState.user = null
	remove(KEYS.TOKEN)
	remove(KEYS.USER)
}

export function isLoggedIn() {
	return !!userState.token
}

/**
 * App 启动时恢复会话。
 * 先用本地缓存把界面点亮，再向 auth.me() 校验一次：
 * 校验失败（过期 / 账号被删）就清掉，避免"看起来登录了，接口全 401"。
 */
export async function restore() {
	if (userState.ready) return userState.user

	const token = read(KEYS.TOKEN, '')
	const cached = readJSON(KEYS.USER, null)
	if (token && cached) {
		userState.token = token
		userState.user = cached
	}
	userState.ready = true
	if (!token) return null

	try {
		const result = await auth.me()
		userState.user = result.user
		writeJSON(KEYS.USER, result.user)
		return result.user
	} catch (e) {
		if (e && e.code === 1004) clearSession()
		return userState.user
	}
}

export async function login(username, password) {
	const session = await auth.login(username, password)
	setSession(session)
	return session.user
}

export async function register(payload) {
	return auth.register(payload)
}

export async function logout() {
	try {
		await auth.logout()
	} catch (e) {
		// 退出接口失败也要清本地会话，否则用户会卡在"已登录"
		console.warn('[user] 退出接口失败:', e)
	}
	clearSession()
}

export function updateUser(user) {
	userState.user = user
	writeJSON(KEYS.USER, user)
}

if (typeof uni !== 'undefined' && typeof uni.$on === 'function') {
	uni.$on('auth:expired', clearSession)
}

export default {
	state: userState,
	restore: restore,
	login: login,
	register: register,
	logout: logout,
	clearSession: clearSession,
	updateUser: updateUser,
	isLoggedIn: isLoggedIn
}
