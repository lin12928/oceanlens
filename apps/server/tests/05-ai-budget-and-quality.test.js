const assert = require('node:assert/strict')
const { test } = require('node:test')
const { randomUUID } = require('node:crypto')
const { startServer, expectJson } = require('./02-security-8-redline.test')
const { trimPromptContext, composeSystemBase, TRUNCATION_SUFFIX, DEFAULT_MAX_CHARS } = require('../services/prompt-budget')

const older = [{ role: 'user', content: '旧问题'.repeat(15) }, { role: 'assistant', content: '旧回复'.repeat(15) }]
const newer = [{ role: 'user', content: '新问题' }, { role: 'assistant', content: '新回复' }]
const question = '本轮请介绍潮间带 🐚'
const systemBase = '海岸生态科普范围'

function assertBudgetResult(result, expectedQuestion) {
	assert.deepEqual(result.messages.at(-1), { role: 'user', content: expectedQuestion })
	assert.equal(result.meta.totalChars, result.messages.reduce((sum, message) => sum + message.content.length, 0))
}

test('Prompt 超限时先成对移除最早历史，保留较新对话及完整知识', () => {
	const knowledgeText = '海洋资料'
	const historyMessages = [...older, ...newer]
	const maxChars = systemBase.length + 2 + knowledgeText.length + question.length + 6
	const result = trimPromptContext({ systemBase, knowledgeText, historyMessages, userQuestion: question, maxChars })
	assertBudgetResult(result, question)
	assert.equal(result.meta.totalChars, maxChars)
	assert.equal(result.meta.droppedHistoryPairs, 1)
	assert.equal(result.meta.knowledgeTruncated, false)
	assert.equal(result.knowledgeText, knowledgeText)
	assert.deepEqual(result.historyMessages, newer)
	assert.deepEqual(result.messages.slice(1, -1), newer)
	assert.deepEqual(historyMessages, [...older, ...newer])
})

test('历史用尽后截知识尾部，保留提示词和本轮长提问', () => {
	const knowledgeText = '洋流盐度礁石生境潮汐观测标本记录资料结束'
	const maxChars = systemBase.length + 2 + question.length + TRUNCATION_SUFFIX.length + 4
	const result = trimPromptContext({
		systemBase, knowledgeText, historyMessages: [...older, ...newer], userQuestion: question, maxChars
	})
	assertBudgetResult(result, question)
	assert.equal(result.meta.totalChars, maxChars)
	assert.equal(result.meta.droppedHistoryPairs, 2)
	assert.equal(result.meta.knowledgeTruncated, true)
	assert.deepEqual(result.historyMessages, [])
	assert.equal(result.knowledgeText, '洋流盐度' + TRUNCATION_SUFFIX)
	assert.equal(result.systemContent, systemBase + '\n\n' + result.knowledgeText)

	const longQuestion = question.repeat(20)
	const tooSmall = trimPromptContext({ systemBase, knowledgeText, userQuestion: longQuestion, maxChars: 10 })
	assertBudgetResult(tooSmall, longQuestion)
	assert.equal(tooSmall.systemContent, systemBase)
	assert.equal(tooSmall.knowledgeText, '')
	assert.ok(tooSmall.meta.totalChars > tooSmall.meta.maxChars)
})

test('基础 Prompt 有知识库暂无记录与范围外拒答指令', () => {
	const prompt = composeSystemBase(systemBase)
	assert.match(prompt, /明确拒答/)
	assert.match(prompt, /当前本地知识库暂无该精确记录/)
	assert.equal(composeSystemBase(prompt), prompt)
})

test('问答请求发给模型前执行 Prompt 预算裁剪', async (t) => {
	const { request, userLogin } = await startServer(t)
	const session = await userLogin()
	const config = require('../config')
	const upstreamBase = 'https://qa-model.invalid/v1'
	const previous = { LLM_BASE_URL: config.LLM_BASE_URL, LLM_API_KEY: config.LLM_API_KEY }
	t.after(() => Object.assign(config, previous))
	Object.assign(config, { LLM_BASE_URL: upstreamBase, LLM_API_KEY: randomUUID() })

	const realFetch = globalThis.fetch
	const calls = []
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		const target = new URL(url)
		if (target.hostname === '127.0.0.1') return realFetch(url, options)
		assert.equal(target.href, upstreamBase + '/chat/completions')
		calls.push(JSON.parse(options.body))
		return Response.json({ choices: [{ message: { content: '潮间带观察样例' } }] })
	})
	const longPair = [{ role: 'user', content: '甲'.repeat(1800) }, { role: 'assistant', content: '乙'.repeat(1800) }]
	const recentPair = [{ role: 'user', content: '丙'.repeat(250) }, { role: 'assistant', content: '丁'.repeat(250) }]
	const latest = { role: 'user', content: question }
	await expectJson(await request('POST', '/api/ai/chat', {
		token: session.token, json: { messages: [...longPair, ...recentPair, latest], enableRag: false }
	}), 200)

	assert.equal(calls.length, 1)
	const messages = calls[0].messages
	assert.equal(messages[0].role, 'system')
	assert.equal(messages.length, 4, '超额的最旧问答应成对移除')
	assert.deepEqual(messages.slice(1), [...recentPair, latest])
	assert.ok(messages.reduce((sum, message) => sum + message.content.length, 0) <= DEFAULT_MAX_CHARS)
})

test('真实问答入口把本轮问题、回答和身份写入质检表', async (t) => {
	const { request, userLogin, db } = await startServer(t)
	const session = await userLogin()
	const llm = require('../clients/llm')
	const answer = '潮间带在涨潮时淹没，退潮时露出。'
	const model = require('../config').LLM_MODEL
	const upstream = t.mock.method(llm, 'chat', async () => ({
		reply: answer, model, provider: 'qa-local', latencyMs: 1
	}))

	const reply = await expectJson(await request('POST', '/api/ai/chat', {
		token: session.token, json: { messages: [{ role: 'user', content: question }], model, enableRag: false }
	}), 200)
	assert.equal(upstream.mock.callCount(), 1)
	assert.equal(reply.reply, answer)
	const rows = db.prepare(
		'SELECT user_id, question, answer, model, is_bad FROM ai_chat_logs WHERE user_id = ?'
	).all(session.user.id)
	assert.deepEqual(rows.map((row) => ({ ...row })), [
		{ user_id: session.user.id, question, answer, model, is_bad: 0 }
	], '问答 HTTP 成功后应写入一条质检记录')
})

test('管理端可查询质检记录、标差评、筛选并撤销标定', async (t) => {
	const { request, adminLogin, db } = await startServer(t)
	const { token } = await adminLogin()
	const { insertChatLog } = require('../repositories/chat-logs')
	const sample = insertChatLog({
		conversationId: 'qa-conversation', question, answer: '这是回答样例', provider: 'qa-local', model: 'fixture'
	})
	const route = '/api/admin/chat-logs/' + sample.id
	const detail = await expectJson(await request('GET', route, { token }), 200)
	assert.equal(detail.question, question)
	assert.equal(detail.answer, '这是回答样例')

	const badReason = '缺少观察时段'
	const stored = db.prepare('SELECT is_bad, bad_reason FROM ai_chat_logs WHERE id = ?')
	const bad = await expectJson(await request('PATCH', route + '/bad', {
		token, json: { isBad: true, badReason }
	}), 200)
	assert.equal(bad.id, sample.id)
	assert.deepEqual({ ...stored.get(sample.id) }, { is_bad: 1, bad_reason: badReason })
	const filtered = await expectJson(await request('GET', '/api/admin/chat-logs?isBad=1', { token }), 200)
	assert.equal(filtered.total, 1)
	assert.deepEqual(filtered.list.map((row) => row.id), [sample.id])

	await expectJson(await request('PATCH', route + '/bad', { token, json: { isBad: false } }), 200)
	assert.deepEqual({ ...stored.get(sample.id) }, { is_bad: 0, bad_reason: '' })
	const cleared = await expectJson(await request('GET', '/api/admin/chat-logs?isBad=1', { token }), 200)
	assert.deepEqual(cleared.list, [])
})
