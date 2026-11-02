/**
 * 百度云 AI 动物识别封装。
 *
 * 文档：https://ai.baidu.com/tech/imagerecognition/animal
 * 接口：https://aip.baidubce.com/rest/2.0/image-classify/v1/animal
 *
 * 流程：取 AccessToken -> 图片转 Base64 -> POST -> 解析 result。
 * 密钥放在 config/secret.local.js（已被 .gitignore 忽略），本文件只负责调用。
 */
import { BAIDU_AI, hasBaiduKeys } from '@/config/baidu.js'
import { KEYS, read, write } from '@/utils/storage.js'

// H5 端浏览器有跨域限制，百度接口不允许跨域，走 devServer 同源代理
// #ifdef H5
const ANIMAL_URL = '/rest/2.0/image-classify/v1/animal'
const TOKEN_URL = '/oauth/2.0/token'
// #endif

// 小程序 / App 端无跨域限制，直连
// #ifndef H5
const ANIMAL_URL = 'https://aip.baidubce.com/rest/2.0/image-classify/v1/animal'
const TOKEN_URL = 'https://aip.baidubce.com/oauth/2.0/token'
// #endif

/**
 * 获取 AccessToken
 * 有效期 30 天，本地缓存 25 天，避免每次识别都换一次 token。
 */
function getAccessToken() {
	return new Promise((resolve, reject) => {
		if (!hasBaiduKeys()) {
			reject(new Error('未配置百度 AI 密钥，请在 config/secret.local.js 中填写'))
			return
		}

		const cached = read(KEYS.BAIDU_TOKEN, '')
		const cachedTime = Number(read(KEYS.BAIDU_TOKEN_TIME, 0))
		const validMs = 25 * 24 * 3600 * 1000
		if (cached && cachedTime && Date.now() - cachedTime < validMs) {
			resolve(cached)
			return
		}

		uni.request({
			url: TOKEN_URL,
			method: 'POST',
			data: {
				grant_type: 'client_credentials',
				client_id: BAIDU_AI.apiKey,
				client_secret: BAIDU_AI.secretKey
			},
			header: { 'Content-Type': 'application/x-www-form-urlencoded' },
			success: (res) => {
				const body = res.data || {}
				const token = body.access_token
				if (res.statusCode >= 400 || !token) {
					const reason = body.error_description || body.error || ('HTTP ' + res.statusCode)
					reject(new Error('获取百度 token 失败：' + reason))
					return
				}
				write(KEYS.BAIDU_TOKEN, token)
				write(KEYS.BAIDU_TOKEN_TIME, Date.now())
				resolve(token)
			},
			fail: (err) => reject(new Error('获取百度 token 失败：' + ((err && err.errMsg) || '网络异常')))
		})
	})
}

/**
 * 图片转 Base64（不含 data: 前缀）
 * - 小程序：getFileSystemManager
 * - H5：XHR + FileReader
 * - App：plus.io.FileReader
 */
function fileToBase64(filePath) {
	return new Promise((resolve, reject) => {
		// #ifdef MP
		uni.getFileSystemManager().readFile({
			filePath: filePath,
			encoding: 'base64',
			success: (res) => resolve(res.data),
			fail: (err) => reject(new Error('读取图片失败：' + ((err && err.errMsg) || '未知错误')))
		})
		// #endif

		// #ifdef H5
		const xhr = new XMLHttpRequest()
		xhr.open('GET', filePath, true)
		xhr.responseType = 'blob'
		xhr.onload = () => {
			const reader = new FileReader()
			reader.onloadend = () => {
				const arr = String(reader.result).split(',')
				resolve(arr[arr.length - 1])
			}
			reader.onerror = () => reject(new Error('读取图片失败'))
			reader.readAsDataURL(xhr.response)
		}
		xhr.onerror = () => reject(new Error('读取图片失败'))
		xhr.send()
		// #endif

		// #ifdef APP-PLUS
		plus.io.resolveLocalFileSystemURL(filePath, (entry) => {
			entry.file((file) => {
				const reader = new plus.io.FileReader()
				reader.onloadend = (event) => {
					const result = String((event && event.target && event.target.result) || '')
					const arr = result.split(',')
					resolve(arr[arr.length - 1])
				}
				reader.onerror = () => reject(new Error('读取图片失败'))
				reader.readAsDataURL(file)
			}, () => reject(new Error('读取图片失败')))
		}, () => reject(new Error('读取图片失败')))
		// #endif
	})
}

/**
 * 动物识别
 * @param {string} imagePath 图片本地路径
 * @returns {Promise<{results: Array<{name:string, score:string}>, raw: Object}>}
 */
async function recognize(imagePath) {
	const token = await getAccessToken()
	const base64 = await fileToBase64(imagePath)

	const res = await new Promise((resolve, reject) => {
		uni.request({
			url: `${ANIMAL_URL}?access_token=${encodeURIComponent(token)}`,
			method: 'POST',
			header: { 'Content-Type': 'application/x-www-form-urlencoded' },
			data: {
				image: base64,
				top_num: 5,
				baike_num: 3
			},
			success: resolve,
			fail: (err) => reject(new Error('识别请求失败：' + ((err && err.errMsg) || '网络异常')))
		})
	})

	const body = res.data || {}
	if (res.statusCode >= 400) {
		throw new Error('识别服务请求失败（HTTP ' + res.statusCode + '）')
	}
	if (body.error_code) {
		throw new Error('识别服务错误：' + (body.error_msg || ('错误码 ' + body.error_code)))
	}

	const list = Array.isArray(body.result) ? body.result : []
	const results = list
		.filter((item) => item && item.name)
		.map((item) => ({
			name: item.name,
			score: (Number(item.score) * 100).toFixed(1)
		}))

	return { results, raw: body }
}

export default {
	getAccessToken,
	fileToBase64,
	recognize
}
