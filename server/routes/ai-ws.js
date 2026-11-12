const config = require('../config')
const rate = require('../lib/rate-limit')
const llm = require('../lib/llm')
const speciesKb = require('../lib/species-kb')
const tokenLib = require('../lib/token')
const db = require('../lib/db')
const { clientIp } = require('../lib/http')
const { CODES, HttpError } = require('../lib/errors')
const { asString } = require('../lib/validate')

const RATE_WINDOW = 60 * 1000
const CHAT_USER_LIMIT = 20
const CHAT_GUEST_LIMIT = 10

// 游客全站每日额度：与 HTTP 版各自计数（WebSocket 单独进程内计数）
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

function resolveUser(rawToken) {
	const text = String(rawToken || '').trim()
	if (!text) return null
	try {
		const payload = tokenLib.verifyToken(text)
		const row = db.findById(payload.uid)
		if (!row || Number(row.token_version) !== payload.version) return null
		return row
	} catch (error) {
		// WebSocket 契约：token 缺失或失效一律按游客处理，不中断连接
		return null
	}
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
		return { role: role, content: content }
	})
}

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

function guardChat(user, ip) {
	const key = user ? 'ws-chat:' + user.id : 'ws-chat-ip:' + ip
	const limit = user ? CHAT_USER_LIMIT : CHAT_GUEST_LIMIT
	if (rate.tooMany(key, limit, RATE_WINDOW)) {
		throw new HttpError(
			CODES.RATE_LIMIT,
			user ? '聊天太频繁，请稍后再试' : '游客调用太频繁，请稍后再试或先登录',
			429
		)
	}
	rate.record(key)
	if (!user) consumeGuestQuota()
}

function sendError(conn, reqId, error) {
	const known = error instanceof HttpError
	if (!known) console.error('[ws] chat error:', error)
	conn.sendJson({
		type: 'error',
		reqId: reqId || '',
		code: known ? error.code : CODES.SERVER,
		message: known ? error.message : '服务开小差了，请稍后再试'
	})
}

function pickModel(body, customProvider) {
	if (customProvider) {
		const model = asString(body.model).trim()
		if (!model) throw new HttpError(CODES.PARAM, '请填写模型名称')
		if (Array.from(model).length > 80) throw new HttpError(CODES.PARAM, '模型名称最多 80 字')
		return model
	}
	const model = asString(body.model).trim() || config.LLM_MODEL
	if (!llm.isModelAllowed(model)) {
		throw new HttpError(CODES.PARAM, '不支持的模型：' + model)
	}
	return model
}

async function handleChat(conn, state, msg) {
	const reqId = asString(msg.reqId).trim() || 'r_' + Date.now() + '_' + Math.random().toString(16).slice(2, 8)
	if (Array.from(reqId).length > 80) {
		throw new HttpError(CODES.PARAM, 'reqId 最多 80 字')
	}
	if (state.inflight.has(reqId)) {
		throw new HttpError(CODES.PARAM, '该 reqId 正在生成，请先 abort 或换一个 reqId')
	}

	const messages = readMessages(msg.messages)
	const options = readOptions(msg.options)
	const customProvider = readCustomProvider(msg.customProvider)
	const model = pickModel(msg, customProvider)
	const enableRag = msg.enableRag !== false

	const user = resolveUser(msg.token || state.token)
	const ip = state.ip
	guardChat(user, ip)

	const userTexts = messages
		.filter((message) => message.role === 'user')
		.slice(-2)
		.map((message) => message.content)
	const mentioned = enableRag ? speciesKb.extractMentionedSpecies(userTexts.join('\n'), 3) : []
	const knowledge = enableRag ? speciesKb.buildKnowledgePrompt(mentioned) : ''
	const refs = mentioned.map(speciesKb.toMatched)

	// 契约要求先推 refs，再开始流式正文
	conn.sendJson({ type: 'refs', reqId: reqId, refs: refs })

	const controller = new AbortController()
	const record = { controller: controller, aborted: false }
	state.inflight.set(reqId, record)

	try {
		const result = await llm.streamChat({
			sessionSeed: user ? user.id : 'guest:' + ip,
			messages: messages,
			model: model,
			signal: controller.signal,
			knowledge: knowledge,
			customProvider: customProvider,
			options: options,
			enableRag: enableRag,
			onDelta: (piece) => {
				if (record.aborted) return
				conn.sendJson({ type: 'delta', reqId: reqId, content: piece })
			}
		})
		if (record.aborted) return
		conn.sendJson({
			type: 'done',
			reqId: reqId,
			reply: result.reply,
			model: result.model,
			refs: refs
		})
	} catch (error) {
		if (record.aborted || (error && error.code === 'CLIENT_ABORT')) {
			if (!record.aborted) conn.sendJson({ type: 'aborted', reqId: reqId })
			return
		}
		sendError(conn, reqId, error)
	} finally {
		state.inflight.delete(reqId)
	}
}

function handleAbort(conn, state, msg) {
	const reqId = asString(msg.reqId).trim()
	const record = reqId ? state.inflight.get(reqId) : null
	if (record) {
		record.aborted = true
		record.controller.abort()
	}
	conn.sendJson({ type: 'aborted', reqId: reqId || '' })
}

async function handleMessage(conn, state, raw) {
	let msg
	try {
		msg = JSON.parse(String(raw))
	} catch (error) {
		throw new HttpError(CODES.PARAM, '消息不是合法 JSON')
	}
	if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
		throw new HttpError(CODES.PARAM, '消息必须是 JSON 对象')
	}

	const type = asString(msg.type).trim()
	if (type === 'ping') {
		conn.sendJson({ type: 'pong', time: msg.time, serverTime: Date.now() })
		return
	}
	if (type === 'abort') {
		handleAbort(conn, state, msg)
		return
	}
	if (type === 'chat') {
		const reqId = asString(msg.reqId).trim()
		try {
			await handleChat(conn, state, msg)
		} catch (error) {
			sendError(conn, reqId, error)
		}
		return
	}
	throw new HttpError(CODES.PARAM, '不支持的消息类型：' + (type || '（空）'))
}

/** HTTP Upgrade 成功后由 lib/ws.js 回调 */
function onConnection(conn, req) {
	let url = null
	try {
		url = new URL(String(req.url || ''), 'http://localhost')
	} catch (error) {
		url = null
	}
	const token = url ? String(url.searchParams.get('token') || '') : ''
	const state = {
		ip: clientIp(req),
		token: token,
		user: resolveUser(token),
		inflight: new Map()
	}

	conn.sendJson({
		type: 'welcome',
		time: Date.now(),
		defaultModel: config.LLM_MODEL,
		models: config.LLM_MODELS.slice()
	})

	conn.onMessage((raw) => {
		handleMessage(conn, state, raw).catch((error) => {
			sendError(conn, '', error)
		})
	})

	conn.onClose(() => {
		for (const record of state.inflight.values()) {
			record.aborted = true
			record.controller.abort()
		}
		state.inflight.clear()
	})
}

module.exports = { onConnection }
