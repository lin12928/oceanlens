import { request } from '@/utils/request.js'
import { SERVER_ORIGIN } from '@/config/env.js'

/**
 * AI 接口（后端代理百度识别与大模型对话，前端不持有任何 Key）。
 * 识别与对话都允许游客调用，后端按 IP 限流；登录后按用户限流。
 */

/** 语音播报的文本上限：URL 传参不能太长，超出的部分在朗读端自行裁剪 */
const TTS_TEXT_LIMIT = 280

/** 去掉换行与连续空白，避免 URL 里出现大段编码字符 */
function cleanTtsText(text) {
	return String(text || '')
		.replace(/[\s\u3000]+/g, ' ')
		.trim()
		.slice(0, TTS_TEXT_LIMIT)
}

/**
 * 拼接后端语音合成地址（WP8a 的 /api/ai/tts）。
 * H5 同源托管在 3000 / 3100 时走相对路径，其余端与开发端口直连服务器。
 * 纯函数，不做请求；是否可用由 utils/tts.js 在播放失败时回退。
 */
export function buildTtsUrl(text) {
	const cleanText = cleanTtsText(text)
	const query = '/api/ai/tts?text=' + encodeURIComponent(cleanText)

	// #ifdef H5
	if (typeof location !== 'undefined' && location && location.port) {
		const port = String(location.port)
		if (port === '3000' || port === '3100') return query
	}
	// #endif

	return SERVER_ORIGIN + query
}

/** 可用模型与默认模型；游客也能读 */
export function fetchModels() {
	return request({ url: '/ai/models', method: 'GET', auth: false })
}

/**
 * 对话。
 * @param {Array<{role:string, content:string}>} messages 最近的有效上下文
 * @param {{model?:string, onTask?:Function}} options onTask 拿到 RequestTask，用于停止生成
 */
export function chat(messages, options = {}) {
	const data = { messages: messages }
	if (options && options.model) data.model = options.model
	return request({
		url: '/ai/chat',
		method: 'POST',
		data: data,
		timeout: 70000,
		onTask: options && options.onTask
	})
}

/**
 * 动物识别。
 * @param {string} base64 图片 base64，可带 data: 前缀（后端会去掉）
 */
export function identify(base64) {
	return request({
		url: '/ai/identify',
		method: 'POST',
		data: { image: base64 },
		timeout: 30000
	})
}
