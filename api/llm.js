/**
 * 第三方大模型（LLM）接入封装
 * -----------------------------------------------------------
 * 已验证供应商：OpenCode Go（订阅制）
 *   网关地址：https://opencode.ai/inference/go/v1      ← 注意是 inference，不是 docs/zen
 *   三种协议：OpenAI 兼容 /chat/completions、Anthropic 兼容 /messages、/responses
 *   模型列表：GET /models
 *
 * 两个必须注意的网关要求（实测）：
 *   1. 每个会话必须带 x-opencode-session 头，否则 400 MissingSessionID；
 *   2. POST 接口不支持 CORS 预检（OPTIONS 返回 404），H5 端必须走开发服务器代理
 *      （manifest.json → h5.devServer.proxy 的 /llm-go），代理里同时带上
 *      网关要求的 User-Agent（浏览器 JS 无法自定义 User-Agent）。
 * -----------------------------------------------------------
 */

/** 官方网关（直连用） */
export const GATEWAY_BASE = 'https://opencode.ai/inference/go/v1'
/** H5 本地代理前缀（经 devServer 转发到官方网关；改过 manifest.json 需重启 H5 才生效） */
export const PROXY_BASE = '/llm-go/v1'
/** 独立的本地转发服务地址（tools/llm-proxy.mjs，带完整 CORS 头，不依赖 dev server 重启） */
export const LOCAL_PROXY_BASE = 'http://localhost:5178/v1'

/** 支持的协议 */
export const PROTOCOLS = [
	{ id: 'openai', name: 'OpenAI 兼容', path: '/chat/completions', tip: 'POST {base}/chat/completions' },
	{ id: 'anthropic', name: 'Anthropic 兼容', path: '/messages', tip: 'POST {base}/messages' },
	{ id: 'responses', name: 'Responses', path: '/responses', tip: 'POST {base}/responses' }
]

/** 供应商预设 */
export const PROVIDERS = [
	{ id: 'opencode-go', name: 'OpenCode Go', desc: '订阅制，一个 key 走三种协议（网关 /inference/go/v1）' },
	{ id: 'custom', name: '自定义 / 其它兼容服务', desc: '任何 OpenAI 或 Anthropic 兼容的地址都能填' }
]

/** OpenCode Go 可用模型（来自官方文档 Model ID 表） */
export const GO_MODELS = [
	{ id: 'glm-5.3', name: 'GLM-5.3', protocol: 'openai' },
	{ id: 'glm-5.3-flash', name: 'GLM-5.3-Flash', protocol: 'openai' },
	{ id: 'glm-5.2', name: 'GLM-5.2', protocol: 'openai' },
	{ id: 'kimi-k3', name: 'Kimi K3', protocol: 'openai' },
	{ id: 'kimi-k2.7-code', name: 'Kimi K2.7 Code', protocol: 'openai' },
	{ id: 'kimi-k2.6', name: 'Kimi K2.6', protocol: 'openai' },
	{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', protocol: 'openai' },
	{ id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', protocol: 'openai' },
	{ id: 'longcat-2.0', name: 'LongCat-2.0', protocol: 'openai' },
	{ id: 'mimo-v2.6-flash', name: 'MiMo V2.6 Flash', protocol: 'openai' },
	{ id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', protocol: 'anthropic' },
	{ id: 'minimax-m3', name: 'MiniMax M3', protocol: 'anthropic' },
	{ id: 'qwen3.8-max', name: 'Qwen3.8 Max', protocol: 'anthropic' },
	{ id: 'grok-4.7', name: 'Grok 4.7', protocol: 'responses' },
	{ id: 'gpt-5.6-luna', name: 'GPT 5.6 Luna', protocol: 'responses' }
]

/** 生成一个稳定的会话 ID（网关用来做路由与提示词缓存优化） */
export function newSessionId() {
	return 'ses_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
}

/** 默认接口地址：H5 走本地代理绕开跨域，其它端直连 */
export function defaultBaseUrl() {
	// #ifdef H5
	return PROXY_BASE
	// #endif
	// #ifndef H5
	return GATEWAY_BASE
	// #endif
}

/**
 * H5 端把"官方网关绝对地址"自动改走本地代理
 * 原因：该网关的 POST 接口不支持 CORS 预检（OPTIONS 返回 404），
 * 浏览器直连一定被拦；走同源的 /llm-go/v1 由开发服务器转发就没事。
 * 用户即使填了 https://opencode.ai/inference/go/v1，也会在这里被换成 /llm-go/v1。
 */
export function toProxyIfNeeded(base) {
	const value = String(base || '').trim()
	// #ifdef H5
	if (/^https?:\/\/opencode\.ai\/inference\/go\/v1\/?$/i.test(value)) return PROXY_BASE
	// #endif
	return value
}

/**
 * 地址纠错：把常见的手填错误自动修好
 *   https://opencode.ai/zen/go            → https://opencode.ai/inference/go/v1
 *   https://opencode.ai/docs/go/          → https://opencode.ai/inference/go/v1
 *   https://opencode.ai/inference/go      → https://opencode.ai/inference/go/v1
 *   .../v1/chat/completions（多写了尾巴）  → .../v1
 */
export function normalizeBaseUrl(input) {
	let url = String(input || '').trim().replace(/\s+/g, '')
	if (!url) return ''
	// 1) 去掉误粘贴的接口尾巴
	url = url.replace(/\/(chat\/completions|messages|responses|models)\/?$/i, '')
	// 2) opencode 的控制台/文档页地址 → 真正的接口网关
	url = url.replace(/^https?:\/\/opencode\.ai\/(docs\/)?(zen|go)(\/go)?\/?/i, GATEWAY_BASE)
	url = url.replace(/^https?:\/\/opencode\.ai\/inference\/zen\/?/i, 'https://opencode.ai/inference/go')
	// 3) 网关地址缺版本号时补上
	if (/^https?:\/\/opencode\.ai\/inference\/go$/i.test(url)) url = GATEWAY_BASE
	// 4) 末尾斜杠统一去掉
	url = url.replace(/\/+$/, '')
	return url
}

/** 自检接口地址，返回 { raw, base, requestUrl, warnings } */
export function inspectBaseUrl(input, protocolPath) {
	const raw = String(input || '').trim()
	const base = normalizeBaseUrl(raw) || defaultBaseUrl()
	const effectiveBase = toProxyIfNeeded(base)
	const proxied = effectiveBase !== base
	const warnings = []
	if (raw && base !== raw) warnings.push('地址不标准，已自动修正为 ' + base)
	if (/opencode\.ai/i.test(base) && !/\/inference\//i.test(base)) {
		warnings.push('opencode 的接口网关是 ' + GATEWAY_BASE + '，文档页地址不能当接口用')
	}
	if (proxied) {
		warnings.push('H5 端已自动改走本地代理 ' + effectiveBase + '（浏览器直连网关会被跨域拦下）')
	} else {
		// #ifdef H5
		if (/^https?:\/\//i.test(base)) {
			warnings.push('H5 直连第三方域名会触发跨域预检，而这个网关的 POST 不支持预检 —— 建议改成 ' + PROXY_BASE)
		}
		// #endif
	}
	return {
		raw: raw,
		base: base,
		effectiveBase: effectiveBase,
		proxied: proxied,
		requestUrl: effectiveBase + (protocolPath || ''),
		warnings: warnings
	}
}

/**
 * 是不是"本地转发/代理"地址
 * 这类地址的密钥由转发服务侧提供（从 tools/.env 读），前端可以不填 Key
 */
export function isLocalRelay(base) {
	const value = String(base || '').trim()
	if (value.indexOf(PROXY_BASE) === 0) return true
	return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(value)
}

function joinUrl(base, path) {
	const b = String(base || '').trim().replace(/\/+$/, '')
	if (!b) throw new Error('接口地址不能为空')
	return b + path
}

function baseHeaders(config) {
	const header = { 'Content-Type': 'application/json' }
	if (config.sessionId) header['x-opencode-session'] = config.sessionId
	return header
}

/** 按协议组装请求 */
export function buildRequest(config, messages) {
	const protocol = config.protocol || 'openai'
	const maxTokens = Number(config.maxTokens) || 512
	const temperature = config.temperature === '' || config.temperature === null || config.temperature === undefined
		? undefined
		: Number(config.temperature)
	const history = (messages || []).filter(m => m && m.content)

	// 没有 Key 时不带鉴权头（交给本地转发服务从 .env 注入）
	const bearer = config.apiKey ? { Authorization: 'Bearer ' + config.apiKey } : {}
	const anthropicKey = config.apiKey ? { 'x-api-key': config.apiKey } : {}

	if (protocol === 'anthropic') {
		const body = {
			model: config.model,
			max_tokens: maxTokens,
			messages: history.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))
		}
		if (config.systemPrompt) body.system = config.systemPrompt
		if (temperature !== undefined) body.temperature = temperature
		return {
			path: '/messages',
			body: body,
			header: Object.assign({ 'anthropic-version': '2023-06-01' }, anthropicKey)
		}
	}

	if (protocol === 'responses') {
		const body = {
			model: config.model,
			input: history.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
			max_output_tokens: maxTokens
		}
		if (config.systemPrompt) body.instructions = config.systemPrompt
		if (temperature !== undefined) body.temperature = temperature
		return { path: '/responses', body: body, header: bearer }
	}

	const list = config.systemPrompt
		? [{ role: 'system', content: config.systemPrompt }].concat(history)
		: history
	const body = { model: config.model, messages: list, max_tokens: maxTokens, stream: false }
	if (temperature !== undefined) body.temperature = temperature
	return { path: '/chat/completions', body: body, header: bearer }
}

/** 按协议解析回复文本 */
export function parseReply(protocol, data) {
	if (!data) return ''
	if (protocol === 'anthropic') {
		if (Array.isArray(data.content)) {
			return data.content.filter(b => b && typeof b.text === 'string').map(b => b.text).join('')
		}
		return ''
	}
	if (protocol === 'responses') {
		if (typeof data.output_text === 'string' && data.output_text) return data.output_text
		let text = ''
		if (Array.isArray(data.output)) {
			data.output.forEach(item => {
				if (item && Array.isArray(item.content)) {
					item.content.forEach(c => { if (c && typeof c.text === 'string') text += c.text })
				}
			})
		}
		return text
	}
	if (Array.isArray(data.choices) && data.choices.length) {
		const msg = data.choices[0].message || data.choices[0]
		if (msg && typeof msg.content === 'string') return msg.content
		if (msg && Array.isArray(msg.content)) return msg.content.map(c => (c && c.text) || '').join('')
	}
	return ''
}

/** 返回体是不是网页（说明地址错了/代理没生效） */
function looksLikeHtml(data) {
	return typeof data === 'string' && /^\s*<(!doctype|html)/i.test(data)
}

/** 从错误响应里挖出人能看懂的原因，并给出下一步建议 */
export function pickError(data, res) {
	const status = (res && res.statusCode) || ''
	if (looksLikeHtml(data)) {
		return 'HTTP ' + status + ' · 返回的是网页(HTML)而不是接口 JSON：' +
			'本地代理 ' + PROXY_BASE + ' 还没生效 —— 改过 manifest.json 后必须在 HBuilderX 里停止运行再重新运行到浏览器'
	}
	if (status === 404) {
		return 'HTTP 404 · 这个地址下没有该接口：检查是否漏了 /v1，或协议选错（OpenAI/Anthropic/Responses 路径不同）'
	}
	if (!data) return 'HTTP ' + status + '（无响应体）'
	if (typeof data === 'string') return 'HTTP ' + status + ' ' + data.slice(0, 200)
	const inner = data.error || data
	const msg = inner.message || inner.error_msg || inner.msg || data.message
	const type = inner.type ? inner.type + ': ' : ''
	if (msg) return (status ? 'HTTP ' + status + ' · ' : '') + type + msg
	return 'HTTP ' + status + ' ' + JSON.stringify(data).slice(0, 200)
}

/** 把 uni.request 的失败原因翻译成人话 */
function explainFail(err) {
	const msg = (err && (err.errMsg || err.message)) || ''
	if (/ERR_FAILED|Network Error|CORS|跨域|blocked/i.test(msg)) {
		return '请求被浏览器拦下（跨域 CORS）：H5 端请把接口地址改为 ' + PROXY_BASE +
			'（本地代理），并重启一次 H5 让 manifest.json 里的代理生效'
	}
	if (/timeout/i.test(msg)) return '请求超时：网络慢或超时时间设得太短（当前 ' + (err && err.timeout) + '）'
	return msg || '请求失败：地址写错、网络不通或被防火墙拦截'
}

/** 统一请求入口（uni.request，H5/小程序/App 通用） */
function request(config, method, path, data, header) {
	return new Promise((resolve, reject) => {
		let url
		try {
			url = joinUrl(toProxyIfNeeded(config.baseUrl), path)
		} catch (e) {
			reject(e)
			return
		}
		uni.request({
			url: url,
			method: method,
			data: data,
			header: Object.assign(baseHeaders(config), header || {}),
			timeout: Number(config.timeout) || 30000,
			success: (res) => resolve(res),
			fail: (err) => reject(new Error(explainFail(err)))
		})
	})
}

/** 拉取模型列表 GET /models */
export async function listModels(config) {
	const res = await request(config, 'GET', '/models')
	if (res.statusCode >= 400 || looksLikeHtml(res.data)) throw new Error(pickError(res.data, res))
	const raw = res.data && res.data.data ? res.data.data : res.data
	if (!Array.isArray(raw)) throw new Error('模型列表格式不符合预期：' + String(JSON.stringify(res.data)).slice(0, 160))
	return raw.map(m => (typeof m === 'string' ? { id: m, name: m } : { id: m.id || m.name, name: m.name || m.id }))
		.filter(m => m.id)
		.sort((a, b) => String(a.id).localeCompare(String(b.id)))
}

/** 发一条对话，返回 { text, raw } */
export async function chat(config, messages) {
	if (!config.apiKey && !isLocalRelay(config.baseUrl)) {
		throw new Error('还没有填 API Key（如果用本地转发服务，可以留空：Key 从 tools/.env 读）')
	}
	if (!config.model) throw new Error('还没有选模型')
	const req = buildRequest(config, messages)
	const res = await request(config, 'POST', req.path, req.body, req.header)
	if (res.statusCode >= 400 || looksLikeHtml(res.data)) throw new Error(pickError(res.data, res))
	const text = parseReply(config.protocol, res.data)
	if (!text) throw new Error('模型返回了空内容：' + String(JSON.stringify(res.data)).slice(0, 160))
	return { text: text, raw: res.data }
}

/**
 * 连通性测试：两步走
 *   ① GET /models —— 验地址可达 + Key 有效
 *   ② POST 一条极短消息 —— 验所选模型真能出话
 * 如果第一步就是地址/跨域级别的错误，第二步自动跳过，避免同样的报错刷两遍
 */
export async function testConnection(config) {
	const result = { auth: null, chat: null }

	const t0 = Date.now()
	try {
		const models = await listModels(config)
		result.auth = {
			ok: true,
			ms: Date.now() - t0,
			count: models.length,
			sample: models.slice(0, 5).map(m => m.id).join(', ')
		}
	} catch (e) {
		result.auth = { ok: false, ms: Date.now() - t0, error: String((e && e.message) || e) }
	}

	if (result.auth.ok === false && /跨域|网页\(HTML\)|ERR_FAILED|Network/i.test(result.auth.error)) {
		result.chat = { ok: false, skipped: true, error: '上一步就失败了（地址或跨域问题），先修好地址再测模型' }
		return result
	}

	const t1 = Date.now()
	try {
		const r = await chat(config, [{ role: 'user', content: '连通性测试，请只回复 ok' }])
		result.chat = { ok: true, ms: Date.now() - t1, reply: r.text.slice(0, 40) }
	} catch (e) {
		result.chat = { ok: false, ms: Date.now() - t1, error: String((e && e.message) || e) }
	}

	return result
}

export default {
	GATEWAY_BASE,
	PROXY_BASE,
	LOCAL_PROXY_BASE,
	isLocalRelay,
	toProxyIfNeeded,
	PROTOCOLS,
	PROVIDERS,
	GO_MODELS,
	newSessionId,
	defaultBaseUrl,
	normalizeBaseUrl,
	inspectBaseUrl,
	buildRequest,
	parseReply,
	pickError,
	listModels,
	chat,
	testConnection
}
