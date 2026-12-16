import { AUTH_MODE } from '@/config/app.js'
import { KEYS, readJSON, remove, writeJSON } from '@/utils/storage.js'
import { fetchFavorites, addFavorite, removeFavorite, clearFavorites as clearRemoteFavorites } from '@/api/user.js'
import { toast } from '@/utils/toast.js'
import { logWarn } from '@/utils/logger.js'

/**
 * 收藏按用户隔离，本地存 [{ id, createdAt }]。
 * - local 模式：只读写 favorites:<uid>；
 * - http 模式：本地缓存先更新（页面立即响应），再异步同步服务端，失败回滚。
 *
 * 旧格式是纯字符串数组 ['1','2']，读的时候自动升级成新结构，写回一次即成新格式。
 */
function normalizeItems(raw) {
	if (!Array.isArray(raw)) return { items: [], changed: false }
	let changed = false
	const items = []
	raw.forEach((entry) => {
		if (entry === undefined || entry === null || entry === '') {
			changed = true
			return
		}
		if (typeof entry === 'object') {
			if (!entry.id && entry.id !== 0) {
				changed = true
				return
			}
			items.push({
				id: String(entry.id),
				createdAt: Number(entry.createdAt) || Date.now()
			})
			return
		}
		// 旧的纯字符串数组
		changed = true
		items.push({ id: String(entry), createdAt: Date.now() })
	})
	return { items, changed }
}

/** 收藏明细 [{ id, createdAt }]，按收藏时间新→旧 */
export function listFavoriteItems(uid) {
	if (!uid) return []
	const key = KEYS.favorites(uid)
	const { items, changed } = normalizeItems(readJSON(key, []))
	if (changed) writeJSON(key, items)
	return items.sort((a, b) => b.createdAt - a.createdAt)
}

/** 只关心 id 集合时用它（isFavorite / 列表标记） */
export function listFavorites(uid) {
	return listFavoriteItems(uid).map((item) => item.id)
}

export function isFavorite(uid, id) {
	if (!uid || id === undefined || id === null) return false
	return listFavorites(uid).indexOf(String(id)) >= 0
}

/** 返回操作后的状态：true = 已收藏，false = 已取消 */
export function toggleFavorite(uid, id) {
	if (!uid || id === undefined || id === null) return false
	const key = KEYS.favorites(uid)
	const items = listFavoriteItems(uid)
	const target = String(id)
	const index = items.findIndex((item) => item.id === target)
	const nextFavorite = index < 0

	if (nextFavorite) items.unshift({ id: target, createdAt: Date.now() })
	else items.splice(index, 1)
	writeJSON(key, items)

	if (AUTH_MODE === 'http') {
		const call = nextFavorite ? addFavorite(target) : removeFavorite(target)
		call.catch((e) => {
			// 服务端失败：回滚本地，避免"看起来收藏了，换设备没有"
			const current = listFavoriteItems(uid)
			const currentIndex = current.findIndex((item) => item.id === target)
			if (nextFavorite && currentIndex >= 0) current.splice(currentIndex, 1)
			if (!nextFavorite && currentIndex < 0) current.unshift({ id: target, createdAt: Date.now() })
			writeJSON(key, current)
			toast((e && e.message) || '收藏同步失败')
		})
	}

	return nextFavorite
}

export function countFavorites(uid) {
	return listFavoriteItems(uid).length
}

/** 退出登录时用：整条键删掉，不是写成空数组 */
export function dropLocalFavorites(uid) {
	if (!uid) return
	remove(KEYS.favorites(uid))
}

/**
 * 删掉远端全部收藏并清本地。
 * local 模式只清本地；http 模式先清服务端，失败直接抛给调用方。
 */
export async function clearFavorites(uid) {
	if (!uid) return
	if (AUTH_MODE === 'http') await clearRemoteFavorites()
	writeJSON(KEYS.favorites(uid), [])
}

/**
 * 登录后把服务端收藏并回本地（并集，不删用户数据）。
 * local 模式直接返回；失败由调用方兜底。
 */
export async function syncFavorites(uid) {
	if (AUTH_MODE !== 'http' || !uid) return []
	const local = listFavorites(uid)
	const result = await fetchFavorites()
	const remote = remoteItems(result)
	const serverIds = remote.map((item) => item.id)

	// 服务端有时间的用服务端时间，本地独有的保留本地时间
	const byId = {}
	remote.forEach((item) => {
		byId[item.id] = item.createdAt
	})
	const localItems = listFavoriteItems(uid)
	localItems.forEach((item) => {
		if (!byId[item.id]) byId[item.id] = item.createdAt
	})
	const merged = Object.keys(byId)
		.map((id) => ({ id: id, createdAt: byId[id] }))
		.sort((a, b) => b.createdAt - a.createdAt)
	writeJSON(KEYS.favorites(uid), merged)

	// 本地有、服务端没有的，补传一次，完成 local -> http 的迁移
	const missing = local.filter((id) => serverIds.indexOf(id) < 0)
	for (const id of missing) {
		try {
			await addFavorite(id)
		} catch (e) {
			logWarn('[favorites] 补传失败 ' + id, e)
		}
	}
	return merged.map((item) => item.id)
}

/**
 * 进收藏 Tab 时用服务端数据覆盖本地缓存。
 * 与 syncFavorites 的区别：这里以服务端为准（真的解除收藏会消失），
 * 浏览器里残留的本地缓存不会复活已经删掉的收藏。
 */
export async function refreshFavoritesFromServer(uid) {
	if (AUTH_MODE !== 'http' || !uid) return listFavorites(uid)
	const result = await fetchFavorites()
	const items = remoteItems(result)
	writeJSON(KEYS.favorites(uid), items)
	return items.map((item) => item.id)
}

/** 服务端可能给 items（带时间）也可能只给 ids（老接口） */
function remoteItems(result) {
	if (result && Array.isArray(result.items)) {
		return result.items
			.map((item) => ({
				id: String(item && item.speciesId),
				createdAt: Number(item && item.createdAt) || Date.now()
			}))
			.filter((item) => item.id && item.id !== 'undefined')
			.sort((a, b) => b.createdAt - a.createdAt)
	}
	const ids = result && Array.isArray(result.ids) ? result.ids : []
	return ids.map((id) => ({ id: String(id), createdAt: Date.now() }))
}
