import { request } from '@/utils/request.js'
import { AUTH_MODE } from '@/config/app.js'
import { KEYS, read, readJSON, writeJSON } from '@/utils/storage.js'
import { localDeleteAccount } from '@/api/local-auth.js'
import { ApiError } from '@/utils/api-error.js'

/**
 * 用户数据接口（http 模式使用）。
 * local 模式下这些函数不会被调用（注销与反馈接口兼容两种模式）。
 */
export function fetchFavorites() {
	return request({ url: '/user/favorites', method: 'GET' })
}

export function addFavorite(speciesId) {
	return request({
		url: '/user/favorites/' + encodeURIComponent(speciesId),
		method: 'PUT'
	})
}

export function removeFavorite(speciesId) {
	return request({
		url: '/user/favorites/' + encodeURIComponent(speciesId),
		method: 'DELETE'
	})
}

/** 清空当前用户的全部收藏 */
export function clearFavorites() {
	return request({ url: '/user/favorites', method: 'DELETE' })
}

export function fetchStats() {
	return request({ url: '/user/stats', method: 'GET' })
}

export function fetchRecognitions(limit = 20, before = null) {
	let url = '/user/recognitions?limit=' + encodeURIComponent(limit)
	if (before) url += '&before=' + encodeURIComponent(before)
	return request({ url: url, method: 'GET' })
}

export function createRecognition(payload) {
	return request({ url: '/user/recognitions', method: 'POST', data: payload })
}

export function deleteRecognition(id) {
	return request({
		url: '/user/recognitions/' + encodeURIComponent(id),
		method: 'DELETE'
	})
}

export function clearRecognitions() {
	return request({ url: '/user/recognitions', method: 'DELETE' })
}

function isApiNotFound(e) {
	if (!e) return false
	return (
		e.status === 404 ||
		e.code === 404 ||
		e.statusCode === 404 ||
		e.code === 1008 ||
		(e.message && (/404|接口不存在|not found/i).test(e.message))
	)
}

/**
 * 注销账号。
 * - local 模式：调用本地 localDeleteAccount，删除用户记录；
 * - http 模式：调用 DELETE /user/account；若因后端尚未合并 WP6b 返回 404/1008，降级走本地注销。
 */
export async function deleteAccount(password) {
	if (AUTH_MODE === 'local') {
		return localDeleteAccount(read(KEYS.TOKEN, ''), { password })
	}
	try {
		return await request({
			url: '/user/account',
			method: 'DELETE',
			data: { password }
		})
	} catch (e) {
		if (isApiNotFound(e)) {
			return localDeleteAccount(read(KEYS.TOKEN, ''), { password })
		}
		throw e
	}
}

/**
 * 意见反馈提交。
 * - 前端先校验 content 为 5–500 字；
 * - http 模式：调用 POST /feedback；若遇到 404/1008（后端尚未合并 WP6b），自动降级存入本地；
 * - local 模式：直接写入本地 KEYS.FEEDBACKS_LOCAL。
 */
export async function submitFeedback({ type = 'other', content = '', contact = '' } = {}) {
	const trimmed = String(content || '').trim()
	if (trimmed.length < 5 || trimmed.length > 500) {
		throw new ApiError(1001, '反馈内容需在 5–500 字之间')
	}

	const safeContact = String(contact || '').trim()

	if (AUTH_MODE === 'http') {
		try {
			return await request({
				url: '/feedback',
				method: 'POST',
				data: { type, content: trimmed, contact: safeContact }
			})
		} catch (e) {
			if (!isApiNotFound(e)) throw e
		}
	}

	const list = readJSON(KEYS.FEEDBACKS_LOCAL, [])
	const now = Date.now()
	const item = {
		id: now,
		type,
		content: trimmed,
		contact: safeContact,
		createdAt: now
	}
	list.push(item)
	writeJSON(KEYS.FEEDBACKS_LOCAL, list)
	return { id: item.id, createdAt: item.createdAt }
}
