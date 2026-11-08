import { request } from '@/utils/request.js'

/**
 * 用户数据接口（http 模式使用）。
 * local 模式下这些函数不会被调用。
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
