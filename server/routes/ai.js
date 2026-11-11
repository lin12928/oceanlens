const config = require('../config')
const rate = require('../lib/rate-limit')
const llm = require('../lib/llm')
const baidu = require('../lib/baidu')
const speciesKb = require('../lib/species-kb')
const tts = require('../lib/tts')
const { clientIp, readBody, sendOk } = require('../lib/http')
const { optionalUser } = require('../lib/auth')
const { CODES, HttpError } = require('../lib/errors')
const { asString } = require('../lib/validate')

const CHAT_BODY_LIMIT = 128 * 1024
const IDENTIFY_BODY_LIMIT = 6 * 1024 * 1024
const RATE_WINDOW = 60 * 1000

// 已登录：按用户每分钟；游客：按 IP 每分钟，另加全站每日总上限
const LIMITS = {
	chatUser: 20,
	identifyUser: 10,
	chatGuest: 10,
	identifyGuest: 5
}

// 游客全站每日额度：进程内按自然日计数，重启归零（课程作业单进程足够）
let guestDay = ''
let guestCalls = 0

function today() {
	const now = new Date()
	const month = now.getMonth() + 1
	const day = now.getDate()
	return now.getFullYear() + '-' + (month < 10 ? '0' + month : month) + '-' + (day < 10 ? '0' + day : day)
}

function consumeGuestQuota() {
	const date = today()
	if (date !== guestDay) {
		guestDay = date
		guestCalls = 0
	}
	if (guestCalls >= config.AI_GUEST_DAILY_LIMIT) {
		throw new HttpError(CODES.RATE_LIMIT, '今日游客额度已用完，请登录后再试', 429)
	}
	guestCalls += 1
}

function enforceLimit(key, max, message) {
	if (rate.tooMany(key, max, RATE_WINDOW)) {
		throw new HttpError(CODES.RATE_LIMIT, message, 429)
	}
	rate.record(key)
}

/**
 * 识别 / 对话的准入。登录用户按用户限流；游客按 IP 限流并消耗全站每日额度。
 * 返回 { user, sessionSeed }：游客用 IP 作会话种子，x-opencode-session 依然稳定。
 */
function guard(req, kind) {
	const user = optionalUser(req)
	if (user) {
		enforceLimit(
			'ai-' + kind + ':' + user.id,
			kind === 'chat' ? LIMITS.chatUser : LIMITS.identifyUser,
			kind === 'chat' ? '聊天太频繁，请稍后再试' : '识别太频繁，请稍后再试'
		)
		return { user: user, sessionSeed: user.id }
	}

	const ip = clientIp(req)
	enforceLimit(
		'ai-' + kind + '-ip:' + ip,
		kind === 'chat' ? LIMITS.chatGuest : LIMITS.identifyGuest,
		'游客调用太频繁，请稍后再试或先登录'
	)
	consumeGuestQuota()
	return { user: null, sessionSeed: 'guest:' + ip }
}

function readMessages(input) {
	if (!Array.isArray(input) || input.length < 1 || input.length > 20) {
		throw new HttpError(CODES.PARAM, 'messages 需为 1–20 条')
	}
	return input.map((item, index) => {
		const position = '第 ' + (index + 1) + ' 条消息'
		const role = asString(item && item.role)
		if (role !== 'user' && role !== 'assistant') {
			throw new HttpError(CODES.PARAM, position + '的 role 只能是 user 或 assistant')
		}
		const content = asString(item && item.content)
		const length = Array.from(content).length
		if (length < 1 || length > 2000) {
			throw new HttpError(CODES.PARAM, position + '的 content 需为 1–2000 字')
		}
		return { role, content }
	})
}

/** 前端可能带 data:image/...;base64, 前缀，百度只要逗号后面的部分。 */
function stripDataPrefix(value) {
	const text = String(value || '')
	if (text.indexOf('data:') !== 0) return text
	const comma = text.indexOf(',')
	return comma < 0 ? '' : text.slice(comma + 1)
}

/** 对话可选参数：temperature / maxTokens / systemPrompt */
function readOptions(input) {
	if (input === undefined || input === null) return {}
	if (typeof input !== 'object' || Array.isArray(input)) {
		throw new HttpError(CODES.PARAM, 'options 格式不正确', 400)
	}
	const out = {}

	if (input.temperature !== undefined && input.temperature !== null && input.temperature !== '') {
		const temperature = Number(input.temperature)
		if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
			throw new HttpError(CODES.PARAM, 'temperature 需在 0–2 之间', 400)
		}
		out.temperature = temperature
	}
	if (input.maxTokens !== undefined && input.maxTokens !== null && input.maxTokens !== '') {
		const maxTokens = Number(input.maxTokens)
		if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 4096) {
			throw new HttpError(CODES.PARAM, 'maxTokens 需为 1–4096 的整数', 400)
		}
		out.maxTokens = maxTokens
	}
	if (input.systemPrompt !== undefined && input.systemPrompt !== null) {
		const systemPrompt = asString(input.systemPrompt)
		if (Array.from(systemPrompt).length > 1000) {
			throw new HttpError(CODES.PARAM, 'systemPrompt 最多 1000 字', 400)
		}
		out.systemPrompt = systemPrompt
	}
	return out
}

/** 自定义供应商：apiKey 为空视为未配置（回落默认网关）；填了就必须给合法 baseUrl。 */
function readCustomProvider(input) {
	if (input === undefined || input === null) return null
	if (typeof input !== 'object' || Array.isArray(input)) {
		throw new HttpError(CODES.PARAM, 'customProvider 格式不正确', 400)
	}
	const apiKey = asString(input.apiKey).trim()
	if (!apiKey) return null

	const baseUrl = asString(input.baseUrl).trim()
	if (!baseUrl) {
		throw new HttpError(CODES.PARAM, '请填写自定义接口地址', 400)
	}
	const protocol = asString(input.protocol).trim() || 'openai'
	if (protocol !== 'openai' && protocol !== 'anthropic') {
		throw new HttpError(CODES.PARAM, 'protocol 只支持 openai 或 anthropic', 400)
	}
	llm.validateCustomBaseUrl(baseUrl)
	return { baseUrl: baseUrl, apiKey: apiKey, protocol: protocol }
}

/** 供应商拉取/测试接口的轻量限流：按用户或 IP 每分钟 20 次。 */
function guardProvider(req) {
	const user = optionalUser(req)
	const ip = clientIp(req)
	const key = 'provider:' + (user ? user.id : ip)
	if (rate.tooMany(key, 20, RATE_WINDOW)) {
		throw new HttpError(CODES.RATE_LIMIT, '操作太频繁，请稍后再试', 429)
	}
	rate.record(key)
	return { user: user, sessionSeed: user ? user.id : 'guest:' + ip }
}

async function models(req, res) {
	sendOk(res, llm.catalog())
}

async function chat(req, res) {
	const body = await readBody(req, CHAT_BODY_LIMIT)
	const messages = readMessages(body.messages)
	const options = readOptions(body.options)
	const customProvider = readCustomProvider(body.customProvider)
	const enableRag = body.enableRag !== false

	let model
	if (customProvider) {
		model = asString(body.model).trim()
		if (!model) {
			throw new HttpError(CODES.PARAM, '请填写模型名称')
		}
		if (Array.from(model).length > 80) {
			throw new HttpError(CODES.PARAM, '模型名称最多 80 字')
		}
	} else {
		model = asString(body.model).trim() || config.LLM_MODEL
		if (!llm.isModelAllowed(model)) {
			throw new HttpError(CODES.PARAM, '不支持的模型：' + model)
		}
	}

	const actor = guard(req, 'chat')

	// 知识库增强：从最近两条用户提问里找出提到的物种，注入 system prompt 并返回 refs
	const userTexts = messages
		.filter((message) => message.role === 'user')
		.slice(-2)
		.map((message) => message.content)
	const mentioned = enableRag ? speciesKb.extractMentionedSpecies(userTexts.join('\n'), 3) : []
	const knowledge = enableRag ? speciesKb.buildKnowledgePrompt(mentioned) : ''

	// 停止生成：客户端断开时中断上游请求，避免白烧 token。
	const controller = new AbortController()
	let clientClosed = false
	res.on('close', () => {
		if (res.writableEnded) return
		clientClosed = true
		controller.abort()
		console.log('[ai] chat aborted by client')
	})

	try {
		const result = await llm.chat({
			sessionSeed: actor.sessionSeed,
			messages,
			model,
			signal: controller.signal,
			knowledge,
			customProvider,
			options,
			enableRag
		})
		sendOk(res, {
			reply: result.reply,
			model: result.model,
			refs: mentioned.map(speciesKb.toMatched)
		})
	} catch (error) {
		if (clientClosed || (error && error.code === 'CLIENT_ABORT')) return
		throw error
	}
}

/** POST /api/ai/provider-models：用自定义 Key 拉取远端模型列表。 */
async function providerModels(req, res) {
	const body = await readBody(req)
	const baseUrl = asString(body.baseUrl).trim()
	const apiKey = asString(body.apiKey).trim()
	const protocol = asString(body.protocol).trim() || 'openai'

	if (!baseUrl) {
		throw new HttpError(CODES.PARAM, '请填写自定义接口地址', 400)
	}
	if (!apiKey) {
		throw new HttpError(CODES.PARAM, '请填写 API Key', 400)
	}
	if (protocol !== 'openai' && protocol !== 'anthropic') {
		throw new HttpError(CODES.PARAM, 'protocol 只支持 openai 或 anthropic', 400)
	}

	guardProvider(req)
	const result = await llm.listProviderModels({ baseUrl, apiKey, protocol })
	sendOk(res, { models: result.models })
}

/** POST /api/ai/provider-test：测试默认网关或自定义网关的连通性与延迟。 */
async function providerTest(req, res) {
	const body = await readBody(req)
	const baseUrl = asString(body.baseUrl).trim()
	const apiKey = asString(body.apiKey).trim()
	const protocol = asString(body.protocol).trim() || 'openai'
	const model = asString(body.model).trim()

	if (protocol !== 'openai' && protocol !== 'anthropic') {
		throw new HttpError(CODES.PARAM, 'protocol 只支持 openai 或 anthropic', 400)
	}
	if ((baseUrl && !apiKey) || (!baseUrl && apiKey)) {
		throw new HttpError(CODES.PARAM, '自定义接口地址与 API Key 需要同时填写', 400)
	}

	const actor = guardProvider(req)
	const result = await llm.testProvider({
		baseUrl,
		apiKey,
		protocol,
		model,
		sessionSeed: actor.sessionSeed
	})
	sendOk(res, {
		ok: true,
		model: result.model,
		latencyMs: result.latencyMs,
		replyPreview: result.replyPreview
	})
}

async function identify(req, res) {
	const body = await readBody(req, IDENTIFY_BODY_LIMIT)

	const image = stripDataPrefix(body.image).replace(/\s+/g, '')
	if (!image) {
		throw new HttpError(CODES.PARAM, '请提供图片的 base64 内容')
	}
	if (!/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
		throw new HttpError(CODES.PARAM, '图片内容不是合法的 base64')
	}

	guard(req, 'identify')

	const results = await baidu.identify(image)
	const matchedResults = results.map((item) => {
		const matched = speciesKb.matchSpeciesByName(item.name)
		const extra = matched ? {} : { unlistedCard: speciesKb.buildUnlistedCard(item.name) }
		return Object.assign({}, item, { matched: matched }, extra)
	})
	sendOk(res, { results: matchedResults })
}

const TTS_LIMIT = 30
const TTS_TEXT_MAX = 300

/**
 * 语音播报：GET /api/ai/tts?text=... 或 POST /api/ai/tts { text }。
 * 游客与登录用户都能用，按用户 / IP 每分钟 30 次；超出 300 字自动截断。
 */
async function ttsAudio(req, res, ctx) {
	let raw = ''
	if (req.method === 'POST') {
		const body = await readBody(req)
		raw = asString(body.text)
	} else {
		raw = asString(ctx.url.searchParams.get('text'))
	}

	const text = raw.replace(/\s+/g, ' ').trim()
	const chars = Array.from(text)
	if (!chars.length) {
		throw new HttpError(CODES.PARAM, '请输入要朗读的文本', 400)
	}
	const clipped = chars.slice(0, TTS_TEXT_MAX).join('')

	const user = optionalUser(req)
	const ip = clientIp(req)
	const key = 'tts:' + (user ? user.id : ip)
	if (rate.tooMany(key, TTS_LIMIT, RATE_WINDOW)) {
		throw new HttpError(CODES.RATE_LIMIT, '语音播报太频繁，请稍后再试', 429)
	}
	rate.record(key)

	const buffer = await tts.synthesize(clipped)
	if (res.writableEnded) return
	res.writeHead(200, {
		'Content-Type': 'audio/mpeg',
		'Content-Length': buffer.length,
		'Accept-Ranges': 'bytes',
		'Cache-Control': 'public, max-age=86400',
		'Access-Control-Allow-Origin': '*',
		'X-Content-Type-Options': 'nosniff'
	})
	res.end(buffer)
}

module.exports = { models, chat, identify, tts: ttsAudio, providerModels, providerTest }
