const config = require('../config')
const { logError, describeNetworkError } = require('../core/http')
const { createTtlCache } = require('../core/ttl-cache')

// 分层 TTL：城市/潮汐站 24h、实时天气 10m、预警 5m、预报 30m、海洋潮汐 3h
const CITY_TTL_MS = 24 * 60 * 60 * 1000
const TIDE_STATION_TTL_MS = 24 * 60 * 60 * 1000
const NOW_TTL_MS = 10 * 60 * 1000
const FORECAST_TTL_MS = 30 * 60 * 1000
const WARNING_TTL_MS = 5 * 60 * 1000
const TIDE_TTL_MS = 3 * 60 * 60 * 1000
const DEGRADED_TTL_MS = 60 * 1000

const cache = createTtlCache({ maxEntries: 400 })

function getApiHost() {
	const raw = String(process.env.QWEATHER_API_HOST || config.QWEATHER_API_HOST || '').trim()
	return raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
}

function getApiKey() {
	return String(process.env.QWEATHER_API_KEY || config.QWEATHER_API_KEY || '').trim()
}

function isConfigured() {
	return Boolean(getApiHost() && getApiKey())
}

function getTimeoutMs() {
	const val = Number(process.env.GEO_TIMEOUT_MS || config.GEO_TIMEOUT_MS)
	return Number.isFinite(val) && val >= 1000 ? Math.min(20000, Math.round(val)) : 8000
}

function formatLocationParam(lat, lng) {
	// 和风位置参数：经度在前、纬度在后，最多保留 2 位小数
	return `${Number(lng).toFixed(2)},${Number(lat).toFixed(2)}`
}

function todayYyyymmddChina() {
	const now = new Date(Date.now() + 8 * 3600 * 1000)
	const y = now.getUTCFullYear()
	const m = String(now.getUTCMonth() + 1).padStart(2, '0')
	const d = String(now.getUTCDate()).padStart(2, '0')
	return `${y}${m}${d}`
}

function parseWindScaleMax(windScale) {
	const text = String(windScale || '')
	const matches = text.match(/\d+/g)
	if (!matches || !matches.length) return 0
	return Math.max(...matches.map((n) => Number(n) || 0))
}

function resolveDegradedTtl(result, normalTtl) {
	return result && result.degraded ? DEGRADED_TTL_MS : normalTtl
}

async function fetchQWeather(pathname, paramsObj = {}) {
	const host = getApiHost()
	const apiKey = getApiKey()
	if (!host || !apiKey) {
		return {
			ok: false,
			httpStatus: 0,
			code: 'NO_CONFIG',
			reason: '未配置和风天气专属域名或 API Key（QWEATHER_API_HOST / QWEATHER_API_KEY）'
		}
	}

	const query = new URLSearchParams()
	for (const [k, v] of Object.entries(paramsObj)) {
		if (v !== undefined && v !== null && String(v).trim() !== '') {
			query.set(k, String(v).trim())
		}
	}
	const qs = query.toString()
	const url = `https://${host}${pathname}${qs ? '?' + qs : ''}`

	try {
		const res = await fetch(url, {
			method: 'GET',
			headers: {
				'X-QW-Api-Key': apiKey,
				Accept: 'application/json'
			},
			signal: AbortSignal.timeout(getTimeoutMs())
		})
		const text = await res.text()
		let json = null
		try {
			json = JSON.parse(text)
		} catch (e) {
			json = null
		}

		if (res.status === 403 || (json && String(json.code) === '403')) {
			logError(`[qweather] ${pathname} 403 无接口访问权限`)
			return { ok: false, httpStatus: res.status, code: '403', permissionDenied: true, reason: '当前和风订阅未开通该接口权限（403）' }
		}
		if (res.status === 401 || (json && String(json.code) === '401')) {
			logError(`[qweather] ${pathname} 401 鉴权失败`)
			return { ok: false, httpStatus: res.status, code: '401', reason: '和风天气 Key 校验未通过（401）' }
		}
		if (res.status === 402 || (json && String(json.code) === '402')) {
			logError(`[qweather] ${pathname} 402 超过当日配额`)
			return { ok: false, httpStatus: res.status, code: '402', reason: '和风天气接口今日调用额度已用尽（402）' }
		}
		if (json && String(json.code) === '204') {
			return { ok: true, empty: true, json }
		}
		if (!res.ok || !json || String(json.code) !== '200') {
			const code = (json && String(json.code)) || String(res.status)
			logError(`[qweather] ${pathname} 异常 HTTP=${res.status} code=${code}`)
			return { ok: false, httpStatus: res.status, code, reason: `和风天气接口暂不可用（code ${code}）` }
		}
		return { ok: true, empty: false, json }
	} catch (error) {
		const msg = describeNetworkError(error)
		logError(`[qweather] ${pathname} 请求失败：${msg}`)
		return { ok: false, httpStatus: 0, code: 'NETWORK', reason: `和风天气请求失败：${msg}` }
	}
}

async function lookupCity(lat, lng) {
	const loc = formatLocationParam(lat, lng)
	const { value, cacheHit } = await cache.getOrFetch(
		`qw:city:${loc}`,
		CITY_TTL_MS,
		async () => {
			const res = await fetchQWeather('/geo/v2/city/lookup', { location: loc, lang: 'zh' })
			if (!res.ok) return { degraded: true, reason: res.reason, data: null }
			const first = Array.isArray(res.json.location) ? res.json.location[0] : null
			if (!first) return { degraded: false, reason: '', data: null }
			return {
				degraded: false,
				reason: '',
				data: {
					id: String(first.id || ''),
					name: String(first.name || ''),
					adm2: String(first.adm2 || ''),
					adm1: String(first.adm1 || ''),
					country: String(first.country || '')
				}
			}
		},
		{ resolveTtl: resolveDegradedTtl }
	)
	return Object.assign({}, value, { cacheHit })
}

async function lookupTideStation(lat, lng) {
	const loc = formatLocationParam(lat, lng)
	const { value, cacheHit } = await cache.getOrFetch(
		`qw:tsta:${loc}`,
		TIDE_STATION_TTL_MS,
		async () => {
			const res = await fetchQWeather('/geo/v2/poi/lookup', {
				location: loc,
				type: 'TSTA',
				range: '50',
				number: '3',
				lang: 'zh'
			})
			if (!res.ok) {
				// 404/204 表示 50km 内无潮汐观测站（例如内陆城市），属于正常无站而非故障
				if (res.code === '404' || res.code === '204') {
					return { degraded: false, reason: '50km 内无潮汐观测站', station: null }
				}
				return {
					degraded: true,
					permissionDenied: Boolean(res.permissionDenied),
					reason: res.reason,
					station: null
				}
			}
			if (res.empty || !Array.isArray(res.json.poi) || !res.json.poi.length) {
				return { degraded: false, reason: '50km 内无潮汐观测站', station: null }
			}
			const first = res.json.poi[0]
			return {
				degraded: false,
				reason: '',
				station: {
					id: String(first.id || ''),
					name: String(first.name || ''),
					adm2: String(first.adm2 || ''),
					adm1: String(first.adm1 || ''),
					lat: Number(first.lat) || null,
					lng: Number(first.lon) || null
				}
			}
		},
		{ resolveTtl: resolveDegradedTtl }
	)
	return Object.assign({}, value, { cacheHit })
}

async function getWeatherNow(lat, lng) {
	const loc = formatLocationParam(lat, lng)
	const { value, cacheHit } = await cache.getOrFetch(
		`qw:now:${loc}`,
		NOW_TTL_MS,
		async () => {
			const res = await fetchQWeather('/v7/weather/now', { location: loc, lang: 'zh' })
			if (!res.ok) return { degraded: true, reason: res.reason, data: null }
			const now = res.json.now || {}
			return {
				degraded: false,
				reason: '',
				data: {
					obsTime: String(now.obsTime || ''),
					temp: String(now.temp || ''),
					feelsLike: String(now.feelsLike || ''),
					text: String(now.text || ''),
					icon: String(now.icon || ''),
					windDir: String(now.windDir || ''),
					windScale: String(now.windScale || ''),
					windSpeed: String(now.windSpeed || ''),
					humidity: String(now.humidity || ''),
					vis: String(now.vis || ''),
					precip: String(now.precip || '')
				}
			}
		},
		{ resolveTtl: resolveDegradedTtl }
	)
	return Object.assign({}, value, { cacheHit })
}

async function getWeather24h(lat, lng) {
	const loc = formatLocationParam(lat, lng)
	const { value, cacheHit } = await cache.getOrFetch(
		`qw:24h:${loc}`,
		FORECAST_TTL_MS,
		async () => {
			const res = await fetchQWeather('/v7/weather/24h', { location: loc, lang: 'zh' })
			if (!res.ok) return { degraded: true, reason: res.reason, list: [] }
			const raw = Array.isArray(res.json.hourly) ? res.json.hourly : []
			const list = raw.slice(0, 12).map((h) => ({
				fxTime: String(h.fxTime || ''),
				temp: String(h.temp || ''),
				text: String(h.text || ''),
				icon: String(h.icon || ''),
				windDir: String(h.windDir || ''),
				windScale: String(h.windScale || ''),
				pop: String(h.pop || '')
			}))
			return { degraded: false, reason: '', list }
		},
		{ resolveTtl: resolveDegradedTtl }
	)
	return Object.assign({}, value, { cacheHit })
}

async function getWeather7d(lat, lng) {
	const loc = formatLocationParam(lat, lng)
	const { value, cacheHit } = await cache.getOrFetch(
		`qw:7d:${loc}`,
		FORECAST_TTL_MS,
		async () => {
			const res = await fetchQWeather('/v7/weather/7d', { location: loc, lang: 'zh' })
			if (!res.ok) return { degraded: true, reason: res.reason, today: null, list: [] }
			const raw = Array.isArray(res.json.daily) ? res.json.daily : []
			const list = raw.slice(0, 3).map((d) => ({
				fxDate: String(d.fxDate || ''),
				sunrise: String(d.sunrise || ''),
				sunset: String(d.sunset || ''),
				tempMax: String(d.tempMax || ''),
				tempMin: String(d.tempMin || ''),
				textDay: String(d.textDay || ''),
				textNight: String(d.textNight || ''),
				windScaleDay: String(d.windScaleDay || ''),
				uvIndex: String(d.uvIndex || '')
			}))
			return { degraded: false, reason: '', today: list[0] || null, list }
		},
		{ resolveTtl: resolveDegradedTtl }
	)
	return Object.assign({}, value, { cacheHit })
}

async function getWarnings(lat, lng) {
	const loc = formatLocationParam(lat, lng)
	const { value, cacheHit } = await cache.getOrFetch(
		`qw:warn:${loc}`,
		WARNING_TTL_MS,
		async () => {
			const res = await fetchQWeather('/v7/warning/now', { location: loc, lang: 'zh' })
			if (!res.ok) return { degraded: true, reason: res.reason, list: [] }
			const raw = Array.isArray(res.json.warning) ? res.json.warning : []
			const list = raw.map((w) => ({
				id: String(w.id || ''),
				title: String(w.title || ''),
				typeName: String(w.typeName || ''),
				level: String(w.level || ''),
				severity: String(w.severity || ''),
				severityColor: String(w.severityColor || ''),
				pubTime: String(w.pubTime || ''),
				text: String(w.text || '').slice(0, 240)
			}))
			return { degraded: false, reason: '', list }
		},
		{ resolveTtl: resolveDegradedTtl }
	)
	return Object.assign({}, value, { cacheHit })
}

async function getOceanTide(stationId, dateStr) {
	const id = String(stationId || '').trim()
	const date = String(dateStr || todayYyyymmddChina()).trim()
	if (!id) {
		return { degraded: false, permissionDenied: false, reason: '附近无潮汐观测站', tideTable: [], tideHourly: [], cacheHit: false }
	}
	const { value, cacheHit } = await cache.getOrFetch(
		`qw:tide:${id}:${date}`,
		TIDE_TTL_MS,
		async () => {
			const res = await fetchQWeather('/v7/ocean/tide', { location: id, date })
			if (!res.ok) {
				if (res.permissionDenied) {
					return {
						degraded: true,
						permissionDenied: true,
						reason: '潮汐权限未开通，仅展示实时风力与天气',
						tideTable: [],
						tideHourly: []
					}
				}
				return {
					degraded: true,
					permissionDenied: false,
					reason: res.reason,
					tideTable: [],
					tideHourly: []
				}
			}
			const tideTable = (Array.isArray(res.json.tideTable) ? res.json.tideTable : []).map((t) => ({
				fxTime: String(t.fxTime || ''),
				height: String(t.height || ''),
				type: String(t.type || '') // H=满潮, L=干潮
			}))
			const tideHourly = (Array.isArray(res.json.tideHourly) ? res.json.tideHourly : []).map((t) => ({
				fxTime: String(t.fxTime || ''),
				height: String(t.height || '')
			}))
			return {
				degraded: false,
				permissionDenied: false,
				reason: '',
				tideTable,
				tideHourly
			}
		},
		{ resolveTtl: resolveDegradedTtl }
	)
	return Object.assign({}, value, { cacheHit })
}

function formatHm(isoStr) {
	const text = String(isoStr || '')
	const m = text.match(/T(\d{2}:\d{2})/)
	if (m) return m[1]
	const m2 = text.match(/(\d{2}:\d{2})/)
	return m2 ? m2[1] : text
}

/**
 * 基于真实气象、灾害预警与潮汐表评估「赶海 / 潮间带观测适宜度」。
 * 严禁编造任何未获取到的天气或潮汐数据。
 */
function evaluateCoastalSuitability({ weatherNow, warnings, tide, todaySun }) {
	const activeWarnings = Array.isArray(warnings) ? warnings : []
	const tideTable = (tide && Array.isArray(tide.tideTable)) ? tide.tideTable : []
	const nowMs = Date.now()

	// 计算最近干潮（L）与满潮（H）
	let nextLow = null
	let closestLowDiffMin = Infinity
	let nextHigh = null
	for (const item of tideTable) {
		const ts = Date.parse(item.fxTime)
		if (!Number.isFinite(ts)) continue
		const diffMin = Math.round((ts - nowMs) / 60000)
		if (item.type === 'L') {
			if (Math.abs(diffMin) < Math.abs(closestLowDiffMin)) {
				closestLowDiffMin = diffMin
			}
			if (diffMin >= -120 && (!nextLow || ts < nextLow.ts)) {
				nextLow = { ts, fxTime: item.fxTime, hm: formatHm(item.fxTime), height: item.height, diffMin }
			}
		} else if (item.type === 'H') {
			if (diffMin >= -30 && (!nextHigh || ts < nextHigh.ts)) {
				nextHigh = { ts, fxTime: item.fxTime, hm: formatHm(item.fxTime), height: item.height, diffMin }
			}
		}
	}
	if (!nextLow) {
		const anyLow = tideTable.find((t) => t.type === 'L')
		if (anyLow) {
			nextLow = { fxTime: anyLow.fxTime, hm: formatHm(anyLow.fxTime), height: anyLow.height, diffMin: null }
		}
	}
	if (!nextHigh) {
		const anyHigh = tideTable.find((t) => t.type === 'H')
		if (anyHigh) {
			nextHigh = { fxTime: anyHigh.fxTime, hm: formatHm(anyHigh.fxTime), height: anyHigh.height, diffMin: null }
		}
	}

	const inLowTideWindow = Number.isFinite(closestLowDiffMin) && Math.abs(closestLowDiffMin) <= 120
	const windMax = weatherNow ? parseWindScaleMax(weatherNow.windScale) : 0
	const weatherText = weatherNow ? String(weatherNow.text || '') : ''
	const isStormyText = /暴雨|雷阵雨|台风|冰雹|大风|暴雪|强对流/.test(weatherText)
	const isRainyText = /雨|雷/.test(weatherText)
	const severeWarning = activeWarnings.find((w) => /台风|大风|暴雨|雷电|海浪|风暴潮|橙|红/.test(`${w.typeName}${w.level}${w.severityColor}${w.title}`))

	// 简单判断日出日落光线提示（基于中国东八区当前时间）
	let isNight = false
	if (todaySun && todaySun.sunrise && todaySun.sunset) {
		const chinaNow = new Date(nowMs + 8 * 3600 * 1000)
		const nowMin = chinaNow.getUTCHours() * 60 + chinaNow.getUTCMinutes()
		const parseHm = (s) => {
			const parts = String(s || '').split(':')
			return parts.length === 2 ? Number(parts[0]) * 60 + Number(parts[1]) : -1
		}
		const sr = parseHm(todaySun.sunrise)
		const ss = parseHm(todaySun.sunset)
		if (sr >= 0 && ss >= 0) {
			isNight = nowMin < sr || nowMin > ss
		}
	}

	// 无真实天气数据时诚实返回未知状态
	if (!weatherNow) {
		return {
			level: 'unknown',
			score: null,
			label: '海况数据暂缺',
			badge: '降级提示',
			summary: '暂未获取到实时天气与海风数据，下海或前往礁石滩涂前请先核实当地气象与潮汐表。',
			tips: ['穿防滑涉水鞋，结伴同行', '涨潮前及时撤离低洼礁石与滩涂'],
			inLowTideWindow: false,
			isNight,
			nextLowTide: nextLow ? { time: nextLow.hm, height: nextLow.height, fxTime: nextLow.fxTime } : null,
			nextHighTide: nextHigh ? { time: nextHigh.hm, height: nextHigh.height, fxTime: nextHigh.fxTime } : null
		}
	}

	if (severeWarning || isStormyText || windMax >= 7) {
		const reason = severeWarning
			? `当前发布「${severeWarning.typeName || severeWarning.title}」预警`
			: (windMax >= 7 ? `当前海风达 ${weatherNow.windScale} 级` : `当前天气为${weatherText}`)
		return {
			level: 'danger',
			score: 20,
			label: '海况不佳 · 切勿下滩涂',
			badge: '安全警示',
			summary: `${reason}，风浪与涨潮风险显著升高，请勿进入礁石区与泥滩，建议改为室内或岸上安全远观。`,
			tips: ['远离礁石迎浪面与低洼潮沟', '关注最新气象灾害预警解除通知'],
			inLowTideWindow,
			isNight,
			nextLowTide: nextLow ? { time: nextLow.hm, height: nextLow.height, fxTime: nextLow.fxTime } : null,
			nextHighTide: nextHigh ? { time: nextHigh.hm, height: nextHigh.height, fxTime: nextHigh.fxTime } : null
		}
	}

	if (windMax >= 5 || isRainyText || activeWarnings.length > 0) {
		const tips = ['礁石与泥滩湿滑，务必穿防滑鞋并远离浪涌区']
		if (nextLow) tips.push(`参考干潮时刻 ${nextLow.hm}（潮高 ${nextLow.height}m）`)
		return {
			level: 'caution',
			score: 52,
			label: '海风偏大 · 谨慎观测',
			badge: '注意防风',
			summary: `当前${weatherText}、${weatherNow.windDir}${weatherNow.windScale}级，建议优先选择高处栈道观鸟或浅岸短时观察。`,
			tips,
			inLowTideWindow,
			isNight,
			nextLowTide: nextLow ? { time: nextLow.hm, height: nextLow.height, fxTime: nextLow.fxTime } : null,
			nextHighTide: nextHigh ? { time: nextHigh.hm, height: nextHigh.height, fxTime: nextHigh.fxTime } : null
		}
	}

	if (inLowTideWindow && !isNight) {
		return {
			level: 'optimal',
			score: 92,
			label: '退潮窗口 · 适宜潮间带观测',
			badge: '推荐观测',
			summary: `当前${weatherText}、${weatherNow.windDir}${weatherNow.windScale}级，正值干潮前后 2 小时黄金窗口（干潮 ${nextLow ? nextLow.hm : ''}），滩涂与潮池生物最活跃。`,
			tips: [
				'勿徒手触碰海胆、蓝环章鱼、水母等刺毒生物',
				nextHigh ? `下次满潮约 ${nextHigh.hm}，请提前 1 小时撤离滩涂` : '随时留意涨潮潮水变化，勿在孤礁久留'
			],
			inLowTideWindow: true,
			isNight: false,
			nextLowTide: nextLow ? { time: nextLow.hm, height: nextLow.height, fxTime: nextLow.fxTime } : null,
			nextHighTide: nextHigh ? { time: nextHigh.hm, height: nextHigh.height, fxTime: nextHigh.fxTime } : null
		}
	}

	const tideNote = nextLow
		? `下次干潮约 ${nextLow.hm}（${nextLow.height}m），建议在干潮前后 2 小时前往潮间带。`
		: (tide && tide.reason ? `${tide.reason}；` : '') + '当前风力柔和，适合滨海步道漫游与生态科普观察。'

	return {
		level: isNight ? 'caution' : 'good',
		score: isNight ? 62 : 78,
		label: isNight ? '夜间沿海 · 结伴携灯' : '海况平稳 · 适宜滨海探索',
		badge: isNight ? '夜观提醒' : '天气良好',
		summary: `当前${weatherText} ${weatherNow.temp}℃，${weatherNow.windDir}${weatherNow.windScale}级。${tideNote}`,
		tips: isNight
			? ['夜间海边光线不足，切勿独自下礁石或深泥滩', '观蓝眼泪或夜行生物时请使用弱光手电减少干扰']
			: ['备好防晒与防滑鞋，文明观察不带走活体生物', todaySun && todaySun.sunset ? `今日日落 ${todaySun.sunset}，注意返程光线` : '关注当地潮汐起落时间'],
		inLowTideWindow,
		isNight,
		nextLowTide: nextLow ? { time: nextLow.hm, height: nextLow.height, fxTime: nextLow.fxTime } : null,
		nextHighTide: nextHigh ? { time: nextHigh.hm, height: nextHigh.height, fxTime: nextHigh.fxTime } : null
	}
}

/**
 * 一次性并行聚合当前坐标的天气、预警、24h/7d 预报、潮汐观测站与当日潮汐表。
 */
async function getCoastalWeatherBundle(lat, lng) {
	if (!isConfigured()) {
		const reason = '未配置和风天气专属域名或 API Key'
		const suitability = evaluateCoastalSuitability({ weatherNow: null, warnings: [], tide: null, todaySun: null })
		return {
			degraded: true,
			reason,
			city: null,
			weather: {
				degraded: true,
				reason,
				now: null,
				hourly24: [],
				today: null,
				warnings: []
			},
			tide: {
				degraded: true,
				permissionDenied: false,
				reason,
				station: null,
				tideTable: [],
				tideHourly: []
			},
			suitability,
			cacheHits: { city: false, now: false, hourly24: false, daily7d: false, warnings: false, tideStation: false, tide: false }
		}
	}

	const [cityRes, nowRes, h24Res, d7Res, warnRes, stationRes] = await Promise.all([
		lookupCity(lat, lng),
		getWeatherNow(lat, lng),
		getWeather24h(lat, lng),
		getWeather7d(lat, lng),
		getWarnings(lat, lng),
		lookupTideStation(lat, lng)
	])

	let tideRes = {
		degraded: Boolean(stationRes.degraded),
		permissionDenied: Boolean(stationRes.permissionDenied),
		reason: stationRes.reason || '',
		tideTable: [],
		tideHourly: [],
		cacheHit: Boolean(stationRes.cacheHit)
	}
	if (stationRes.station && stationRes.station.id) {
		tideRes = await getOceanTide(stationRes.station.id, todayYyyymmddChina())
	}

	const tidePayload = {
		degraded: Boolean(tideRes.degraded),
		permissionDenied: Boolean(tideRes.permissionDenied),
		reason: tideRes.reason || '',
		station: stationRes.station || null,
		tideTable: tideRes.tideTable || [],
		tideHourly: tideRes.tideHourly || []
	}

	const weatherDegraded = Boolean(nowRes.degraded)
	const suitability = evaluateCoastalSuitability({
		weatherNow: nowRes.data,
		warnings: warnRes.list,
		tide: tidePayload,
		todaySun: d7Res.today
	})

	return {
		degraded: weatherDegraded,
		reason: weatherDegraded ? nowRes.reason : '',
		city: cityRes.data || null,
		weather: {
			degraded: weatherDegraded,
			reason: weatherDegraded ? nowRes.reason : '',
			now: nowRes.data || null,
			hourly24: h24Res.list || [],
			today: d7Res.today || null,
			warnings: warnRes.list || []
		},
		tide: tidePayload,
		suitability,
		cacheHits: {
			city: Boolean(cityRes.cacheHit),
			now: Boolean(nowRes.cacheHit),
			hourly24: Boolean(h24Res.cacheHit),
			daily7d: Boolean(d7Res.cacheHit),
			warnings: Boolean(warnRes.cacheHit),
			tideStation: Boolean(stationRes.cacheHit),
			tide: Boolean(tideRes.cacheHit)
		}
	}
}

module.exports = {
	isConfigured,
	lookupCity,
	lookupTideStation,
	getWeatherNow,
	getWeather24h,
	getWeather7d,
	getWarnings,
	getOceanTide,
	evaluateCoastalSuitability,
	getCoastalWeatherBundle,
	cacheStats: () => cache.stats()
}
