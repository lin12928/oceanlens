/**
 * 海岸观察点讲解词仓储（spot_guides 表 CRUD）。
 */
const { createHttpError, getDb, mapGuideRow, isUniqueError } = require('./_shared')

function spotExists(database, spotId) {
	return Boolean(database.prepare('SELECT id FROM coastal_spots WHERE id = ?').get(Number(spotId)))
}

function listGuides({ spotId = null, keyword = '', page = 1, pageSize = 20, onlyOnlineSpot = false } = {}) {
	const database = getDb()
	const clauses = []
	const params = []

	if (spotId !== null && spotId !== undefined) {
		clauses.push('g.spot_id = ?')
		params.push(Number(spotId))
	}
	if (onlyOnlineSpot) {
		clauses.push('s.status = 1')
	}
	const kw = String(keyword || '').trim()
	if (kw) {
		const like = `%${kw}%`
		clauses.push('(g.title LIKE ? OR g.content LIKE ? OR g.source LIKE ?)')
		params.push(like, like, like)
	}

	const whereSql = clauses.length > 0 ? ' WHERE ' + clauses.join(' AND ') : ''
	const offset = (page - 1) * pageSize

	const totalRow = database
		.prepare(
			`SELECT COUNT(*) AS n
			FROM spot_guides g
			INNER JOIN coastal_spots s ON s.id = g.spot_id${whereSql}`
		)
		.get(...params)
	const total = totalRow ? Number(totalRow.n) || 0 : 0

	const rows = database
		.prepare(
			`SELECT g.*, s.name AS spot_name
			FROM spot_guides g
			INNER JOIN coastal_spots s ON s.id = g.spot_id${whereSql}
			ORDER BY g.sort_order ASC, g.id ASC
			LIMIT ? OFFSET ?`
		)
		.all(...params, pageSize, offset)

	const list = rows.map(mapGuideRow)
	return {
		list,
		page,
		pageSize,
		total,
		hasMore: offset + list.length < total
	}
}

function listAllGuidesBySpot(spotId) {
	const database = getDb()
	const rows = database
		.prepare(
			`SELECT g.*
			FROM spot_guides g
			WHERE g.spot_id = ?
			ORDER BY g.sort_order ASC, g.id ASC`
		)
		.all(Number(spotId))
	return rows.map(mapGuideRow)
}

function getGuideById(id) {
	const database = getDb()
	const row = database
		.prepare(
			`SELECT g.*, s.name AS spot_name
			FROM spot_guides g
			INNER JOIN coastal_spots s ON s.id = g.spot_id
			WHERE g.id = ?`
		)
		.get(Number(id))
	return mapGuideRow(row)
}

function createGuide(data) {
	const database = getDb()
	if (!spotExists(database, data.spotId)) {
		throw createHttpError(404, '所属观察点不存在', { code: 404 })
	}
	const now = Date.now()
	try {
		const info = database
			.prepare(
				`INSERT INTO spot_guides (spot_id, title, content, source, sort_order, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?)`
			)
			.run(
				Number(data.spotId),
				data.title,
				data.content,
				data.source || '',
				Number.isInteger(data.sortOrder) ? data.sortOrder : 0,
				now,
				now
			)
		return getGuideById(Number(info.lastInsertRowid))
	} catch (error) {
		if (isUniqueError(error)) {
			throw createHttpError(409, '同一观察点下讲解词标题已存在', { code: 409 })
		}
		throw error
	}
}

function updateGuide(id, patch) {
	const database = getDb()
	const existing = getGuideById(id)
	if (!existing) {
		throw createHttpError(404, '讲解词不存在', { code: 404 })
	}

	const nextSpotId = patch.spotId !== undefined ? Number(patch.spotId) : existing.spotId
	if (nextSpotId !== existing.spotId) {
		if (!spotExists(database, nextSpotId)) {
			throw createHttpError(404, '所属观察点不存在', { code: 404 })
		}
	}

	try {
		database
			.prepare(
				`UPDATE spot_guides SET
					spot_id = ?, title = ?, content = ?, source = ?, sort_order = ?, updated_at = ?
				WHERE id = ?`
			)
			.run(
				nextSpotId,
				patch.title !== undefined ? patch.title : existing.title,
				patch.content !== undefined ? patch.content : existing.content,
				patch.source !== undefined ? patch.source : existing.source,
				patch.sortOrder !== undefined ? patch.sortOrder : existing.sortOrder,
				Date.now(),
				Number(id)
			)
		return getGuideById(id)
	} catch (error) {
		if (isUniqueError(error)) {
			throw createHttpError(409, '同一观察点下讲解词标题已存在', { code: 409 })
		}
		throw error
	}
}

function deleteGuide(id) {
	const database = getDb()
	const existing = getGuideById(id)
	if (!existing) {
		throw createHttpError(404, '讲解词不存在', { code: 404 })
	}
	database.prepare('DELETE FROM spot_guides WHERE id = ?').run(Number(id))
	return { deleted: true, id: Number(id) }
}

module.exports = {
	listGuides,
	listAllGuidesBySpot,
	getGuideById,
	createGuide,
	updateGuide,
	deleteGuide
}
