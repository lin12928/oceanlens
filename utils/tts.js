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
const TTS_REMOTE_READY = false

/** 单次朗读的最大字数，避免把整篇长文塞进 speechSynthesis 卡住 */
const SPEAK_LIMIT = 1200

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

/** 播报文本清洗：去多余空白，超长截断 */
export function cleanSpeakText(text) {
	return String(text || '')
		.replace(/[\s\u3000]+/g, ' ')
		.trim()
		.slice(0, SPEAK_LIMIT)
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

/** 后端音频流；失败时回调 onFail 交给浏览器通道兜底 */
function speakByAudio(id, text, onFail) {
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
		speakByAudio(key, content, tryBrowser)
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
