import { API_BASE } from '@/config/app.js'
import { ROUTES } from '@/config/routes.js'
import { KEYS, read, remove } from '@/utils/storage.js'
import { ApiError } from '@/utils/api-error.js'
import { go } from '@/utils/router.js'

/**
 * uni.request 的统一出口。
 * - 补 /api 前缀与 Authorization；
 * - 把后端的 { code, message, data } 归一：成功只返回 data，失败抛 ApiError；
 * - 1004（登录失效）时清掉本地会话、广播 auth:expired，并带 redirect 跳登录页；
 * - onTask 把 RequestTask 交给调用方，「停止生成」时用它 abort。
 */
function authHeader() {
	const token = read(KEYS.TOKEN, '')
	return token ? { Authorization: 'Bearer ' + token } : {}
}

/** 同一时间只跳一次登录页，避免并发请求把登录页叠成一摞 */
let redirectingToLogin = false

/** 当前页面的完整路径（带 query），用作登录后的 redirect */
function currentFullPath() {
	const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
	const page = pages.length ? pages[pages.length - 1] : null
	if (!page) return ''
	const fullPath = (page.$page && page.$page.fullPath) || ('/' + (page.route || ''))
	return fullPath === '/' ? '' : fullPath
}

function redirectToLogin() {
	const fullPath = currentFullPath()
	if (String(fullPath).indexOf(ROUTES.LOGIN) === 0) return
	if (redirectingToLogin) return
	redirectingToLogin = true
	const query = fullPath ? '?redirect=' + encodeURIComponent(fullPath) : ''
	go(ROUTES.LOGIN + query)
	setTimeout(() => {
		redirectingToLogin = false
	}, 1000)
}

function handleExpired() {
	remove(KEYS.TOKEN)
	remove(KEYS.USER)
	if (typeof uni.$emit === 'function') {
		uni.$emit('auth:expired')
	}
	redirectToLogin()
}

export function request(options = {}) {
	const {
		url = '',
		method = 'GET',
		data,
		header = {},
		timeout = 15000,
		auth = true,
		base = API_BASE,
		onTask = null
	} = options

	const baseUrl = String(base || '').replace(/\/+$/, '')
	const finalUrl = baseUrl + (url.indexOf('/') === 0 ? url : '/' + url)

	return new Promise((resolve, reject) => {
		const task = uni.request({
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
				if (/abort/i.test(message)) {
					const stopped = new ApiError(1007, '已停止生成')
					stopped.aborted = true
					reject(stopped)
					return
				}
				if (/timeout|超时/i.test(message)) {
					reject(new ApiError(1007, '网络超时，请稍后重试'))
					return
				}
				reject(new ApiError(1007, '网络异常，请检查网络后重试'))
			}
		})
		if (typeof onTask === 'function') onTask(task)
	})
}

export default request
