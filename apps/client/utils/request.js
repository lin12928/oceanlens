import { API_BASE } from '@/config/app.js'
import { SERVER_ORIGIN } from '@/config/env.js'
import { ROUTES } from '@/config/routes.js'
import { API_HEADERS } from '@/config/api-contracts.js'
import { KEYS, read, remove } from '@/utils/storage.js'
import { ApiError } from '@/utils/api-error.js'
import { getDeviceId, createUuidV4 } from '@/utils/device.js'
import { go } from '@/utils/router.js'

/**
 * uni.request 与 uni.connectSocket 的统一出口。
 * - 补 /api 前缀、Authorization、X-Device-Id 与 X-Request-Id；
 * - GET 请求自动过滤 undefined / null / '' 空查询参数；
 * - 把后端的 { code, message, data, errors } 归一：成功只返回 data，失败抛 ApiError；
 * - 401 / 1004（登录失效）时清掉本地会话、广播 auth:expired，并带 redirect 跳登录页；
 * - 403（账号停用）绝不清登录态、不跳登录页，仅抛出 ApiError(403, ...) 提示写受限；
 * - onTask 把 RequestTask 交给调用方，「停止生成」时用它 abort；
 * - requestExternal: 供外部直连模型供应商调用；
 * - createAiSocketClient: 基于官方 SocketTask 的 AI 问答持久 TCP 长连接客户端。
 */
function authHeader() {
	const token = read(KEYS.TOKEN, '')
	return token ? { Authorization: 'Bearer ' + token } : {}
}

/** 大小写无关读取响应/请求头字段 */
function readHeader(headers, targetName) {
	if (!headers || typeof headers !== 'object' || !targetName) return ''
	const expected = String(targetName).toLowerCase()
	const keys = Object.keys(headers)
	for (let i = 0; i < keys.length; i++) {
		if (keys[i].toLowerCase() === expected) {
			const val = headers[keys[i]]
			return val === undefined || val === null ? '' : String(val)
		}
	}
	return ''
}

/** 过滤 GET 请求里的 undefined / null / '' 空查询参数，保留 0 和 false */
function cleanGetParams(data) {
	if (!data || typeof data !== 'object' || Array.isArray(data)) return data
	const cleaned = {}
	Object.keys(data).forEach((key) => {
		const val = data[key]
		if (val === undefined || val === null || val === '') return
		cleaned[key] = val
	})
	return cleaned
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

	const finalMethod = String(method || 'GET').toUpperCase()
	const finalData = finalMethod === 'GET' ? cleanGetParams(data) : data
	const baseUrl = String(base || '').replace(/\/+$/, '')
	const finalUrl = baseUrl + (url.indexOf('/') === 0 ? url : '/' + url)

	const mergedHeaders = Object.assign(
		{ 'Content-Type': 'application/json' },
		auth ? authHeader() : {},
		header
	)
	if (!readHeader(mergedHeaders, API_HEADERS.DEVICE_ID)) {
		const deviceId = getDeviceId()
		if (deviceId) mergedHeaders[API_HEADERS.DEVICE_ID] = deviceId
	}
	let requestId = readHeader(mergedHeaders, API_HEADERS.REQUEST_ID)
	if (!requestId) {
		requestId = createUuidV4()
		mergedHeaders[API_HEADERS.REQUEST_ID] = requestId
	}

	return new Promise((resolve, reject) => {
		const task = uni.request({
			url: finalUrl,
			method: finalMethod,
			data: finalData,
			timeout: timeout,
			header: mergedHeaders,
			success(res) {
				const status = res.statusCode || 0
				const body = res.data
				const resRequestId = readHeader(res.header, API_HEADERS.REQUEST_ID) || requestId
				const makeError = (errCode, errMsg) => {
					const errData = body && typeof body === 'object' && body.data !== undefined ? body.data : null
					const errErrors = body && typeof body === 'object' && Array.isArray(body.errors) ? body.errors : []
					return new ApiError(errCode, errMsg, {
						statusCode: status,
						data: errData,
						errors: errErrors,
						requestId: resRequestId
					})
				}

				if (status === 401) {
					handleExpired()
					reject(makeError(1004, (body && typeof body === 'object' && body.message) || '登录已过期，请重新登录'))
					return
				}
				if (status === 403) {
					// 停用用户写接口被拒时绝不清登录态、不跳登录页，保留浏览能力并提示受限原因
					reject(makeError(403, (body && typeof body === 'object' && body.message) || '账号已被停用，当前仅支持浏览'))
					return
				}
				if (!body || typeof body !== 'object') {
					reject(makeError(status >= 400 ? status : 1006, '服务返回格式异常'))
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
					reject(makeError(status >= 400 ? status : 1006, body.message || ('请求失败（HTTP ' + status + '）')))
					return
				}
				if (code === 1004) handleExpired()
				reject(makeError(code || (status >= 400 ? status : 1006), body.message || '请求失败'))
			},
			fail(err) {
				const message = (err && err.errMsg) || ''
				const netMeta = { statusCode: 0, requestId: requestId }
				if (/abort/i.test(message)) {
					const stopped = new ApiError(1007, '已停止生成', netMeta)
					stopped.aborted = true
					reject(stopped)
					return
				}
				if (/timeout|超时/i.test(message)) {
					reject(new ApiError(1007, '网络超时，请稍后重试', netMeta))
					return
				}
				reject(new ApiError(1007, '网络异常，请检查网络后重试', netMeta))
			}
		})
		if (typeof onTask === 'function') onTask(task)
	})
}

/**
 * 外部网络请求封装（供自定义模型供应商直连调用）。
 * 满足“前端所有网络请求只走 utils/request.js”红线，不补 /api 前缀。
 */
export function requestExternal(options = {}) {
	const {
		url = '',
		method = 'GET',
		data,
		header = {},
		timeout = 30000,
		onTask = null
	} = options

	return new Promise((resolve, reject) => {
		const task = uni.request({
			url,
			method,
			data,
			header,
			timeout,
			success(res) {
				resolve(res)
			},
			fail(err) {
				const message = (err && err.errMsg) || ''
				if (/abort/i.test(message)) {
					const stopped = new ApiError(1007, '已停止生成')
					stopped.aborted = true
					reject(stopped)
					return
				}
				reject(new ApiError(1007, message || '外部网络请求失败'))
			}
		})
		if (typeof onTask === 'function') onTask(task)
	})
}

/**
 * 推导 WebSocket 连接地址。
 * H5 优先基于同源 host 升级（支持 Vite 代理 ws: true），App 端基于 SERVER_ORIGIN 推导。
 */
export function buildWsUrl(path = '/api/ai/ws') {
	let wsBase = ''
	// #ifdef H5
	if (typeof location !== 'undefined' && location.host) {
		const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
		wsBase = `${proto}//${location.host}`
	}
	// #endif

	if (!wsBase) {
		wsBase = String(SERVER_ORIGIN || 'http://127.0.0.1:3100')
			.replace(/^http:/, 'ws:')
			.replace(/^https:/, 'wss:')
			.replace(/\/+$/, '')
	}

	const token = read(KEYS.TOKEN, '')
	const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : ''
	return `${wsBase}${path}${tokenQuery}`
}

/**
 * 创建 AI 问答 SocketTask 独立长连接客户端。
 * 遵循官方规范：单通道实例、ping/pong 心跳保活、指数退避断线重连与优雅销毁。
 */
export function createAiSocketClient(callbacks = {}) {
	const {
		onStateChange = () => {},
		onMessage = () => {},
		onError = () => {},
		onOpen = () => {}
	} = callbacks

	let socketTask = null
	let pingTimer = null
	let pongWatchdogTimer = null
	let reconnectTimer = null
	let reconnectAttempts = 0
	let manualClosed = false
	let currentState = 'closed'

	const PING_INTERVAL = 20000
	const PONG_TIMEOUT = 40000
	const BACKOFF_DELAYS = [1000, 2000, 4000, 8000]

	function updateState(newState) {
		if (currentState === newState) return
		currentState = newState
		onStateChange(newState)
	}

	function clearTimers() {
		if (pingTimer) {
			clearInterval(pingTimer)
			pingTimer = null
		}
		if (pongWatchdogTimer) {
			clearTimeout(pongWatchdogTimer)
			pongWatchdogTimer = null
		}
		if (reconnectTimer) {
			clearTimeout(reconnectTimer)
			reconnectTimer = null
		}
	}

	function resetPongWatchdog() {
		if (pongWatchdogTimer) clearTimeout(pongWatchdogTimer)
		pongWatchdogTimer = setTimeout(() => {
			if (socketTask && !manualClosed) {
				try {
					socketTask.close({ reason: 'heartbeat_timeout' })
				} catch (e) {}
			}
		}, PONG_TIMEOUT)
	}

	function startHeartbeat() {
		clearTimers()
		resetPongWatchdog()
		pingTimer = setInterval(() => {
			if (currentState === 'open' && socketTask) {
				try {
					socketTask.send({
						data: JSON.stringify({ type: 'ping', time: Date.now() })
					})
				} catch (e) {}
			}
		}, PING_INTERVAL)
	}

	function scheduleReconnect() {
		if (manualClosed) return
		clearTimers()
		updateState('reconnecting')
		const delayMs = BACKOFF_DELAYS[Math.min(reconnectAttempts, BACKOFF_DELAYS.length - 1)]
		reconnectAttempts++
		reconnectTimer = setTimeout(() => {
			reconnectTimer = null
			connect()
		}, delayMs)
	}

	function connect() {
		if (manualClosed) return
		clearTimers()
		updateState(reconnectAttempts > 0 ? 'reconnecting' : 'connecting')

		const wsUrl = buildWsUrl('/api/ai/ws')

		// 官方文档铁律：传 complete 回调确保返回 SocketTask 实例！
		try {
			socketTask = uni.connectSocket({
				url: wsUrl,
				complete: () => {}
			})
		} catch (e) {
			scheduleReconnect()
			return
		}

		if (!socketTask) {
			scheduleReconnect()
			return
		}

		socketTask.onOpen(() => {
			reconnectAttempts = 0
			updateState('open')
			startHeartbeat()
			onOpen()
		})

		socketTask.onMessage((res) => {
			resetPongWatchdog()
			let payload = null
			if (typeof res.data === 'string') {
				try {
					payload = JSON.parse(res.data)
				} catch (e) {
					payload = { type: 'text', content: res.data }
				}
			} else {
				payload = res.data
			}
			if (payload && payload.type === 'pong') {
				return
			}
			onMessage(payload)
		})

		socketTask.onClose(() => {
			clearTimers()
			if (manualClosed) {
				updateState('closed')
			} else {
				scheduleReconnect()
			}
		})

		socketTask.onError((err) => {
			onError(err)
		})
	}

	connect()

	return {
		getState: () => currentState,
		send(payload) {
			if (!socketTask || currentState !== 'open') {
				return false
			}
			try {
				const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
				socketTask.send({ data: text })
				return true
			} catch (e) {
				return false
			}
		},
		destroy() {
			manualClosed = true
			clearTimers()
			updateState('closed')
			if (socketTask) {
				try {
					socketTask.close({ reason: 'page_unload' })
				} catch (e) {}
				socketTask = null
			}
		}
	}
}

export default request
