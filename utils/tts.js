import { buildTtsUrl } from '@/api/ai.js'

/**
 * 跨端语音播报控制器（全局单例）。
 *
 * 为什么要有这一层：首页、详情页、专栏页、识别页、对话页都有朗读按钮，
 * 如果每个页面各自 new 一个音频实例，会出现好几段声音叠在一起。
 * 这里统一维护"当前在播的是谁"，全应用同一时刻只允许一个语音。
 *
 * 发声策略：
 *   1. 后端语音（uni.createInnerAudioContext 播放 /api/ai/tts?text=...）——
 *      App / 小程序端唯一可用的通道，也是 H5 在有后端时音质更好的通道；
 *   2. H5 浏览器原生 speechSynthesis —— 后端语音不可用（404、断网、未授权）时
 *      立即无缝回退，保证任何情况下点了都能出声、绝不抛错中断。
 *
 * 后端 /api/ai/tts 由 WP8a 提供，本分支开发时尚未合并：
 * 先把 TTS_REMOTE_READY 置为 false，H5 直接走原生合成（既不产生 404 控制台噪声，
 * 也保证验收截图里"点了就出声"）。WP8a 合并后把这里改成 true，H5 就会优先走后端音频。
 */
const TTS_REMOTE_READY = true

/** 单次朗读的最大字数，避免把整篇长文塞进 speechSynthesis 卡住 */
/** 单次朗读的最大字数：长文由 splitSentences 分段，这里只兜底防止极端超长 */
const SPEAK_LIMIT = 8000

let activeId = ''
let playing = false
let loading = false
let audio = null
let utterance = null

const listeners = new Set()

function snapshot() {
	return { activeId: activeId, playing: playing, loading: loading }
}

function notify() {
	const state = snapshot()
	listeners.forEach((fn) => {
		try {
			fn(state)
		} catch (e) {
			// 单个订阅者出错不影响其他页面
		}
	})
}

/** 供组件判断按钮该显示"播放"还是"停止" */
export function getState() {
	return snapshot()
}

/** 订阅状态变化，返回取消订阅函数 */
export function subscribe(fn) {
	if (typeof fn !== 'function') return () => {}
	listeners.add(fn)
	fn(snapshot())
	return () => {
		listeners.delete(fn)
	}
}

/** 播报文本清洗：去多余空白；上限放到 8000 字，长文由 splitSentences 分段播报 */
export function cleanSpeakText(text) {
	return String(text || '')
		.replace(/[\s\u3000]+/g, ' ')
		.trim()
		.slice(0, SPEAK_LIMIT)
}

/**
 * 按句子切分长文本。
 *
 * 后端语音接口走 URL 传参，单次塞几百字会被截断（历史 Bug：600 字的专栏「听全文」
 * 只读前 280 字）。这里按「。！？；换行」切成自然句，再把相邻短句合并到不超过
 * maxChunk（默认 180 字）的块里，确保每一块都能完整合成、连起来读就是全文。
 * 单句本身超过 maxChunk 时按标点/逗号硬切，保证不会出现超长块。
 */
export function splitSentences(text, maxChunk = 180) {
	const raw = String(text || '').replace(/[\s\u3000]+/g, ' ').trim()
	if (!raw) return []
	const limit = Math.max(40, Number(maxChunk) || 180)

	// 先在句末标点处切开，保留标点
	const sentences = raw
		.replace(/([。！？；!?;])/g, '$1\u0001')
		.split('\u0001')
		.map((item) => item.trim())
		.filter(Boolean)

	const chunks = []
	let current = ''
	const push = (piece) => {
		if (!piece) return
		if ((current + piece).length <= limit) {
			current += piece
			return
		}
		if (current) {
			chunks.push(current)
			current = ''
		}
		// 单句仍然超长：按逗号再切，仍超长就按字数硬切
		if (piece.length <= limit) {
			current = piece
			return
		}
		const parts = piece
			.replace(/([，,、])/g, '$1\u0002')
			.split('\u0002')
			.map((item) => item.trim())
			.filter(Boolean)
		let buffer = ''
		parts.forEach((part) => {
			if ((buffer + part).length <= limit) {
				buffer += part
				return
			}
			if (buffer) chunks.push(buffer)
			while (part.length > limit) {
				chunks.push(part.slice(0, limit))
				part = part.slice(limit)
			}
			buffer = part
		})
		current = buffer
	}

	sentences.forEach(push)
	if (current) chunks.push(current)
	return chunks.filter((item) => item.length > 0)
}

function reset() {
	activeId = ''
	playing = false
	loading = false
	notify()
}

function destroyAudio() {
	if (!audio) return
	try {
		audio.stop()
	} catch (e) {}
	try {
		audio.destroy()
	} catch (e) {}
	audio = null
}

function cancelSpeech() {
	// #ifdef H5
	if (typeof window !== 'undefined' && window.speechSynthesis) {
		try {
			window.speechSynthesis.cancel()
		} catch (e) {}
	}
	// #endif
	utterance = null
}

/** 停止当前播报（任何渠道），并广播状态 */
export function stop() {
	destroyAudio()
	cancelSpeech()
	reset()
}

/* ============================ 两条发声通道 ============================ */

/** H5 原生语音合成；不可用时返回 false 让上层收尾 */
function speakByBrowser(id, text) {
	// #ifdef H5
	if (typeof window === 'undefined' || !window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') {
		return false
	}
	try {
		window.speechSynthesis.cancel()
		const item = new window.SpeechSynthesisUtterance(text)
		item.lang = 'zh-CN'
		item.rate = 1.0
		item.pitch = 1.0
		item.onstart = () => {
			if (activeId !== id) return
			loading = false
			playing = true
			notify()
		}
		item.onend = () => {
			if (activeId !== id) return
			reset()
		}
		item.onerror = () => {
			if (activeId !== id) return
			reset()
		}
		utterance = item
		window.speechSynthesis.speak(item)
		return true
	} catch (e) {
		return false
	}
	// #endif
	// #ifndef H5
	return false
	// #endif
}

/**
 * 后端音频流：按 chunks 队列逐段播放。
 * 第一段播完自动接下一段，全部播完才 reset；中途 stop() 会把 activeId 清空，
 * 各段回调里的 activeId 校验会立刻短路，不会出现"停了还接着播下一段"。
 * 任一段失败就交给 onFail 用浏览器合成整篇兜底。
 */
function speakByAudio(id, chunks, onFail) {
	const queue = Array.isArray(chunks) ? chunks.filter(Boolean) : []
	if (!queue.length) {
		onFail()
		return
	}

	let index = 0

	const playNext = () => {
		if (activeId !== id) return
		const text = queue[index]
		if (!text) {
			destroyAudio()
			reset()
			return
		}

		let ctx = null
		try {
			ctx = uni.createInnerAudioContext()
		} catch (e) {
			onFail()
			return
		}

		audio = ctx
		ctx.autoplay = false
		ctx.src = buildTtsUrl(text)

		ctx.onCanplay(() => {
			if (activeId !== id) return
			loading = false
			notify()
		})
		ctx.onPlay(() => {
			if (activeId !== id) return
			loading = false
			playing = true
			notify()
		})
		ctx.onEnded(() => {
			if (activeId !== id) return
			destroyAudio()
			index++
			if (index < queue.length) {
				playNext()
				return
			}
			reset()
		})
		ctx.onStop(() => {
			if (activeId !== id) return
			destroyAudio()
			reset()
		})
		ctx.onError(() => {
			if (activeId !== id) return
			// 后端语音不可用：立刻换浏览器合成，不向页面抛错
			destroyAudio()
			onFail()
		})

		try {
			ctx.play()
		} catch (e) {
			destroyAudio()
			onFail()
		}
	}

	playNext()
}

/**
 * 播放指定文本。
 * @param {string} id    业务侧唯一标识（如 'detail-12'），用于判断"这条是不是正在播"
 * @param {string} text  要朗读的文本
 * @returns {boolean}    是否成功发起播报（false 表示既没有后端音频也没有浏览器语音）
 */
export function speak(id, text) {
	const key = String(id || '')
	const content = cleanSpeakText(text)
	if (!key || !content) return false

	// 同一段内容再次点击 = 停止，交互上最符合直觉
	if (activeId === key && (playing || loading)) {
		stop()
		return false
	}

	destroyAudio()
	cancelSpeech()
	activeId = key
	loading = true
	playing = false
	notify()

	// 设备是否具备浏览器语音合成能力（H5 才有）
	const canUseBrowser = (() => {
		// #ifdef H5
		return typeof window !== 'undefined' && !!window.speechSynthesis
		// #endif
		// #ifndef H5
		return false
		// #endif
	})()

	// 策略顺序：能走后端且允许时优先后端；否则浏览器合成；两者都不行就收尾
	const tryBrowser = () => {
		if (activeId !== key) return
		const ok = speakByBrowser(key, content)
		if (!ok) {
			reset()
			return
		}
		// 有些浏览器不触发 onstart，这里补一次状态，避免按钮一直转圈
		setTimeout(() => {
			if (activeId === key && loading) {
				loading = false
				playing = true
				notify()
			}
		}, 400)
	}

	const remoteAllowed = !canUseBrowser || TTS_REMOTE_READY
	if (remoteAllowed) {
		// 长文分段：每段不超过 180 字，逐段接力播完，不再被 280 字截断
		speakByAudio(key, splitSentences(content, 180), tryBrowser)
	} else {
		tryBrowser()
	}

	return true
}

/** 同一个按钮在"播放/停止"之间切换 */
export function toggle(id, text) {
	if (activeId === String(id || '') && (playing || loading)) {
		stop()
		return false
	}
	return speak(id, text)
}

export default { speak, stop, toggle, getState, subscribe, cleanSpeakText }
