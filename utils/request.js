import { API_BASE } from '@/config/app.js'
import { KEYS, read, remove } from '@/utils/storage.js'
import { ApiError } from '@/utils/api-error.js'

/**
 * uni.request 的统一出口。
 * - 补 /api 前缀与 Authorization；
 * - 把后端的 { code, message, data } 归一：成功只返回 data，失败抛 ApiError；
 * - 1004（登录失效）时顺手清掉本地会话，并广播 auth:expired。
 */
function authHeader() {
	const token = read(KEYS.TOKEN, '')
	return token ? { Authorization: 'Bearer ' + token } : {}
}

function handleExpired() {
	remove(KEYS.TOKEN)
	remove(KEYS.USER)
	if (typeof uni.$emit === 'function') {
		uni.$emit('auth:expired')
	}
}

export function request(options = {}) {
	const {
		url = '',
		method = 'GET',
		data,
		header = {},
		timeout = 15000,
		auth = true,
		base = API_BASE
	} = options

	const baseUrl = String(base || '').replace(/\/+$/, '')
	const finalUrl = baseUrl + (url.indexOf('/') === 0 ? url : '/' + url)

	return new Promise((resolve, reject) => {
		uni.request({
			url: finalUrl,
			method: method,
			data: data,
			timeout: timeout,
			header: Object.assign(
				{ 'Content-Type': 'application/json' },
				auth ? authHeader() : {},
				header
			),
			success(res) {
				const status = res.statusCode || 0
				const body = res.data

				if (status === 401) {
					handleExpired()
					reject(new ApiError(1004, '登录已过期，请重新登录'))
					return
				}
				if (!body || typeof body !== 'object') {
					reject(new ApiError(1006, '服务返回格式异常'))
					return
				}

				const code = Number(body.code)
				if (body.code !== undefined && code === 0) {
					resolve(body.data)
					return
				}
				if (body.code === undefined) {
					// 兼容没有包 code 的简单接口：HTTP 2xx 视为成功
					if (status >= 200 && status < 300) {
						resolve(body)
						return
					}
					reject(new ApiError(1006, '请求失败（HTTP ' + status + '）'))
					return
				}
				if (code === 1004) handleExpired()
				reject(new ApiError(code || 1006, body.message || '请求失败'))
			},
			fail(err) {
				const message = (err && err.errMsg) || ''
				if (/timeout|超时/i.test(message)) {
					reject(new ApiError(1007, '网络超时，请稍后重试'))
					return
				}
				reject(new ApiError(1007, '网络异常，请检查网络后重试'))
			}
		})
	})
}

export default request
