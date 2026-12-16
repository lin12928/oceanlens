import { request } from '@/utils/request.js'
import { API_CONTRACTS } from '@/config/api-contracts.js'

function buildQuery(params = {}) {
	const pairs = []
	Object.keys(params).forEach((key) => {
		const val = params[key]
		if (val === undefined || val === null || val === '') return
		pairs.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(val)))
	})
	return pairs.length ? '?' + pairs.join('&') : ''
}

/**
 * 一次聚合获取当前定位的逆地理区域名、和风实时海况/预警/潮汐、赶海适宜度、
 * 最近数据库观察点及首页/场景页智能推荐生物。
 */
export function fetchCoastalContext({ lat, lng, datum = 'WGS84', limit = 8 } = {}) {
	const qs = buildQuery({ lat, lng, datum, limit })
	return request({
		url: API_CONTRACTS.GEO.COASTAL_CONTEXT + qs,
		method: 'GET',
		auth: false,
		timeout: 15000
	})
}

/**
 * 获取周边实景海岸/湿地/渔港 POI（高德 v5）与本站数据库观察点距离排行。
 */
export function fetchNearbySpots({ lat, lng, datum = 'WGS84', keyword = '', radius = 15000 } = {}) {
	const qs = buildQuery({ lat, lng, datum, keyword, radius })
	return request({
		url: API_CONTRACTS.GEO.NEARBY_SPOTS + qs,
		method: 'GET',
		auth: false,
		timeout: 15000
	})
}

/**
 * 搜索任意沿海城市或观海地标（高德地标 + 本站观察点双路召回）。
 */
export function searchGeoPlaces({ keyword = '', region = '' } = {}) {
	const qs = buildQuery({ keyword, region })
	return request({
		url: API_CONTRACTS.GEO.SEARCH + qs,
		method: 'GET',
		auth: false,
		timeout: 15000
	})
}

/**
 * 按需估算步行/驾车路线耗时。
 */
export function fetchRouteEstimate({ fromLat, fromLng, toLat, toLng, datum = 'WGS84', mode = 'driving' } = {}) {
	const qs = buildQuery({ fromLat, fromLng, toLat, toLng, datum, mode })
	return request({
		url: API_CONTRACTS.GEO.ROUTE + qs,
		method: 'GET',
		auth: false,
		timeout: 12000
	})
}
