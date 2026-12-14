/**
 * 跨端免登设备身份（UUID v4）。
 * - 优先使用标准 Web Crypto API（crypto.randomUUID）；
 * - 局域网 HTTP 非安全上下文或部分小程序/App 运行时缺少 randomUUID 时，
 *   使用 getRandomValues / Math.random 构造 16 字节并按 RFC 4122 第 4 版规范置位；
 * - H5 优先读写 localStorage（同步可用），失败或非 H5 回落 uni.getStorageSync / setStorageSync，
 *   最后保留模块内内存兜底，确保无存储权限时不崩溃。
 */

export const DEVICE_ID_KEY = 'cxk_device_id_v1'

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

let cachedDeviceId = ''

function getCryptoObject() {
	if (typeof globalThis !== 'undefined' && globalThis.crypto) {
		return globalThis.crypto
	}
	if (typeof crypto !== 'undefined' && crypto) {
		return crypto
	}
	return null
}

/**
 * 生成标准 RFC 4122 UUID v4 字符串。
 */
export function createUuidV4() {
	const cryptoObj = getCryptoObject()
	if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
		try {
			const generated = cryptoObj.randomUUID()
			if (generated && UUID_V4_RE.test(generated)) {
				return generated.toLowerCase()
			}
		} catch (e) {
			// 非安全上下文或宿主限制时继续走字节构造降级
		}
	}

	const bytes = new Uint8Array(16)
	if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
		cryptoObj.getRandomValues(bytes)
	} else {
		for (let i = 0; i < 16; i++) {
			bytes[i] = Math.floor(Math.random() * 256)
		}
	}

	// RFC 4122 v4: 第 7 字节高 4 位固定为 0100（版本号 4），第 9 字节高 2 位固定为 10（变体）
	bytes[6] = (bytes[6] & 0x0f) | 0x40
	bytes[8] = (bytes[8] & 0x3f) | 0x80

	const hex = []
	for (let i = 0; i < 16; i++) {
		hex.push(bytes[i].toString(16).padStart(2, '0'))
	}
	return (
		hex.slice(0, 4).join('') +
		'-' +
		hex.slice(4, 6).join('') +
		'-' +
		hex.slice(6, 8).join('') +
		'-' +
		hex.slice(8, 10).join('') +
		'-' +
		hex.slice(10, 16).join('')
	)
}

function readStoredDeviceId() {
	if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') {
		try {
			const val = String(localStorage.getItem(DEVICE_ID_KEY) || '').trim()
			if (UUID_V4_RE.test(val)) return val
		} catch (e) {}
	}

	if (typeof uni !== 'undefined' && uni && typeof uni.getStorageSync === 'function') {
		try {
			const val = String(uni.getStorageSync(DEVICE_ID_KEY) || '').trim()
			if (UUID_V4_RE.test(val)) return val
		} catch (e) {}
	}

	return UUID_V4_RE.test(cachedDeviceId) ? cachedDeviceId : ''
}

function writeStoredDeviceId(id) {
	cachedDeviceId = id

	if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.setItem === 'function') {
		try {
			localStorage.setItem(DEVICE_ID_KEY, id)
			return
		} catch (e) {}
	}

	if (typeof uni !== 'undefined' && uni && typeof uni.setStorageSync === 'function') {
		try {
			uni.setStorageSync(DEVICE_ID_KEY, id)
		} catch (e) {}
	}
}

/**
 * 确保当前设备拥有合法的 UUID v4；传入 force=true 可强制刷新并持久化新设备标识。
 */
export function ensureDeviceId(force = false) {
	if (!force) {
		if (UUID_V4_RE.test(cachedDeviceId)) return cachedDeviceId
		const stored = readStoredDeviceId()
		if (stored) {
			cachedDeviceId = stored
			return stored
		}
	}
	const nextId = createUuidV4()
	writeStoredDeviceId(nextId)
	return nextId
}

/**
 * 读取当前设备标识（不存在时自动生成）。
 */
export function getDeviceId() {
	return ensureDeviceId(false)
}

/**
 * 脱敏展示设备标识（前 4 位 + **** + 后 4 位）。
 */
export function maskDeviceId(id) {
	const raw = String(id || '').trim()
	if (!raw) return ''
	if (raw.length > 8) {
		return raw.slice(0, 4) + '****' + raw.slice(-4)
	}
	if (raw.length <= 4) {
		return raw.slice(0, 1) + '****'
	}
	return raw.slice(0, 2) + '****' + raw.slice(-2)
}
