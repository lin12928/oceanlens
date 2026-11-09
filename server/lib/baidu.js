const config = require('../config')
const { CODES, HttpError } = require('./errors')
const { describeNetworkError } = require('./http')

const TOKEN_URL = 'https://aip.baidubce.com/oauth/2.0/token'
const ANIMAL_PATH = '/rest/2.0/image-classify/v1/animal'
const PLANT_PATH = '/rest/2.0/image-classify/v1/plant'
const GENERAL_PATH = '/rest/2.0/image-classify/v2/advanced_general'
const UPSTREAM_TIMEOUT = 20000

// 主通道首项置信度低于该阈值（百分比）时启用辅通道
const LOW_SCORE = 30
const BACKGROUND_NAMES = new Set(['非动物', '非植物', '自然风景', '水域', '背景', '其他'])

// access_token 按 expires_in 提前 1 天过期，进程内复用，避免每次识别都换 token。
let cachedToken = ''
let cachedTokenExpiresAt = 0

function isConfigured() {
	return !!(config.BAIDU_API_KEY && config.BAIDU_SECRET_KEY)
}

function assertConfigured() {
	if (!isConfigured()) {
		throw new HttpError(CODES.AI_NOT_CONFIGURED, 'AI 服务未配置：缺少百度识别密钥', 503)
	}
}

function isTimeout(error) {
	const name = error && error.name
	return name === 'TimeoutError' || name === 'AbortError'
}

function upstreamError(prefix, error) {
	if (isTimeout(error)) {
		throw new HttpError(CODES.UPSTREAM_TIMEOUT, prefix + '：上游超时，请稍后再试', 504)
	}
	const reason = describeNetworkError(error)
	throw new HttpError(CODES.UPSTREAM, prefix + '：' + reason, 502)
}

async function readJson(res, label) {
	const raw = await res.text()
	let body = null
	try {
		body = JSON.parse(raw)
	} catch (error) {
		body = null
	}
	if (!res.ok || !body) {
		throw new HttpError(CODES.UPSTREAM, `百度${label}请求失败（HTTP ${res.status}）`, 502)
	}
	return body
}

async function getAccessToken() {
	assertConfigured()
	if (cachedToken && Date.now() < cachedTokenExpiresAt) return cachedToken

	const form = new URLSearchParams({
		grant_type: 'client_credentials',
		client_id: config.BAIDU_API_KEY,
		client_secret: config.BAIDU_SECRET_KEY
	})

	let res
	try {
		res = await fetch(TOKEN_URL, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: form.toString(),
			signal: AbortSignal.timeout(UPSTREAM_TIMEOUT)
		})
	} catch (error) {
		upstreamError('获取百度 access_token 失败', error)
	}

	const body = await readJson(res, '令牌服务')
	if (body.error || !body.access_token) {
		const reason = body.error_description || body.error || '未知错误'
		throw new HttpError(CODES.UPSTREAM, '获取百度 access_token 失败：' + reason, 502)
	}

	const expiresIn = Number(body.expires_in) || 30 * 24 * 3600
	cachedToken = String(body.access_token)
	cachedTokenExpiresAt = Date.now() + Math.max(60, expiresIn - 24 * 3600) * 1000
	return cachedToken
}

/** 通用图像分类调用：同一 access_token 可复用于动物 / 植物 / 通用物体。 */
async function callClassify(path, image, token, extraParams) {
	const url = 'https://aip.baidubce.com' + path + '?access_token=' + encodeURIComponent(token)
	const form = new URLSearchParams(Object.assign({ image: image, baike_num: '0' }, extraParams))

	let res
	try {
		res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: form.toString(),
			signal: AbortSignal.timeout(UPSTREAM_TIMEOUT)
		})
	} catch (error) {
		upstreamError('百度识别请求失败', error)
	}

	const body = await readJson(res, '识别服务')
	if (body.error_code) {
		if (Number(body.error_code) === 110 || Number(body.error_code) === 111) {
			cachedToken = ''
			cachedTokenExpiresAt = 0
		}
		throw new HttpError(
			CODES.UPSTREAM,
			'百度识别失败：' + (body.error_msg || '错误码 ' + body.error_code),
			502
		)
	}
	return body
}

/** 统一成 { name, value(百分比数值) }，过滤背景词 */
function normalizeItems(list, nameKey) {
	return (Array.isArray(list) ? list : [])
		.map((item) => ({
			name: String((item && (item[nameKey] || item.name || item.keyword)) || '').trim(),
			value: Number(item && item.score) * 100
		}))
		.filter((item) => item.name && !BACKGROUND_NAMES.has(item.name) && Number.isFinite(item.value) && item.value > 0)
}

/**
 * 多通道识别：
 * 1. 主通道 animal（top_num=5）；
 * 2. 首项为空 / 「非动物」/ 置信度 < 30 时，并行尝试 plant 与 advanced_general；
 * 3. 辅通道无权限或报错时静默忽略，合并去重后按置信度取前 5。
 */
async function identify(image) {
	assertConfigured()
	const token = await getAccessToken()

	const animalBody = await callClassify(ANIMAL_PATH, image, token, { top_num: '5' })
	const rawAnimal = Array.isArray(animalBody.result) ? animalBody.result : []
	const first = rawAnimal[0] || null
	const firstScore = first ? Number(first.score) * 100 : 0
	const needExtra = !rawAnimal.length || String((first && first.name) || '') === '非动物' || !(firstScore >= LOW_SCORE)

	let candidates = normalizeItems(rawAnimal, 'name')

	if (needExtra) {
		const requests = [
			callClassify(PLANT_PATH, image, token, { top_num: '5' }).then((body) => normalizeItems(body.result, 'name')),
			callClassify(GENERAL_PATH, image, token, { top_num: '5' }).then((body) => normalizeItems(body.result, 'keyword'))
		]
		const settled = await Promise.allSettled(requests)
		for (const result of settled) {
			if (result.status === 'fulfilled' && Array.isArray(result.value)) {
				candidates = candidates.concat(result.value)
			}
		}
	}

	const deduped = new Map()
	for (const item of candidates) {
		const current = deduped.get(item.name)
		if (!current || item.value > current.value) deduped.set(item.name, item)
	}

	return Array.from(deduped.values())
		.sort((a, b) => b.value - a.value)
		.slice(0, 5)
		.map((item) => ({ name: item.name, score: item.value.toFixed(1) }))
}

module.exports = { isConfigured, getAccessToken, identify }
