import { AUTH_MODE } from '@/config/app.js'
import { KEYS, readJSON, writeJSON } from '@/utils/storage.js'
import { fetchFavorites, addFavorite, removeFavorite } from '@/api/user.js'
import { toast } from '@/utils/toast.js'

/**
 * 收藏按用户隔离。
 * - local 模式：只读写 favorites:<uid>；
 * - http 模式：本地缓存先更新（页面立即响应），再异步同步服务端，失败回滚。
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
	const nextFavorite = index < 0

	if (nextFavorite) list.push(key)
	else list.splice(index, 1)
	writeJSON(KEYS.favorites(uid), list)

	if (AUTH_MODE === 'http') {
		const call = nextFavorite ? addFavorite(key) : removeFavorite(key)
		call.catch((e) => {
			// 服务端失败：回滚本地，避免"看起来收藏了，换设备没有"
			const current = listFavorites(uid)
			const currentIndex = current.indexOf(key)
			if (nextFavorite && currentIndex >= 0) current.splice(currentIndex, 1)
			if (!nextFavorite && currentIndex < 0) current.push(key)
			writeJSON(KEYS.favorites(uid), current)
			toast((e && e.message) || '收藏同步失败')
		})
	}

	return nextFavorite
}

export function countFavorites(uid) {
	return listFavorites(uid).length
}

/**
 * 登录后把服务端收藏并回本地（并集，不删用户数据）。
 * local 模式直接返回；失败由调用方兜底。
 */
export async function syncFavorites(uid) {
	if (AUTH_MODE !== 'http' || !uid) return []
	const local = listFavorites(uid)
	const result = await fetchFavorites()
	const server = (result && Array.isArray(result.ids) ? result.ids : []).map(String)
	const merged = Array.from(new Set(server.concat(local)))
	writeJSON(KEYS.favorites(uid), merged)

	// 本地有、服务端没有的，补传一次，完成 local -> http 的迁移
	const missing = local.filter((id) => server.indexOf(id) < 0)
	for (const id of missing) {
		try {
			await addFavorite(id)
		} catch (e) {
			console.warn('[favorites] 补传失败:', id, e)
		}
	}
	return merged
}
