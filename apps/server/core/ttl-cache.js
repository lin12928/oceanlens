/**
 * 零依赖内存 TTL LRU 缓存 + 同键并发合并（Single-Flight 防缓存击穿）。
 * 专用于高德地图与和风天气代理层：
 * - 命中未过期条目直接返回并刷新 LRU 位置；
 * - 相同 key 的并发请求合并为一次上游调用，避免突发流量打爆配额；
 * - 支持自定义 shouldCache（降级错误响应可缩短 TTL 或不缓存，防止长时间卡在错误态）。
 */
function createTtlCache(options = {}) {
	const maxEntries = Number(options.maxEntries) > 0 ? Math.floor(Number(options.maxEntries)) : 256
	const store = new Map()
	const inflight = new Map()

	function get(key) {
		const hit = store.get(key)
		if (!hit) return undefined
		if (Date.now() > hit.expiresAt) {
			store.delete(key)
			return undefined
		}
		store.delete(key)
		store.set(key, hit)
		return hit.value
	}

	function set(key, value, ttlMs) {
		const ttl = Number(ttlMs)
		if (!Number.isFinite(ttl) || ttl <= 0) return
		store.delete(key)
		store.set(key, {
			value,
			expiresAt: Date.now() + ttl
		})
		while (store.size > maxEntries) {
			const oldestKey = store.keys().next().value
			store.delete(oldestKey)
		}
	}

	async function getOrFetch(key, ttlMs, fetcher, opts = {}) {
		const cached = get(key)
		if (cached !== undefined) {
			return { value: cached, cacheHit: true }
		}

		const pending = inflight.get(key)
		if (pending) {
			const value = await pending
			return { value, cacheHit: true }
		}

		const promise = Promise.resolve()
			.then(() => fetcher())
			.then((value) => {
				const shouldCache = typeof opts.shouldCache === 'function' ? opts.shouldCache(value) : true
				const effectiveTtl = typeof opts.resolveTtl === 'function' ? opts.resolveTtl(value, ttlMs) : ttlMs
				if (shouldCache && effectiveTtl > 0) {
					set(key, value, effectiveTtl)
				}
				return value
			})
			.finally(() => {
				inflight.delete(key)
			})

		inflight.set(key, promise)
		const value = await promise
		return { value, cacheHit: false }
	}

	function clear() {
		store.clear()
		inflight.clear()
	}

	function stats() {
		return {
			size: store.size,
			inflight: inflight.size,
			maxEntries
		}
	}

	return { get, set, getOrFetch, clear, stats }
}

module.exports = { createTtlCache }
