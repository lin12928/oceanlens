import { AUTH_MODE } from '@/config/app.js'
import { GUEST_UID, KEYS, read, readJSON, remove, write, writeJSON } from '@/utils/storage.js'
import {
	fetchRecognitions,
	createRecognition,
	deleteRecognition,
	clearRecognitions
} from '@/api/user.js'
import { logWarn } from '@/utils/logger.js'

/**
 * 识别历史：本地缓存 + 服务端两条路。
 *
 * - 本地缓存按用户隔离：已登录用 recognize_history:<uid>，游客用 recognize_history:guest；
 * - 页面只调这里，不自己读写 Storage；
 * - local 模式本地就是数据库；http 模式本地当缓存，写入后异步同步服务端。
 */
const MAX_LOCAL = 10
const MAX_THUMB = 48 * 1024

function historyKey(uid) {
	return KEYS.history(uid || GUEST_UID)
}

/**
 * 旧版把所有人共用一条 recognize_history，这里一次性迁到游客键。
 * 只迁一次：迁完删掉旧键，之后每个人各读各的。
 */
function migrateLegacyHistory() {
	if (!read(KEYS.HISTORY_LEGACY, null)) return
	const legacy = readJSON(KEYS.HISTORY_LEGACY, null)
	const guestKey = historyKey(GUEST_UID)
	const existing = readJSON(guestKey, [])
	if (Array.isArray(legacy) && legacy.length > 0 && (!Array.isArray(existing) || existing.length === 0)) {
		writeJSON(guestKey, legacy)
	}
	remove(KEYS.HISTORY_LEGACY)
}

/** 旧记录只有 time 字符串，统一补成 createdAt 时间戳；解析不出来就用当前时间 */
function normalizeRecord(raw) {
	if (!raw || typeof raw !== 'object') return null
	const record = Object.assign({}, raw)
	if (!record.createdAt) {
		const parsed = record.time ? new Date(record.time).getTime() : NaN
		record.createdAt = Number.isNaN(parsed) ? Date.now() : parsed
	}
	delete record.time
	return record
}

function normalizeList(raw) {
	if (!Array.isArray(raw)) return { list: [], changed: false }
	let changed = false
	const list = []
	raw.forEach((item) => {
		const record = normalizeRecord(item)
		if (!record) {
			changed = true
			return
		}
		if (!item.createdAt || item.time) changed = true
		list.push(record)
	})
	return { list, changed }
}

export function readLocalHistory(uid) {
	migrateLegacyHistory()
	const { list, changed } = normalizeList(readJSON(historyKey(uid), []))
	// 迁移过的旧结构顺手写回，下次就不用再算一遍
	if (changed) writeJSON(historyKey(uid), list)
	return list
}

export function writeLocalHistory(uid, list) {
	return writeJSON(historyKey(uid), Array.isArray(list) ? list : [])
}

export function countLocalHistory(uid) {
	return readLocalHistory(uid).length
}

/**
 * 写入 Storage：超配额时逐级降级（先丢原图 base64，再只留最近 5 条），
 * 避免一次写入失败导致识别结果直接丢掉。
 */
function writeWithFallback(key, list) {
	const plans = [
		{ data: list, tip: '' },
		{ data: list.map((item) => Object.assign({}, item, { base64Data: '' })), tip: '存储空间不足，已仅保留缩略图' },
		{
			data: list.slice(0, 5).map((item) => Object.assign({}, item, { base64Data: '' })),
			tip: '存储空间不足，已清理旧记录'
		}
	]
	for (let i = 0; i < plans.length; i++) {
		const written = write(key, plans[i].data)
		if (written) return { ok: true, tip: plans[i].tip }
	}
	return { ok: false, tip: '' }
}

/**
 * 新增一条识别记录：本地写入 + 超配额降级 + http 模式上报服务端。
 * 返回 { record, ok, tip, cloudError }，页面据此决定提示文案。
 */
export async function addRecord(uid, record) {
	const normalized = normalizeRecord(
		Object.assign({ id: Date.now(), createdAt: Date.now() }, record)
	)
	const list = readLocalHistory(uid)
	list.unshift(normalized)
	const saved = writeWithFallback(historyKey(uid), list.slice(0, MAX_LOCAL))

	const result = { record: normalized, ok: saved.ok, tip: saved.tip, cloudError: null }
	if (AUTH_MODE !== 'http') return result

	const owner = uid && uid !== GUEST_UID ? uid : ''
	if (!owner) return result

	const thumb = normalized.thumb && normalized.thumb.length <= MAX_THUMB ? normalized.thumb : ''
	try {
		await createRecognition({
			clientId: String(normalized.id),
			speciesId: normalized.resultId ? String(normalized.resultId) : '',
			speciesName: String(normalized.resultName || '未知物种').slice(0, 40),
			score: String(normalized.resultScore || ''),
			thumb: thumb
		})
	} catch (e) {
		result.cloudError = e
	}
	return result
}

export function removeLocalHistory(uid, id) {
	const list = readLocalHistory(uid).filter((item) => String(item.id) !== String(id))
	writeLocalHistory(uid, list)
	return list
}

export function clearLocalHistory(uid) {
	writeLocalHistory(uid, [])
}

/** 退出登录时用：整条键删掉，不是写成空数组（http 模式下本地只是缓存） */
export function dropLocalHistory(uid) {
	remove(historyKey(uid))
}

/** 服务端记录直接用服务端时间戳，本机拿不到就退回当前时间 */
export function mapServerItem(item) {
	const stamp = Number(item && item.createdAt)
	return {
		id: item.id,
		serverId: item.id,
		thumb: item.thumb || '',
		imagePath: '',
		base64Data: '',
		createdAt: Number.isNaN(stamp) ? Date.now() : stamp,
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

	const local = readLocalHistory(uid).slice(0, MAX_LOCAL)
	let success = 0
	for (const item of local) {
		const thumb = item.thumb && item.thumb.length <= MAX_THUMB ? item.thumb : ''
		try {
			await createRecognition({
				clientId: String(item.id),
				speciesId: item.resultId ? String(item.resultId) : '',
				speciesName: String(item.resultName || '未知物种').slice(0, 40),
				score: String(item.resultScore || ''),
				thumb: thumb
			})
			success++
		} catch (e) {
			logWarn('[recognitions] 迁移失败 ' + item.id, e)
		}
	}

	if (success === local.length) write(flagKey, true)
	return success
}

/** 删一条：服务端记录走接口，本机记录改本地缓存 */
export async function removeHistoryItem(uid, item) {
	if (item && item.serverId) {
		await deleteRecognition(item.serverId)
		return
	}
	removeLocalHistory(uid, item ? item.id : '')
}

/** 清空：http 模式连服务端一起清，本地缓存总是清掉 */
export async function clearHistory(uid, serverMode) {
	if (serverMode) await clearRecognitions()
	clearLocalHistory(uid)
}
