import { AUTH_MODE } from '@/config/app.js'
import { KEYS, read, readJSON, writeJSON, write } from '@/utils/storage.js'
import {
	fetchRecognitions,
	createRecognition,
	deleteRecognition,
	clearRecognitions
} from '@/api/user.js'

/**
 * 识别历史：本地 Storage + 服务端双模式。
 * local 模式完全沿用原逻辑；http 模式把结果 + 240px 缩略图同步到后端。
 */
const MAX_LOCAL = 10
const MAX_THUMB = 48 * 1024

export function readLocalHistory() {
	const list = readJSON(KEYS.HISTORY, [])
	return Array.isArray(list) ? list : []
}

export function writeLocalHistory(list) {
	return writeJSON(KEYS.HISTORY, Array.isArray(list) ? list : [])
}

export function addLocalHistory(record) {
	const list = readLocalHistory()
	list.unshift(record)
	writeLocalHistory(list.slice(0, MAX_LOCAL))
	return record
}

export function removeLocalHistory(id) {
	const list = readLocalHistory().filter((item) => String(item.id) !== String(id))
	writeLocalHistory(list)
	return list
}

export function clearLocalHistory() {
	writeLocalHistory([])
}

export function formatTime(value) {
	const date = value ? new Date(value) : new Date()
	if (Number.isNaN(date.getTime())) return String(value || '')
	const pad = (n) => (n < 10 ? '0' + n : '' + n)
	return date.getFullYear() + '/' + pad(date.getMonth() + 1) + '/' + pad(date.getDate()) +
		' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}

export function mapServerItem(item) {
	return {
		id: item.id,
		serverId: item.id,
		thumb: item.thumb || '',
		imagePath: '',
		base64Data: '',
		time: formatTime(item.createdAt),
		resultId: item.speciesId || '',
		resultName: item.speciesName || '',
		resultScore: item.score || ''
	}
}

export async function fetchServerHistory(limit = 20) {
	const result = await fetchRecognitions(limit)
	return (result && Array.isArray(result.items) ? result.items : []).map(mapServerItem)
}

/**
 * 旧本地历史一次性上传到服务端。
 * 用 clientId = 本地 id 保证幂等；全部成功才写标记，失败下次重试。
 */
export async function syncHistory(uid) {
	if (AUTH_MODE !== 'http' || !uid) return 0
	const flagKey = KEYS.HISTORY_SYNCED(uid)
	if (read(flagKey, false)) return 0

	const local = readLocalHistory().slice(0, MAX_LOCAL)
	let success = 0
	for (const item of local) {
		const speciesName = String(item.resultName || '未知物种').slice(0, 40)
		const thumb = item.thumb && item.thumb.length <= MAX_THUMB ? item.thumb : ''
		try {
			await createRecognition({
				clientId: String(item.id),
				speciesId: item.resultId ? String(item.resultId) : '',
				speciesName: speciesName,
				score: String(item.resultScore || ''),
				thumb: thumb
			})
			success++
		} catch (e) {
			console.warn('[recognitions] 迁移失败:', item.id, e)
		}
	}

	if (success === local.length) write(flagKey, true)
	return success
}

/** 服务端记录删除；local 记录走 removeLocalHistory */
export async function removeHistoryItem(item) {
	if (item && item.serverId) {
		await deleteRecognition(item.serverId)
		return
	}
	removeLocalHistory(item ? item.id : '')
}

export async function clearHistory(serverMode) {
	if (serverMode) await clearRecognitions()
	clearLocalHistory()
}
