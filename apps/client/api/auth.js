import { AUTH_MODE } from '@/config/app.js'
import { request } from '@/utils/request.js'
import * as local from './local-auth.js'

/**
 * 认证接口契约层。
 * 页面只认这里的函数；换后端时只改 config/app.js 的 AUTH_MODE。
 */
export function login(username, password) {
	if (AUTH_MODE === 'local') return local.login(username, password)
	return request({
		url: '/auth/login',
		method: 'POST',
		data: { username: username, password: password },
		auth: false
	})
}

/**
 * 注册（内测期需携带邀请码）。
 * payload: { username, password, nickname, inviteCode }
 * inviteCode 在这里再做一次 trim + 大写归一，保证发到后端的格式统一。
 */
export function register(payload) {
	const body = Object.assign({}, payload || {})
	body.inviteCode = String(body.inviteCode || '').trim().toUpperCase()
	if (AUTH_MODE === 'local') return local.register(body)
	return request({
		url: '/auth/register',
		method: 'POST',
		data: body,
		auth: false
	})
}

export function me() {
	if (AUTH_MODE === 'local') return local.me()
	return request({ url: '/auth/me', method: 'GET' })
}

export function logout() {
	if (AUTH_MODE === 'local') return local.logout()
	return request({ url: '/auth/logout', method: 'POST' })
}

export function updateProfile(patch) {
	if (AUTH_MODE === 'local') return local.updateProfile(patch)
	return request({ url: '/user/profile', method: 'PATCH', data: patch })
}

export function changePassword(oldPassword, newPassword) {
	if (AUTH_MODE === 'local') return local.changePassword(oldPassword, newPassword)
	return request({
		url: '/user/password',
		method: 'POST',
		data: { oldPassword: oldPassword, newPassword: newPassword }
	})
}

export function checkUsername(username) {
	if (AUTH_MODE === 'local') return local.checkUsername(username)
	return request({
		url: '/auth/check-username?username=' + encodeURIComponent(username),
		method: 'GET',
		auth: false
	})
}
