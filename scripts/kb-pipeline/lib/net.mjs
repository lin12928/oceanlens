/**
 * 抓取工具：统一 UA、按站点限速、429 全局冷却 + 指数退避、并发上限。
 * 只依赖 Node 24 内置的 fetch / AbortSignal。
 *
 * 为什么按站点区分：维基媒体的匿名调用限额紧得多，300ms 连发很快会拿到 429，
 * 所以对 wikipedia / wikimedia / wikidata 这类站点单独放慢到 1.2s，其余 300ms。
 */
import { USER_AGENT } from './env.mjs'

const DEFAULT_INTERVAL = 300
const WIKI_INTERVAL = 1200
const MAX_RETRY = 4

const hostIntervals = {
	'wikipedia.org': WIKI_INTERVAL,
	'wikimedia.org': WIKI_INTERVAL,
	'wikidata.org': WIKI_INTERVAL
}

const lastStart = new Map()
let cooldownUntil = 0

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function hostOf(url) {
	try {
		return new URL(url).host
	} catch (error) {
		return ''
	}
}

function intervalFor(url) {
	const host = hostOf(url)
	for (const [suffix, ms] of Object.entries(hostIntervals)) {
		if (host.endsWith(suffix)) return ms
	}
	return DEFAULT_INTERVAL
}

/** 全局限速：同一站点两次请求开头之间要够间隔，且要等冷却结束 */
async function throttle(url) {
	const host = hostOf(url)
	const interval = intervalFor(url)
	const now = Date.now()
	const wait = Math.max(lastStart.get(host) || 0 + interval, cooldownUntil) - now
	const target = Math.max((lastStart.get(host) || 0) + interval, cooldownUntil)
	const delay = target - now
	if (delay > 0) await sleep(delay)
	lastStart.set(host, Date.now())
}

function parseRetryAfter(value) {
	if (!value) return 0
	const seconds = Number(value)
	if (!Number.isNaN(seconds) && seconds > 0) return seconds * 1000
	const date = Date.parse(value)
	if (Number.isNaN(date)) return 0
	return Math.max(0, date - Date.now())
}

export async function requestText(url, options = {}) {
	const { timeout = 45000, accept = 'application/json' } = options
	let lastError = null

	for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
		await throttle(url)
		try {
			if (/wiki(pedia|data|media)\.org/i.test(url)) {
				const { execFileSync } = await import('node:child_process')
				const curlOut = execFileSync('curl.exe', ['-sSL', '--proxy', 'http://127.0.0.1:7890', '--max-time', '20', '-A', USER_AGENT, '-H', 'Accept: ' + accept, url], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
				if (curlOut && /too many requests/i.test(curlOut)) {
					const wait = 6000 * (attempt + 1)
					cooldownUntil = Date.now() + wait
					await sleep(wait)
					continue
				}
				if (curlOut && curlOut.trim()) return curlOut
			}
			const response = await fetch(url, {
				headers: { 'User-Agent': USER_AGENT, Accept: accept },
				signal: AbortSignal.timeout(timeout)
			})
			if (response.status === 429) {
				// 全局冷却：429 期间所有请求都停一下，避免越撞越久
				const wait = parseRetryAfter(response.headers.get('retry-after')) || 8000 * (attempt + 1)
				cooldownUntil = Date.now() + wait
				lastError = new Error('HTTP 429（冷却 ' + Math.round(wait / 1000) + 's） ' + url)
				if (attempt < MAX_RETRY) {
					await sleep(wait)
					continue
				}
				throw lastError
			}
			if (response.status >= 500) {
				lastError = new Error('HTTP ' + response.status + ' ' + url)
				if (attempt < MAX_RETRY) {
					await sleep(1500 * Math.pow(2, attempt))
					continue
				}
				throw lastError
			}
			if (!response.ok) {
				throw new Error('HTTP ' + response.status + ' ' + url)
			}
			return await response.text()
		} catch (error) {
			lastError = error
			try {
				const { execFileSync } = await import('node:child_process')
				const curlOut = execFileSync('curl.exe', ['-sSL', '--proxy', 'http://127.0.0.1:7890', '--max-time', '15', '-A', USER_AGENT, '-H', 'Accept: ' + accept, url], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
				if (curlOut && curlOut.trim()) return curlOut
			} catch (curlErr) {
				// 继续退避重试
			}
			if (attempt < MAX_RETRY) {
				await sleep(1500 * Math.pow(2, attempt))
				continue
			}
		}
	}
	throw lastError || new Error('请求失败: ' + url)
}

export async function requestJson(url, options = {}) {
	const text = await requestText(url, options)
	try {
		return JSON.parse(text)
	} catch (error) {
		throw new Error('返回不是 JSON: ' + url + ' / ' + text.slice(0, 120))
	}
}

/** 并发上限（任务书要求 ≤3） */
export async function mapLimit(items, limit, worker) {
	const list = Array.from(items)
	const results = new Array(list.length)
	let cursor = 0

	async function run() {
		while (cursor < list.length) {
			const index = cursor++
			results[index] = await worker(list[index], index)
		}
	}

	const workers = []
	for (let i = 0; i < Math.min(limit, list.length); i++) workers.push(run())
	await Promise.all(workers)
	return results
}

export { sleep, cooldownUntil }
