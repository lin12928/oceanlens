/**
 * v4.0 AI Agent 内部业务工具集与客户端安全动作白名单（零第三方依赖）。
 *
 * 原则：
 * 1. 复用现有 species-kb / articles / coastal_spots / eco-scene / amap / qweather 能力，零重复造轮子；
 * 2. 所有返回给前端的动作指令 actions[] 必须经过 sanitizeClientAction() 严格白名单审查，
 *    禁止任意路由路径、禁止 javascript:/file:/data: 伪协议、禁止 (0,0) 无效坐标。
 */
const speciesKb = require('../species-kb')
const ecoScene = require('../eco-scene')
const amap = require('../../clients/amap')
const spotsRepo = require('../../repositories/spots')
const articlesRepo = require('../../repositories/articles')
const { validatePublicHttpsUrlSyntax } = require('./web-tools')

/** 客户端允许由 AI 推荐跳转的严格内部路由白名单（对齐前端 config/routes.js） */
const SAFE_APP_ROUTES = Object.freeze({
	species_detail: {
		path: '/pkg-species/detail/detail',
		requireId: true,
		defaultIcon: '🐟',
		defaultLabel: '查看物种图鉴'
	},
	article_detail: {
		path: '/pkg-species/article/article',
		requireId: true,
		defaultIcon: '📖',
		defaultLabel: '阅读科普专栏'
	},
	spot_detail: {
		path: '/pkg-checkin/detail/detail',
		requireId: true,
		defaultIcon: '📌',
		defaultLabel: '观察点详情与打卡'
	},
	biome_detail: {
		path: '/pkg-species/biome/biome',
		requireKey: true,
		defaultIcon: '🌊',
		defaultLabel: '进入群系专题馆'
	},
	spots_list: {
		path: '/pkg-checkin/spots/spots',
		defaultIcon: '🗺️',
		defaultLabel: '浏览全部海岸观察点'
	},
	scene: {
		path: '/pkg-checkin/scene/scene',
		defaultIcon: '⛅',
		defaultLabel: '打开海况定位与潮汐页'
	},
	identify: {
		path: '/pkg-identify/identify/identify',
		defaultIcon: '📷',
		defaultLabel: '打开 AI 拍照识物'
	},
	checkin_mine: {
		path: '/pkg-checkin/mine/mine',
		defaultIcon: '👣',
		defaultLabel: '查看我的打卡足迹'
	},
	species_list: {
		path: '/pages/list/list',
		isTab: true,
		defaultIcon: '📚',
		defaultLabel: '打开 300 种海洋百科'
	}
})

/** 热门沿海地标快速坐标表（与前端 location.js 预设对齐，零外网也能秒命中） */
const QUICK_COASTAL_PLACES = [
	{ kw: ['洛阳桥', '洛江'], name: '泉州洛阳桥红树林滩涂', lat: 24.957, lng: 118.674, spotId: 1 },
	{ kw: ['六胜塔', '石湖', '石狮'], name: '石狮六胜塔与石湖古港', lat: 24.817, lng: 118.705, spotId: 2 },
	{ kw: ['蟳埔', '蚵壳厝'], name: '丰泽蟳埔蚵壳厝滩涂', lat: 24.882, lng: 118.632, spotId: 3 },
	{ kw: ['崇武', '惠安'], name: '惠安崇武古城海岸潮间带', lat: 24.881, lng: 118.917, spotId: 4 },
	{ kw: ['围头', '晋江'], name: '晋江围头湾浅海生态区', lat: 24.517, lng: 118.583, spotId: 5 },
	{ kw: ['泉州湾', '河口湿地'], name: '泉州湾河口湿地自然保护区', lat: 24.862, lng: 118.662, spotId: 6 },
	{ kw: ['五缘湾'], name: '厦门五缘湾红树林湿地', lat: 24.5305, lng: 118.181, spotId: 7 },
	{ kw: ['鼓浪屿', '环岛路', '厦门'], name: '厦门鼓浪屿与思明海岸', lat: 24.444, lng: 118.067, spotId: 8 },
	{ kw: ['坛南湾', '平潭'], name: '平潭坛南湾蓝眼泪观测点', lat: 25.456, lng: 119.774, spotId: 9 },
	{ kw: ['东庠岛'], name: '平潭东庠岛礁石潮间带', lat: 25.569, lng: 119.865, spotId: 10 },
	{ kw: ['霞浦', '北岐'], name: '宁德霞浦北岐滩涂', lat: 26.883, lng: 120.032, spotId: 11 },
	{ kw: ['东山', '马銮湾', '漳州'], name: '漳州东山马銮湾', lat: 23.712, lng: 117.486, spotId: 12 },
	{ kw: ['青岛', '栈桥'], name: '青岛栈桥海岸', lat: 36.0607, lng: 120.3192, spotId: null },
	{ kw: ['三亚', '亚龙湾'], name: '三亚亚龙湾珊瑚礁', lat: 18.2035, lng: 109.6395, spotId: null },
	{ kw: ['泉州'], name: '泉州洛阳桥红树林滩涂', lat: 24.957, lng: 118.674, spotId: 1 }
]

/**
 * 严格校验并归一化返回给前端的动作卡片对象；不合法一律返回 null 静默丢弃。
 */
function sanitizeClientAction(raw) {
	if (!raw || typeof raw !== 'object') return null
	const type = String(raw.type || '').trim()
	const label = String(raw.label || '').trim().slice(0, 40)
	const desc = String(raw.desc || '').trim().slice(0, 72)

	if (type === 'app_navigate') {
		const routeKey = String(raw.routeKey || '').trim()
		const spec = SAFE_APP_ROUTES[routeKey]
		if (!spec) return null
		let url = spec.path
		if (spec.requireId) {
			const id = Number(raw.id)
			if (!Number.isInteger(id) || id <= 0) return null
			url += '?id=' + encodeURIComponent(id)
		} else if (spec.requireKey) {
			const key = String(raw.key || '').trim()
			if (!/^[a-z0-9_-]{2,32}$/i.test(key)) return null
			url += '?key=' + encodeURIComponent(key)
		}
		return {
			id: `nav:${routeKey}:${raw.id || raw.key || 'root'}`,
			type: 'app_navigate',
			icon: String(raw.icon || spec.defaultIcon).slice(0, 4),
			label: label || spec.defaultLabel,
			desc: desc || 'App 内直达',
			routeKey,
			url,
			isTab: Boolean(spec.isTab)
		}
	}

	if (type === 'open_url') {
		const syn = validatePublicHttpsUrlSyntax(raw.url)
		if (!syn.ok) return null
		return {
			id: `url:${syn.url.href}`,
			type: 'open_url',
			icon: String(raw.icon || '🌐').slice(0, 4),
			label: label || `打开 ${syn.domain}`,
			desc: desc || syn.domain,
			url: syn.url.href,
			domain: syn.domain
		}
	}

	if (type === 'open_nav' || type === 'sync_scene_location') {
		const lat = Number(raw.lat)
		const lng = Number(raw.lng)
		if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
		if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
		if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return null
		const name = String(raw.name || label || '海岸观测点').trim().slice(0, 40)
		const gcj = raw.datum === 'GCJ02' ? { lat, lng } : amap.wgs84ToGcj02(lat, lng)
		const base = {
			id: `${type}:${lat.toFixed(4)},${lng.toFixed(4)}`,
			type,
			icon: type === 'open_nav' ? '🧭' : '📍',
			label: label || (type === 'open_nav' ? `导航去「${name}」` : `切换海况到「${name}」`),
			desc: desc || (type === 'open_nav' ? '唤起高德地图导航' : '同步首页与场景页天气潮汐'),
			name,
			lat: Number(lat.toFixed(6)),
			lng: Number(lng.toFixed(6)),
			datum: raw.datum === 'GCJ02' ? 'GCJ02' : 'WGS84'
		}
		if (type === 'open_nav') {
			base.gcj02 = { lat: Number(gcj.lat.toFixed(6)), lng: Number(gcj.lng.toFixed(6)) }
			base.webUrl = `https://uri.amap.com/marker?position=${base.gcj02.lng},${base.gcj02.lat}&name=${encodeURIComponent(name)}&coordinate=gaode&callnative=1`
			base.androidUri = `androidamap://viewMap?sourceApplication=OceanLens&poiname=${encodeURIComponent(name)}&lat=${base.gcj02.lat}&lon=${base.gcj02.lng}&dev=0`
		}
		return base
	}

	return null
}

/** 去重并裁剪动作卡片，最多保留 5 张保证界面清爽雅致 */
function dedupeActions(actions, maxCount = 5) {
	const out = []
	const seen = new Set()
	for (const raw of actions || []) {
		const clean = sanitizeClientAction(raw)
		if (!clean || seen.has(clean.id)) continue
		seen.add(clean.id)
		out.push(clean)
		if (out.length >= maxCount) break
	}
	return out
}

/**
 * 内部工具 1：综合检索 300 物种库 + 12 篇科普专栏 + 12 处观察点与 28 篇讲解词
 */
async function searchSpeciesAndGuides({ query = '', group = '', localOnly = false, limit = 4 } = {}) {
	const q = String(query || '').trim()
	const safeLimit = Math.min(6, Math.max(1, Number(limit) || 4))
	const speciesHits = []
	const seenSp = new Set()

	if (q) {
		const byExtract = speciesKb.extractMentionedSpecies(q, safeLimit) || []
		for (const sp of byExtract) {
			if (sp && !seenSp.has(sp.id)) {
				seenSp.add(sp.id)
				speciesHits.push(sp)
			}
		}
		if (speciesHits.length < safeLimit) {
			const page = speciesKb.querySpecies({
				keyword: q,
				group: String(group || '').trim(),
				local: Boolean(localOnly),
				limit: safeLimit,
				offset: 0
			})
			for (const sp of (page && page.list) || []) {
				if (sp && !seenSp.has(sp.id)) {
					seenSp.add(sp.id)
					speciesHits.push(sp)
				}
			}
		}
	}

	// 顺带检索科普专栏与海岸观察点讲解词
	let articleHits = []
	try {
		const list = articlesRepo.listPublishedArticles() || []
		if (q && Array.isArray(list)) {
			const tokens = q.split(/[\s，,。！？、]+/).filter((t) => t.length >= 2).slice(0, 4)
			articleHits = list
				.filter((a) => {
					const hay = `${a.title || ''} ${a.summary || ''} ${a.category || ''}`
					return tokens.some((tk) => hay.includes(tk))
				})
				.slice(0, 2)
		}
	} catch (e) {}

	const spotGuideText = q ? ecoScene.buildSpotGuideRagPrompt(q, 3) : ''
	const actions = []
	speciesHits.slice(0, 2).forEach((sp) => {
		actions.push({
			type: 'app_navigate',
			routeKey: 'species_detail',
			id: sp.id,
			label: `查看「${sp.name}」图鉴`,
			desc: `${sp.latinName || sp.groupName || '海洋生物档案'}`
		})
	})
	articleHits.slice(0, 1).forEach((art) => {
		actions.push({
			type: 'app_navigate',
			routeKey: 'article_detail',
			id: art.id,
			label: `阅读专栏：${String(art.title || '').slice(0, 14)}`,
			desc: `${art.category || '海洋科普'} · 约 ${art.readMinutes || 5} 分钟`
		})
	})

	const summaryParts = []
	if (speciesHits.length) summaryParts.push(`命中 ${speciesHits.length} 种图鉴`)
	if (articleHits.length) summaryParts.push(`${articleHits.length} 篇科普专栏`)
	if (spotGuideText) summaryParts.push('命中海岸观察点讲解词')

	return {
		ok: true,
		summary: summaryParts.length ? summaryParts.join(' · ') : '本地库未命中直接词条',
		species: speciesHits.map((sp) => ({
			id: sp.id,
			name: sp.name,
			latinName: sp.latinName,
			groupName: sp.groupName,
			local: Boolean(sp.local),
			iucn: sp.iucn,
			summary: sp.summary
		})),
		articles: articleHits.map((a) => ({ id: a.id, title: a.title, summary: a.summary })),
		knowledgeText: [
			speciesHits.length ? speciesKb.buildKnowledgePrompt(speciesHits) : '',
			spotGuideText,
			articleHits.length
				? '【命中科普专栏】\n' + articleHits.map((a) => `- 《${a.title}》：${a.summary}`).join('\n')
				: ''
		].filter(Boolean).join('\n\n'),
		refs: speciesHits.map(speciesKb.toMatched),
		actions: dedupeActions(actions, 3)
	}
}

/** 按地名解析坐标（先查 12 处观察点与内置沿海地标，再调高德关键字检索） */
async function resolvePlaceCoords(placeText) {
	const text = String(placeText || '').trim()
	if (!text) return null
	for (const p of QUICK_COASTAL_PLACES) {
		if (p.kw.some((k) => text.includes(k))) {
			return { name: p.name, lat: p.lat, lng: p.lng, datum: 'WGS84', spotId: p.spotId }
		}
	}
	try {
		const [dbRes, amapRes] = await Promise.all([
			Promise.resolve(spotsRepo.listSpots({ onlyOnline: true, keyword: text, page: 1, pageSize: 4 })),
			amap.searchText(text, { pageSize: 4 })
		])
		const dbList = (dbRes && Array.isArray(dbRes.list)) ? dbRes.list : []
		if (dbList.length) {
			const s = dbList[0]
			return { name: s.name, lat: Number(s.lat), lng: Number(s.lng), datum: 'WGS84', spotId: s.id }
		}
		const poiList = (amapRes && Array.isArray(amapRes.list)) ? amapRes.list : []
		if (poiList.length && poiList[0].gcj02) {
			const p = poiList[0]
			return { name: p.name, lat: Number(p.gcj02.lat), lng: Number(p.gcj02.lng), datum: 'GCJ02', spotId: null }
		}
	} catch (e) {}
	return null
}

/**
 * 内部工具 2：实时查询任意沿海城市/观察点的天气、风力、24 小时海洋潮汐与赶海适宜度
 */
async function getCoastalWeatherAndTide({ place = '', lat, lng, datum = 'WGS84', spotId: inputSpotId = null } = {}) {
	let targetLat = Number(lat)
	let targetLng = Number(lng)
	let targetDatum = datum === 'GCJ02' ? 'GCJ02' : 'WGS84'
	let resolvedName = String(place || '').trim()
	let matchedSpotId = Number.isInteger(Number(inputSpotId)) && Number(inputSpotId) > 0 ? Number(inputSpotId) : null

	if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng) || (Math.abs(targetLat) < 1e-6 && Math.abs(targetLng) < 1e-6)) {
		const hit = await resolvePlaceCoords(resolvedName || '泉州洛阳桥')
		if (!hit) {
			return { ok: false, summary: '未能定位该沿海地点坐标', promptText: '', actions: [] }
		}
		targetLat = hit.lat
		targetLng = hit.lng
		targetDatum = hit.datum
		resolvedName = hit.name
		matchedSpotId = hit.spotId
	}

	const ctx = await ecoScene.buildCoastalContext(targetLat, targetLng, targetDatum, { recommendLimit: 4 })
	const locName = (ctx.location && ctx.location.displayName) || resolvedName || '沿海位置'
	const now = ctx.weather && ctx.weather.now
	const suit = ctx.suitability || {}
	const tide = ctx.tide || {}
	const lines = [
		`【实时海况与海洋潮汐工具返回 · ${resolvedName || locName}】`,
		`- 实况地区：${locName}${ctx.location && ctx.location.formattedAddress ? '（' + ctx.location.formattedAddress + '）' : ''}`
	]
	if (now) {
		lines.push(`- 实时天气：${now.text} ${now.temp}℃（体感 ${now.feelsLike}℃），${now.windDir} ${now.windScale}级，湿度 ${now.humidity}%，能见度 ${now.vis}km`)
	} else {
		lines.push('- 实时天气：暂不可用（已优雅降级）')
	}
	if (tide.station && Array.isArray(tide.tideTable) && tide.tideTable.length) {
		const tableStr = tide.tideTable.slice(0, 4)
			.map((t) => `${t.type === 'L' ? '干潮' : '满潮'} ${String(t.fxTime || '').slice(11, 16)}(${t.height}m)`)
			.join(' / ')
		lines.push(`- 海洋潮汐（${tide.station.name}站）：${tableStr}`)
	} else if (tide.reason) {
		lines.push(`- 海洋潮汐：${tide.reason}`)
	}
	if (suit.label) {
		lines.push(`- 赶海观测适宜度：${suit.label} —— ${suit.summary || ''}`)
	}
	if (ctx.nearestSpot) {
		lines.push(`- 最近精选观察点：${ctx.nearestSpot.name}（距此 ${ctx.nearestSpot.distanceText}，潮汐提示：${ctx.nearestSpot.tideTip || '退潮前后观察'}）`)
	}
	if (Array.isArray(ctx.recommendedSpecies) && ctx.recommendedSpecies.length) {
		lines.push(`- 当地推荐观察物种：${ctx.recommendedSpecies.map((s) => s.name).join('、')}`)
	}

	const shortPlace = String(resolvedName || locName).replace(/(蓝眼泪观测点|红树林滩涂|自然保护区|生态区|潮间带)$/, '').slice(0, 10)
	const actions = [
		{
			type: 'sync_scene_location',
			name: resolvedName || locName,
			lat: targetLat,
			lng: targetLng,
			datum: targetDatum,
			label: `切换海况到「${shortPlace}」`,
			desc: now ? `${now.text} ${now.temp}℃ · 实时同步首页潮汐` : '同步至海况定位页'
		},
		{
			type: 'open_nav',
			name: resolvedName || locName,
			lat: targetLat,
			lng: targetLng,
			datum: targetDatum,
			label: `高德导航去「${shortPlace}」`,
			desc: '一键拉起外部高德地图路线'
		}
	]
	const spotId = matchedSpotId || (ctx.nearestSpot && ctx.nearestSpot.distanceM <= 20000 ? ctx.nearestSpot.id : null)
	if (spotId) {
		actions.push({
			type: 'app_navigate',
			routeKey: 'spot_detail',
			id: spotId,
			label: `去「${shortPlace}」GPS 打卡`,
			desc: '查看生态讲解词与 500m 地理围栏'
		})
	} else {
		actions.push({
			type: 'app_navigate',
			routeKey: 'scene',
			label: '查看 24 小时潮汐图表',
			desc: '打开海况定位与互动实景地图'
		})
	}

	const shortSummary = [
		resolvedName || locName,
		now ? `${now.text} ${now.temp}℃ ${now.windDir}${now.windScale}级` : '海况已查',
		suit.nextLowTide ? `干潮 ${suit.nextLowTide.time}` : ''
	].filter(Boolean).join(' · ')

	return {
		ok: true,
		cached: Boolean(ctx.cached),
		summary: shortSummary,
		promptText: lines.join('\n'),
		actions: dedupeActions(actions, 3)
	}
}

/**
 * 内部工具 3：搜索周边海滩/湿地/观察点 POI
 */
async function searchNearbyCoastalSpots({ keyword = '', region = '', lat, lng, datum = 'WGS84' } = {}) {
	const hasCoords = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) &&
		(Math.abs(Number(lat)) > 1e-6 || Math.abs(Number(lng)) > 1e-6)
	let dbSpots = []
	let amapPois = []
	if (hasCoords && !keyword) {
		const parsed = amap.parseGeoCoords(lat, lng, datum)
		if (parsed.valid) {
			const [aroundRes, dbMatch] = await Promise.all([
				amap.searchAround(parsed.wgs84.lat, parsed.wgs84.lng, { datum: 'WGS84', radius: 15000, pageSize: 6 }),
				Promise.resolve(ecoScene.matchDatabaseSpots(parsed.wgs84.lat, parsed.wgs84.lng, 6))
			])
			dbSpots = (dbMatch && Array.isArray(dbMatch.nearbyDbSpots)) ? dbMatch.nearbyDbSpots.slice(0, 4) : []
			amapPois = (aroundRes && Array.isArray(aroundRes.list)) ? aroundRes.list.slice(0, 4) : []
		}
	} else {
		const kw = String(keyword || region || '海滩').trim()
		const reg = String(region || '').trim()
		const [amapRes, dbRes] = await Promise.all([
			amap.searchText(kw, { region: reg, pageSize: 6 }),
			Promise.resolve(spotsRepo.listSpots({ onlyOnline: true, keyword: reg || kw, page: 1, pageSize: 6 }))
		])
		dbSpots = (dbRes && Array.isArray(dbRes.list)) ? dbRes.list.slice(0, 4) : []
		amapPois = (amapRes && Array.isArray(amapRes.list)) ? amapRes.list.slice(0, 4) : []
	}
	const lines = ['【周边海岸观察点与高德实景 POI 检索结果】']
	dbSpots.forEach((s) => {
		lines.push(`- [精选观察点 #${s.id}] ${s.name}（${s.district || ''} · ${s.category || ''}）：${s.summary || s.address || ''}`)
	})
	amapPois.forEach((p) => {
		lines.push(`- [高德实景地标] ${p.name}（${p.address || p.district || ''}）`)
	})

	const actions = []
	if (dbSpots[0]) {
		actions.push({
			type: 'app_navigate',
			routeKey: 'spot_detail',
			id: dbSpots[0].id,
			label: `前往「${String(dbSpots[0].name).slice(0, 10)}」打卡`,
			desc: `${dbSpots[0].district || ''} · ${dbSpots[0].category || '观察点'}`
		})
	}
	if (amapPois[0] && amapPois[0].gcj02) {
		actions.push({
			type: 'open_nav',
			name: amapPois[0].name,
			lat: amapPois[0].gcj02.lat,
			lng: amapPois[0].gcj02.lng,
			datum: 'GCJ02',
			label: `高德导航：${String(amapPois[0].name).slice(0, 10)}`,
			desc: amapPois[0].address || '周边海岸实景地标'
		})
	}

	return {
		ok: true,
		summary: `命中 ${dbSpots.length} 处精选观察点 · ${amapPois.length} 处高德地标`,
		promptText: lines.join('\n'),
		actions: dedupeActions(actions, 3)
	}
}

/** 根据用户自然语言直接匹配客户端内页直达动作（如“帮我打开拍照识图 / 打卡足迹 / 海况潮汐”） */
function detectDirectAppActions(question) {
	const q = String(question || '')
	const out = []
	if (/拍照|识图|识别一下|扫一扫/.test(q) && /打开|去|跳转|帮我|入口|怎么进/.test(q)) {
		out.push({ type: 'app_navigate', routeKey: 'identify', label: '打开 AI 拍照识物', desc: '拍照或相册双引擎识别海洋生物' })
	}
	if (/打卡足迹|我的足迹|打卡记录/.test(q) && /看|查|打开|去|跳转/.test(q)) {
		out.push({ type: 'app_navigate', routeKey: 'checkin_mine', label: '查看我的打卡足迹', desc: '浏览历史 GPS 海岸打卡记录' })
	}
	if (/观察点列表|所有观察点|全部观察点|去哪打卡|哪里可以打卡/.test(q)) {
		out.push({ type: 'app_navigate', routeKey: 'spots_list', label: '浏览 12 处福建海岸观察点', desc: '按区域/生境筛选并实地 GPS 打卡' })
	}
	if (/海况|潮汐表|赶海时间|天气|退潮|涨潮/.test(q)) {
		out.push({ type: 'app_navigate', routeKey: 'scene', label: '查看 24 小时潮汐与海况图', desc: '实时风力、潮位柱图与周边地图' })
	}
	return dedupeActions(out, 2)
}

/** 列出全部观察点供提示词参考 */
function listSpotNames() {
	try {
		const res = spotsRepo.listSpots({ status: 1, page: 1, pageSize: 20 })
		return ((res && res.list) || []).map((s) => s.name)
	} catch (e) {
		return []
	}
}

module.exports = {
	SAFE_APP_ROUTES,
	QUICK_COASTAL_PLACES,
	sanitizeClientAction,
	dedupeActions,
	searchSpeciesAndGuides,
	getCoastalWeatherAndTide,
	searchNearbyCoastalSpots,
	detectDirectAppActions,
	listSpotNames
}
