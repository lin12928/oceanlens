/**
 * 业务错误：接口层统一抛这个类型，页面只认 code 和 message。
 */
export class ApiError extends Error {
	constructor(code, message) {
		super(message || '请求失败')
		this.name = 'ApiError'
		this.code = Number(code) || 1006
	}
}

export function isApiError(error) {
	return error instanceof ApiError
}
