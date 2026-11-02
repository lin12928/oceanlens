import secret from './secret.local.js'

/**
 * 百度 AI 配置。
 * 把密钥从 api/baiduai.js 里挪出来，接口层只关心"怎么调"，不关心"密钥是什么"。
 */
export const BAIDU_AI = {
	apiKey: (secret && secret.apiKey) || '',
	secretKey: (secret && secret.secretKey) || ''
}

export function hasBaiduKeys() {
	return !!(BAIDU_AI.apiKey && BAIDU_AI.secretKey)
}
