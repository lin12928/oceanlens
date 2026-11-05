const config = require('../config')
const { CODES, HttpError } = require('./errors')
const { describeNetworkError } = require('./http')

const TOKEN_URL = 'https://aip.baidubce.com/oauth/2.0/token'
const ANIMAL_URL = 'https://aip.baidubce.com/rest/2.0/image-classify/v1/animal'
const UPSTREAM_TIMEOUT = 20000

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

/**
 * 动物识别。image 为纯 base64（不带 data: 前缀）。
 * 返回 [{ name, score }]，score 是保留 1 位小数的百分比字符串，和前端旧实现一致。
 */
async function identify(image) {
	assertConfigured()
	const token = await getAccessToken()
	const form = new URLSearchParams({ image, top_num: '5', baike_num: '0' })

	let res
	try {
		res = await fetch(ANIMAL_URL + '?access_token=' + encodeURIComponent(token), {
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

	const list = Array.isArray(body.result) ? body.result : []
	const results = list
		.filter((item) => item && item.name)
		.map((item) => {
			const score = Number(item.score)
			return {
				name: String(item.name),
				score: Number.isFinite(score) ? (score * 100).toFixed(1) : '0.0'
			}
		})
	return results
}

module.exports = { isConfigured, getAccessToken, identify }
