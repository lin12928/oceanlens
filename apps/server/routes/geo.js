const { CODES, HttpError } = require('../core/errors')
const { sendOk } = require('../core/http')
const amap = require('../clients/amap')
const ecoScene = require('../services/eco-scene')
const spotsRepo = require('../repositories/spots')

function paramError(message, errors) {
	const err = new HttpError(CODES.PARAM, message, 400)
	err.data = null
	if (Array.isArray(errors) && errors.length) {
		err.errors = errors
	}
	return err
}

/**
 * GET /api/geo/coastal-context?lat=&lng=&datum=WGS84&limit=8
 * 一次性聚合：逆地理区域名 + 和风实时天气/预警/24h/7d + 海洋潮汐 + 赶海适宜度
 * + 数据库最近海岸观察点比对 + 首页/场景页智能推荐生物。
 */
async function coastalContext(req, res, ctx) {
	const params = ctx.url.searchParams
	const rawLat = params.get('lat')
	const rawLng = params.get('lng')
	const rawDatum = params.get('datum') || 'WGS84'
	const rawLimit = params.get('limit')

	const parsed = amap.parseGeoCoords(rawLat, rawLng, rawDatum)
	if (!parsed.valid) {
		throw paramError(parsed.errors[0].message, parsed.errors)
	}

	const recommendLimit = rawLimit ? Number(rawLimit) : 8
	const data = await ecoScene.buildCoastalContext(parsed.wgs84.lat, parsed.wgs84.lng, 'WGS84', {
		recommendLimit
	})
	// 保留调用方原始坐标基准声明，便于前端对照
	data.coords.datum = parsed.datum
	sendOk(res, data)
}

/**
 * GET /api/geo/nearby-spots?lat=&lng=&datum=WGS84&keyword=&radius=15000
 * 返回：高德实景周边海岸/湿地/渔港 POI + 本地数据库精选观察点（按真实距离排序）。
 */
async function nearbySpots(req, res, ctx) {
	const params = ctx.url.searchParams
	const rawLat = params.get('lat')
	const rawLng = params.get('lng')
	const rawDatum = params.get('datum') || 'WGS84'
	const keyword = String(params.get('keyword') || '').trim()
	const radius = params.get('radius') ? Number(params.get('radius')) : 15000

	const parsed = amap.parseGeoCoords(rawLat, rawLng, rawDatum)
	if (!parsed.valid) {
		throw paramError(parsed.errors[0].message, parsed.errors)
	}

	const [aroundRes, dbMatch] = await Promise.all([
		amap.searchAround(parsed.wgs84.lat, parsed.wgs84.lng, {
			datum: 'WGS84',
			keyword,
			radius,
			pageSize: 15
		}),
		Promise.resolve(ecoScene.matchDatabaseSpots(parsed.wgs84.lat, parsed.wgs84.lng, 12))
	])

	sendOk(res, {
		degraded: Boolean(aroundRes.degraded),
		reason: aroundRes.reason || '',
		cacheHit: Boolean(aroundRes.cacheHit),
		coords: {
			datum: parsed.datum,
			wgs84: parsed.wgs84,
			gcj02: parsed.gcj02
		},
		amapPois: aroundRes.list || [],
		dbSpots: dbMatch.nearbyDbSpots || [],
		checkinRadiusM: dbMatch.checkinRadiusM
	})
}

/**
 * GET /api/geo/search?keyword=&region=
 * 同时搜索高德全国沿海城市/地标与本地精选观察点，支持用户自由切换任意观测点。
 */
async function search(req, res, ctx) {
	const params = ctx.url.searchParams
	const keyword = String(params.get('keyword') || '').trim()
	const region = String(params.get('region') || '').trim()

	if (!keyword) {
		throw paramError('请输入要搜索的沿海城市或观海地标', [{ field: 'keyword', message: '不能为空' }])
	}
	if (keyword.length > 50) {
		throw paramError('搜索关键词最多 50 字', [{ field: 'keyword', message: '最多 50 字' }])
	}

	const [amapRes, dbRes] = await Promise.all([
		amap.searchText(keyword, { region, pageSize: 15 }),
		Promise.resolve(spotsRepo.listSpots({ onlyOnline: true, keyword, page: 1, pageSize: 12 }))
	])

	const dbSpots = (Array.isArray(dbRes.list) ? dbRes.list : []).map((spot) => {
		const gcj = amap.wgs84ToGcj02(Number(spot.lat), Number(spot.lng))
		return {
			id: spot.id,
			name: spot.name,
			category: spot.category,
			district: spot.district,
			address: spot.address,
			image: spot.image,
			summary: spot.summary,
			wgs84: { lat: Number(spot.lat), lng: Number(spot.lng) },
			gcj02: gcj,
			nav: amap.buildNavUrls(gcj.lat, gcj.lng, spot.name)
		}
	})

	sendOk(res, {
		degraded: Boolean(amapRes.degraded),
		reason: amapRes.reason || '',
		cacheHit: Boolean(amapRes.cacheHit),
		keyword,
		region,
		amapPois: amapRes.list || [],
		dbSpots
	})
}

/**
 * GET /api/geo/route?fromLat=&fromLng=&toLat=&toLng=&datum=WGS84&mode=driving
 * 按需估算步行或驾车路线耗时，避免批量消耗配额。
 */
async function routeEstimate(req, res, ctx) {
	const params = ctx.url.searchParams
	const datum = params.get('datum') || 'WGS84'
	const mode = params.get('mode') || 'driving'
	const from = amap.parseGeoCoords(params.get('fromLat'), params.get('fromLng'), datum)
	const to = amap.parseGeoCoords(params.get('toLat'), params.get('toLng'), datum)

	if (!from.valid) {
		throw paramError('起点坐标无效：' + from.errors[0].message, from.errors)
	}
	if (!to.valid) {
		throw paramError('终点坐标无效：' + to.errors[0].message, to.errors)
	}

	const resRoute = await amap.estimateRoute(
		from.wgs84.lat,
		from.wgs84.lng,
		to.wgs84.lat,
		to.wgs84.lng,
		{ datum: 'WGS84', mode }
	)

	sendOk(res, {
		degraded: Boolean(resRoute.degraded),
		reason: resRoute.reason || '',
		cacheHit: Boolean(resRoute.cacheHit),
		route: resRoute.data || null
	})
}

module.exports = {
	coastalContext,
	nearbySpots,
	search,
	routeEstimate
}
