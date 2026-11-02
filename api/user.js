import { request } from './request.js'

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

export function fetchStats() {
	return request({ url: '/user/stats', method: 'GET' })
}
