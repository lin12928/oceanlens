/**
 * Storage 读写封装。
 * - 所有键名集中在这里，避免不同页面各写各的字符串；
 * - 读失败/为空时返回调用方给的默认值，不让一个坏值把页面搞崩；
 * - 写入失败（例如超配额）返回 false，由业务自己决定是否降级。
 */

import { logWarn } from '@/utils/logger.js'

/** 游客（未登录）的历史缓存用这个伪 uid */
export const GUEST_UID = 'guest'

export const KEYS = {
	TOKEN: 'auth_token',
	USER: 'auth_user',
	REMEMBER: 'rememberLogin',
	USERS: 'cxk_users',
	CHAT_CONFIG: 'chat_config',
	/** "记住密码"的设备密钥（与密文分开存放，见 utils/secure-store.js） */
	DEVICE_KEY: 'device_key',
	/** 旧版全局历史键，只用于一次性迁移到游客键 */
	HISTORY_LEGACY: 'recognize_history',
	/** 首次启动隐私协议授权标记 ('1' 表示已同意) */
	PRIVACY_AGREED: 'privacy_agreed_v1',
	/** 离线/降级反馈本地缓存队列 */
	FEEDBACKS_LOCAL: 'cxk_feedbacks',
	/** 全局界面显示设置（字号缩放与纹理主题） */
	UI_SETTINGS: 'ui_settings_v1',
	/** 全局地理位置与海况场景持久化缓存 */
	LOCATION_SCENE: 'ocean_location_scene_v1',
	/** 识别历史按用户隔离：登录用户一条，游客一条 */
	history: (uid) => 'recognize_history:' + (uid || GUEST_UID),
	favorites: (uid) => 'favorites:' + uid,
	HISTORY_SYNCED: (uid) => 'recognitions_synced:' + uid
}

export function read(key, fallback = '') {
	try {
		const value = uni.getStorageSync(key)
		return value === '' || value === null || value === undefined ? fallback : value
	} catch (e) {
		logWarn('[storage] 读取失败 ' + key, e)
		return fallback
	}
}

export function write(key, value) {
	try {
		uni.setStorageSync(key, value)
		return true
	} catch (e) {
		logWarn('[storage] 写入失败 ' + key, e)
		return false
	}
}

export function remove(key) {
	try {
		uni.removeStorageSync(key)
	} catch (e) {
		logWarn('[storage] 删除失败 ' + key, e)
	}
}

export function has(key) {
	const value = read(key, null)
	return value !== null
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
