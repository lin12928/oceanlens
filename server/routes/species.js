const db = require('../lib/db')
const kb = require('../lib/species-kb')
const articlesData = require('../lib/articles-data')
const { sendOk } = require('../lib/http')
const { CODES, HttpError } = require('../lib/errors')

function parseIdList(raw) {
	return String(raw || '')
		.split(',')
		.map((item) => item.trim())
		.filter(Boolean)
		.map(Number)
		.filter((id) => Number.isInteger(id) && id > 0)
}

function isTruthy(value) {
	return ['1', 'true', 'yes'].indexOf(String(value || '').toLowerCase()) >= 0
}

/** 科普文章 → 接口结构：列表不带 sections，详情带正文与朗读文本。 */
function resolveArticle(article, withSections) {
	const relatedSpecies = kb.getSummariesByIds(article.relatedIds || [])
	const base = {
		id: article.id,
		title: article.title,
		subtitle: article.subtitle,
		category: article.category,
		readMinutes: article.readMinutes,
		coverImage: article.coverImage,
		summary: article.summary
	}
	if (!withSections) return Object.assign(base, { relatedSpecies })

	const parts = [article.title, article.subtitle].concat(
		(article.sections || []).map((section) => section.heading + '。' + section.body)
	)
	return Object.assign(base, {
		sections: article.sections || [],
		ttsText: parts.filter(Boolean).join('\n'),
		relatedSpecies: relatedSpecies
	})
}

async function groups(req, res) {
	sendOk(res, kb.groupSummary())
}

async function home(req, res) {
	const data = kb.homeData()
	data.articles = articlesData.ARTICLES.slice(0, 4).map((article) => resolveArticle(article, false))
	sendOk(res, data)
}

async function articles(req, res) {
	sendOk(res, {
		list: articlesData.ARTICLES.map((article) => resolveArticle(article, false))
	})
}

async function articleDetail(req, res, ctx) {
	const raw = String(ctx.params.id || '')
	if (!/^\d+$/.test(raw)) {
		throw new HttpError(CODES.USER_NOT_FOUND, '未找到该文章', 404)
	}
	const article = articlesData.getArticleById(Number(raw))
	if (!article) {
		throw new HttpError(CODES.USER_NOT_FOUND, '未找到该文章', 404)
	}
	sendOk(res, resolveArticle(article, true))
}

async function list(req, res, ctx) {
	const params = ctx.url.searchParams
	const ids = parseIdList(params.get('ids'))

	// ids 用于收藏列表批量取卡片：按传入顺序返回，不分页
	if (ids.length) {
		const rows = kb.getSummariesByIds(Array.from(new Set(ids)))
		sendOk(res, {
			list: rows,
			total: rows.length,
			page: 1,
			pageSize: rows.length,
			hasMore: false
		})
		return
	}

	const page = Math.max(1, Number(params.get('page')) || 1)
	const pageSize = Math.min(50, Math.max(1, Number(params.get('pageSize')) || 10))
	const offset = (page - 1) * pageSize
	const keyword = params.get('keyword') || ''
	const group = params.get('group') || ''
	const local = isTruthy(params.get('local'))
	const iucn = params.get('iucn') || ''
	const zone = String(params.get('zone') || '').trim()

	if (zone) {
		if (!kb.ZONE_MAP[zone]) {
			throw new HttpError(CODES.PARAM, '未知的生境分区：' + zone, 400)
		}
		const result = kb.listByZone({
			zone: zone,
			keyword: keyword,
			group: group,
			local: local,
			iucn: iucn,
			limit: pageSize,
			offset: offset
		})
		sendOk(res, {
			list: result.list,
			total: result.total,
			page: page,
			pageSize: pageSize,
			hasMore: offset + result.list.length < result.total
		})
		return
	}

	const result = db.listSpeciesRows({
		keyword: keyword,
		group: group,
		local: local,
		iucn: iucn,
		limit: pageSize,
		offset: offset
	})

	sendOk(res, {
		list: kb.summarizeRows(result.rows),
		total: result.total,
		page: page,
		pageSize: pageSize,
		hasMore: offset + result.rows.length < result.total
	})
}

async function detail(req, res, ctx) {
	const raw = String(ctx.params.id || '')
	if (!/^\d+$/.test(raw)) {
		throw new HttpError(CODES.USER_NOT_FOUND, '未找到该物种', 404)
	}
	const species = kb.getSpeciesById(Number(raw))
	if (!species) {
		throw new HttpError(CODES.USER_NOT_FOUND, '未找到该物种', 404)
	}
	sendOk(res, kb.toDetail(species))
}

module.exports = { groups, home, articles, articleDetail, list, detail }
