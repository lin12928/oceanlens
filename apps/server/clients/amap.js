const config = require('../config')
const geo = require('../services/geo')
const { logError, describeNetworkError } = require('../core/http')
const { createTtlCache } = require('../core/ttl-cache')

const AMAP_BASE = 'https://restapi.amap.com'
const DEFAULT_COASTAL_KEYWORDS = '海滩|湿地|赶海|海洋馆|礁石|渔港'

// 分层缓存：逆地理 30 分钟，周边/关键字搜索 12 分钟，路线耗时 15 分钟；降级结果仅短缓存 45 秒避免打爆上游
const REGEO_TTL_MS = 30 * 60 * 1000
const POI_TTL_MS = 12 * 60 * 1000
const ROUTE_TTL_MS = 15 * 60 * 1000
const DEGRADED_TTL_MS = 45 * 1000

const cache = createTtlCache({ maxEntries: 300 })

// ===================== WGS-84 <-> GCJ-02 纯数学坐标转换 =====================
const PI = Math.PI
const AXIS_A = 6378245.0
const EE = 0.00669342162296594323

function outOfChina(lat, lng) {
	return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271
}

function transformLat(x, y) {
	let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
	ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0
	ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0
	ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0
	return ret
}

function transformLng(x, y) {
	let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
	ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0
	ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0
	ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0
	return ret
}

function deltaOffset(lat, lng) {
	let dLat = transformLat(lng - 105.0, lat - 35.0)
	let dLng = transformLng(lng - 105.0, lat - 35.0)
	const radLat = (lat / 180.0) * PI
	let magic = Math.sin(radLat)
	magic = 1 - EE * magic * magic
	const sqrtMagic = Math.sqrt(magic)
	dLat = (dLat * 180.0) / (((AXIS_A * (1 - EE)) / (magic * sqrtMagic)) * PI)
	dLng = (dLng * 180.0) / ((AXIS_A / sqrtMagic) * Math.cos(radLat) * PI)
	return { dLat, dLng }
}

function roundCoord(n) {
	return Number(Number(n).toFixed(6))
}

/** WGS-84 转 GCJ-02（仅在中国境内做纠偏，绝不对同一坐标二次转换）。 */
function wgs84ToGcj02(lat, lng) {
	if (outOfChina(lat, lng)) {
		return { lat: roundCoord(lat), lng: roundCoord(lng) }
	}
	const { dLat, dLng } = deltaOffset(lat, lng)
	return {
		lat: roundCoord(lat + dLat),
		lng: roundCoord(lng + dLng)
	}
}

/** GCJ-02 转 WGS-84（采用一次迭代反算，精度约亚米级）。 */
function gcj02ToWgs84(lat, lng) {
	if (outOfChina(lat, lng)) {
		return { lat: roundCoord(lat), lng: roundCoord(lng) }
	}
	const { dLat, dLng } = deltaOffset(lat, lng)
	return {
		lat: roundCoord(lat - dLat),
		lng: roundCoord(lng - dLng)
	}
}

function normalizeDatum(rawDatum) {
	const text = String(rawDatum || 'WGS84').trim().toUpperCase()
	if (text === 'GCJ02' || text === 'GCJ-02') return 'GCJ02'
	if (text === 'WGS84' || text === 'WGS-84' || text === '') return 'WGS84'
	return null
}

/**
 * 严格校验经纬度并同时产出一套无二次纠偏的 { wgs84, gcj02 } 坐标对。
 * 严格拒绝空字符串、非数字与 (0, 0)（防止掉入几内亚湾）。
 */
function parseGeoCoords(rawLat, rawLng, rawDatum = 'WGS84') {
	const check = geo.validateCoords(rawLat, rawLng)
	const datum = normalizeDatum(rawDatum)
	const errors = check.errors.slice()

	if (!datum) {
		errors.push({ field: 'datum', message: '坐标基准仅支持 WGS84 或 GCJ02' })
	}
	if (check.valid && Math.abs(check.lat) < 1e-6 && Math.abs(check.lng) < 1e-6) {
		errors.push({ field: 'lat', message: '坐标不能为无效原点 (0, 0)' })
	}
	if (errors.length > 0) {
		return { valid: false, errors }
	}

	const inputLat = roundCoord(check.lat)
	const inputLng = roundCoord(check.lng)
	const wgs84 = datum === 'GCJ02' ? gcj02ToWgs84(inputLat, inputLng) : { lat: inputLat, lng: inputLng }
	const gcj02 = datum === 'WGS84' ? wgs84ToGcj02(inputLat, inputLng) : { lat: inputLat, lng: inputLng }

	return {
		valid: true,
		datum,
		wgs84,
		gcj02
	}
}

function getApiKey() {
	return String(process.env.AMAP_API_KEY || config.AMAP_API_KEY || '').trim()
}

function isConfigured() {
	return Boolean(getApiKey())
}

function getTimeoutMs() {
	const val = Number(process.env.GEO_TIMEOUT_MS || config.GEO_TIMEOUT_MS)
	return Number.isFinite(val) && val >= 1000 ? Math.min(20000, Math.round(val)) : 8000
}

function safeStr(val) {
	if (Array.isArray(val)) return safeStr(val[0])
	if (val === null || val === undefined) return ''
	return String(val).trim()
}

function toHttpsUrl(url) {
	const text = safeStr(url)
	if (!text) return ''
	if (text.startsWith('http://')) return 'https://' + text.slice(7)
	if (text.startsWith('https://')) return text
	return ''
}

function buildNavUrls(gcjLat, gcjLng, name) {
	const label = encodeURIComponent(safeStr(name) || '观海目标点')
	const pos = `${roundCoord(gcjLng)},${roundCoord(gcjLat)}`
	return {
		webUrl: `https://uri.amap.com/marker?position=${pos}&name=${label}&coordinate=gaode&callnative=1`,
		androidUri: `androidamap://viewMap?sourceApplication=OceanLens&poiname=${label}&lat=${roundCoord(gcjLat)}&lon=${roundCoord(gcjLng)}&dev=0`
	}
}

function parseAmapLocation(locStr) {
	const parts = safeStr(locStr).split(',')
	if (parts.length !== 2) return null
	const lng = geo.parseCoordinate(parts[0])
	const lat = geo.parseCoordinate(parts[1])
	if (!geo.isValidLatitude(lat) || !geo.isValidLongitude(lng)) return null
	if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return null
	return {
		gcj02: { lat: roundCoord(lat), lng: roundCoord(lng) },
		wgs84: gcj02ToWgs84(lat, lng)
	}
}

function normalizePoi(raw, originWgs84) {
	if (!raw || typeof raw !== 'object') return null
	const name = safeStr(raw.name)
	if (!name) return null
	const loc = parseAmapLocation(raw.location)
	if (!loc) return null

	const rawPhotos = Array.isArray(raw.photos) ? raw.photos : []
	const photos = rawPhotos
		.map((item) => toHttpsUrl(item && item.url))
		.filter(Boolean)
		.slice(0, 4)

	const business = raw.business && typeof raw.business === 'object' ? raw.business : {}
	const openTime = safeStr(business.opentime_today || business.opentime_week)
	const rating = safeStr(business.rating)
	const tel = safeStr(business.tel)
	const tag = safeStr(business.tag || business.keytag)

	let distanceM = Number(raw.distance)
	if (!Number.isFinite(distanceM) || distanceM < 0) {
		distanceM = originWgs84
			? geo.haversineDistanceMeters(originWgs84.lat, originWgs84.lng, loc.wgs84.lat, loc.wgs84.lng)
			: null
	} else {
		distanceM = Math.round(distanceM)
	}

	return {
		id: safeStr(raw.id),
		name,
		type: safeStr(raw.type).split(';')[0] || '海岸生态点',
		address: safeStr(raw.address) || [safeStr(raw.pname), safeStr(raw.cityname), safeStr(raw.adname)].filter(Boolean).join(''),
		province: safeStr(raw.pname),
		city: safeStr(raw.cityname),
		district: safeStr(raw.adname),
		distanceM,
		gcj02: loc.gcj02,
		wgs84: loc.wgs84,
		openTime,
		rating,
		tel,
		tag,
		photo: photos[0] || '',
		photos,
		nav: buildNavUrls(loc.gcj02.lat, loc.gcj02.lng, name)
	}
}

async function fetchAmapJson(pathname, paramsObj) {
	const key = getApiKey()
	if (!key) {
		return { ok: false, reason: '未配置高德 Web 服务密钥（AMAP_API_KEY）' }
	}

	const query = new URLSearchParams()
	query.set('key', key)
	for (const [k, v] of Object.entries(paramsObj || {})) {
		if (v !== undefined && v !== null && String(v).trim() !== '') {
			query.set(k, String(v).trim())
		}
	}

	const url = `${AMAP_BASE}${pathname}?${query.toString()}`
	try {
		const res = await fetch(url, {
			method: 'GET',
			signal: AbortSignal.timeout(getTimeoutMs())
		})
		const text = await res.text()
		let json = null
		try {
			json = JSON.parse(text)
		} catch (e) {
			json = null
		}
		if (!res.ok || !json) {
			logError(`[amap] ${pathname} HTTP ${res.status}`)
			return { ok: false, reason: `高德服务暂不可用（HTTP ${res.status}）` }
		}
		if (String(json.status) !== '1') {
			const infocode = safeStr(json.infocode)
			const info = safeStr(json.info)
			logError(`[amap] ${pathname} status=${json.status} infocode=${infocode} info=${info}`)
			return {
				ok: false,
				reason: info ? `高德接口返回异常：${info}（${infocode || 'ERR'}）` : '高德接口返回异常'
			}
		}
		return { ok: true, json }
	} catch (error) {
		const msg = describeNetworkError(error)
		logError(`[amap] ${pathname} 请求失败：${msg}`)
		return { ok: false, reason: `高德服务请求失败：${msg}` }
	}
}

function resolveDegradedTtl(result, normalTtl) {
	return result && result.degraded ? DEGRADED_TTL_MS : normalTtl
}

/**
 * 逆地理编码：输入任意 WGS84/GCJ02 坐标，返回省市/区县/街道与规范化地区名。
 */
async function regeo(rawLat, rawLng, rawDatum = 'WGS84') {
	const parsed = parseGeoCoords(rawLat, rawLng, rawDatum)
	if (!parsed.valid) {
		return { degraded: true, reason: parsed.errors[0].message, data: null, cacheHit: false }
	}

	const gcj = parsed.gcj02
	const cacheKey = `regeo:${gcj.lat.toFixed(4)},${gcj.lng.toFixed(4)}`
	const { value, cacheHit } = await cache.getOrFetch(
		cacheKey,
		REGEO_TTL_MS,
		async () => {
			const res = await fetchAmapJson('/v3/geocode/regeo', {
				location: `${gcj.lng.toFixed(6)},${gcj.lat.toFixed(6)}`,
				extensions: 'base'
			})
			if (!res.ok) {
				return { degraded: true, reason: res.reason, data: null }
			}
			const regeocode = (res.json && res.json.regeocode) || {}
			const comp = regeocode.addressComponent || {}
			const province = safeStr(comp.province)
			const city = safeStr(comp.city) || province
			const district = safeStr(comp.district)
			const township = safeStr(comp.township)
			const adcode = safeStr(comp.adcode)
			const formattedAddress = safeStr(regeocode.formatted_address)

			const shortParts = []
			if (city) shortParts.push(city.replace(/市$/, ''))
			if (district && district !== city) shortParts.push(district)
			const displayName = shortParts.join(' · ') || province || formattedAddress || '当前定位位置'

			return {
				degraded: false,
				reason: '',
				data: {
					formattedAddress,
					province,
					city,
					district,
					township,
					adcode,
					displayName,
					gcj02: gcj,
					wgs84: parsed.wgs84
				}
			}
		},
		{ resolveTtl: resolveDegradedTtl }
	)

	return Object.assign({}, value, { cacheHit })
}

/**
 * 周边海岸/生态 POI 搜索（高德 v5/place/around，含实景图与营业时间）。
 */
async function searchAround(rawLat, rawLng, options = {}) {
	const parsed = parseGeoCoords(rawLat, rawLng, options.datum || 'WGS84')
	if (!parsed.valid) {
		return { degraded: true, reason: parsed.errors[0].message, list: [], cacheHit: false }
	}

	const keyword = safeStr(options.keyword) || DEFAULT_COASTAL_KEYWORDS
	const rawRadius = Number(options.radius)
	const radius = Number.isFinite(rawRadius) && rawRadius >= 500 ? Math.min(50000, Math.round(rawRadius)) : 15000
	const rawPageSize = Number(options.pageSize)
	const pageSize = Number.isFinite(rawPageSize) && rawPageSize >= 1 ? Math.min(25, Math.round(rawPageSize)) : 15
	const gcj = parsed.gcj02
	const cacheKey = `around:${gcj.lat.toFixed(3)},${gcj.lng.toFixed(3)}:${radius}:${pageSize}:${keyword}`

	const { value, cacheHit } = await cache.getOrFetch(
		cacheKey,
		POI_TTL_MS,
		async () => {
			const res = await fetchAmapJson('/v5/place/around', {
				location: `${gcj.lng.toFixed(6)},${gcj.lat.toFixed(6)}`,
				keywords: keyword,
				radius: String(radius),
				page_size: String(pageSize),
				show_fields: 'business,photos'
			})
			if (!res.ok) {
				return { degraded: true, reason: res.reason, list: [] }
			}
			const rawPois = Array.isArray(res.json.pois) ? res.json.pois : []
			const list = rawPois
				.map((item) => normalizePoi(item, parsed.wgs84))
				.filter(Boolean)
				.sort((a, b) => (a.distanceM ?? 1e9) - (b.distanceM ?? 1e9))
			return { degraded: false, reason: '', list }
		},
		{ resolveTtl: resolveDegradedTtl }
	)

	return Object.assign({}, value, { cacheHit })
}

/**
 * 关键字搜索任意沿海城市或观海地标（高德 v5/place/text）。
 */
async function searchText(rawKeyword, options = {}) {
	const keyword = safeStr(rawKeyword)
	if (!keyword) {
		return { degraded: false, reason: '', list: [], cacheHit: false }
	}
	const region = safeStr(options.region)
	const rawPageSize = Number(options.pageSize)
	const pageSize = Number.isFinite(rawPageSize) && rawPageSize >= 1 ? Math.min(25, Math.round(rawPageSize)) : 15
	const cacheKey = `text:${region}:${pageSize}:${keyword.toLowerCase()}`

	const { value, cacheHit } = await cache.getOrFetch(
		cacheKey,
		POI_TTL_MS,
		async () => {
			const params = {
				keywords: keyword,
				page_size: String(pageSize),
				show_fields: 'business,photos'
			}
			if (region) params.region = region
			const res = await fetchAmapJson('/v5/place/text', params)
			if (!res.ok) {
				return { degraded: true, reason: res.reason, list: [] }
			}
			const rawPois = Array.isArray(res.json.pois) ? res.json.pois : []
			const list = rawPois.map((item) => normalizePoi(item, null)).filter(Boolean)
			return { degraded: false, reason: '', list }
		},
		{ resolveTtl: resolveDegradedTtl }
	)

	return Object.assign({}, value, { cacheHit })
}

/**
 * 路径耗时估算（按需调用，支持 walking / driving）。
 */
async function estimateRoute(fromLat, fromLng, toLat, toLng, options = {}) {
	const datum = options.datum || 'WGS84'
	const from = parseGeoCoords(fromLat, fromLng, datum)
	const to = parseGeoCoords(toLat, toLng, datum)
	if (!from.valid || !to.valid) {
		return { degraded: true, reason: '起点或终点经纬度不合法', data: null, cacheHit: false }
	}

	const mode = String(options.mode || 'driving').trim().toLowerCase() === 'walking' ? 'walking' : 'driving'
	const pathname = mode === 'walking' ? '/v5/direction/walking' : '/v5/direction/driving'
	const cacheKey = `route:${mode}:${from.gcj02.lat.toFixed(4)},${from.gcj02.lng.toFixed(4)}->${to.gcj02.lat.toFixed(4)},${to.gcj02.lng.toFixed(4)}`

	const { value, cacheHit } = await cache.getOrFetch(
		cacheKey,
		ROUTE_TTL_MS,
		async () => {
			const res = await fetchAmapJson(pathname, {
				origin: `${from.gcj02.lng.toFixed(6)},${from.gcj02.lat.toFixed(6)}`,
				destination: `${to.gcj02.lng.toFixed(6)},${to.gcj02.lat.toFixed(6)}`,
				show_fields: 'cost'
			})
			if (!res.ok) {
				return { degraded: true, reason: res.reason, data: null }
			}
			const route = res.json && res.json.route
			const firstPath = route && Array.isArray(route.paths) ? route.paths[0] : null
			if (!firstPath) {
				return { degraded: true, reason: '暂未规划出可行路线', data: null }
			}
			const distanceM = Math.round(Number(firstPath.distance) || 0)
			const durationSec = Math.round(Number((firstPath.cost && firstPath.cost.duration) || firstPath.duration) || 0)
			const durationMin = Math.max(1, Math.round(durationSec / 60))
			return {
				degraded: false,
				reason: '',
				data: {
					mode,
					distanceM,
					durationSec,
					durationMin,
					summary: `${mode === 'walking' ? '步行' : '驾车'}约 ${durationMin} 分钟（${distanceM >= 1000 ? (distanceM / 1000).toFixed(1) + ' km' : distanceM + ' m'}）`
				}
			}
		},
		{ resolveTtl: resolveDegradedTtl }
	)

	return Object.assign({}, value, { cacheHit })
}

module.exports = {
	DEFAULT_COASTAL_KEYWORDS,
	isConfigured,
	wgs84ToGcj02,
	gcj02ToWgs84,
	normalizeDatum,
	parseGeoCoords,
	buildNavUrls,
	regeo,
	searchAround,
	searchText,
	estimateRoute,
	cacheStats: () => cache.stats()
}
