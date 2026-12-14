import { request } from '@/utils/request.js'
import { cleanQuery } from '@/api/spots.js'

/**
 * GPS 实地打卡与我的打卡足迹接口封装。
 * 严格遵循零信任定位原则：提交打卡绝不传前端计算的 distance，距离一律由后端 Haversine 重算。
 */

/** 判断错误是否为停用账号（403） */
export function isForbiddenError(err) {
	if (!err) return false
	return Number(err.statusCode) === 403 || Number(err.code) === 403
}

/** 判断错误是否为资源不存在或已下架（404） */
export function isNotFoundError(err) {
	if (!err) return false
	return Number(err.statusCode) === 404 || Number(err.code) === 404
}

/**
 * 为非 HTTPS 浏览器/局域网实训演示生成两组测试经纬度：
 * - inside：纬度微偏约 50 米（默认 500m 围栏内）
 * - outside：纬度偏移约 2.6 公里（超半径 >2km）
 * 仅提供坐标供发往后端实测校验，绝不在前端计算并提交 distance。
 */
export function buildDemoCoords(spotLat, spotLng) {
	const baseLat = Number(spotLat)
	const baseLng = Number(spotLng)
	const validLat = Number.isFinite(baseLat) ? baseLat : 24.957
	const validLng = Number.isFinite(baseLng) ? baseLng : 118.674
	return {
		inside: {
			lat: Number((validLat + 0.00045).toFixed(6)),
			lng: Number(validLng.toFixed(6))
		},
		outside: {
			lat: Number((validLat + 0.0235).toFixed(6)),
			lng: Number(validLng.toFixed(6))
		}
	}
}

/** 提交 GPS 实地打卡（只传 spotId, lat, lng, note，严禁传 distance） */
export async function createCheckin({ spotId, lat, lng, note = '' }) {
	const payload = {
		spotId: Number(spotId),
		lat: Number(lat),
		lng: Number(lng),
		note: String(note || '').trim()
	}
	const data = await request({
		url: '/checkins',
		method: 'POST',
		data: payload
	})
	const res = data || {}
	return {
		id: Number(res.id) || 0,
		spotId: Number(res.spotId !== undefined ? res.spotId : (res.spot_id || payload.spotId)),
		spotName: String(res.spotName || res.spot_name || ''),
		distance_m: Number(res.distance_m !== undefined ? res.distance_m : (res.distanceM || 0)),
		radius_m: Number(res.radius_m !== undefined ? res.radius_m : (res.radiusM || 500)),
		note: String(res.note || payload.note || ''),
		createdAt: res.createdAt || res.created_at || Date.now()
	}
}

/** 分页获取我的海岸打卡足迹 */
export async function fetchMyCheckins(params = {}) {
	const query = cleanQuery({
		page: params.page || 1,
		pageSize: params.pageSize || 10
	})
	const data = await request({
		url: '/checkins/mine',
		method: 'GET',
		data: query
	})
	const rawList = Array.isArray(data && data.list) ? data.list : (Array.isArray(data) ? data : [])
	const list = rawList
		.filter((item) => item && typeof item === 'object')
		.map((item) => ({
			id: Number(item.id) || 0,
			spotId: Number(item.spotId !== undefined ? item.spotId : (item.spot_id || 0)),
			spotName: String(item.spotName || item.spot_name || '未知观察点'),
			district: String(item.district || ''),
			category: String(item.category || ''),
			lat: Number(item.lat) || 0,
			lng: Number(item.lng) || 0,
			distance_m: Number(item.distance_m !== undefined ? item.distance_m : (item.distanceM || 0)),
			radius_m: Number(item.radius_m !== undefined ? item.radius_m : (item.radiusM || 500)),
			note: String(item.note || ''),
			createdAt: item.createdAt || item.created_at || ''
		}))
	const page = Number((data && data.page) || query.page || 1)
	const pageSize = Number((data && data.pageSize) || query.pageSize || 10)
	const total = Number((data && data.total) !== undefined ? data.total : list.length)
	const hasMore = data && data.hasMore !== undefined
		? Boolean(data.hasMore)
		: page * pageSize < total
	return { list, page, pageSize, total, hasMore }
}
