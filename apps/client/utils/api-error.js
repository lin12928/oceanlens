/**
 * 业务错误：接口层统一抛这个类型，页面只认 code / statusCode / message / errors / data / requestId。
 */
export class ApiError extends Error {
	constructor(code, message, extra = {}) {
		super(message || '请求失败')
		this.name = 'ApiError'
		const meta = typeof extra === 'number'
			? { statusCode: extra }
			: (extra && typeof extra === 'object' ? extra : {})
		const numericCode = Number(code)
		this.code = Number.isFinite(numericCode) && numericCode !== 0 ? numericCode : 1006
		this.statusCode = meta.statusCode !== undefined ? (Number(meta.statusCode) || 0) : 0
		this.data = meta.data !== undefined ? meta.data : null
		this.errors = Array.isArray(meta.errors) ? meta.errors : []
		this.requestId = meta.requestId ? String(meta.requestId) : ''
	}
}

export function isApiError(error) {
	return error instanceof ApiError
}
