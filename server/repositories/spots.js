const { CODES, HttpError } = require('../lib/errors')
const legacyDb = require('../lib/db')
const articlesData = require('../lib/articles-data')
const speciesKb = require('../lib/species-kb')

const initializedDbs = new WeakSet()
let localTxDepth = 0

function createHttpError(status, message, { code, data = null, errors = null } = {}) {
	const err = new HttpError(code || status, message, status)
	err.data = data
	if (errors) err.errors = errors
	return err
}

function loadDbCore() {
	try {
		return require('../lib/db-core')
	} catch (error) {
		if (error && error.code === 'MODULE_NOT_FOUND') return null
		throw error
	}
}

function getTableColumns(database, tableName) {
	return database.prepare('SELECT name FROM pragma_table_info(?)').all(tableName).map((r) => r.name)
}

function tableExists(database, tableName) {
	const row = database
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
		.get(tableName)
	return Boolean(row)
}

/**
 * 幂等确保 v3.0 扩展表与列存在：
 * - 在未合流 WP18a 的 master 上可独立运行；
 * - 合流 WP18a 后自动复用 db-core.js 与已迁移表结构，绝不干扰 schema_migrations。
 */
function ensureV3Tables(database) {
	database.exec('PRAGMA foreign_keys = ON')

	const articlesExisted = tableExists(database, 'articles')

	database.exec(`
		CREATE TABLE IF NOT EXISTS admins (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			username TEXT NOT NULL COLLATE NOCASE UNIQUE,
			name TEXT NOT NULL DEFAULT '系统管理员',
			password_hash TEXT NOT NULL,
			password_salt TEXT NOT NULL,
			status INTEGER NOT NULL DEFAULT 1,
			token_version INTEGER NOT NULL DEFAULT 1,
			last_login_at INTEGER,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		);

		CREATE TABLE IF NOT EXISTS coastal_spots (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL UNIQUE,
			category TEXT NOT NULL,
			district TEXT NOT NULL,
			lng REAL NOT NULL,
			lat REAL NOT NULL,
			address TEXT NOT NULL DEFAULT '',
			open_time TEXT NOT NULL DEFAULT '',
			tide_tip TEXT NOT NULL DEFAULT '',
			image TEXT NOT NULL DEFAULT '',
			summary TEXT NOT NULL DEFAULT '',
			description TEXT NOT NULL DEFAULT '',
			biome_key TEXT NOT NULL DEFAULT 'intertidal',
			related_species_json TEXT NOT NULL DEFAULT '[]',
			status INTEGER NOT NULL DEFAULT 1,
			is_recommend INTEGER NOT NULL DEFAULT 0,
			sort_order INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		);

		CREATE INDEX IF NOT EXISTS idx_coastal_spots_status_sort
			ON coastal_spots(status, sort_order, id);
		CREATE INDEX IF NOT EXISTS idx_coastal_spots_district
			ON coastal_spots(district);

		CREATE TABLE IF NOT EXISTS spot_guides (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			spot_id INTEGER NOT NULL REFERENCES coastal_spots(id) ON DELETE RESTRICT ON UPDATE CASCADE,
			title TEXT NOT NULL,
			content TEXT NOT NULL,
			source TEXT NOT NULL DEFAULT '',
			sort_order INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		);

		CREATE UNIQUE INDEX IF NOT EXISTS idx_spot_guides_spot_title
			ON spot_guides(spot_id, title);

		CREATE TABLE IF NOT EXISTS spot_favorites (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			actor_key TEXT NOT NULL,
			user_id TEXT NOT NULL DEFAULT '',
			device_id TEXT NOT NULL DEFAULT '',
			spot_id INTEGER NOT NULL REFERENCES coastal_spots(id) ON DELETE RESTRICT ON UPDATE CASCADE,
			created_at INTEGER NOT NULL,
			UNIQUE(actor_key, spot_id)
		);

		CREATE INDEX IF NOT EXISTS idx_spot_favorites_spot
			ON spot_favorites(spot_id);

		CREATE TABLE IF NOT EXISTS checkins (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			actor_key TEXT NOT NULL,
			user_id TEXT NOT NULL DEFAULT '',
			device_id TEXT NOT NULL DEFAULT '',
			nickname TEXT NOT NULL DEFAULT '观海游客',
			spot_id INTEGER NOT NULL REFERENCES coastal_spots(id) ON DELETE RESTRICT ON UPDATE CASCADE,
			lat REAL NOT NULL,
			lng REAL NOT NULL,
			distance_m INTEGER NOT NULL,
			radius_m INTEGER NOT NULL,
			note TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		);

		CREATE INDEX IF NOT EXISTS idx_checkins_actor_created
			ON checkins(actor_key, created_at DESC);
		CREATE INDEX IF NOT EXISTS idx_checkins_spot_created
			ON checkins(spot_id, created_at DESC);

		CREATE TABLE IF NOT EXISTS articles (
			id INTEGER PRIMARY KEY,
			slug TEXT NOT NULL UNIQUE,
			title TEXT NOT NULL,
			subtitle TEXT NOT NULL DEFAULT '',
			category TEXT NOT NULL DEFAULT '海洋科普',
			read_minutes INTEGER NOT NULL DEFAULT 5,
			cover_image TEXT NOT NULL DEFAULT '',
			summary TEXT NOT NULL DEFAULT '',
			sections_json TEXT NOT NULL DEFAULT '[]',
			related_ids_json TEXT NOT NULL DEFAULT '[]',
			status INTEGER NOT NULL DEFAULT 1,
			sort_order INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		);

		CREATE TABLE IF NOT EXISTS ai_chat_logs (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			conversation_id TEXT NOT NULL DEFAULT '',
			user_id TEXT NOT NULL DEFAULT '',
			device_id TEXT NOT NULL DEFAULT '',
			spot_id INTEGER,
			species_id INTEGER,
			question TEXT NOT NULL,
			answer TEXT NOT NULL DEFAULT '',
			provider TEXT NOT NULL DEFAULT '',
			model TEXT NOT NULL DEFAULT '',
			is_bad INTEGER NOT NULL DEFAULT 0,
			bad_reason TEXT NOT NULL DEFAULT '',
			error_msg TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		);

		CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_created
			ON ai_chat_logs(created_at DESC);
		CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_bad
			ON ai_chat_logs(is_bad, created_at DESC);
	`)

	const userCols = getTableColumns(database, 'users')
	if (userCols.length > 0) {
		if (!userCols.includes('status')) {
			database.exec('ALTER TABLE users ADD COLUMN status INTEGER NOT NULL DEFAULT 1')
		}
		if (!userCols.includes('device_id')) {
			database.exec("ALTER TABLE users ADD COLUMN device_id TEXT NOT NULL DEFAULT ''")
		}
	}

	const speciesCols = getTableColumns(database, 'species')
	if (speciesCols.length > 0) {
		if (!speciesCols.includes('status')) {
			database.exec('ALTER TABLE species ADD COLUMN status INTEGER NOT NULL DEFAULT 1')
		}
		if (!speciesCols.includes('sort_order')) {
			database.exec('ALTER TABLE species ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0')
		}
		if (!speciesCols.includes('is_recommend')) {
			database.exec('ALTER TABLE species ADD COLUMN is_recommend INTEGER NOT NULL DEFAULT 0')
		}
	}

	// 仅在独立运行尚未创建 articles 表时初始化种子数据，避免覆盖已存在的运维状态
	if (!articlesExisted && Array.isArray(articlesData.ARTICLES) && articlesData.ARTICLES.length > 0) {
		const countRow = database.prepare('SELECT COUNT(*) AS n FROM articles').get()
		if (!countRow || Number(countRow.n) === 0) {
			const now = Date.now()
			const insertArticle = database.prepare(`
				INSERT OR IGNORE INTO articles (
					id, slug, title, subtitle, category, read_minutes, cover_image,
					summary, sections_json, related_ids_json, status, sort_order, created_at, updated_at
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
			`)
			database.exec('BEGIN')
			try {
				articlesData.ARTICLES.forEach((art, idx) => {
					insertArticle.run(
						Number(art.id),
						String(art.slug || `article-${art.id}`),
						String(art.title || ''),
						String(art.subtitle || ''),
						String(art.category || '海洋科普'),
						Number(art.readMinutes) || 5,
						String(art.coverImage || ''),
						String(art.summary || ''),
						JSON.stringify(Array.isArray(art.sections) ? art.sections : []),
						JSON.stringify(Array.isArray(art.relatedIds) ? art.relatedIds : []),
						idx + 1,
						now,
						now
					)
				})
				database.exec('COMMIT')
			} catch (err) {
				try {
					database.exec('ROLLBACK')
				} catch (rollbackErr) {}
				throw err
			}
		}
	}
}

function getDb() {
	const dbCore = loadDbCore()
	let database = null
	if (dbCore) {
		if (typeof dbCore.getDb === 'function') {
			try {
				database = dbCore.getDb()
			} catch (e) {
				database = null
			}
		}
		if (!database && typeof dbCore.init === 'function') {
			database = dbCore.init()
		}
	}
	if (!database) {
		database = legacyDb.init()
	}
	if (!initializedDbs.has(database)) {
		ensureV3Tables(database)
		initializedDbs.add(database)
	}
	return database
}

function runInTransaction(fn) {
	const dbCore = loadDbCore()
	const database = getDb()
	if (dbCore && typeof dbCore.transaction === 'function') {
		return dbCore.transaction(() => fn(database))
	}
	if (localTxDepth > 0) {
		throw new Error('不允许嵌套数据库事务')
	}
	localTxDepth += 1
	database.exec('BEGIN')
	try {
		const result = fn(database)
		database.exec('COMMIT')
		return result
	} catch (error) {
		try {
			database.exec('ROLLBACK')
		} catch (rollbackErr) {}
		throw error
	} finally {
		localTxDepth -= 1
	}
}

function maskDeviceId(deviceId) {
	const raw = String(deviceId || '').trim()
	if (!raw) return ''
	if (raw.length <= 10) return raw.slice(0, 2) + '***' + raw.slice(-2)
	return raw.slice(0, 8) + '****' + raw.slice(-4)
}

function safeJsonParse(raw, fallback) {
	try {
		const parsed = JSON.parse(raw)
		return parsed === undefined || parsed === null ? fallback : parsed
	} catch (e) {
		return fallback
	}
}

function parseIntArrayJson(raw) {
	const arr = safeJsonParse(raw, [])
	if (!Array.isArray(arr)) return []
	return Array.from(
		new Set(
			arr
				.map((item) => Number(item))
				.filter((n) => Number.isInteger(n) && n > 0)
		)
	)
}

function mapSpotRow(row) {
	if (!row) return null
	const relatedSpeciesIds = parseIntArrayJson(row.related_species_json)
	return {
		id: Number(row.id),
		name: String(row.name || ''),
		category: String(row.category || ''),
		district: String(row.district || ''),
		lng: Number(row.lng),
		lat: Number(row.lat),
		address: String(row.address || ''),
		openTime: String(row.open_time || ''),
		tideTip: String(row.tide_tip || ''),
		image: String(row.image || ''),
		summary: String(row.summary || ''),
		description: String(row.description || ''),
		biomeKey: String(row.biome_key || 'intertidal'),
		relatedSpeciesIds,
		status: Number(row.status),
		isRecommend: Number(row.is_recommend) === 1,
		sortOrder: Number(row.sort_order) || 0,
		guideCount: row.guide_count !== undefined ? Number(row.guide_count) || 0 : undefined,
		checkinCount: row.checkin_count !== undefined ? Number(row.checkin_count) || 0 : undefined,
		createdAt: Number(row.created_at) || 0,
		updatedAt: Number(row.updated_at) || 0
	}
}

function mapGuideRow(row) {
	if (!row) return null
	return {
		id: Number(row.id),
		spotId: Number(row.spot_id),
		spotName: row.spot_name !== undefined ? String(row.spot_name || '') : undefined,
		title: String(row.title || ''),
		content: String(row.content || ''),
		source: String(row.source || ''),
		sortOrder: Number(row.sort_order) || 0,
		createdAt: Number(row.created_at) || 0,
		updatedAt: Number(row.updated_at) || 0
	}
}

function isUniqueError(error) {
	return /UNIQUE constraint failed/i.test(String(error && error.message))
}

function isForeignKeyError(error) {
	return /FOREIGN KEY constraint failed/i.test(String(error && error.message))
}

/* ==================== 海岸观察点（coastal_spots） ==================== */

function listSpots({
	keyword = '',
	district = '',
	category = '',
	recommend = null,
	status = null,
	onlyOnline = false,
	page = 1,
	pageSize = 10
} = {}) {
	const database = getDb()
	const clauses = []
	const params = []

	if (onlyOnline) {
		clauses.push('s.status = 1')
	} else if (status === 0 || status === 1) {
		clauses.push('s.status = ?')
		params.push(status)
	}

	const kw = String(keyword || '').trim()
	if (kw) {
		const like = `%${kw}%`
		clauses.push('(s.name LIKE ? OR s.district LIKE ? OR s.category LIKE ? OR s.address LIKE ? OR s.summary LIKE ?)')
		params.push(like, like, like, like, like)
	}

	const dist = String(district || '').trim()
	if (dist) {
		clauses.push('s.district = ?')
		params.push(dist)
	}

	const cat = String(category || '').trim()
	if (cat) {
		clauses.push('s.category = ?')
		params.push(cat)
	}

	if (recommend === 0 || recommend === 1) {
		clauses.push('s.is_recommend = ?')
		params.push(recommend)
	}

	const whereSql = clauses.length > 0 ? ' WHERE ' + clauses.join(' AND ') : ''
	const offset = (page - 1) * pageSize

	const totalRow = database
		.prepare('SELECT COUNT(*) AS n FROM coastal_spots s' + whereSql)
		.get(...params)
	const total = totalRow ? Number(totalRow.n) || 0 : 0

	const rows = database
		.prepare(
			`SELECT s.*,
				(SELECT COUNT(*) FROM spot_guides g WHERE g.spot_id = s.id) AS guide_count,
				(SELECT COUNT(*) FROM checkins c WHERE c.spot_id = s.id) AS checkin_count
			FROM coastal_spots s${whereSql}
			ORDER BY s.sort_order ASC, s.id ASC
			LIMIT ? OFFSET ?`
		)
		.all(...params, pageSize, offset)

	const list = rows.map(mapSpotRow)
	return {
		list,
		page,
		pageSize,
		total,
		hasMore: offset + list.length < total
	}
}

function getSpotById(id, { onlyOnline = false } = {}) {
	const database = getDb()
	const sql = onlyOnline
		? `SELECT s.*,
				(SELECT COUNT(*) FROM spot_guides g WHERE g.spot_id = s.id) AS guide_count,
				(SELECT COUNT(*) FROM checkins c WHERE c.spot_id = s.id) AS checkin_count
			FROM coastal_spots s WHERE s.id = ? AND s.status = 1`
		: `SELECT s.*,
				(SELECT COUNT(*) FROM spot_guides g WHERE g.spot_id = s.id) AS guide_count,
				(SELECT COUNT(*) FROM checkins c WHERE c.spot_id = s.id) AS checkin_count
			FROM coastal_spots s WHERE s.id = ?`
	const row = database.prepare(sql).get(Number(id))
	return mapSpotRow(row)
}

function createSpot(data) {
	const database = getDb()
	const now = Date.now()
	try {
		const info = database
			.prepare(
				`INSERT INTO coastal_spots (
					name, category, district, lng, lat, address, open_time, tide_tip,
					image, summary, description, biome_key, related_species_json,
					status, is_recommend, sort_order, created_at, updated_at
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.run(
				data.name,
				data.category,
				data.district,
				data.lng,
				data.lat,
				data.address || '',
				data.openTime || '',
				data.tideTip || '',
				data.image || '',
				data.summary || '',
				data.description || '',
				data.biomeKey || 'intertidal',
				JSON.stringify(data.relatedSpeciesIds || []),
				data.status === 0 ? 0 : 1,
				data.isRecommend ? 1 : 0,
				Number.isInteger(data.sortOrder) ? data.sortOrder : 0,
				now,
				now
			)
		return getSpotById(Number(info.lastInsertRowid))
	} catch (error) {
		if (isUniqueError(error)) {
			throw createHttpError(409, '观察点名称已存在', { code: 409 })
		}
		throw error
	}
}

function updateSpot(id, patch) {
	const database = getDb()
	const existing = getSpotById(id)
	if (!existing) {
		throw createHttpError(404, '观察点不存在', { code: 404 })
	}

	const next = {
		name: patch.name !== undefined ? patch.name : existing.name,
		category: patch.category !== undefined ? patch.category : existing.category,
		district: patch.district !== undefined ? patch.district : existing.district,
		lng: patch.lng !== undefined ? patch.lng : existing.lng,
		lat: patch.lat !== undefined ? patch.lat : existing.lat,
		address: patch.address !== undefined ? patch.address : existing.address,
		openTime: patch.openTime !== undefined ? patch.openTime : existing.openTime,
		tideTip: patch.tideTip !== undefined ? patch.tideTip : existing.tideTip,
		image: patch.image !== undefined ? patch.image : existing.image,
		summary: patch.summary !== undefined ? patch.summary : existing.summary,
		description: patch.description !== undefined ? patch.description : existing.description,
		biomeKey: patch.biomeKey !== undefined ? patch.biomeKey : existing.biomeKey,
		relatedSpeciesIds:
			patch.relatedSpeciesIds !== undefined ? patch.relatedSpeciesIds : existing.relatedSpeciesIds,
		status: patch.status !== undefined ? (patch.status === 0 ? 0 : 1) : existing.status,
		isRecommend: patch.isRecommend !== undefined ? (patch.isRecommend ? 1 : 0) : existing.isRecommend ? 1 : 0,
		sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : existing.sortOrder
	}

	try {
		database
			.prepare(
				`UPDATE coastal_spots SET
					name = ?, category = ?, district = ?, lng = ?, lat = ?,
					address = ?, open_time = ?, tide_tip = ?, image = ?,
					summary = ?, description = ?, biome_key = ?, related_species_json = ?,
					status = ?, is_recommend = ?, sort_order = ?, updated_at = ?
				WHERE id = ?`
			)
			.run(
				next.name,
				next.category,
				next.district,
				next.lng,
				next.lat,
				next.address,
				next.openTime,
				next.tideTip,
				next.image,
				next.summary,
				next.description,
				next.biomeKey,
				JSON.stringify(next.relatedSpeciesIds),
				next.status,
				next.isRecommend,
				next.sortOrder,
				Date.now(),
				Number(id)
			)
		return getSpotById(id)
	} catch (error) {
		if (isUniqueError(error)) {
			throw createHttpError(409, '观察点名称已存在', { code: 409 })
		}
		throw error
	}
}

function updateSpotStatus(id, status) {
	const database = getDb()
	const existing = getSpotById(id)
	if (!existing) {
		throw createHttpError(404, '观察点不存在', { code: 404 })
	}
	const val = Number(status) === 1 ? 1 : 0
	database
		.prepare('UPDATE coastal_spots SET status = ?, updated_at = ? WHERE id = ?')
		.run(val, Date.now(), Number(id))
	return getSpotById(id)
}

function updateSpotSort(id, sortOrder) {
	const database = getDb()
	const existing = getSpotById(id)
	if (!existing) {
		throw createHttpError(404, '观察点不存在', { code: 404 })
	}
	database
		.prepare('UPDATE coastal_spots SET sort_order = ?, updated_at = ? WHERE id = ?')
		.run(Number(sortOrder), Date.now(), Number(id))
	return getSpotById(id)
}

function getSpotRelations(database, spotId) {
	const sid = Number(spotId)
	const guidesRow = database.prepare('SELECT COUNT(*) AS n FROM spot_guides WHERE spot_id = ?').get(sid)
	const favoritesRow = database.prepare('SELECT COUNT(*) AS n FROM spot_favorites WHERE spot_id = ?').get(sid)
	const checkinsRow = database.prepare('SELECT COUNT(*) AS n FROM checkins WHERE spot_id = ?').get(sid)
	const chatsRow = database.prepare('SELECT COUNT(*) AS n FROM ai_chat_logs WHERE spot_id = ?').get(sid)

	return {
		guides: Number(guidesRow && guidesRow.n) || 0,
		favorites: Number(favoritesRow && favoritesRow.n) || 0,
		checkins: Number(checkinsRow && checkinsRow.n) || 0,
		chats: Number(chatsRow && chatsRow.n) || 0
	}
}

function buildRelationConflictMessage(entityLabel, parts) {
	const items = parts.filter((item) => item.count > 0).map((item) => `${item.label} ${item.count} 条`)
	return `该${entityLabel}尚有关联数据（${items.join('、')}），请先下架或清理关联记录后再删除`
}

function deleteSpotProtected(id) {
	return runInTransaction((database) => {
		const spotId = Number(id)
		const existing = database.prepare('SELECT id, name FROM coastal_spots WHERE id = ?').get(spotId)
		if (!existing) {
			throw createHttpError(404, '观察点不存在', { code: 404 })
		}

		const counts = getSpotRelations(database, spotId)
		const totalRefs = counts.guides + counts.favorites + counts.checkins + counts.chats
		if (totalRefs > 0) {
			throw createHttpError(
				409,
				buildRelationConflictMessage('观察点', [
					{ label: '讲解词', count: counts.guides },
					{ label: '收藏', count: counts.favorites },
					{ label: '打卡记录', count: counts.checkins },
					{ label: 'AI 问答记录', count: counts.chats }
				]),
				{ code: 409, data: counts }
			)
		}

		try {
			database.prepare('DELETE FROM coastal_spots WHERE id = ?').run(spotId)
		} catch (error) {
			if (isForeignKeyError(error)) {
				const latestCounts = getSpotRelations(database, spotId)
				throw createHttpError(409, '该观察点仍存在外键关联数据，禁止删除', {
					code: 409,
					data: latestCounts
				})
			}
			throw error
		}

		return { deleted: true, id: spotId }
	})
}

/* ==================== 观察点讲解词（spot_guides） ==================== */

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
	const spot = getSpotById(data.spotId)
	if (!spot) {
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
		const spot = getSpotById(nextSpotId)
		if (!spot) {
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

/* ==================== 观察点收藏与统计（spot_favorites） ==================== */

function isSpotFavorited(actorKey, spotId) {
	if (!actorKey) return false
	const database = getDb()
	const row = database
		.prepare('SELECT id FROM spot_favorites WHERE actor_key = ? AND spot_id = ?')
		.get(String(actorKey), Number(spotId))
	return Boolean(row)
}

function addSpotFavorite({ actorKey, userId = '', deviceId = '', spotId }) {
	const database = getDb()
	const spot = getSpotById(spotId, { onlyOnline: true })
	if (!spot) {
		throw createHttpError(404, '观察点不存在或已下架', { code: 404 })
	}
	database
		.prepare(
			`INSERT OR IGNORE INTO spot_favorites (actor_key, user_id, device_id, spot_id, created_at)
			VALUES (?, ?, ?, ?, ?)`
		)
		.run(String(actorKey), String(userId || ''), String(deviceId || ''), Number(spotId), Date.now())
	return { favorited: true, spotId: Number(spotId) }
}

function removeSpotFavorite(actorKey, spotId) {
	const database = getDb()
	const spot = getSpotById(spotId)
	if (!spot) {
		throw createHttpError(404, '观察点不存在', { code: 404 })
	}
	database
		.prepare('DELETE FROM spot_favorites WHERE actor_key = ? AND spot_id = ?')
		.run(String(actorKey), Number(spotId))
	return { favorited: false, spotId: Number(spotId) }
}

function countSpotCheckins(spotId) {
	const database = getDb()
	const row = database.prepare('SELECT COUNT(*) AS n FROM checkins WHERE spot_id = ?').get(Number(spotId))
	return row ? Number(row.n) || 0 : 0
}

/* ==================== 物种管理（CMS CRUD + 409 保护） ==================== */

function refreshSpeciesCache() {
	try {
		if (typeof speciesKb.refreshIndex === 'function') {
			speciesKb.refreshIndex()
		}
	} catch (e) {}
}

function mapSpeciesAdminRow(row) {
	if (!row) return null
	const aliases = safeJsonParse(row.aliases_json, [])
	const detail = safeJsonParse(row.detail_json, {})
	let image = String((detail && (detail.coverImage || detail.image)) || '')
	if (!image && detail && Array.isArray(detail.images) && detail.images[0]) {
		const first = detail.images[0]
		const candidate = first.large || first.thumb || ''
		if (candidate) {
			image = /^(?:https?:)?\/\/|^\//.test(candidate) ? candidate : `/media/${candidate}`
		}
	}
	return {
		id: Number(row.id),
		name: String(row.name || ''),
		aliases: Array.isArray(aliases) ? aliases.map(String) : [],
		latinName: String(row.latin_name || ''),
		enName: String(row.en_name || ''),
		group: String(row.group_key || ''),
		groupKey: String(row.group_key || ''),
		groupName: String(row.group_name || ''),
		local: Number(row.is_local) === 1,
		isLocal: Number(row.is_local) === 1,
		iucnCode: String(row.iucn_code || 'NE'),
		iucnLabel: String(row.iucn_label || '未评估'),
		summary: String(row.summary || ''),
		image,
		status: row.status !== undefined ? Number(row.status) : 1,
		sortOrder: row.sort_order !== undefined ? Number(row.sort_order) || 0 : 0,
		isRecommend: row.is_recommend !== undefined ? Number(row.is_recommend) === 1 : false,
		updatedAt: String(row.updated_at || '')
	}
}

function getOnlineSpeciesSummariesByIds(ids) {
	const cleanIds = Array.from(
		new Set((ids || []).map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))
	)
	if (cleanIds.length === 0) return []
	const database = getDb()
	const placeholders = cleanIds.map(() => '?').join(',')
	const rows = database
		.prepare(`SELECT * FROM species WHERE id IN (${placeholders}) AND status = 1`)
		.all(...cleanIds)
	const byId = new Map()
	for (const row of rows) {
		const mapped = mapSpeciesAdminRow(row)
		let summaryObj = null
		if (typeof speciesKb.getSpeciesById === 'function' && typeof speciesKb.toSummary === 'function') {
			const kbItem = speciesKb.getSpeciesById(mapped.id)
			if (kbItem) {
				summaryObj = speciesKb.toSummary(kbItem)
			}
		}
		if (!summaryObj) {
			summaryObj = {
				id: mapped.id,
				name: mapped.name,
				latinName: mapped.latinName,
				enName: mapped.enName,
				group: mapped.groupKey,
				groupName: mapped.groupName,
				local: mapped.isLocal,
				iucn: { code: mapped.iucnCode, label: mapped.iucnLabel },
				summary: mapped.summary,
				thumb: mapped.image || '/static/species/placeholder-1.png',
				heroImage: mapped.image || '/static/species/placeholder-1.png'
			}
		}
		byId.set(mapped.id, summaryObj)
	}
	return cleanIds.map((id) => byId.get(id)).filter(Boolean)
}

function listSpeciesAdmin({ keyword = '', group = '', status = null, local = null, page = 1, pageSize = 20 } = {}) {
	const database = getDb()
	const clauses = []
	const params = []

	const kw = String(keyword || '').trim()
	if (kw) {
		const like = `%${kw}%`
		clauses.push('(name LIKE ? OR latin_name LIKE ? OR en_name LIKE ? OR aliases_json LIKE ? OR summary LIKE ?)')
		params.push(like, like, like, like, like)
	}
	const grp = String(group || '').trim()
	if (grp) {
		clauses.push('group_key = ?')
		params.push(grp)
	}
	if (status === 0 || status === 1) {
		clauses.push('status = ?')
		params.push(status)
	}
	if (local === 0 || local === 1) {
		clauses.push('is_local = ?')
		params.push(local)
	}

	const whereSql = clauses.length > 0 ? ' WHERE ' + clauses.join(' AND ') : ''
	const offset = (page - 1) * pageSize
	const totalRow = database.prepare('SELECT COUNT(*) AS n FROM species' + whereSql).get(...params)
	const total = totalRow ? Number(totalRow.n) || 0 : 0

	const rows = database
		.prepare(
			`SELECT * FROM species${whereSql}
			ORDER BY sort_order ASC, id ASC
			LIMIT ? OFFSET ?`
		)
		.all(...params, pageSize, offset)

	const list = rows.map(mapSpeciesAdminRow)
	return {
		list,
		page,
		pageSize,
		total,
		hasMore: offset + list.length < total
	}
}

function getSpeciesAdminById(id) {
	const database = getDb()
	const row = database.prepare('SELECT * FROM species WHERE id = ?').get(Number(id))
	return mapSpeciesAdminRow(row)
}

function resolveGroupName(database, groupKey, fallbackName) {
	if (fallbackName) return fallbackName
	const row = database.prepare('SELECT name FROM species_groups WHERE key = ?').get(groupKey)
	return row ? String(row.name || groupKey) : groupKey
}

function createSpeciesAdmin(data) {
	const database = getDb()
	const nowIso = new Date().toISOString().slice(0, 10)
	const maxRow = database.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM species').get()
	const nextId = data.id ? Number(data.id) : Number(maxRow && maxRow.m ? maxRow.m : 0) + 1
	const groupKey = String(data.groupKey || 'other')
	const groupName = resolveGroupName(database, groupKey, data.groupName)
	const aliases = Array.isArray(data.aliases) ? data.aliases : []
	const detail = Object.assign({}, data.detail && typeof data.detail === 'object' ? data.detail : {}, {
		id: nextId,
		name: data.name,
		aliases,
		latinName: data.latinName || '',
		enName: data.enName || '',
		group: groupKey,
		groupName,
		local: Boolean(data.isLocal),
		iucn: { code: data.iucnCode || 'NE', label: data.iucnLabel || '未评估' },
		summary: data.summary || '',
		coverImage: data.image || ''
	})

	try {
		database
			.prepare(
				`INSERT INTO species (
					id, name, aliases_json, latin_name, en_name, group_key, group_name,
					is_local, iucn_code, iucn_label, summary, detail_json, updated_at,
					status, sort_order, is_recommend
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.run(
				nextId,
				data.name,
				JSON.stringify(aliases),
				data.latinName || '',
				data.enName || '',
				groupKey,
				groupName,
				data.isLocal ? 1 : 0,
				data.iucnCode || 'NE',
				data.iucnLabel || '未评估',
				data.summary || '',
				JSON.stringify(detail),
				nowIso,
				data.status === 0 ? 0 : 1,
				Number.isInteger(data.sortOrder) ? data.sortOrder : 0,
				data.isRecommend ? 1 : 0
			)
	} catch (error) {
		if (isUniqueError(error)) {
			throw createHttpError(409, '物种 ID 已存在', { code: 409 })
		}
		throw error
	}

	refreshSpeciesCache()
	return getSpeciesAdminById(nextId)
}

function updateSpeciesAdmin(id, patch) {
	const database = getDb()
	const rawRow = database.prepare('SELECT * FROM species WHERE id = ?').get(Number(id))
	if (!rawRow) {
		throw createHttpError(404, '物种不存在', { code: 404 })
	}
	const existing = mapSpeciesAdminRow(rawRow)
	const oldDetail = safeJsonParse(rawRow.detail_json, {})

	const groupKey = patch.groupKey !== undefined ? patch.groupKey : existing.groupKey
	const groupName =
		patch.groupName !== undefined
			? patch.groupName
			: patch.groupKey !== undefined
				? resolveGroupName(database, groupKey, '')
				: existing.groupName

	const next = {
		name: patch.name !== undefined ? patch.name : existing.name,
		aliases: patch.aliases !== undefined ? patch.aliases : existing.aliases,
		latinName: patch.latinName !== undefined ? patch.latinName : existing.latinName,
		enName: patch.enName !== undefined ? patch.enName : existing.enName,
		groupKey,
		groupName,
		isLocal: patch.isLocal !== undefined ? Boolean(patch.isLocal) : existing.isLocal,
		iucnCode: patch.iucnCode !== undefined ? patch.iucnCode : existing.iucnCode,
		iucnLabel: patch.iucnLabel !== undefined ? patch.iucnLabel : existing.iucnLabel,
		summary: patch.summary !== undefined ? patch.summary : existing.summary,
		image: patch.image !== undefined ? patch.image : existing.image,
		status: patch.status !== undefined ? (patch.status === 0 ? 0 : 1) : existing.status,
		sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : existing.sortOrder,
		isRecommend: patch.isRecommend !== undefined ? (patch.isRecommend ? 1 : 0) : existing.isRecommend ? 1 : 0
	}

	const nextDetail = Object.assign({}, oldDetail, {
		id: Number(id),
		name: next.name,
		aliases: next.aliases,
		latinName: next.latinName,
		enName: next.enName,
		group: next.groupKey,
		groupName: next.groupName,
		local: next.isLocal,
		iucn: { code: next.iucnCode, label: next.iucnLabel },
		summary: next.summary
	})
	if (patch.image !== undefined) {
		nextDetail.coverImage = patch.image
	}

	database
		.prepare(
			`UPDATE species SET
				name = ?, aliases_json = ?, latin_name = ?, en_name = ?,
				group_key = ?, group_name = ?, is_local = ?,
				iucn_code = ?, iucn_label = ?, summary = ?, detail_json = ?,
				updated_at = ?, status = ?, sort_order = ?, is_recommend = ?
			WHERE id = ?`
		)
		.run(
			next.name,
			JSON.stringify(next.aliases),
			next.latinName,
			next.enName,
			next.groupKey,
			next.groupName,
			next.isLocal ? 1 : 0,
			next.iucnCode,
			next.iucnLabel,
			next.summary,
			JSON.stringify(nextDetail),
			new Date().toISOString().slice(0, 10),
			next.status,
			next.sortOrder,
			next.isRecommend,
			Number(id)
		)

	refreshSpeciesCache()
	return getSpeciesAdminById(id)
}

function updateSpeciesStatus(id, status) {
	const database = getDb()
	const existing = getSpeciesAdminById(id)
	if (!existing) {
		throw createHttpError(404, '物种不存在', { code: 404 })
	}
	const val = Number(status) === 1 ? 1 : 0
	database
		.prepare('UPDATE species SET status = ?, updated_at = ? WHERE id = ?')
		.run(val, new Date().toISOString().slice(0, 10), Number(id))
	refreshSpeciesCache()
	return getSpeciesAdminById(id)
}

function updateSpeciesSort(id, sortOrder) {
	const database = getDb()
	const existing = getSpeciesAdminById(id)
	if (!existing) {
		throw createHttpError(404, '物种不存在', { code: 404 })
	}
	database
		.prepare('UPDATE species SET sort_order = ?, updated_at = ? WHERE id = ?')
		.run(Number(sortOrder), new Date().toISOString().slice(0, 10), Number(id))
	refreshSpeciesCache()
	return getSpeciesAdminById(id)
}

function getSpeciesRelations(database, speciesId) {
	const sidNum = Number(speciesId)
	const sidText = String(sidNum)
	const favRow = database.prepare('SELECT COUNT(*) AS n FROM favorites WHERE species_id = ?').get(sidText)
	const recRow = database.prepare('SELECT COUNT(*) AS n FROM recognitions WHERE species_id = ?').get(sidText)
	const chatRow = database.prepare('SELECT COUNT(*) AS n FROM ai_chat_logs WHERE species_id = ?').get(sidNum)
	return {
		favorites: Number(favRow && favRow.n) || 0,
		recognitions: Number(recRow && recRow.n) || 0,
		chats: Number(chatRow && chatRow.n) || 0
	}
}

function deleteSpeciesProtected(id) {
	const res = runInTransaction((database) => {
		const sid = Number(id)
		const existing = database.prepare('SELECT id, name FROM species WHERE id = ?').get(sid)
		if (!existing) {
			throw createHttpError(404, '物种不存在', { code: 404 })
		}

		const counts = getSpeciesRelations(database, sid)
		if (counts.favorites + counts.recognitions + counts.chats > 0) {
			throw createHttpError(
				409,
				buildRelationConflictMessage('物种', [
					{ label: '用户收藏', count: counts.favorites },
					{ label: '识别记录', count: counts.recognitions },
					{ label: 'AI 问答记录', count: counts.chats }
				]),
				{ code: 409, data: counts }
			)
		}

		database.prepare('DELETE FROM species WHERE id = ?').run(sid)
		return { deleted: true, id: sid }
	})
	refreshSpeciesCache()
	return res
}

/* ==================== 科普专栏管理（articles） ==================== */

function mapArticleRow(row) {
	if (!row) return null
	const sections = safeJsonParse(row.sections_json, [])
	const relatedIds = parseIntArrayJson(row.related_ids_json)
	return {
		id: Number(row.id),
		slug: String(row.slug || ''),
		title: String(row.title || ''),
		subtitle: String(row.subtitle || ''),
		category: String(row.category || '海洋科普'),
		readMinutes: Number(row.read_minutes) || 5,
		coverImage: String(row.cover_image || ''),
		summary: String(row.summary || ''),
		sections: Array.isArray(sections) ? sections : [],
		relatedIds,
		status: Number(row.status),
		sortOrder: Number(row.sort_order) || 0,
		createdAt: Number(row.created_at) || 0,
		updatedAt: Number(row.updated_at) || 0
	}
}

function listArticlesAdmin({ keyword = '', category = '', status = null, page = 1, pageSize = 20 } = {}) {
	const database = getDb()
	const clauses = []
	const params = []

	const kw = String(keyword || '').trim()
	if (kw) {
		const like = `%${kw}%`
		clauses.push('(title LIKE ? OR subtitle LIKE ? OR summary LIKE ? OR slug LIKE ?)')
		params.push(like, like, like, like)
	}
	const cat = String(category || '').trim()
	if (cat) {
		clauses.push('category = ?')
		params.push(cat)
	}
	if (status === 0 || status === 1) {
		clauses.push('status = ?')
		params.push(status)
	}

	const whereSql = clauses.length > 0 ? ' WHERE ' + clauses.join(' AND ') : ''
	const offset = (page - 1) * pageSize
	const totalRow = database.prepare('SELECT COUNT(*) AS n FROM articles' + whereSql).get(...params)
	const total = totalRow ? Number(totalRow.n) || 0 : 0

	const rows = database
		.prepare(
			`SELECT * FROM articles${whereSql}
			ORDER BY sort_order ASC, id ASC
			LIMIT ? OFFSET ?`
		)
		.all(...params, pageSize, offset)

	const list = rows.map(mapArticleRow)
	return {
		list,
		page,
		pageSize,
		total,
		hasMore: offset + list.length < total
	}
}

function getArticleAdminById(id) {
	const database = getDb()
	const row = database.prepare('SELECT * FROM articles WHERE id = ?').get(Number(id))
	return mapArticleRow(row)
}

function createArticleAdmin(data) {
	const database = getDb()
	const now = Date.now()
	const maxRow = database.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM articles').get()
	const nextId = data.id ? Number(data.id) : Number(maxRow && maxRow.m ? maxRow.m : 0) + 1
	const slug = String(data.slug || '').trim() || `article-${nextId}-${now}`

	try {
		database
			.prepare(
				`INSERT INTO articles (
					id, slug, title, subtitle, category, read_minutes, cover_image,
					summary, sections_json, related_ids_json, status, sort_order, created_at, updated_at
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.run(
				nextId,
				slug,
				data.title,
				data.subtitle || '',
				data.category || '海洋科普',
				Number.isInteger(data.readMinutes) && data.readMinutes > 0 ? data.readMinutes : 5,
				data.coverImage || '',
				data.summary || '',
				JSON.stringify(Array.isArray(data.sections) ? data.sections : []),
				JSON.stringify(Array.isArray(data.relatedIds) ? data.relatedIds : []),
				data.status === 0 ? 0 : 1,
				Number.isInteger(data.sortOrder) ? data.sortOrder : nextId,
				now,
				now
			)
		return getArticleAdminById(nextId)
	} catch (error) {
		if (isUniqueError(error)) {
			throw createHttpError(409, '专栏文章标识 slug 已存在', { code: 409 })
		}
		throw error
	}
}

function updateArticleAdmin(id, patch) {
	const database = getDb()
	const existing = getArticleAdminById(id)
	if (!existing) {
		throw createHttpError(404, '科普专栏文章不存在', { code: 404 })
	}

	const next = {
		slug: patch.slug !== undefined ? patch.slug : existing.slug,
		title: patch.title !== undefined ? patch.title : existing.title,
		subtitle: patch.subtitle !== undefined ? patch.subtitle : existing.subtitle,
		category: patch.category !== undefined ? patch.category : existing.category,
		readMinutes: patch.readMinutes !== undefined ? patch.readMinutes : existing.readMinutes,
		coverImage: patch.coverImage !== undefined ? patch.coverImage : existing.coverImage,
		summary: patch.summary !== undefined ? patch.summary : existing.summary,
		sections: patch.sections !== undefined ? patch.sections : existing.sections,
		relatedIds: patch.relatedIds !== undefined ? patch.relatedIds : existing.relatedIds,
		status: patch.status !== undefined ? (patch.status === 0 ? 0 : 1) : existing.status,
		sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : existing.sortOrder
	}

	try {
		database
			.prepare(
				`UPDATE articles SET
					slug = ?, title = ?, subtitle = ?, category = ?, read_minutes = ?,
					cover_image = ?, summary = ?, sections_json = ?, related_ids_json = ?,
					status = ?, sort_order = ?, updated_at = ?
				WHERE id = ?`
			)
			.run(
				next.slug,
				next.title,
				next.subtitle,
				next.category,
				next.readMinutes,
				next.coverImage,
				next.summary,
				JSON.stringify(next.sections),
				JSON.stringify(next.relatedIds),
				next.status,
				next.sortOrder,
				Date.now(),
				Number(id)
			)
		return getArticleAdminById(id)
	} catch (error) {
		if (isUniqueError(error)) {
			throw createHttpError(409, '专栏文章标识 slug 已存在', { code: 409 })
		}
		throw error
	}
}

function updateArticleStatus(id, status) {
	const database = getDb()
	const existing = getArticleAdminById(id)
	if (!existing) {
		throw createHttpError(404, '科普专栏文章不存在', { code: 404 })
	}
	const val = Number(status) === 1 ? 1 : 0
	database
		.prepare('UPDATE articles SET status = ?, updated_at = ? WHERE id = ?')
		.run(val, Date.now(), Number(id))
	return getArticleAdminById(id)
}

function deleteArticleAdmin(id) {
	const database = getDb()
	const existing = getArticleAdminById(id)
	if (!existing) {
		throw createHttpError(404, '科普专栏文章不存在', { code: 404 })
	}
	database.prepare('DELETE FROM articles WHERE id = ?').run(Number(id))
	return { deleted: true, id: Number(id) }
}

module.exports = {
	getDb,
	runInTransaction,
	ensureV3Tables,
	createHttpError,
	maskDeviceId,
	listSpots,
	getSpotById,
	createSpot,
	updateSpot,
	updateSpotStatus,
	updateSpotSort,
	deleteSpotProtected,
	listGuides,
	listAllGuidesBySpot,
	getGuideById,
	createGuide,
	updateGuide,
	deleteGuide,
	isSpotFavorited,
	addSpotFavorite,
	removeSpotFavorite,
	countSpotCheckins,
	getOnlineSpeciesSummariesByIds,
	listSpeciesAdmin,
	getSpeciesAdminById,
	createSpeciesAdmin,
	updateSpeciesAdmin,
	updateSpeciesStatus,
	updateSpeciesSort,
	deleteSpeciesProtected,
	listArticlesAdmin,
	getArticleAdminById,
	createArticleAdmin,
	updateArticleAdmin,
	updateArticleStatus,
	deleteArticleAdmin
}
