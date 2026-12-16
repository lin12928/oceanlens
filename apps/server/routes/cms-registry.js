const crypto = require('node:crypto')
const { HttpError } = require('../core/errors')
const { sendJSON } = require('../core/http')
const uploadLib = require('../services/upload')
const promptBudget = require('../services/prompt-budget')
const chatLogsRepo = require('../repositories/chat-logs')
const spotsRoutes = require('./spots')
const checkinsRoutes = require('./checkins')
const geoRoutes = require('./geo')
const adminCmsRoutes = require('./admin-cms')
const adminExportRoutes = require('./admin-export')

const registeredRouters = new WeakSet()

// 特性检测：判断当前 HttpError 是否已原生支持 data / errors 透传（WP18a 合流后为 true）
const SUPPORTS_RICH_HTTP_ERROR = (() => {
	try {
		const probe = new HttpError(400, 'probe', 400, {
			data: { ok: 1 },
			errors: [{ field: 'x', message: 'y' }]
		})
		return probe.data !== undefined && Array.isArray(probe.errors)
	} catch (e) {
		return false
	}
})()

function applySecurityHeaders(req, res) {
	if (res.headersSent) return
	const requestId = req.requestId || String(req.headers['x-request-id'] || '') || crypto.randomUUID()
	req.requestId = requestId
	res.setHeader('X-Request-Id', requestId)
	res.setHeader('X-Content-Type-Options', 'nosniff')
	res.setHeader('X-Frame-Options', 'DENY')
	res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')

	const existingExpose = String(res.getHeader('Access-Control-Expose-Headers') || '')
	if (!existingExpose.toLowerCase().includes('x-request-id')) {
		const merged = existingExpose ? `${existingExpose}, X-Request-Id` : 'X-Request-Id'
		res.setHeader('Access-Control-Expose-Headers', merged)
	}
}

function wrapHandler(handler) {
	return async function v3RouteWrapper(req, res, ctx) {
		applySecurityHeaders(req, res)
		try {
			await handler(req, res, ctx)
		} catch (error) {
			if (
				!SUPPORTS_RICH_HTTP_ERROR &&
				error instanceof HttpError &&
				((error.data !== null && error.data !== undefined) || Array.isArray(error.errors))
			) {
				const payload = {
					code: error.code,
					message: error.message,
					data: error.data === undefined ? null : error.data
				}
				if (Array.isArray(error.errors)) {
					payload.errors = error.errors
				}
				sendJSON(res, error.status, payload)
				return
			}
			throw error
		}
	}
}

function handleUploadStatic(req, res) {
	return uploadLib.handleUploadStatic(req, res)
}

/**
 * 注册 WP18b 全部 v3.0 业务与管理端路由到已有 router 上。
 * 字面路径严格排在 :id 动态参数路由之前，防止路径抢占。
 */
function register(router) {
	if (!router || typeof router.add !== 'function') {
		throw new TypeError('router 实例无效，必须提供 add(method, path, handler)')
	}
	if (registeredRouters.has(router)) return
	registeredRouters.add(router)

	// 1. 公开/用户端：海岸生态观察点与 GPS 实地打卡
	router.add('GET', '/api/spots', wrapHandler(spotsRoutes.list))
	router.add('GET', '/api/spots/:id/guides', wrapHandler(spotsRoutes.guides))
	router.add('POST', '/api/spots/:id/favorite', wrapHandler(spotsRoutes.addFavorite))
	router.add('DELETE', '/api/spots/:id/favorite', wrapHandler(spotsRoutes.removeFavorite))
	router.add('GET', '/api/spots/:id', wrapHandler(spotsRoutes.detail))

	router.add('POST', '/api/checkins', wrapHandler(checkinsRoutes.create))
	router.add('GET', '/api/checkins/mine', wrapHandler(checkinsRoutes.mine))

	// 1.5 WP19 地理海况、高德周边实景、地标搜索与路线估算
	router.add('GET', '/api/geo/coastal-context', wrapHandler(geoRoutes.coastalContext))
	router.add('GET', '/api/geo/nearby-spots', wrapHandler(geoRoutes.nearbySpots))
	router.add('GET', '/api/geo/search', wrapHandler(geoRoutes.search))
	router.add('GET', '/api/geo/route', wrapHandler(geoRoutes.routeEstimate))

	// 2. 管理端：图片四道关上传与全套 CMS CRUD
	router.add('POST', '/api/admin/upload', wrapHandler(adminCmsRoutes.upload))

	router.add('GET', '/api/admin/spots', wrapHandler(adminCmsRoutes.listSpots))
	router.add('POST', '/api/admin/spots', wrapHandler(adminCmsRoutes.createSpot))
	router.add('PATCH', '/api/admin/spots/:id/status', wrapHandler(adminCmsRoutes.updateSpotStatus))
	router.add('PATCH', '/api/admin/spots/:id/sort', wrapHandler(adminCmsRoutes.updateSpotSort))
	router.add('PUT', '/api/admin/spots/:id', wrapHandler(adminCmsRoutes.updateSpot))
	router.add('DELETE', '/api/admin/spots/:id', wrapHandler(adminCmsRoutes.deleteSpot))

	router.add('GET', '/api/admin/guides', wrapHandler(adminCmsRoutes.listGuides))
	router.add('POST', '/api/admin/guides', wrapHandler(adminCmsRoutes.createGuide))
	router.add('PUT', '/api/admin/guides/:id', wrapHandler(adminCmsRoutes.updateGuide))
	router.add('DELETE', '/api/admin/guides/:id', wrapHandler(adminCmsRoutes.deleteGuide))

	router.add('GET', '/api/admin/species', wrapHandler(adminCmsRoutes.listSpecies))
	router.add('POST', '/api/admin/species', wrapHandler(adminCmsRoutes.createSpecies))
	router.add('PATCH', '/api/admin/species/:id/status', wrapHandler(adminCmsRoutes.updateSpeciesStatus))
	router.add('PATCH', '/api/admin/species/:id/sort', wrapHandler(adminCmsRoutes.updateSpeciesSort))
	router.add('PUT', '/api/admin/species/:id', wrapHandler(adminCmsRoutes.updateSpecies))
	router.add('DELETE', '/api/admin/species/:id', wrapHandler(adminCmsRoutes.deleteSpecies))

	router.add('GET', '/api/admin/articles', wrapHandler(adminCmsRoutes.listArticles))
	router.add('POST', '/api/admin/articles', wrapHandler(adminCmsRoutes.createArticle))
	router.add('PATCH', '/api/admin/articles/:id/status', wrapHandler(adminCmsRoutes.updateArticleStatus))
	router.add('PUT', '/api/admin/articles/:id', wrapHandler(adminCmsRoutes.updateArticle))
	router.add('DELETE', '/api/admin/articles/:id', wrapHandler(adminCmsRoutes.deleteArticle))

	// 3. 管理端：打卡导出、AI 问答质检与遥测导出
	router.add('GET', '/api/admin/checkins/export', wrapHandler(adminExportRoutes.exportCheckins))
	router.add('GET', '/api/admin/checkins', wrapHandler(adminExportRoutes.listCheckins))

	router.add('GET', '/api/admin/chat-logs', wrapHandler(adminExportRoutes.listChatLogs))
	router.add('PATCH', '/api/admin/chat-logs/:id/bad', wrapHandler(adminExportRoutes.markChatLogBad))
	router.add('GET', '/api/admin/chat-logs/:id', wrapHandler(adminExportRoutes.getChatLog))

	router.add('GET', '/api/admin/ai-logs/export', wrapHandler(adminExportRoutes.exportAiLogs))

	// 4. 路由兜底托管 /uploads/YYYYMM/<uuid>.<ext>（若静态中间件未前置拦截也能安全提供只读服务）
	router.add('GET', '/uploads/:ym/:filename', (req, res) => {
		handleUploadStatic(req, res)
	})
	router.add('HEAD', '/uploads/:ym/:filename', (req, res) => {
		handleUploadStatic(req, res)
	})
}

module.exports = {
	register,
	handleUploadStatic,
	promptBudget,
	chatLogsRepo
}
