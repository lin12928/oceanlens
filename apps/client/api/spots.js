import { API_BASE } from '@/config/app.js'
import { SERVER_ORIGIN } from '@/config/env.js'
import { request } from '@/utils/request.js'

/**
 * 福建/泉州海岸生态观察点接口封装。
 * 全部请求统一走 utils/request.js，严禁绕过统一封装发起网络请求。
 */

export const SPOT_CATEGORIES = ['潮间带滩涂', '红树林湿地', '海湾礁石', '海湾浅海', '古港生态', '科普展馆']
export const SPOT_DISTRICTS = ['泉州洛江', '泉州石狮', '泉州丰泽', '泉州惠安', '泉州晋江', '厦门湖里', '厦门思明', '福州平潭', '宁德霞浦', '漳州东山']

const FALLBACK_SPOT_IMAGE = '/static/zones/zone-intertidal.jpg'
const FALLBACK_SPECIES_IMAGE = '/static/species/placeholder-1.png'

/** 过滤 GET 请求中的空查询参数 */
export function cleanQuery(params = {}) {
	const result = {}
	Object.keys(params || {}).forEach((key) => {
		const val = params[key]
		if (val !== undefined && val !== null && val !== '') {
			result[key] = val
		}
	})
	return result
}

/** 将服务端相对媒体路径（/media/...、/uploads/...）归一为可访问地址 */
export function resolveSpotImage(url, fallback = FALLBACK_SPOT_IMAGE) {
	if (!url) return fallback
	const text = String(url).trim()
	if (!text) return fallback
	if (/^https?:\/\//i.test(text) || text.indexOf('/static/') === 0) return text
	if (text.indexOf('/media/') !== 0 && text.indexOf('/uploads/') !== 0) return text

	if (/^https?:\/\//i.test(API_BASE)) return SERVER_ORIGIN + text

	if (typeof location !== 'undefined' && location && location.port) {
		const port = String(location.port)
		if (port !== '3000' && port !== '3100') return SERVER_ORIGIN + text
	}
	return text
}

/** 观察点列表卡片数据归一 */
export function normalizeSpot(raw) {
	if (!raw || typeof raw !== 'object') return null
	const lat = Number(raw.lat)
	const lng = Number(raw.lng)
	return {
		id: Number(raw.id) || 0,
		name: String(raw.name || ''),
		category: String(raw.category || ''),
		district: String(raw.district || ''),
		lng: Number.isFinite(lng) ? lng : 0,
		lat: Number.isFinite(lat) ? lat : 0,
		address: String(raw.address || ''),
		openTime: String(raw.openTime || raw.open_time || ''),
		tideTip: String(raw.tideTip || raw.tide_tip || ''),
		image: resolveSpotImage(raw.image, FALLBACK_SPOT_IMAGE),
		summary: String(raw.summary || ''),
		description: String(raw.description || ''),
		biomeKey: String(raw.biomeKey || raw.biome_key || 'intertidal'),
		isRecommend: Boolean(raw.isRecommend !== undefined ? raw.isRecommend : raw.is_recommend),
		sortOrder: Number(raw.sortOrder !== undefined ? raw.sortOrder : (raw.sort_order || 0))
	}
}

/** 观察点详情数据归一（含讲解词、关联物种、收藏与打卡半径） */
export function normalizeSpotDetail(raw) {
	const base = normalizeSpot(raw)
	if (!base) return null

	const rawGuides = Array.isArray(raw.guides) ? raw.guides : []
	const guides = rawGuides
		.filter((g) => g && typeof g === 'object')
		.map((g) => ({
			id: Number(g.id) || 0,
			spotId: Number(g.spotId !== undefined ? g.spotId : (g.spot_id || base.id)),
			title: String(g.title || ''),
			content: String(g.content || ''),
			source: String(g.source || ''),
			sortOrder: Number(g.sortOrder !== undefined ? g.sortOrder : (g.sort_order || 0))
		}))

	const rawSpecies = Array.isArray(raw.relatedSpecies)
		? raw.relatedSpecies
		: (Array.isArray(raw.related_species) ? raw.related_species : [])
	const relatedSpecies = rawSpecies
		.filter((sp) => sp && typeof sp === 'object')
		.map((sp) => ({
			id: Number(sp.id) || 0,
			name: String(sp.name || ''),
			latinName: String(sp.latinName || sp.latin_name || sp.latin || ''),
			category: String(sp.category || sp.groupName || ''),
			summary: String(sp.summary || sp.desc || ''),
			image: resolveSpotImage(sp.image || sp.thumb, FALLBACK_SPECIES_IMAGE)
		}))

	return Object.assign({}, base, {
		guides,
		relatedSpecies,
		isFavorite: Boolean(raw.isFavorite !== undefined ? raw.isFavorite : raw.is_favorite),
		checkinCount: Number(raw.checkinCount !== undefined ? raw.checkinCount : (raw.checkin_count || 0)),
		checkinRadiusM: Number(raw.checkinRadiusM !== undefined ? raw.checkinRadiusM : (raw.checkin_radius_m || 500))
	})
}

/** 分页查询海岸生态观察点 */
export async function fetchSpots(params = {}) {
	const query = cleanQuery({
		page: params.page || 1,
		pageSize: params.pageSize || 10,
		keyword: params.keyword ? String(params.keyword).trim() : '',
		district: params.district || '',
		category: params.category || '',
		recommend: params.recommend !== undefined && params.recommend !== '' ? params.recommend : ''
	})
	const data = await request({
		url: '/spots',
		method: 'GET',
		data: query
	})
	const rawList = Array.isArray(data && data.list) ? data.list : (Array.isArray(data) ? data : [])
	const list = rawList.map(normalizeSpot).filter(Boolean)
	const page = Number((data && data.page) || query.page || 1)
	const pageSize = Number((data && data.pageSize) || query.pageSize || 10)
	const total = Number((data && data.total) !== undefined ? data.total : list.length)
	const hasMore = data && data.hasMore !== undefined
		? Boolean(data.hasMore)
		: page * pageSize < total
	return { list, page, pageSize, total, hasMore }
}

/** 获取观察点详情 */
export async function fetchSpotDetail(id) {
	const spotId = encodeURIComponent(id)
	const data = await request({
		url: '/spots/' + spotId,
		method: 'GET'
	})
	return normalizeSpotDetail(data)
}

/** 分页获取观察点生态讲解词 */
export async function fetchSpotGuides(id, params = {}) {
	const spotId = encodeURIComponent(id)
	const query = cleanQuery({
		page: params.page || 1,
		pageSize: params.pageSize || 20
	})
	const data = await request({
		url: '/spots/' + spotId + '/guides',
		method: 'GET',
		data: query
	})
	const rawList = Array.isArray(data && data.list) ? data.list : (Array.isArray(data) ? data : [])
	return {
		list: rawList,
		page: Number((data && data.page) || query.page || 1),
		pageSize: Number((data && data.pageSize) || query.pageSize || 20),
		total: Number((data && data.total) !== undefined ? data.total : rawList.length),
		hasMore: Boolean(data && data.hasMore)
	}
}

/** 幂等收藏观察点 */
export async function favoriteSpot(id) {
	const spotId = encodeURIComponent(id)
	return request({
		url: '/spots/' + spotId + '/favorite',
		method: 'POST'
	})
}

/** 幂等取消收藏观察点 */
export async function unfavoriteSpot(id) {
	const spotId = encodeURIComponent(id)
	return request({
		url: '/spots/' + spotId + '/favorite',
		method: 'DELETE'
	})
}
