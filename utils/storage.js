/**
 * Storage 读写封装。
 * - 所有键名集中在这里，避免不同页面各写各的字符串；
 * - 读失败/为空时返回调用方给的默认值，不让一个坏值把页面搞崩；
 * - 写入失败（例如超配额）返回 false，由业务自己决定是否降级。
 */
export const KEYS = {
	TOKEN: 'auth_token',
	USER: 'auth_user',
	REMEMBER: 'rememberLogin',
	USERS: 'cxk_users',
	HISTORY: 'recognize_history',
	CHAT_CONFIG: 'chat_config',
	BAIDU_TOKEN: 'baidu_access_token',
	BAIDU_TOKEN_TIME: 'baidu_token_time',
	favorites: (uid) => 'favorites:' + uid,
	HISTORY_SYNCED: (uid) => 'recognitions_synced:' + uid
}

export function read(key, fallback = '') {
	try {
		const value = uni.getStorageSync(key)
		return value === '' || value === null || value === undefined ? fallback : value
	} catch (e) {
		console.warn('[storage] 读取失败:', key, e)
		return fallback
	}
}

export function write(key, value) {
	try {
		uni.setStorageSync(key, value)
		return true
	} catch (e) {
		console.warn('[storage] 写入失败:', key, e)
		return false
	}
}

export function remove(key) {
	try {
		uni.removeStorageSync(key)
	} catch (e) {
		console.warn('[storage] 删除失败:', key, e)
	}
}

export function readJSON(key, fallback = null) {
	const value = read(key, null)
	if (value === null) return fallback
	if (typeof value === 'object') return value
	if (typeof value === 'string') {
		try {
			return JSON.parse(value)
		} catch (e) {
			return fallback
		}
	}
	return fallback
}

export function writeJSON(key, value) {
	return write(key, value)
}

export function removeMany(keys) {
	(keys || []).forEach(remove)
}
