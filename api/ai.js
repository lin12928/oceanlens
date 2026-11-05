import { request } from '@/utils/request.js'

/**
 * AI 接口（后端代理百度识别与大模型对话，前端不持有任何 Key）。
 * 识别与对话都允许游客调用，后端按 IP 限流；登录后按用户限流。
 */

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
