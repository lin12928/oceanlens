import { defineStore } from 'pinia'
import { KEYS, readJSON, writeJSON } from '@/utils/storage.js'
import { fetchCoastalContext } from '@/api/geo.js'
import { resolveMediaUrl } from '@/api/species.js'

/**
 * 热门沿海预设观测点：首次定位被拒、电脑无 GPS 或非 HTTPS H5 环境下，
 * 允许用户一键切换真实沿海坐标，确保海况、潮汐与生态推荐始终流畅可用。
 */
export const COASTAL_PRESETS = [
	{ id: 'luoyang', name: '泉州洛阳桥红树林', region: '泉州洛江', lat: 24.957, lng: 118.674, datum: 'WGS84', spotId: 1 },
	{ id: 'shishi', name: '石狮六胜塔与石湖港', region: '泉州石狮', lat: 24.817, lng: 118.705, datum: 'WGS84', spotId: 2 },
	{ id: 'xiamen', name: '厦门五缘湾红树林', region: '厦门湖里', lat: 24.5305, lng: 118.181, datum: 'WGS84', spotId: 7 },
	{ id: 'pingtan', name: '平潭坛南湾蓝眼泪', region: '福州平潭', lat: 25.456, lng: 119.774, datum: 'WGS84', spotId: 9 },
	{ id: 'xiapu', name: '宁德霞浦北岐滩涂', region: '宁德霞浦', lat: 26.883, lng: 120.032, datum: 'WGS84', spotId: 11 },
	{ id: 'dongshan', name: '漳州东山马銮湾', region: '漳州东山', lat: 23.712, lng: 117.486, datum: 'WGS84', spotId: 12 },
	{ id: 'qingdao', name: '青岛栈桥海岸', region: '青岛市南', lat: 36.0607, lng: 120.3192, datum: 'WGS84', spotId: null },
	{ id: 'sanya', name: '三亚亚龙湾珊瑚礁', region: '三亚吉阳', lat: 18.2035, lng: 109.6395, datum: 'WGS84', spotId: null }
]

const DEFAULT_PRESET = COASTAL_PRESETS[0]
const REFRESH_TTL_MS = 8 * 60 * 1000

function normalizeRecommendedSpecies(list) {
	if (!Array.isArray(list)) return []
	return list.map((item) => {
		const copy = Object.assign({}, item)
		if (copy.image) copy.image = resolveMediaUrl(copy.image)
		if (copy.thumb) copy.thumb = resolveMediaUrl(copy.thumb)
		return copy
	})
}

function normalizeDbSpots(list) {
	if (!Array.isArray(list)) return []
	return list.map((spot) => {
		const copy = Object.assign({}, spot)
		if (copy.image) copy.image = resolveMediaUrl(copy.image)
		return copy
	})
}

/**
 * 跨端获取当前 GPS 坐标：
 * - APP-PLUS 使用系统原生定位 uni.getLocation({ type: 'wgs84' })，不依赖第三方 Maps/高德原生 SDK，
 *   避免未配置高德 Android Key 时弹出「打包时未添加maps模块」，显式标记 datum = 'WGS84' 由后端精确纠偏一次；
 * - H5 优先标准浏览器 geolocation（WGS84），标记 datum = 'WGS84'；
 * - 任何失败或拒绝授权均返回 { ok: false, reason }，交由调用方优雅降级。
 */
function acquireDeviceCoords() {
	return new Promise((resolve) => {
		// #ifdef APP-PLUS
		uni.getLocation({
			type: 'wgs84',
			isHighAccuracy: true,
			success: (res) => {
				const lat = Number(res && res.latitude)
				const lng = Number(res && res.longitude)
				if (Number.isFinite(lat) && Number.isFinite(lng) && (Math.abs(lat) > 1e-6 || Math.abs(lng) > 1e-6)) {
					resolve({ ok: true, lat, lng, datum: 'WGS84', source: 'gps' })
				} else {
					resolve({ ok: false, reason: '未获取到有效 GPS 坐标' })
				}
			},
			fail: (err) => {
				resolve({ ok: false, reason: (err && err.errMsg) || '定位权限未开启或信号弱' })
			}
		})
		return
		// #endif

		// #ifdef H5
		if (typeof navigator !== 'undefined' && navigator.geolocation) {
			navigator.geolocation.getCurrentPosition(
				(pos) => {
					const lat = Number(pos && pos.coords && pos.coords.latitude)
					const lng = Number(pos && pos.coords && pos.coords.longitude)
					if (Number.isFinite(lat) && Number.isFinite(lng) && (Math.abs(lat) > 1e-6 || Math.abs(lng) > 1e-6)) {
						resolve({ ok: true, lat, lng, datum: 'WGS84', source: 'gps' })
					} else {
						resolve({ ok: false, reason: '浏览器返回的坐标无效' })
					}
				},
				(err) => {
					let reason = '浏览器未授权定位（非 HTTPS 环境下可手动选观测点）'
					if (err && err.code === 1) reason = '已拒绝定位授权，可手动切换海岸观测点'
					else if (err && err.code === 3) reason = '浏览器定位超时，已保留当前观测点'
					resolve({ ok: false, reason })
				},
				{ enableHighAccuracy: true, timeout: 6500, maximumAge: 60000 }
			)
			return
		}
		// #endif

		// #ifndef APP-PLUS
		if (typeof uni !== 'undefined' && typeof uni.getLocation === 'function') {
			uni.getLocation({
				type: 'wgs84',
				success: (res) => {
					const lat = Number(res && res.latitude)
					const lng = Number(res && res.longitude)
					if (Number.isFinite(lat) && Number.isFinite(lng) && (Math.abs(lat) > 1e-6 || Math.abs(lng) > 1e-6)) {
						resolve({ ok: true, lat, lng, datum: 'WGS84', source: 'gps' })
					} else {
						resolve({ ok: false, reason: '未获取到有效坐标' })
					}
				},
				fail: () => resolve({ ok: false, reason: '定位暂不可用，可手动切换沿海观测点' })
			})
		} else {
			resolve({ ok: false, reason: '当前环境不支持自动定位，可手动选择沿海观测点' })
		}
		// #endif
	})
}

export const useLocationStore = defineStore('location', {
	state: () => ({
		initialized: false,
		loading: false,
		locating: false,
		lat: DEFAULT_PRESET.lat,
		lng: DEFAULT_PRESET.lng,
		datum: DEFAULT_PRESET.datum,
		label: DEFAULT_PRESET.name,
		source: 'preset', // 'gps' | 'manual' | 'preset'
		spotId: DEFAULT_PRESET.spotId,
		gpsTip: '',
		errorMsg: '',
		aiLinkEnabled: true,
		context: null,
		lastFetchedAt: 0,
		_reqSeq: 0
	}),

	getters: {
		presets: () => COASTAL_PRESETS,
		displayLocation(state) {
			if (state.source === 'manual' || state.source === 'preset') {
				if (state.label) return state.label
			}
			if (state.context && state.context.location && state.context.location.displayName) {
				return state.context.location.displayName
			}
			return state.label || '泉州洛阳桥红树林'
		},
		weatherNow(state) {
			return (state.context && state.context.weather && state.context.weather.now) || null
		},
		warnings(state) {
			return (state.context && state.context.weather && Array.isArray(state.context.weather.warnings))
				? state.context.weather.warnings
				: []
		},
		suitability(state) {
			return (state.context && state.context.suitability) || null
		},
		tide(state) {
			return (state.context && state.context.tide) || null
		},
		nearestSpot(state) {
			return (state.context && state.context.nearestSpot) || null
		},
		recommendedSpecies(state) {
			return (state.context && Array.isArray(state.context.recommendedSpecies))
				? state.context.recommendedSpecies
				: []
		},
		shortWeatherText() {
			const now = this.weatherNow
			if (!now) return ''
			const parts = []
			if (now.text) parts.push(now.text)
			if (now.temp !== '') parts.push(now.temp + '℃')
			if (now.windScale) parts.push((now.windDir || '海风') + now.windScale + '级')
			return parts.join(' · ')
		},
		/** 供 AI 问答与搜图识别附带的精简地理上下文（受 aiLinkEnabled 开关控制） */
		aiGeoPayload(state) {
			if (!state.aiLinkEnabled) return null
			if (!Number.isFinite(Number(state.lat)) || !Number.isFinite(Number(state.lng))) return null
			return {
				lat: Number(state.lat),
				lng: Number(state.lng),
				datum: state.datum || 'WGS84',
				label: this.displayLocation,
				spotId: state.spotId || (state.context && state.context.nearestSpot && state.context.nearestSpot.distanceM <= 50000 ? state.context.nearestSpot.id : null)
			}
		}
	},

	actions: {
		loadSaved() {
			if (this.initialized) return
			const saved = readJSON(KEYS.LOCATION_SCENE, null)
			if (saved && typeof saved === 'object') {
				const lat = Number(saved.lat)
				const lng = Number(saved.lng)
				if (Number.isFinite(lat) && Number.isFinite(lng) && (Math.abs(lat) > 1e-6 || Math.abs(lng) > 1e-6)) {
					this.lat = lat
					this.lng = lng
					this.datum = saved.datum === 'GCJ02' ? 'GCJ02' : 'WGS84'
					this.label = String(saved.label || '').trim() || DEFAULT_PRESET.name
					this.source = saved.source === 'gps' || saved.source === 'manual' ? saved.source : 'preset'
					this.spotId = saved.spotId || null
				}
				if (typeof saved.aiLinkEnabled === 'boolean') {
					this.aiLinkEnabled = saved.aiLinkEnabled
				}
			}
			this.initialized = true
		},

		persist() {
			writeJSON(KEYS.LOCATION_SCENE, {
				lat: this.lat,
				lng: this.lng,
				datum: this.datum,
				label: this.label,
				source: this.source,
				spotId: this.spotId,
				aiLinkEnabled: this.aiLinkEnabled
			})
		},

		setAiLinkEnabled(enabled) {
			this.aiLinkEnabled = Boolean(enabled)
			this.persist()
		},

		/** 确保首页/识别页/问答页打开时已有最新场景上下文（8 分钟内复用缓存不重复刷接口） */
		async ensureContext(force = false) {
			this.loadSaved()
			if (!force && this.context && Date.now() - this.lastFetchedAt < REFRESH_TTL_MS) {
				return this.context
			}
			return this.refreshContext()
		},

		async refreshContext(limit = 8) {
			this.loadSaved()
			const seq = ++this._reqSeq
			this.loading = true
			this.errorMsg = ''
			try {
				const data = await fetchCoastalContext({
					lat: this.lat,
					lng: this.lng,
					datum: this.datum,
					limit
				})
				if (seq !== this._reqSeq) return this.context
				if (data && typeof data === 'object') {
					const normalized = Object.assign({}, data, {
						recommendedSpecies: normalizeRecommendedSpecies(data.recommendedSpecies),
						nearbyDbSpots: normalizeDbSpots(data.nearbyDbSpots)
					})
					if (normalized.nearestSpot && normalized.nearestSpot.image) {
						normalized.nearestSpot = Object.assign({}, normalized.nearestSpot, {
							image: resolveMediaUrl(normalized.nearestSpot.image)
						})
					}
					this.context = normalized
					this.lastFetchedAt = Date.now()
					if (this.source === 'gps' && normalized.location && normalized.location.displayName) {
						this.label = normalized.location.displayName
						this.persist()
					}
				}
				return this.context
			} catch (err) {
				if (seq !== this._reqSeq) return this.context
				this.errorMsg = (err && err.message) || '海况与地理场景暂不可用'
				return null
			} finally {
				if (seq === this._reqSeq) {
					this.loading = false
				}
			}
		},

		/** 主动触发 GPS 定位；失败时优雅保留当前点并提示手动切换 */
		async locateByGps() {
			this.loadSaved()
			this.locating = true
			this.gpsTip = ''
			try {
				const res = await acquireDeviceCoords()
				if (res.ok) {
					this.lat = res.lat
					this.lng = res.lng
					this.datum = res.datum
					this.source = 'gps'
					this.label = '正在解析当前位置…'
					this.spotId = null
					this.gpsTip = ''
					this.persist()
					await this.refreshContext()
					return { ok: true }
				}
				this.gpsTip = res.reason || '无法获取定位，可一键选择沿海预设观测点'
				if (!this.context) {
					await this.refreshContext()
				}
				return { ok: false, reason: this.gpsTip }
			} finally {
				this.locating = false
			}
		},

		/** 手动选择某个预设海岸观测点、高德搜索地标或数据库观察点 */
		async selectLocation({ lat, lng, datum = 'WGS84', label = '', source = 'manual', spotId = null }) {
			const nLat = Number(lat)
			const nLng = Number(lng)
			if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return null
			this.loadSaved()
			this.lat = nLat
			this.lng = nLng
			this.datum = datum === 'GCJ02' ? 'GCJ02' : 'WGS84'
			this.label = String(label || '').trim() || '自定义海岸点'
			this.source = source
			this.spotId = spotId || null
			this.gpsTip = ''
			this.persist()
			return this.refreshContext()
		}
	}
})
