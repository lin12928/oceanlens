const config = require('../config')
const rate = require('../lib/rate-limit')
const llm = require('../lib/llm')
const baidu = require('../lib/baidu')
const { readBody, sendOk } = require('../lib/http')
const { requireUser } = require('../lib/auth')
const { CODES, HttpError } = require('../lib/errors')
const { asString } = require('../lib/validate')

const IDENTIFY_BODY_LIMIT = 6 * 1024 * 1024
const RATE_WINDOW = 60 * 1000
const CHAT_LIMIT = 20
const IDENTIFY_LIMIT = 10

function enforceLimit(key, max, message) {
	if (rate.tooMany(key, max, RATE_WINDOW)) {
		throw new HttpError(CODES.RATE_LIMIT, message, 429)
	}
	rate.record(key)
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
	const user = requireUser(req)
	const body = await readBody(req)
	const messages = readMessages(body.messages)

	const model = asString(body.model).trim() || config.LLM_MODEL
	if (!llm.isModelAllowed(model)) {
		throw new HttpError(CODES.PARAM, '不支持的模型：' + model)
	}

	enforceLimit('ai-chat:' + user.id, CHAT_LIMIT, '聊天太频繁，请稍后再试')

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
			userId: user.id,
			messages,
			model,
			signal: controller.signal
		})
		sendOk(res, { reply: result.reply, model: result.model })
	} catch (error) {
		if (clientClosed || (error && error.code === 'CLIENT_ABORT')) return
		throw error
	}
}

async function identify(req, res) {
	const user = requireUser(req)
	const body = await readBody(req, IDENTIFY_BODY_LIMIT)

	const image = stripDataPrefix(body.image).replace(/\s+/g, '')
	if (!image) {
		throw new HttpError(CODES.PARAM, '请提供图片的 base64 内容')
	}
	if (!/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
		throw new HttpError(CODES.PARAM, '图片内容不是合法的 base64')
	}

	enforceLimit('ai-identify:' + user.id, IDENTIFY_LIMIT, '识别太频繁，请稍后再试')

	const results = await baidu.identify(image)
	sendOk(res, { results })
}

module.exports = { models, chat, identify }
