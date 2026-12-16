const fs = require('node:fs')
const path = require('node:path')
const { SEED_DIR } = require('../config')
const { getDb, transaction } = require('../core/db-core')
const { logInfo, logError } = require('../core/http')

function readJsonFile(file) {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'))
	} catch (error) {
		logError('[db] 读取种子失败：' + file, error)
		return null
	}
}

/**
 * 启动时幂等导入知识库种子：
 * - 表为空时在单事务内全量写入；
 * - 表非空时采用保护性增量同步，不清空管理员在后台新增或上下架/排序修改过的数据。
 */
function importSeedSpecies() {
	const speciesFile = path.join(SEED_DIR, 'species.json')
	const groupsFile = path.join(SEED_DIR, 'groups.json')
	if (!fs.existsSync(speciesFile) || !fs.existsSync(groupsFile)) return

	const speciesList = readJsonFile(speciesFile)
	const groupList = readJsonFile(groupsFile)
	if (!Array.isArray(speciesList) || !Array.isArray(groupList)) return

	const db = getDb()
	const existingGroups = db.prepare('SELECT key FROM species_groups').all()
	const existingSpecies = db.prepare('SELECT id, updated_at FROM species').all()
	const existingMap = new Map(existingSpecies.map((row) => [Number(row.id), String(row.updated_at)]))

	const needsGroupSync = existingGroups.length < groupList.length
	let needsSpeciesSync = false
	for (const item of speciesList) {
		const prevUpdated = existingMap.get(Number(item.id))
		if (prevUpdated === undefined || prevUpdated !== String(item.updatedAt || '')) {
			needsSpeciesSync = true
			break
		}
	}
	if (!needsGroupSync && !needsSpeciesSync) return

	const upsertGroup = db.prepare(`
		INSERT INTO species_groups (key, name, sort_order, icon, emoji)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(key) DO UPDATE SET
			name = excluded.name,
			sort_order = excluded.sort_order,
			icon = excluded.icon,
			emoji = excluded.emoji
	`)

	const upsertSpecies = db.prepare(`
		INSERT INTO species (
			id, name, aliases_json, latin_name, en_name, group_key, group_name,
			is_local, iucn_code, iucn_label, summary, detail_json, updated_at,
			status, sort_order, is_recommend
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0)
		ON CONFLICT(id) DO UPDATE SET
			name = excluded.name,
			aliases_json = excluded.aliases_json,
			latin_name = excluded.latin_name,
			en_name = excluded.en_name,
			group_key = excluded.group_key,
			group_name = excluded.group_name,
			is_local = excluded.is_local,
			iucn_code = excluded.iucn_code,
			iucn_label = excluded.iucn_label,
			summary = excluded.summary,
			detail_json = excluded.detail_json,
			updated_at = excluded.updated_at
		WHERE species.updated_at <> excluded.updated_at
	`)

	let synced = 0
	transaction(() => {
		for (const group of groupList) {
			upsertGroup.run(
				String(group.key || ''),
				String(group.name || ''),
				Number(group.order) || 0,
				String(group.icon || ''),
				String(group.emoji || '')
			)
		}
		for (const item of speciesList) {
			const iucn = item.iucn || {}
			const res = upsertSpecies.run(
				Number(item.id),
				String(item.name || ''),
				JSON.stringify(Array.isArray(item.aliases) ? item.aliases : []),
				String(item.latinName || ''),
				String(item.enName || ''),
				String(item.group || ''),
				String(item.groupName || ''),
				item.local ? 1 : 0,
				String(iucn.code || 'NE'),
				String(iucn.label || '未评估'),
				String(item.summary || ''),
				JSON.stringify(item),
				String(item.updatedAt || '')
			)
			if (Number(res.changes) > 0) synced += 1
		}
	})

	if (synced > 0) logInfo('[db] synced ' + synced + ' species from seed')
}

function countSpecies(options = {}) {
	const sql = options.includeInactive
		? 'SELECT COUNT(*) AS n FROM species'
		: 'SELECT COUNT(*) AS n FROM species WHERE status = 1'
	const row = getDb().prepare(sql).get()
	return row ? Number(row.n) : 0
}

function countLocalSpecies(options = {}) {
	const sql = options.includeInactive
		? 'SELECT COUNT(*) AS n FROM species WHERE is_local = 1'
		: 'SELECT COUNT(*) AS n FROM species WHERE is_local = 1 AND status = 1'
	const row = getDb().prepare(sql).get()
	return row ? Number(row.n) : 0
}

function listGroupRows() {
	return getDb().prepare('SELECT * FROM species_groups ORDER BY sort_order ASC').all()
}

function listAllSpeciesRows(options = {}) {
	const sql = options.includeInactive
		? 'SELECT * FROM species ORDER BY sort_order ASC, id ASC'
		: 'SELECT * FROM species WHERE status = 1 ORDER BY sort_order ASC, id ASC'
	return getDb().prepare(sql).all()
}

function getSpeciesRow(id, options = {}) {
	const numeric = Number(id)
	if (!Number.isInteger(numeric) || numeric <= 0) return null
	const sql = options.includeInactive
		? 'SELECT * FROM species WHERE id = ?'
		: 'SELECT * FROM species WHERE id = ? AND status = 1'
	return getDb().prepare(sql).get(numeric) || null
}

function getSpeciesRowsByIds(ids, options = {}) {
	const unique = Array.from(
		new Set((ids || []).map((item) => Number(item)).filter((item) => Number.isInteger(item) && item > 0))
	)
	if (!unique.length) return []
	const placeholders = unique.map(() => '?').join(',')
	const extra = options.includeInactive ? '' : ' AND status = 1'
	return getDb()
		.prepare(`SELECT * FROM species WHERE id IN (${placeholders})${extra} ORDER BY sort_order ASC, id ASC`)
		.all(...unique)
}

function listSpeciesRows(options = {}) {
	const db = getDb()
	const where = []
	const params = []
	if (!options.includeInactive) {
		where.push('status = 1')
	}

	const keyword = String(options.keyword || '').trim()
	const group = String(options.group || '').trim()
	const iucn = String(options.iucn || '').trim()
	const size = Math.min(50, Math.max(1, Number(options.limit) || 10))
	const offset = Math.max(0, Number(options.offset) || 0)

	if (keyword) {
		const like = '%' + keyword + '%'
		where.push('(name LIKE ? OR latin_name LIKE ? OR en_name LIKE ? OR aliases_json LIKE ? OR summary LIKE ? OR group_name LIKE ?)')
		params.push(like, like, like, like, like, like)
	}
	if (group) {
		where.push('group_key = ?')
		params.push(group)
	}
	if (options.local) where.push('is_local = 1')
	if (iucn) {
		where.push('iucn_code = ?')
		params.push(iucn)
	}

	const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : ''
	const totalRow = db.prepare('SELECT COUNT(*) AS n FROM species' + whereSql).get(...params)
	const total = totalRow ? Number(totalRow.n) : 0
	const rows = db
		.prepare('SELECT * FROM species' + whereSql + ' ORDER BY sort_order ASC, id ASC LIMIT ? OFFSET ?')
		.all(...params, size, offset)
	return { rows, total, pageSize: size, offset }
}

/**
 * 轻量缓存指纹：用于感知管理端对物种上下架 / 排序的修改，及时刷新 species-kb 内存索引。
 */
function getActiveSpeciesSignature() {
	const row = getDb().prepare(`
		SELECT COUNT(*) AS n,
		       COALESCE(SUM(id), 0) AS sum_id,
		       COALESCE(SUM(sort_order), 0) AS sum_sort,
		       COALESCE(MAX(updated_at), '') AS max_updated
		FROM species
		WHERE status = 1
	`).get()
	if (!row) return '0:0:0:'
	return `${Number(row.n)}:${Number(row.sum_id)}:${Number(row.sum_sort)}:${String(row.max_updated || '')}`
}

module.exports = {
	importSeedSpecies,
	countSpecies,
	countLocalSpecies,
	listGroupRows,
	listAllSpeciesRows,
	getSpeciesRow,
	getSpeciesRowsByIds,
	listSpeciesRows,
	getActiveSpeciesSignature
}
