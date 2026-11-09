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

async function models(req, res) {
	sendOk(res, llm.catalog())
}

async function chat(req, res) {
	const body = await readBody(req, CHAT_BODY_LIMIT)
	const messages = readMessages(body.messages)

	const model = asString(body.model).trim() || config.LLM_MODEL
	if (!llm.isModelAllowed(model)) {
		throw new HttpError(CODES.PARAM, '不支持的模型：' + model)
	}

	const actor = guard(req, 'chat')

	// 知识库增强：从最近两条用户提问里找出提到的物种，注入 system prompt 并返回 refs
	const userTexts = messages
		.filter((message) => message.role === 'user')
		.slice(-2)
		.map((message) => message.content)
	const mentioned = speciesKb.extractMentionedSpecies(userTexts.join('\n'), 3)
	const knowledge = speciesKb.buildKnowledgePrompt(mentioned)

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
			knowledge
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

module.exports = { models, chat, identify, tts: ttsAudio }
