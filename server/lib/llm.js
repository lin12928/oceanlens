const crypto = require('node:crypto')
const config = require('../config')
const { CODES, HttpError } = require('./errors')
const { describeNetworkError } = require('./http')

const USER_AGENT = 'cxk-ocean-chat/1.0'
const KNOWLEDGE_RULE = '以下为本应用海洋生物知识库的权威词条，请优先依据这些资料准确回答，不要编造与资料矛盾的数字。'
const LEGACY_SYSTEM_PROMPT = '你是「海洋生物知识助手」，用简洁友好的中文回答海洋生物相关问题。'
const DEFAULT_SYSTEM_PROMPT = '你是「观海识物」的海洋与滨海生态知识助手，精通从海岸潮间带（藤壶、寄居蟹、贝类、红树林）、滨海湿地飞鸟（海鸥、白鹭、黑脸琵鹭）、珊瑚礁群落到远洋深海的各类生物科普，用准确、生动、友好的中文回答问题。'

/** 优先用 .env 里自定义的提示词；旧版默认提示词视为未配置，升级为「观海识物」人格。 */
function resolveSystemPrompt() {
	const custom = String(process.env.LLM_SYSTEM_PROMPT || '').trim()
	if (!custom || custom === LEGACY_SYSTEM_PROMPT) return DEFAULT_SYSTEM_PROMPT
	return custom
}

function catalog() {
	return { default: config.LLM_MODEL, models: config.LLM_MODELS.slice() }
}

function isModelAllowed(model) {
	return config.LLM_MODELS.indexOf(String(model || '')) >= 0
}

/**
 * 网关要求每个会话带 x-opencode-session（缺失会 400 MissingSessionID）。
 * 用会话种子的短哈希：登录用户传用户 id，游客传 guest:IP，
 * 同一会话稳定，又不把内部 id 暴露给上游。
 */
function sessionId(seed) {
	const digest = crypto.createHash('sha256').update(String(seed)).digest('hex')
	return 'ses_' + digest.slice(0, 24)
}

function endpoint() {
	return config.LLM_BASE_URL.replace(/\/+$/, '') + '/chat/completions'
}

function abortError() {
	const error = new Error('aborted by client')
	error.code = 'CLIENT_ABORT'
	return error
}

/**
 * 调 OpenAI 兼容的 /chat/completions，服务端在最前面拼 system prompt。
 * signal 用于"停止生成"：客户端断开时由路由 abort 上游请求；
 * knowledge 是知识库命中的物种资料，拼在 system prompt 末尾。
 * 返回 { reply, model }。
 */
async function chat({ sessionSeed, messages, model, signal, knowledge }) {
	if (!config.LLM_API_KEY) {
		throw new HttpError(CODES.AI_NOT_CONFIGURED, 'AI 服务未配置：缺少大模型 API Key', 503)
	}

	const timeoutSignal = AbortSignal.timeout(config.LLM_TIMEOUT)
	const merged = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
	const basePrompt = resolveSystemPrompt()
	const systemPrompt = knowledge
		? basePrompt + '\n\n' + KNOWLEDGE_RULE + '\n\n' + knowledge
		: basePrompt
	const payload = {
		model,
		messages: [{ role: 'system', content: systemPrompt }].concat(messages),
		max_tokens: config.LLM_MAX_TOKENS,
		stream: false
	}

	let res
	let raw = ''
	try {
		res = await fetch(endpoint(), {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: 'Bearer ' + config.LLM_API_KEY,
				'x-opencode-session': sessionId(sessionSeed),
				'User-Agent': USER_AGENT
			},
			body: JSON.stringify(payload),
			signal: merged
		})
		raw = await res.text()
	} catch (error) {
		if (timeoutSignal.aborted) {
			throw new HttpError(CODES.UPSTREAM_TIMEOUT, 'AI 服务响应超时，请稍后再试', 504)
		}
		if (signal && signal.aborted) throw abortError()
		throw new HttpError(
			CODES.UPSTREAM,
			'AI 服务请求失败：' + describeNetworkError(error),
			502
		)
	}

	let body = null
	try {
		body = JSON.parse(raw)
	} catch (error) {
		body = null
	}

	if (!res.ok) {
		const detail = body && ((body.error && body.error.message) || body.message)
		throw new HttpError(
			CODES.UPSTREAM,
			'AI 服务返回错误（HTTP ' + res.status + '）' + (detail ? '：' + detail : ''),
			502
		)
	}
	if (!body) {
		throw new HttpError(CODES.UPSTREAM, 'AI 服务返回的不是 JSON', 502)
	}

	const choice = body.choices && body.choices[0]
	const content = choice && choice.message && choice.message.content
	if (typeof content !== 'string' || !content.trim()) {
		throw new HttpError(CODES.UPSTREAM, 'AI 服务返回了空内容', 502)
	}

	return { reply: content.trim(), model: body.model || model }
}

module.exports = { catalog, isModelAllowed, chat }
