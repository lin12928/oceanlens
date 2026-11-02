import { KEYS, readJSON, writeJSON } from '@/utils/storage.js'

/**
 * 收藏按用户隔离：favorites:<uid> 存物种 id 数组。
 * 未登录（uid 为空）时不读不写，避免多个游客共用一份收藏。
 */
export function listFavorites(uid) {
	if (!uid) return []
	const list = readJSON(KEYS.favorites(uid), [])
	return Array.isArray(list) ? list.map(String) : []
}

export function isFavorite(uid, id) {
	if (!uid || id === undefined || id === null) return false
	return listFavorites(uid).indexOf(String(id)) >= 0
}

/** 返回操作后的状态：true = 已收藏，false = 已取消 */
export function toggleFavorite(uid, id) {
	if (!uid || id === undefined || id === null) return false
	const list = listFavorites(uid)
	const key = String(id)
	const index = list.indexOf(key)
	if (index >= 0) list.splice(index, 1)
	else list.push(key)
	writeJSON(KEYS.favorites(uid), list)
	return index < 0
}

export function countFavorites(uid) {
	return listFavorites(uid).length
}
