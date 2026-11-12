/**
 * opencode Go 网关的 OpenAI 兼容调用。
 * Key 只从 tools/kb/.env 读，不出现在日志、缓存和汇报里。
 */
import { loadEnv } from './env.mjs'
import { sleep } from './net.mjs'

const MAX_RETRY = 3

let cachedEnv = null

function env() {
	if (!cachedEnv) cachedEnv = loadEnv()
	return cachedEnv
}

export function llmConfig() {
	const config = env()
	return {
		baseUrl: String(config.KB_LLM_BASE_URL || '').replace(/\/+$/, ''),
		apiKey: config.KB_LLM_API_KEY || '',
		model: config.KB_LLM_MODEL || 'deepseek-v4.1-flash'
	}
}

/** 从模型回复里抠出 JSON：兼容 ```json 围栏、前后多余解释 */
export function extractJson(text) {
	const raw = String(text || '').trim()
	const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
	const body = fenced ? fenced[1] : raw
	const start = body.indexOf('{')
	if (start < 0) throw new Error('回复里没有 JSON 对象')
	let depth = 0
	let inString = false
	let escaped = false
	for (let i = start; i < body.length; i++) {
		const char = body[i]
		if (inString) {
			if (escaped) escaped = false
			else if (char === '\\') escaped = true
			else if (char === '"') inString = false
			continue
		}
		if (char === '"') {
			inString = true
			continue
		}
		if (char === '{') depth++
		else if (char === '}') {
			depth--
			if (depth === 0) {
				const slice = body.slice(start, i + 1)
				return JSON.parse(slice)
			}
		}
	}
	throw new Error('JSON 不完整')
}

export async function chatJson({ system, user, session, temperature = 0.3, maxTokens = 2400 }) {
	const { baseUrl, apiKey, model } = llmConfig()
	if (!baseUrl || !apiKey) throw new Error('缺少 KB_LLM_BASE_URL / KB_LLM_API_KEY，先跑 patch-env')

	let last = null
	for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
		try {
			const response = await fetch(baseUrl + '/chat/completions', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: 'Bearer ' + apiKey,
					'x-opencode-session': session || 'kb-run',
					'User-Agent': 'cxk-ocean-kb/1.0'
				},
				body: JSON.stringify({
					model,
					temperature,
					max_tokens: maxTokens,
					messages: [
						{ role: 'system', content: system },
						{ role: 'user', content: user }
					]
				}),
				signal: AbortSignal.timeout(180000)
			})
			if (response.status === 429 || response.status >= 500) {
				last = new Error('LLM HTTP ' + response.status)
				if (attempt < MAX_RETRY) {
					await sleep(3000 * Math.pow(2, attempt))
					continue
				}
				throw last
			}
			if (!response.ok) {
				const text = await response.text()
				throw new Error('LLM HTTP ' + response.status + ' ' + text.slice(0, 160))
			}
			const json = await response.json()
			const message = json.choices && json.choices[0] ? json.choices[0].message : null
			// 这个模型会先输出 reasoning_content；正文字段为空时才退回它
			const content = (message && (message.content || message.reasoning_content)) || ''
			return { content, usage: json.usage || null, raw: json }
		} catch (error) {
			last = error
			try {
				const { execFileSync } = await import('node:child_process')
				const bodyStr = JSON.stringify({
					model,
					temperature,
					max_tokens: maxTokens,
					messages: [
						{ role: 'system', content: system },
						{ role: 'user', content: user }
					]
				})
				const curlOut = execFileSync('curl.exe', [
					'-sSL',
					'--proxy', 'http://127.0.0.1:7890',
					'--max-time', '120',
					'-H', 'Content-Type: application/json',
					'-H', 'Authorization: Bearer ' + apiKey,
					'-H', 'x-opencode-session: ' + (session || 'kb-run'),
					'-d', bodyStr,
					baseUrl + '/chat/completions'
				], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
				const json = JSON.parse(curlOut)
				const message = json.choices && json.choices[0] ? json.choices[0].message : null
				const content = (message && (message.content || message.reasoning_content)) || ''
				if (content) return { content, usage: json.usage || null, raw: json }
			} catch (curlErr) {
				// 继续重试
			}
			if (attempt < MAX_RETRY) {
				await sleep(3000 * Math.pow(2, attempt))
				continue
			}
		}
	}
	throw last || new Error('LLM 调用失败')
}
