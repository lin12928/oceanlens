const db = require('../lib/db')
const kb = require('../lib/species-kb')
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

async function groups(req, res) {
	sendOk(res, kb.groupSummary())
}

async function home(req, res) {
	sendOk(res, kb.homeData())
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
	const result = db.listSpeciesRows({
		keyword: params.get('keyword') || '',
		group: params.get('group') || '',
		local: isTruthy(params.get('local')),
		iucn: params.get('iucn') || '',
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

module.exports = { groups, home, list, detail }
