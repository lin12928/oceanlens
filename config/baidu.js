/**
 * 百度 AI 配置。
 *
 * 用 Vite 的 glob 可选加载本地密钥：
 * - 有 secret.local.js 时正常读取；
 * - 没有时构建也不会失败，识别会提示"未配置密钥"。
 * 这样把工程发给别人时，不必连带私钥一起提交。
 */
const localModules = import.meta.glob('./secret.local.js', { eager: true })
const localModule = localModules['./secret.local.js']
const local = (localModule && localModule.default) || localModule || {}

export const BAIDU_AI = {
	apiKey: local.apiKey || '',
	secretKey: local.secretKey || ''
}

export function hasBaiduKeys() {
	return !!(BAIDU_AI.apiKey && BAIDU_AI.secretKey)
}
