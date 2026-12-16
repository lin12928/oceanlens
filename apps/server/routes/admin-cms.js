const authLib = require('../core/auth')
const { readBody, sendOk } = require('../core/http')
const uploadLib = require('../services/upload')
const geo = require('../services/geo')
const spotsRepo = require('../repositories/spots')
const {
	createError,
	parsePositiveInt,
	parsePagination,
	parseOptionalBinaryFlag
} = require('./spots')

function requireAdminGuard(req) {
	if (typeof authLib.requireAdmin === 'function') {
		return authLib.requireAdmin(req)
	}
	const legacyAdmin = require('./admin')
	return legacyAdmin.requireAdmin(req)
}

function asTrimmedString(val) {
	return typeof val === 'string' ? val.trim() : ''
}

function parseRequiredString(body, key, label, maxLen = 200) {
	const val = asTrimmedString(body[key])
	if (!val) {
		return { ok: false, error: { field: key, message: `${label}不能为空` } }
	}
	if (Array.from(val).length > maxLen) {
		return { ok: false, error: { field: key, message: `${label}不能超过 ${maxLen} 字` } }
	}
	return { ok: true, value: val }
}

function validateSafeUrl(raw, fieldName) {
	if (raw === undefined || raw === null) return { ok: true, value: undefined }
	if (typeof raw !== 'string') {
		return { ok: false, error: { field: fieldName, message: `${fieldName} 必须为字符串` } }
	}
	const val = raw.trim()
	if (!val) return { ok: true, value: '' }
	if (/^(?:javascript|vbscript):/i.test(val) || /^data:text\/html/i.test(val)) {
		return { ok: false, error: { field: fieldName, message: `${fieldName} 包含不安全的协议` } }
	}
	if (!/^(?:\/(?:uploads|media|static)\/|https?:\/\/)/i.test(val)) {
		return { ok: false, error: { field: fieldName, message: `${fieldName} 仅支持站内路径或 http(s) 地址` } }
	}
	return { ok: true, value: val }
}

function parseIntField(raw, fieldName, { required = false, min = -999999, max = 999999 } = {}) {
	if (raw === undefined || raw === null || raw === '') {
		if (required) {
			return { ok: false, error: { field: fieldName, message: `${fieldName} 不能为空` } }
		}
		return { ok: true, value: undefined }
	}
	if (typeof raw === 'boolean' || typeof raw === 'object') {
		return { ok: false, error: { field: fieldName, message: `${fieldName} 必须为整数` } }
	}
	const num = Number(raw)
	if (!Number.isInteger(num) || num < min || num > max) {
		return { ok: false, error: { field: fieldName, message: `${fieldName} 须为 ${min}–${max} 的整数` } }
	}
	return { ok: true, value: num }
}

function parseBinaryStatusField(raw, fieldName = 'status') {
	if (raw === 1 || raw === '1' || raw === true) return 1
	if (raw === 0 || raw === '0' || raw === false) return 0
	throw createError(400, `${fieldName} 只能是 0 或 1`, {
		code: 400,
		errors: [{ field: fieldName, message: '只能是 0 或 1' }]
	})
}

function parseIdArrayField(raw, fieldName) {
	if (raw === undefined) return { ok: true, value: undefined }
	if (!Array.isArray(raw)) {
		return { ok: false, error: { field: fieldName, message: `${fieldName} 必须为正整数数组` } }
	}
	const out = []
	for (const item of raw) {
		const n = Number(item)
		if (!Number.isInteger(n) || n <= 0) {
			return { ok: false, error: { field: fieldName, message: `${fieldName} 只能包含正整数 ID` } }
		}
		out.push(n)
	}
	return { ok: true, value: Array.from(new Set(out)) }
}

function parseStringArrayField(raw, fieldName) {
	if (raw === undefined) return { ok: true, value: undefined }
	if (typeof raw === 'string') {
		return {
			ok: true,
			value: raw
				.split(/[,，\n]/)
				.map((s) => s.trim())
				.filter(Boolean)
		}
	}
	if (!Array.isArray(raw)) {
		return { ok: false, error: { field: fieldName, message: `${fieldName} 必须为字符串数组` } }
	}
	return {
		ok: true,
		value: raw.map((item) => String(item || '').trim()).filter(Boolean)
	}
}

/* ==================== 1. 图片上传四道关 ==================== */

async function upload(req, res) {
	requireAdminGuard(req)
	const saved = await uploadLib.handleUploadRequest(req)
	sendOk(res, {
		url: saved.url,
		filename: saved.filename,
		size: saved.size
	})
}

/* ==================== 2. 观察点 CMS CRUD ==================== */

function validateSpotPayload(body, isCreate) {
	const errors = []
	const out = {}

	if (isCreate || body.name !== undefined) {
		const r = parseRequiredString(body, 'name', '观察点名称', 80)
		if (!r.ok) errors.push(r.error)
		else out.name = r.value
	}
	if (isCreate || body.category !== undefined) {
		const r = parseRequiredString(body, 'category', '观察点分类', 40)
		if (!r.ok) errors.push(r.error)
		else out.category = r.value
	}
	if (isCreate || body.district !== undefined) {
		const r = parseRequiredString(body, 'district', '所属区域', 40)
		if (!r.ok) errors.push(r.error)
		else out.district = r.value
	}

	if (isCreate || body.lat !== undefined || body.lng !== undefined) {
		if (isCreate || (body.lat !== undefined && body.lng !== undefined)) {
			const c = geo.validateCoords(body.lat, body.lng)
			if (!c.valid) errors.push(...c.errors)
			else {
				out.lat = c.lat
				out.lng = c.lng
			}
		} else if (body.lat !== undefined) {
			const lat = geo.parseCoordinate(body.lat)
			if (!geo.isValidLatitude(lat)) errors.push({ field: 'lat', message: '纬度须为 -90 到 90 的数字' })
			else out.lat = lat
		} else if (body.lng !== undefined) {
			const lng = geo.parseCoordinate(body.lng)
			if (!geo.isValidLongitude(lng)) errors.push({ field: 'lng', message: '经度须为 -180 到 180 的数字' })
			else out.lng = lng
		}
	}

	const imgCheck = validateSafeUrl(body.image, 'image')
	if (!imgCheck.ok) errors.push(imgCheck.error)
	else if (imgCheck.value !== undefined) out.image = imgCheck.value

	const rawRelated = body.relatedSpeciesIds !== undefined ? body.relatedSpeciesIds : body.related_species_ids
	const relCheck = parseIdArrayField(rawRelated, 'relatedSpeciesIds')
	if (!relCheck.ok) errors.push(relCheck.error)
	else if (relCheck.value !== undefined) out.relatedSpeciesIds = relCheck.value

	const rawSort = body.sortOrder !== undefined ? body.sortOrder : body.sort_order
	const sortCheck = parseIntField(rawSort, 'sortOrder', { min: 0, max: 99999 })
	if (!sortCheck.ok) errors.push(sortCheck.error)
	else if (sortCheck.value !== undefined) out.sortOrder = sortCheck.value

	if (body.status !== undefined) {
		if (body.status === 0 || body.status === 1 || body.status === '0' || body.status === '1') {
			out.status = Number(body.status)
		} else {
			errors.push({ field: 'status', message: 'status 只能为 0 或 1' })
		}
	}

	const rawRec = body.isRecommend !== undefined ? body.isRecommend : body.is_recommend
	if (rawRec !== undefined) {
		out.isRecommend = rawRec === true || rawRec === 1 || rawRec === '1'
	}

	if (body.address !== undefined) out.address = String(body.address || '').trim().slice(0, 200)
	if (body.openTime !== undefined || body.open_time !== undefined) {
		out.openTime = String(body.openTime !== undefined ? body.openTime : body.open_time || '').trim().slice(0, 120)
	}
	if (body.tideTip !== undefined || body.tide_tip !== undefined) {
		out.tideTip = String(body.tideTip !== undefined ? body.tideTip : body.tide_tip || '').trim().slice(0, 500)
	}
	if (body.summary !== undefined) out.summary = String(body.summary || '').trim().slice(0, 500)
	if (body.description !== undefined) out.description = String(body.description || '').trim().slice(0, 4000)
	if (body.biomeKey !== undefined || body.biome_key !== undefined) {
		out.biomeKey = String(body.biomeKey !== undefined ? body.biomeKey : body.biome_key || 'intertidal').trim().slice(0, 40)
	}

	if (errors.length > 0) {
		throw createError(400, errors[0].message, { code: 400, errors })
	}
	return out
}

async function listSpots(req, res, ctx) {
	requireAdminGuard(req)
	const params = ctx.url.searchParams
	const { page, pageSize } = parsePagination(params, { defaultPageSize: 20, maxPageSize: 100 })
	const status = parseOptionalBinaryFlag(params.get('status'), 'status')
	const recommend = parseOptionalBinaryFlag(params.get('recommend'), 'recommend')

	const result = spotsRepo.listSpots({
		keyword: params.get('keyword') || '',
		district: params.get('district') || '',
		category: params.get('category') || '',
		status,
		recommend,
		onlyOnline: false,
		page,
		pageSize
	})
	sendOk(res, result)
}

async function createSpot(req, res) {
	requireAdminGuard(req)
	const body = await readBody(req, 256 * 1024)
	const payload = validateSpotPayload(body, true)
	const created = spotsRepo.createSpot(payload)
	sendOk(res, created)
}

async function updateSpot(req, res, ctx) {
	requireAdminGuard(req)
	const spotId = parsePositiveInt(ctx.params.id, 'id', '观察点不存在')
	const body = await readBody(req, 256 * 1024)
	const payload = validateSpotPayload(body, false)
	const updated = spotsRepo.updateSpot(spotId, payload)
	sendOk(res, updated)
}

async function deleteSpot(req, res, ctx) {
	requireAdminGuard(req)
	const spotId = parsePositiveInt(ctx.params.id, 'id', '观察点不存在')
	const result = spotsRepo.deleteSpotProtected(spotId)
	sendOk(res, result)
}

async function updateSpotStatus(req, res, ctx) {
	requireAdminGuard(req)
	const spotId = parsePositiveInt(ctx.params.id, 'id', '观察点不存在')
	const body = await readBody(req)
	const status = parseBinaryStatusField(body.status, 'status')
	const updated = spotsRepo.updateSpotStatus(spotId, status)
	sendOk(res, updated)
}

async function updateSpotSort(req, res, ctx) {
	requireAdminGuard(req)
	const spotId = parsePositiveInt(ctx.params.id, 'id', '观察点不存在')
	const body = await readBody(req)
	const rawSort = body.sortOrder !== undefined ? body.sortOrder : body.sort_order
	const check = parseIntField(rawSort, 'sortOrder', { required: true, min: 0, max: 99999 })
	if (!check.ok) {
		throw createError(400, check.error.message, { code: 400, errors: [check.error] })
	}
	const updated = spotsRepo.updateSpotSort(spotId, check.value)
	sendOk(res, updated)
}

/* ==================== 3. 观察点生态讲解词 CRUD ==================== */

function validateGuidePayload(body, isCreate) {
	const errors = []
	const out = {}

	const rawSpotId = body.spotId !== undefined ? body.spotId : body.spot_id
	if (isCreate || rawSpotId !== undefined) {
		const check = parseIntField(rawSpotId, 'spotId', { required: isCreate, min: 1, max: 9999999 })
		if (!check.ok) errors.push(check.error)
		else if (check.value !== undefined) out.spotId = check.value
	}
	if (isCreate || body.title !== undefined) {
		const r = parseRequiredString(body, 'title', '讲解词标题', 120)
		if (!r.ok) errors.push(r.error)
		else out.title = r.value
	}
	if (isCreate || body.content !== undefined) {
		const r = parseRequiredString(body, 'content', '讲解词正文', 6000)
		if (!r.ok) errors.push(r.error)
		else out.content = r.value
	}
	if (body.source !== undefined) {
		out.source = String(body.source || '').trim().slice(0, 200)
	}
	const rawSort = body.sortOrder !== undefined ? body.sortOrder : body.sort_order
	const sortCheck = parseIntField(rawSort, 'sortOrder', { min: 0, max: 99999 })
	if (!sortCheck.ok) errors.push(sortCheck.error)
	else if (sortCheck.value !== undefined) out.sortOrder = sortCheck.value

	if (errors.length > 0) {
		throw createError(400, errors[0].message, { code: 400, errors })
	}
	return out
}

async function listGuides(req, res, ctx) {
	requireAdminGuard(req)
	const params = ctx.url.searchParams
	const { page, pageSize } = parsePagination(params, { defaultPageSize: 20, maxPageSize: 100 })
	const rawSpotId = params.get('spotId')
	let spotId = null
	if (rawSpotId !== null && rawSpotId.trim() !== '') {
		spotId = parsePositiveInt(rawSpotId, 'spotId')
	}

	const result = spotsRepo.listGuides({
		spotId,
		keyword: params.get('keyword') || '',
		page,
		pageSize
	})
	sendOk(res, result)
}

async function createGuide(req, res) {
	requireAdminGuard(req)
	const body = await readBody(req, 256 * 1024)
	const payload = validateGuidePayload(body, true)
	const created = spotsRepo.createGuide(payload)
	sendOk(res, created)
}

async function updateGuide(req, res, ctx) {
	requireAdminGuard(req)
	const guideId = parsePositiveInt(ctx.params.id, 'id', '讲解词不存在')
	const body = await readBody(req, 256 * 1024)
	const payload = validateGuidePayload(body, false)
	const updated = spotsRepo.updateGuide(guideId, payload)
	sendOk(res, updated)
}

async function deleteGuide(req, res, ctx) {
	requireAdminGuard(req)
	const guideId = parsePositiveInt(ctx.params.id, 'id', '讲解词不存在')
	const result = spotsRepo.deleteGuide(guideId)
	sendOk(res, result)
}

/* ==================== 4. 物种管理 CMS CRUD + 409 保护 ==================== */

function validateSpeciesPayload(body, isCreate) {
	const errors = []
	const out = {}

	if (isCreate || body.name !== undefined) {
		const r = parseRequiredString(body, 'name', '物种名称', 60)
		if (!r.ok) errors.push(r.error)
		else out.name = r.value
	}
	if (body.latinName !== undefined || body.latin_name !== undefined) {
		out.latinName = String(body.latinName !== undefined ? body.latinName : body.latin_name || '').trim().slice(0, 120)
	}
	if (body.enName !== undefined || body.en_name !== undefined) {
		out.enName = String(body.enName !== undefined ? body.enName : body.en_name || '').trim().slice(0, 120)
	}
	const rawGroup = body.groupKey !== undefined ? body.groupKey : body.group !== undefined ? body.group : body.group_key
	if (isCreate || rawGroup !== undefined) {
		const gk = String(rawGroup || '').trim()
		if (!gk) errors.push({ field: 'groupKey', message: '物种分类 groupKey 不能为空' })
		else out.groupKey = gk.slice(0, 40)
	}
	if (body.groupName !== undefined || body.group_name !== undefined) {
		out.groupName = String(body.groupName !== undefined ? body.groupName : body.group_name || '').trim().slice(0, 40)
	}
	if (body.summary !== undefined) {
		out.summary = String(body.summary || '').trim().slice(0, 1000)
	}
	if (body.iucnCode !== undefined || body.iucn_code !== undefined) {
		out.iucnCode = String(body.iucnCode !== undefined ? body.iucnCode : body.iucn_code || 'NE').trim().slice(0, 10)
	}
	if (body.iucnLabel !== undefined || body.iucn_label !== undefined) {
		out.iucnLabel = String(body.iucnLabel !== undefined ? body.iucnLabel : body.iucn_label || '未评估').trim().slice(0, 20)
	}

	const rawLocal = body.isLocal !== undefined ? body.isLocal : body.local !== undefined ? body.local : body.is_local
	if (rawLocal !== undefined) {
		out.isLocal = rawLocal === true || rawLocal === 1 || rawLocal === '1'
	}

	const aliasCheck = parseStringArrayField(body.aliases, 'aliases')
	if (!aliasCheck.ok) errors.push(aliasCheck.error)
	else if (aliasCheck.value !== undefined) out.aliases = aliasCheck.value

	const rawImg = body.image !== undefined ? body.image : body.coverImage
	const imgCheck = validateSafeUrl(rawImg, 'image')
	if (!imgCheck.ok) errors.push(imgCheck.error)
	else if (imgCheck.value !== undefined) out.image = imgCheck.value

	const rawSort = body.sortOrder !== undefined ? body.sortOrder : body.sort_order
	const sortCheck = parseIntField(rawSort, 'sortOrder', { min: 0, max: 99999 })
	if (!sortCheck.ok) errors.push(sortCheck.error)
	else if (sortCheck.value !== undefined) out.sortOrder = sortCheck.value

	if (body.status !== undefined) {
		if (body.status === 0 || body.status === 1 || body.status === '0' || body.status === '1') {
			out.status = Number(body.status)
		} else {
			errors.push({ field: 'status', message: 'status 只能为 0 或 1' })
		}
	}

	const rawRec = body.isRecommend !== undefined ? body.isRecommend : body.is_recommend
	if (rawRec !== undefined) {
		out.isRecommend = rawRec === true || rawRec === 1 || rawRec === '1'
	}

	if (errors.length > 0) {
		throw createError(400, errors[0].message, { code: 400, errors })
	}
	return out
}

async function listSpecies(req, res, ctx) {
	requireAdminGuard(req)
	const params = ctx.url.searchParams
	const { page, pageSize } = parsePagination(params, { defaultPageSize: 20, maxPageSize: 100 })
	const status = parseOptionalBinaryFlag(params.get('status'), 'status')
	const local = parseOptionalBinaryFlag(params.get('local'), 'local')

	const result = spotsRepo.listSpeciesAdmin({
		keyword: params.get('keyword') || '',
		group: params.get('group') || '',
		status,
		local,
		page,
		pageSize
	})
	sendOk(res, result)
}

async function createSpecies(req, res) {
	requireAdminGuard(req)
	const body = await readBody(req, 256 * 1024)
	const payload = validateSpeciesPayload(body, true)
	const created = spotsRepo.createSpeciesAdmin(payload)
	sendOk(res, created)
}

async function updateSpecies(req, res, ctx) {
	requireAdminGuard(req)
	const speciesId = parsePositiveInt(ctx.params.id, 'id', '物种不存在')
	const body = await readBody(req, 256 * 1024)
	const payload = validateSpeciesPayload(body, false)
	const updated = spotsRepo.updateSpeciesAdmin(speciesId, payload)
	sendOk(res, updated)
}

async function updateSpeciesStatus(req, res, ctx) {
	requireAdminGuard(req)
	const speciesId = parsePositiveInt(ctx.params.id, 'id', '物种不存在')
	const body = await readBody(req)
	const status = parseBinaryStatusField(body.status, 'status')
	const updated = spotsRepo.updateSpeciesStatus(speciesId, status)
	sendOk(res, updated)
}

async function updateSpeciesSort(req, res, ctx) {
	requireAdminGuard(req)
	const speciesId = parsePositiveInt(ctx.params.id, 'id', '物种不存在')
	const body = await readBody(req)
	const rawSort = body.sortOrder !== undefined ? body.sortOrder : body.sort_order
	const check = parseIntField(rawSort, 'sortOrder', { required: true, min: 0, max: 99999 })
	if (!check.ok) {
		throw createError(400, check.error.message, { code: 400, errors: [check.error] })
	}
	const updated = spotsRepo.updateSpeciesSort(speciesId, check.value)
	sendOk(res, updated)
}

async function deleteSpecies(req, res, ctx) {
	requireAdminGuard(req)
	const speciesId = parsePositiveInt(ctx.params.id, 'id', '物种不存在')
	const result = spotsRepo.deleteSpeciesProtected(speciesId)
	sendOk(res, result)
}

/* ==================== 5. 科普专栏管理 CRUD ==================== */

function validateArticlePayload(body, isCreate) {
	const errors = []
	const out = {}

	if (isCreate || body.title !== undefined) {
		const r = parseRequiredString(body, 'title', '专栏标题', 120)
		if (!r.ok) errors.push(r.error)
		else out.title = r.value
	}
	if (body.slug !== undefined) {
		const slug = asTrimmedString(body.slug)
		if (slug && !/^[A-Za-z0-9_-]{2,80}$/.test(slug)) {
			errors.push({ field: 'slug', message: 'slug 仅支持 2-80 位字母、数字、下划线或短横线' })
		} else {
			out.slug = slug
		}
	}
	if (body.subtitle !== undefined) out.subtitle = String(body.subtitle || '').trim().slice(0, 200)
	if (body.category !== undefined) out.category = String(body.category || '').trim().slice(0, 40)
	if (body.summary !== undefined) out.summary = String(body.summary || '').trim().slice(0, 1000)

	const rawReadMin = body.readMinutes !== undefined ? body.readMinutes : body.read_minutes
	const rmCheck = parseIntField(rawReadMin, 'readMinutes', { min: 1, max: 120 })
	if (!rmCheck.ok) errors.push(rmCheck.error)
	else if (rmCheck.value !== undefined) out.readMinutes = rmCheck.value

	const rawCover = body.coverImage !== undefined ? body.coverImage : body.cover_image
	const coverCheck = validateSafeUrl(rawCover, 'coverImage')
	if (!coverCheck.ok) errors.push(coverCheck.error)
	else if (coverCheck.value !== undefined) out.coverImage = coverCheck.value

	if (body.sections !== undefined) {
		if (!Array.isArray(body.sections)) {
			errors.push({ field: 'sections', message: 'sections 必须为章节数组' })
		} else {
			out.sections = body.sections
		}
	}

	const rawRel = body.relatedIds !== undefined ? body.relatedIds : body.related_ids
	const relCheck = parseIdArrayField(rawRel, 'relatedIds')
	if (!relCheck.ok) errors.push(relCheck.error)
	else if (relCheck.value !== undefined) out.relatedIds = relCheck.value

	const rawSort = body.sortOrder !== undefined ? body.sortOrder : body.sort_order
	const sortCheck = parseIntField(rawSort, 'sortOrder', { min: 0, max: 99999 })
	if (!sortCheck.ok) errors.push(sortCheck.error)
	else if (sortCheck.value !== undefined) out.sortOrder = sortCheck.value

	if (body.status !== undefined) {
		if (body.status === 0 || body.status === 1 || body.status === '0' || body.status === '1') {
			out.status = Number(body.status)
		} else {
			errors.push({ field: 'status', message: 'status 只能为 0 或 1' })
		}
	}

	if (errors.length > 0) {
		throw createError(400, errors[0].message, { code: 400, errors })
	}
	return out
}

async function listArticles(req, res, ctx) {
	requireAdminGuard(req)
	const params = ctx.url.searchParams
	const { page, pageSize } = parsePagination(params, { defaultPageSize: 20, maxPageSize: 100 })
	const status = parseOptionalBinaryFlag(params.get('status'), 'status')

	const result = spotsRepo.listArticlesAdmin({
		keyword: params.get('keyword') || '',
		category: params.get('category') || '',
		status,
		page,
		pageSize
	})
	sendOk(res, result)
}

async function createArticle(req, res) {
	requireAdminGuard(req)
	const body = await readBody(req, 256 * 1024)
	const payload = validateArticlePayload(body, true)
	const created = spotsRepo.createArticleAdmin(payload)
	sendOk(res, created)
}

async function updateArticle(req, res, ctx) {
	requireAdminGuard(req)
	const articleId = parsePositiveInt(ctx.params.id, 'id', '科普专栏文章不存在')
	const body = await readBody(req, 256 * 1024)
	const payload = validateArticlePayload(body, false)
	const updated = spotsRepo.updateArticleAdmin(articleId, payload)
	sendOk(res, updated)
}

async function updateArticleStatus(req, res, ctx) {
	requireAdminGuard(req)
	const articleId = parsePositiveInt(ctx.params.id, 'id', '科普专栏文章不存在')
	const body = await readBody(req)
	const status = parseBinaryStatusField(body.status, 'status')
	const updated = spotsRepo.updateArticleStatus(articleId, status)
	sendOk(res, updated)
}

async function deleteArticle(req, res, ctx) {
	requireAdminGuard(req)
	const articleId = parsePositiveInt(ctx.params.id, 'id', '科普专栏文章不存在')
	const result = spotsRepo.deleteArticleAdmin(articleId)
	sendOk(res, result)
}

module.exports = {
	requireAdminGuard,
	upload,
	listSpots,
	createSpot,
	updateSpot,
	deleteSpot,
	updateSpotStatus,
	updateSpotSort,
	listGuides,
	createGuide,
	updateGuide,
	deleteGuide,
	listSpecies,
	createSpecies,
	updateSpecies,
	updateSpeciesStatus,
	updateSpeciesSort,
	deleteSpecies,
	listArticles,
	createArticle,
	updateArticle,
	updateArticleStatus,
	deleteArticle
}
