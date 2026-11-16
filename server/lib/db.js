const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const crypto = require('node:crypto')
const { DB_PATH, SEED_DIR, DATA_DIR } = require('../config')
const { hashPassword } = require('./password')
const { CODES, HttpError } = require('./errors')
const { normalizeInviteCode, readInviteSeed } = require('./invites')

let db = null

const DEMO_ACCOUNT = {
	id: 'u_seed_demo',
	username: 'demo',
	nickname: '观海探索者',
	studentId: '',
	bio: '探索从潮间带到蔚蓝深海的生命奥秘'
}
const DEMO_USERNAME = DEMO_ACCOUNT.username
const DEMO_USER_ID = DEMO_ACCOUNT.id

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	username TEXT NOT NULL COLLATE NOCASE UNIQUE,
	nickname TEXT NOT NULL,
	student_id TEXT NOT NULL DEFAULT '',
	avatar TEXT NOT NULL DEFAULT '',
	bio TEXT NOT NULL DEFAULT '',
	password_hash TEXT NOT NULL,
	password_salt TEXT NOT NULL,
	token_version INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS favorites (
	user_id TEXT NOT NULL,
	species_id TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	PRIMARY KEY (user_id, species_id),
	FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_favorites_user ON favorites(user_id);

CREATE TABLE IF NOT EXISTS recognitions (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	species_id TEXT,
	species_name TEXT NOT NULL,
	score TEXT NOT NULL DEFAULT '',
	thumb TEXT NOT NULL DEFAULT '',
	client_id TEXT,
	created_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_recognitions_user ON recognitions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS species_groups (
	key TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	sort_order INTEGER NOT NULL,
	icon TEXT NOT NULL,
	emoji TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS species (
	id INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	aliases_json TEXT NOT NULL,
	latin_name TEXT NOT NULL,
	en_name TEXT NOT NULL,
	group_key TEXT NOT NULL,
	group_name TEXT NOT NULL,
	is_local INTEGER NOT NULL DEFAULT 0,
	iucn_code TEXT NOT NULL,
	iucn_label TEXT NOT NULL,
	summary TEXT NOT NULL,
	detail_json TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_species_group ON species(group_key);
CREATE INDEX IF NOT EXISTS idx_species_local ON species(is_local);
CREATE INDEX IF NOT EXISTS idx_species_iucn ON species(iucn_code);

CREATE TABLE IF NOT EXISTS feedbacks (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT,
	type TEXT NOT NULL DEFAULT 'other',
	content TEXT NOT NULL,
	contact TEXT NOT NULL DEFAULT '',
	client_ip TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'pending',
	admin_reply TEXT NOT NULL DEFAULT '',
	handled_at INTEGER,
	created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invite_codes (
	code TEXT PRIMARY KEY,
	batch TEXT NOT NULL DEFAULT 'batch1',
	max_uses INTEGER NOT NULL DEFAULT 1,
	used_count INTEGER NOT NULL DEFAULT 0,
	used_by TEXT NOT NULL DEFAULT '',
	used_at INTEGER,
	created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_call_logs (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	kind TEXT NOT NULL,
	user_id TEXT NOT NULL DEFAULT '',
	provider TEXT NOT NULL DEFAULT '',
	requested_model TEXT NOT NULL DEFAULT '',
	model TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'ok',
	latency_ms INTEGER NOT NULL DEFAULT 0,
	first_token_ms INTEGER NOT NULL DEFAULT 0,
	prompt_tokens INTEGER NOT NULL DEFAULT 0,
	completion_tokens INTEGER NOT NULL DEFAULT 0,
	total_tokens INTEGER NOT NULL DEFAULT 0,
	reasoning_chars INTEGER NOT NULL DEFAULT 0,
	reply_chars INTEGER NOT NULL DEFAULT 0,
	rag_hits INTEGER NOT NULL DEFAULT 0,
	fallback_used INTEGER NOT NULL DEFAULT 0,
	cache_hit INTEGER NOT NULL DEFAULT 0,
	summary TEXT NOT NULL DEFAULT '',
	error_message TEXT NOT NULL DEFAULT '',
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_call_logs_created ON ai_call_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_call_logs_kind ON ai_call_logs(kind, created_at DESC);
`

function transaction(fn) {
	db.exec('BEGIN')
	try {
		const result = fn()
		db.exec('COMMIT')
		return result
	} catch (error) {
		try {
			db.exec('ROLLBACK')
		} catch (rollbackError) {}
		throw error
	}
}

function init() {
	if (db) return db
	db = new DatabaseSync(DB_PATH)
	db.exec('PRAGMA journal_mode = WAL')
	db.exec('PRAGMA foreign_keys = ON')
	db.exec(SCHEMA)
	migrate()
	ensureDemoAccounts()
	importInviteCodes()
	importSeedSpecies()
	return db
}

/**
 * 从 DATA_DIR/invite-codes.json 同步邀请码种子。
 * INSERT OR IGNORE：线上已经核销过的码重启后绝不会被重置回未使用状态。
 */
function importInviteCodes() {
	const file = path.join(DATA_DIR, 'invite-codes.json')
	const list = readInviteSeed(file)
	if (!list.length) return

	const stmt = db.prepare(`
		INSERT OR IGNORE INTO invite_codes (code, batch, max_uses, used_count, created_at)
		VALUES (?, ?, ?, 0, ?)
	`)
	let inserted = 0
	transaction(() => {
		const now = Date.now()
		for (const item of list) {
			const result = stmt.run(item.code, item.batch, item.maxUses, now)
			if (Number(result.changes) === 1) inserted += 1
		}
	})
	if (inserted > 0) console.log('[db] imported ' + inserted + ' invite codes')
}

function migrate() {
	const columns = db.prepare("SELECT name FROM pragma_table_info('recognitions')").all()
		.map((row) => row.name)
	if (!columns.includes('thumb')) {
		db.exec("ALTER TABLE recognitions ADD COLUMN thumb TEXT NOT NULL DEFAULT ''")
	}
	if (!columns.includes('client_id')) {
		db.exec('ALTER TABLE recognitions ADD COLUMN client_id TEXT')
	}
	db.exec(`
		CREATE UNIQUE INDEX IF NOT EXISTS idx_recognitions_client
		ON recognitions(user_id, client_id)
	`)

	// 管理后台：旧库 feedbacks 表安全补充处理状态与管理员回复列
	const feedbackColumns = db.prepare("SELECT name FROM pragma_table_info('feedbacks')").all()
		.map((row) => row.name)
	if (!feedbackColumns.includes('status')) {
		db.exec("ALTER TABLE feedbacks ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'")
	}
	if (!feedbackColumns.includes('admin_reply')) {
		db.exec("ALTER TABLE feedbacks ADD COLUMN admin_reply TEXT NOT NULL DEFAULT ''")
	}
	if (!feedbackColumns.includes('handled_at')) {
		db.exec('ALTER TABLE feedbacks ADD COLUMN handled_at INTEGER')
	}
	db.exec('PRAGMA user_version = 4')
}

function seedAccount(account, options = {}) {
	const now = Date.now()
	const { salt, hash } = hashPassword('cxk123456')
	const tokenVersion = Number(options.tokenVersion) || 0
	db.prepare(`
		INSERT OR REPLACE INTO users
			(id, username, nickname, student_id, avatar, bio, password_hash, password_salt, token_version, created_at, last_login_at)
		VALUES
			(?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)
	`).run(
		account.id,
		account.username,
		account.nickname,
		account.studentId,
		account.bio,
		hash,
		salt,
		tokenVersion,
		now,
		now
	)
	console.log('[db] seeded demo user: ' + account.username)
}

/**
 * 清理旧库遗留的兼容种子账号（u_seed_* 中除 demo 之外的记录），
 * 连同其收藏、识别历史一并删除，保证只保留一个演示账号。
 */
function cleanupLegacySeedAccounts() {
	const rows = db.prepare("SELECT id FROM users WHERE id LIKE 'u_seed_%' AND username <> ?")
		.all(DEMO_ACCOUNT.username)
	for (const row of rows) {
		deleteUserRows(String(row.id))
	}
}

/**
 * 保证唯一的 demo 演示账号存在且资料干净（昵称、学号在启动时统一校正）。
 */
function ensureDemoAccounts() {
	cleanupLegacySeedAccounts()

	const demo = db.prepare('SELECT id FROM users WHERE username = ?').get(DEMO_ACCOUNT.username)
	if (!demo) seedAccount(DEMO_ACCOUNT)

	db.prepare('UPDATE users SET nickname = ?, student_id = ?, bio = ? WHERE username = ?')
		.run(DEMO_ACCOUNT.nickname, DEMO_ACCOUNT.studentId, DEMO_ACCOUNT.bio, DEMO_ACCOUNT.username)
}

function isDemoUsername(username) {
	return String(username || '') === DEMO_ACCOUNT.username
}

/** 读取 JSON 种子；文件损坏只打日志，不阻塞启动。 */
function readJsonFile(file) {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'))
	} catch (error) {
		console.error('[db] 读取种子失败：' + file + ' ' + ((error && error.message) || error))
		return null
	}
}

/**
 * 启动时导入知识库种子：表为空或种子有更新才导入，整个导入在一个事务里完成。
 * 种子目录不存在时静默跳过，接口返回空列表。
 */
function importSeedSpecies() {
	const speciesFile = path.join(SEED_DIR, 'species.json')
	const groupsFile = path.join(SEED_DIR, 'groups.json')
	if (!fs.existsSync(speciesFile) || !fs.existsSync(groupsFile)) return

	const speciesList = readJsonFile(speciesFile)
	const groupList = readJsonFile(groupsFile)
	if (!Array.isArray(speciesList) || !Array.isArray(groupList)) return

	const existing = db.prepare('SELECT id, updated_at FROM species').all()
	let changed = existing.length !== speciesList.length
	if (!changed) {
		const updatedMap = new Map(existing.map((row) => [Number(row.id), String(row.updated_at)]))
		for (const item of speciesList) {
			if (updatedMap.get(Number(item.id)) !== String(item.updatedAt || '')) {
				changed = true
				break
			}
		}
	}
	if (!changed) return

	const insertGroup = db.prepare(`
		INSERT OR REPLACE INTO species_groups (key, name, sort_order, icon, emoji)
		VALUES (?, ?, ?, ?, ?)
	`)
	const insertSpecies = db.prepare(`
		INSERT OR REPLACE INTO species
			(id, name, aliases_json, latin_name, en_name, group_key, group_name, is_local, iucn_code, iucn_label, summary, detail_json, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`)

	transaction(() => {
		// 先清空再重建，保证线上线下种子完全一致；仍用 INSERT OR REPLACE 写入。
		db.prepare('DELETE FROM species').run()
		db.prepare('DELETE FROM species_groups').run()
		for (const group of groupList) {
			insertGroup.run(
				String(group.key || ''),
				String(group.name || ''),
				Number(group.order) || 0,
				String(group.icon || ''),
				String(group.emoji || '')
			)
		}
		for (const item of speciesList) {
			const iucn = item.iucn || {}
			insertSpecies.run(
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
		}
	})

	console.log('[db] loaded ' + speciesList.length + ' species from seed')
}

function toPublicUser(row) {
	if (!row) return null
	return {
		id: row.id,
		username: row.username,
		nickname: row.nickname,
		studentId: row.student_id,
		avatar: row.avatar,
		bio: row.bio,
		createdAt: row.created_at,
		lastLoginAt: row.last_login_at || 0
	}
}

function findById(id) {
	return db.prepare('SELECT * FROM users WHERE id = ?').get(id)
}

function findByUsername(username) {
	return db.prepare('SELECT * FROM users WHERE username = ?').get(String(username))
}

function createUser({ username, password, nickname, studentId, bio }) {
	const id = 'u_' + crypto.randomUUID()
	const { salt, hash } = hashPassword(password)
	const now = Date.now()
	db.prepare(`
		INSERT INTO users
			(id, username, nickname, student_id, avatar, bio, password_hash, password_salt, token_version, created_at, last_login_at)
		VALUES
			(?, ?, ?, ?, '', ?, ?, ?, 0, ?, ?)
	`).run(
		id,
		username,
		nickname,
		studentId,
		bio || '',
		hash,
		salt,
		now,
		now
	)
	return findById(id)
}

/**
 * 注册时原子核销邀请码并创建用户：
 * 查询 → 校验 → 建号 → UPDATE ... WHERE used_count < max_uses → changes===1。
 * 任一步失败都 ROLLBACK，保证「1 码 1 户」，并发请求也不会双花。
 */
function createUserWithInvite({ username, password, nickname, studentId, bio, inviteCode }) {
	const code = normalizeInviteCode(inviteCode)
	if (!code) {
		throw new HttpError(CODES.PARAM, '请输入内测邀请码', 400)
	}

	const id = 'u_' + crypto.randomUUID()
	const { salt, hash } = hashPassword(password)
	const now = Date.now()

	return transaction(() => {
		const invite = db.prepare(
			'SELECT code, max_uses, used_count FROM invite_codes WHERE code = ?'
		).get(code)

		if (!invite) {
			throw new HttpError(CODES.PARAM, '邀请码无效，请核对后重试', 400)
		}
		if (Number(invite.used_count) >= Number(invite.max_uses)) {
			throw new HttpError(CODES.PARAM, '该邀请码已被使用，请更换新的邀请码', 400)
		}

		db.prepare(`
			INSERT INTO users
				(id, username, nickname, student_id, avatar, bio, password_hash, password_salt, token_version, created_at, last_login_at)
			VALUES
				(?, ?, ?, ?, '', ?, ?, ?, 0, ?, ?)
		`).run(
			id,
			username,
			nickname,
			studentId,
			bio || '',
			hash,
			salt,
			now,
			now
		)

		const updated = db.prepare(`
			UPDATE invite_codes
			SET used_count = used_count + 1, used_by = ?, used_at = ?
			WHERE code = ? AND used_count < max_uses
		`).run(id, now, code)

		if (Number(updated.changes) !== 1) {
			throw new HttpError(CODES.PARAM, '该邀请码已被使用，请更换新的邀请码', 400)
		}

		return findById(id)
	})
}

function touchLogin(id) {	const now = Date.now()
	db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, id)
	return now
}

function updateProfile(id, patch = {}) {
	const nickname = patch.nickname === undefined ? null : patch.nickname
	const avatar = patch.avatar === undefined ? null : patch.avatar
	const bio = patch.bio === undefined ? null : patch.bio
	db.prepare(`
		UPDATE users
		SET nickname = COALESCE(?, nickname),
			avatar = COALESCE(?, avatar),
			bio = COALESCE(?, bio)
		WHERE id = ?
	`).run(nickname, avatar, bio, id)
	return findById(id)
}

function updatePassword(id, salt, hash) {
	db.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?')
		.run(salt, hash, id)
}

function bumpTokenVersion(id) {
	db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(id)
}

/** 注销时清空该用户的三张表记录（调用方负责事务）。 */
function deleteUserRows(userId) {
	db.prepare('DELETE FROM favorites WHERE user_id = ?').run(userId)
	db.prepare('DELETE FROM recognitions WHERE user_id = ?').run(userId)
	db.prepare('DELETE FROM users WHERE id = ?').run(userId)
}

/** 普通账号：连带收藏、历史一并删除。 */
function deleteAccount(userId) {
	transaction(() => deleteUserRows(String(userId)))
	return true
}

/**
 * 演示账号保护：删掉后立刻按同 id 重建，
 * token_version 用旧值 +1，保证注销前的旧 token 仍然失效。
 */
function resetDemoAccount(user) {
	const nextVersion = Number((user && user.token_version) || 0) + 1
	transaction(() => {
		deleteUserRows(String(user.id))
		seedAccount(DEMO_ACCOUNT, { tokenVersion: nextVersion })
	})
	return true
}

function listFavorites(userId) {
	return db.prepare('SELECT species_id FROM favorites WHERE user_id = ? ORDER BY created_at ASC')
		.all(userId)
		.map((row) => String(row.species_id))
}

/** 收藏明细（带收藏时间），新的在前；ids 接口只发 id，详情页要按时间展示。 */
function listFavoriteItems(userId) {
	return db.prepare(`
		SELECT species_id, created_at FROM favorites
		WHERE user_id = ?
		ORDER BY created_at DESC
	`).all(userId).map((row) => ({
		speciesId: String(row.species_id),
		createdAt: row.created_at
	}))
}

function addFavorite(userId, speciesId) {
	db.prepare('INSERT OR IGNORE INTO favorites (user_id, species_id, created_at) VALUES (?, ?, ?)')
		.run(userId, String(speciesId), Date.now())
}

function removeFavorite(userId, speciesId) {
	db.prepare('DELETE FROM favorites WHERE user_id = ? AND species_id = ?')
		.run(userId, String(speciesId))
}

function clearFavorites(userId) {
	db.prepare('DELETE FROM favorites WHERE user_id = ?').run(userId)
}

function countFavorites(userId) {
	const row = db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').get(userId)
	return row ? Number(row.n) : 0
}

function toPublicRecognition(row) {
	if (!row) return null
	return {
		id: row.id,
		clientId: row.client_id || '',
		speciesId: row.species_id || '',
		speciesName: row.species_name,
		score: row.score || '',
		thumb: row.thumb || '',
		createdAt: row.created_at
	}
}

function findRecognition(userId, id) {
	return db.prepare('SELECT * FROM recognitions WHERE id = ? AND user_id = ?').get(id, userId)
}

function insertRecognition({ userId, clientId, speciesId, speciesName, score, thumb }) {
	const cid = clientId ? String(clientId) : null
	if (cid) {
		const existing = db.prepare('SELECT * FROM recognitions WHERE user_id = ? AND client_id = ?')
			.get(userId, cid)
		if (existing) return existing
	}

	const id = 'r_' + crypto.randomUUID()
	try {
		db.prepare(`
			INSERT INTO recognitions (id, user_id, species_id, species_name, score, thumb, client_id, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		`).run(
			id,
			userId,
			speciesId ? String(speciesId) : null,
			speciesName,
			score || '',
			thumb || '',
			cid,
			Date.now()
		)
	} catch (e) {
		if (cid && /UNIQUE constraint failed/i.test(String(e && e.message))) {
			const existing = db.prepare('SELECT * FROM recognitions WHERE user_id = ? AND client_id = ?')
				.get(userId, cid)
			if (existing) return existing
		}
		throw e
	}

	trimRecognitions(userId, 50)
	return findRecognition(userId, id)
}

function listRecognitions(userId, limit = 20, before = null) {
	const size = Math.min(50, Math.max(1, Number(limit) || 20))
	if (before) {
		return db.prepare(`
			SELECT * FROM recognitions
			WHERE user_id = ? AND created_at < ?
			ORDER BY created_at DESC
			LIMIT ?
		`).all(userId, Number(before), size)
	}
	return db.prepare(`
		SELECT * FROM recognitions
		WHERE user_id = ?
		ORDER BY created_at DESC
		LIMIT ?
	`).all(userId, size)
}

function countRecognitions(userId) {
	const row = db.prepare('SELECT COUNT(*) AS n FROM recognitions WHERE user_id = ?').get(userId)
	return row ? Number(row.n) : 0
}

function trimRecognitions(userId, max) {
	const row = db.prepare('SELECT COUNT(*) AS n FROM recognitions WHERE user_id = ?').get(userId)
	const extra = (row ? Number(row.n) : 0) - max
	if (extra <= 0) return
	db.prepare(`
		DELETE FROM recognitions
		WHERE id IN (
			SELECT id FROM recognitions
			WHERE user_id = ?
			ORDER BY created_at ASC
			LIMIT ?
		)
	`).run(userId, extra)
}

function deleteRecognition(userId, id) {
	db.prepare('DELETE FROM recognitions WHERE id = ? AND user_id = ?').run(id, userId)
}

function clearRecognitions(userId) {
	db.prepare('DELETE FROM recognitions WHERE user_id = ?').run(userId)
}

/* ==================== 物种知识库 ==================== */

function countSpecies() {
	const row = db.prepare('SELECT COUNT(*) AS n FROM species').get()
	return row ? Number(row.n) : 0
}

function countLocalSpecies() {
	const row = db.prepare('SELECT COUNT(*) AS n FROM species WHERE is_local = 1').get()
	return row ? Number(row.n) : 0
}

function listGroupRows() {
	return db.prepare('SELECT * FROM species_groups ORDER BY sort_order ASC').all()
}

function listAllSpeciesRows() {
	return db.prepare('SELECT * FROM species ORDER BY id ASC').all()
}

function getSpeciesRow(id) {
	const numeric = Number(id)
	if (!Number.isInteger(numeric) || numeric <= 0) return null
	return db.prepare('SELECT * FROM species WHERE id = ?').get(numeric) || null
}

function getSpeciesRowsByIds(ids) {
	const unique = Array.from(new Set((ids || []).map((item) => Number(item)).filter((item) => Number.isInteger(item) && item > 0)))
	if (!unique.length) return []
	const placeholders = unique.map(() => '?').join(',')
	return db.prepare('SELECT * FROM species WHERE id IN (' + placeholders + ')').all(...unique)
}

function listSpeciesRows(options = {}) {
	const where = []
	const params = []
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
	const rows = db.prepare('SELECT * FROM species' + whereSql + ' ORDER BY id ASC LIMIT ? OFFSET ?')
		.all(...params, size, offset)
	return { rows, total, pageSize: size, offset }
}

/* ==================== 意见反馈 ==================== */

function insertFeedback({ userId, type, content, contact, clientIp }) {
	const createdAt = Date.now()
	const info = db.prepare(`
		INSERT INTO feedbacks (user_id, type, content, contact, client_ip, created_at)
		VALUES (?, ?, ?, ?, ?, ?)
	`).run(
		userId ? String(userId) : null,
		String(type || 'other'),
		String(content),
		String(contact || ''),
		String(clientIp || ''),
		createdAt
	)
	return { id: Number(info.lastInsertRowid), createdAt }
}

/* ==================== 管理后台聚合 / 列表 ==================== */

const FEEDBACK_STATUSES = ['pending', 'replied', 'resolved']

function countValue(sql) {
	const row = db.prepare(sql).get()
	return row ? Number(Object.values(row)[0]) || 0 : 0
}

function getAdminOverview() {
	const topSpecies = db.prepare(`
		SELECT species_name AS name, COUNT(*) AS count
		FROM recognitions
		GROUP BY species_name
		ORDER BY count DESC, name ASC
		LIMIT 10
	`).all().map((row) => ({ name: String(row.name), count: Number(row.count) }))

	const since24h = Date.now() - 24 * 60 * 60 * 1000
	const aiCalls24hRow = db.prepare('SELECT COUNT(*) AS n FROM ai_call_logs WHERE created_at >= ?').get(since24h)

	return {
		userCount: countValue('SELECT COUNT(*) AS n FROM users'),
		recognitionCount: countValue('SELECT COUNT(*) AS n FROM recognitions'),
		favoriteCount: countValue('SELECT COUNT(*) AS n FROM favorites'),
		pendingFeedbackCount: countValue("SELECT COUNT(*) AS n FROM feedbacks WHERE status = 'pending'"),
		totalFeedbackCount: countValue('SELECT COUNT(*) AS n FROM feedbacks'),
		inviteUsedCount: countValue('SELECT COALESCE(SUM(used_count), 0) AS n FROM invite_codes'),
		inviteTotalCount: countValue('SELECT COUNT(*) AS n FROM invite_codes'),
		aiCallCount: countValue('SELECT COUNT(*) AS n FROM ai_call_logs'),
		aiCalls24h: Number(aiCalls24hRow && aiCalls24hRow.n) || 0,
		topSpecies: topSpecies
	}
}

function listFeedbacksAdmin(options = {}) {
	const status = String(options.status || '').trim()
	if (status && FEEDBACK_STATUSES.indexOf(status) < 0) {
		throw new HttpError(CODES.PARAM, 'status 只能是 pending / replied / resolved', 400)
	}
	const limit = Math.min(100, Math.max(1, Number(options.limit) || 20))
	const offset = Math.max(0, Number(options.offset) || 0)
	const where = status ? ' WHERE f.status = ?' : ''
	const params = status ? [status] : []

	const totalRow = db.prepare('SELECT COUNT(*) AS n FROM feedbacks f' + where).get(...params)
	const rows = db.prepare(`
		SELECT f.id, f.user_id, f.type, f.content, f.contact, f.client_ip,
		       f.status, f.admin_reply, f.handled_at, f.created_at,
		       u.username, u.nickname
		FROM feedbacks f
		LEFT JOIN users u ON u.id = f.user_id
		${where}
		ORDER BY f.created_at DESC
		LIMIT ? OFFSET ?
	`).all(...params, limit, offset)

	return {
		total: Number(totalRow && totalRow.n) || 0,
		list: rows.map((row) => ({
			id: Number(row.id),
			userId: row.user_id || '',
			username: row.username || '游客',
			nickname: row.nickname || '游客',
			type: row.type,
			content: row.content,
			contact: row.contact,
			clientIp: row.client_ip,
			status: row.status,
			adminReply: row.admin_reply,
			handledAt: row.handled_at || 0,
			createdAt: row.created_at
		}))
	}
}

function updateFeedbackAdmin(id, patch = {}) {
	const numericId = Number(id)
	const row = db.prepare('SELECT * FROM feedbacks WHERE id = ?').get(numericId)
	if (!row) return null

	const status = patch.status === undefined ? row.status : String(patch.status)
	if (FEEDBACK_STATUSES.indexOf(status) < 0) {
		throw new HttpError(CODES.PARAM, 'status 只能是 pending / replied / resolved', 400)
	}
	const adminReply = patch.adminReply === undefined
		? row.admin_reply
		: String(patch.adminReply).slice(0, 1000)
	const handledAt = status === 'pending' && !adminReply ? row.handled_at : Date.now()

	db.prepare(`
		UPDATE feedbacks
		SET status = ?, admin_reply = ?, handled_at = ?
		WHERE id = ?
	`).run(status, adminReply, handledAt, numericId)

	return {
		id: numericId,
		status: status,
		adminReply: adminReply,
		handledAt: handledAt
	}
}

function listUsersAdmin(limit = 50) {
	const size = Math.min(200, Math.max(1, Number(limit) || 50))
	const rows = db.prepare(`
		SELECT u.id, u.username, u.nickname, u.student_id, u.created_at, u.last_login_at,
		       (SELECT COUNT(*) FROM recognitions r WHERE r.user_id = u.id) AS recognition_count,
		       (SELECT COUNT(*) FROM favorites f WHERE f.user_id = u.id) AS favorite_count
		FROM users u
		ORDER BY u.created_at DESC
		LIMIT ?
	`).all(size)

	// 只返回脱敏字段，绝不带 password_hash / password_salt
	return rows.map((row) => ({
		id: row.id,
		username: row.username,
		nickname: row.nickname,
		student_id: row.student_id,
		created_at: row.created_at,
		last_login_at: row.last_login_at || 0,
		recognitionCount: Number(row.recognition_count) || 0,
		favoriteCount: Number(row.favorite_count) || 0
	}))
}

function listInvitesAdmin() {
	const rows = db.prepare(`
		SELECT code, batch, max_uses, used_count, used_by, used_at, created_at
		FROM invite_codes
		ORDER BY created_at ASC, code ASC
	`).all()
	return rows.map((row) => ({
		code: row.code,
		batch: row.batch,
		maxUses: Number(row.max_uses),
		usedCount: Number(row.used_count),
		remaining: Math.max(0, Number(row.max_uses) - Number(row.used_count)),
		usedBy: row.used_by || '',
		usedAt: row.used_at || 0,
		createdAt: row.created_at
	}))
}

/* ==================== 模型调用监控日志 ==================== */

const AI_LOG_KINDS = ['chat_ws', 'chat_http', 'identify', 'tts', 'provider_test']
const AI_LOG_STATUSES = ['ok', 'fallback_ok', 'cache_hit', 'aborted', 'error']
const AI_LOG_MAX_ROWS = 2000
const AI_LOG_TRIM_THRESHOLD = 2400
let aiLogInsertSeq = 0

function redactSecretText(value, maxLen = 200) {
	return String(value || '')
		.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***')
		.replace(/\bsk-[A-Za-z0-9_-]{6,}/g, 'sk-***')
		.replace(/((?:api_?key|access_token|token|secret)=)[^&\s]+/gi, '$1***')
		.replace(/[\r\n\t]+/g, ' ')
		.trim()
		.slice(0, maxLen)
}

function nonNegInt(value) {
	const num = Number(value)
	return Number.isFinite(num) && num > 0 ? Math.round(num) : 0
}

function insertAiCallLog(entry = {}) {
	const kind = String(entry.kind || 'chat_http').trim().slice(0, 24) || 'chat_http'
	const status = AI_LOG_STATUSES.includes(entry.status) ? entry.status : 'ok'
	const createdAt = nonNegInt(entry.createdAt) || Date.now()

	const info = db.prepare(`
		INSERT INTO ai_call_logs (
			kind, user_id, provider, requested_model, model, status,
			latency_ms, first_token_ms, prompt_tokens, completion_tokens, total_tokens,
			reasoning_chars, reply_chars, rag_hits, fallback_used, cache_hit,
			summary, error_message, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`).run(
		kind,
		String(entry.userId || '').slice(0, 64),
		String(entry.provider || '').slice(0, 32),
		String(entry.requestedModel || '').slice(0, 80),
		String(entry.model || '').slice(0, 80),
		status,
		nonNegInt(entry.latencyMs),
		nonNegInt(entry.firstTokenMs),
		nonNegInt(entry.promptTokens),
		nonNegInt(entry.completionTokens),
		nonNegInt(entry.totalTokens),
		nonNegInt(entry.reasoningChars),
		nonNegInt(entry.replyChars),
		nonNegInt(entry.ragHits),
		entry.fallbackUsed ? 1 : 0,
		entry.cacheHit ? 1 : 0,
		redactSecretText(entry.summary || '', 120),
		redactSecretText(entry.errorMessage || '', 240),
		createdAt
	)

	aiLogInsertSeq += 1
	if (aiLogInsertSeq % 50 === 0) {
		const total = countValue('SELECT COUNT(*) AS n FROM ai_call_logs')
		if (total > AI_LOG_TRIM_THRESHOLD) {
			db.prepare(`
				DELETE FROM ai_call_logs
				WHERE id NOT IN (
					SELECT id FROM ai_call_logs ORDER BY created_at DESC, id DESC LIMIT ?
				)
			`).run(AI_LOG_MAX_ROWS)
		}
	}

	return { id: Number(info.lastInsertRowid), createdAt }
}

function getAiCallTelemetry() {
	const since24h = Date.now() - 24 * 60 * 60 * 1000
	const raw = db.prepare(`
		SELECT
			COUNT(*) AS total_calls,
			COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS calls_24h,
			COALESCE(SUM(CASE WHEN status IN ('ok', 'fallback_ok', 'cache_hit') THEN 1 ELSE 0 END), 0) AS success_calls,
			COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_calls,
			COALESCE(SUM(CASE WHEN status = 'aborted' THEN 1 ELSE 0 END), 0) AS aborted_calls,
			COALESCE(SUM(CASE WHEN fallback_used = 1 THEN 1 ELSE 0 END), 0) AS fallback_calls,
			COALESCE(SUM(CASE WHEN cache_hit = 1 THEN 1 ELSE 0 END), 0) AS cache_hit_calls,
			ROUND(AVG(CASE WHEN latency_ms > 0 THEN latency_ms END)) AS avg_latency_ms,
			ROUND(AVG(CASE WHEN first_token_ms > 0 THEN first_token_ms END)) AS avg_first_token_ms,
			COALESCE(SUM(prompt_tokens), 0) AS total_prompt_tokens,
			COALESCE(SUM(completion_tokens), 0) AS total_completion_tokens,
			COALESCE(SUM(total_tokens), 0) AS total_tokens,
			COALESCE(SUM(reasoning_chars), 0) AS total_reasoning_chars,
			COALESCE(SUM(CASE WHEN kind IN ('chat_ws', 'chat_http', 'provider_test') THEN reply_chars ELSE 0 END), 0) AS total_reply_chars
		FROM ai_call_logs
	`).get(since24h) || {}

	const successCalls = Number(raw.success_calls) || 0
	const errorCalls = Number(raw.error_calls) || 0
	const finishedCalls = successCalls + errorCalls
	const successRate = finishedCalls > 0 ? Math.round((successCalls / finishedCalls) * 1000) / 10 : null

	const byModel = db.prepare(`
		SELECT
			CASE WHEN model <> '' THEN model ELSE requested_model END AS model_name,
			COUNT(*) AS calls,
			COALESCE(SUM(CASE WHEN status IN ('ok', 'fallback_ok', 'cache_hit') THEN 1 ELSE 0 END), 0) AS success_calls,
			COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_calls,
			COALESCE(SUM(CASE WHEN fallback_used = 1 THEN 1 ELSE 0 END), 0) AS fallback_calls,
			ROUND(AVG(CASE WHEN latency_ms > 0 THEN latency_ms END)) AS avg_latency_ms,
			COALESCE(SUM(total_tokens), 0) AS total_tokens,
			COALESCE(SUM(reasoning_chars), 0) AS reasoning_chars,
			COALESCE(SUM(reply_chars), 0) AS reply_chars,
			MAX(created_at) AS last_called_at
		FROM ai_call_logs
		GROUP BY model_name
		ORDER BY calls DESC, last_called_at DESC
		LIMIT 20
	`).all().map((row) => ({
		model: String(row.model_name || '未指定'),
		calls: Number(row.calls) || 0,
		successCalls: Number(row.success_calls) || 0,
		errorCalls: Number(row.error_calls) || 0,
		fallbackCalls: Number(row.fallback_calls) || 0,
		avgLatencyMs: Number(row.avg_latency_ms) || 0,
		totalTokens: Number(row.total_tokens) || 0,
		reasoningChars: Number(row.reasoning_chars) || 0,
		replyChars: Number(row.reply_chars) || 0,
		lastCalledAt: Number(row.last_called_at) || 0
	}))

	const byKind = db.prepare(`
		SELECT
			kind,
			COUNT(*) AS calls,
			COALESCE(SUM(CASE WHEN status IN ('ok', 'fallback_ok', 'cache_hit') THEN 1 ELSE 0 END), 0) AS success_calls,
			COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_calls,
			COALESCE(SUM(CASE WHEN cache_hit = 1 THEN 1 ELSE 0 END), 0) AS cache_hit_calls,
			ROUND(AVG(CASE WHEN latency_ms > 0 THEN latency_ms END)) AS avg_latency_ms
		FROM ai_call_logs
		GROUP BY kind
		ORDER BY calls DESC
	`).all().map((row) => ({
		kind: String(row.kind || ''),
		calls: Number(row.calls) || 0,
		successCalls: Number(row.success_calls) || 0,
		errorCalls: Number(row.error_calls) || 0,
		cacheHitCalls: Number(row.cache_hit_calls) || 0,
		avgLatencyMs: Number(row.avg_latency_ms) || 0
	}))

	const byProvider = db.prepare(`
		SELECT
			provider,
			COUNT(*) AS calls,
			COALESCE(SUM(CASE WHEN status IN ('ok', 'fallback_ok', 'cache_hit') THEN 1 ELSE 0 END), 0) AS success_calls,
			COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_calls,
			ROUND(AVG(CASE WHEN latency_ms > 0 THEN latency_ms END)) AS avg_latency_ms
		FROM ai_call_logs
		GROUP BY provider
		ORDER BY calls DESC
	`).all().map((row) => ({
		provider: String(row.provider || 'unknown'),
		calls: Number(row.calls) || 0,
		successCalls: Number(row.success_calls) || 0,
		errorCalls: Number(row.error_calls) || 0,
		avgLatencyMs: Number(row.avg_latency_ms) || 0
	}))

	return {
		summary: {
			totalCalls: Number(raw.total_calls) || 0,
			calls24h: Number(raw.calls_24h) || 0,
			successCalls,
			errorCalls,
			abortedCalls: Number(raw.aborted_calls) || 0,
			fallbackCalls: Number(raw.fallback_calls) || 0,
			cacheHitCalls: Number(raw.cache_hit_calls) || 0,
			successRate,
			avgLatencyMs: Number(raw.avg_latency_ms) || 0,
			avgFirstTokenMs: Number(raw.avg_first_token_ms) || 0,
			totalPromptTokens: Number(raw.total_prompt_tokens) || 0,
			totalCompletionTokens: Number(raw.total_completion_tokens) || 0,
			totalTokens: Number(raw.total_tokens) || 0,
			totalReasoningChars: Number(raw.total_reasoning_chars) || 0,
			totalReplyChars: Number(raw.total_reply_chars) || 0
		},
		byModel,
		byKind,
		byProvider
	}
}

function listAiCallLogsAdmin(options = {}) {
	const kind = String(options.kind || '').trim()
	if (kind && AI_LOG_KINDS.indexOf(kind) < 0) {
		throw new HttpError(CODES.PARAM, 'kind 只能是 chat_ws / chat_http / identify / tts / provider_test', 400)
	}
	const status = String(options.status || '').trim()
	if (status && AI_LOG_STATUSES.indexOf(status) < 0) {
		throw new HttpError(CODES.PARAM, 'status 只能是 ok / fallback_ok / cache_hit / aborted / error', 400)
	}
	const modelFilter = String(options.model || '').trim().toLowerCase()
	const limit = Math.min(100, Math.max(1, Number(options.limit) || 20))
	const offset = Math.max(0, Number(options.offset) || 0)

	const clauses = []
	const params = []
	if (kind) {
		clauses.push('l.kind = ?')
		params.push(kind)
	}
	if (status) {
		clauses.push('l.status = ?')
		params.push(status)
	}
	if (modelFilter) {
		clauses.push('(LOWER(l.model) LIKE ? OR LOWER(l.requested_model) LIKE ?)')
		const like = '%' + modelFilter + '%'
		params.push(like, like)
	}
	const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : ''

	const totalRow = db.prepare('SELECT COUNT(*) AS n FROM ai_call_logs l' + where).get(...params)
	const rows = db.prepare(`
		SELECT l.*, u.username, u.nickname
		FROM ai_call_logs l
		LEFT JOIN users u ON u.id = l.user_id
		${where}
		ORDER BY l.created_at DESC, l.id DESC
		LIMIT ? OFFSET ?
	`).all(...params, limit, offset)

	return {
		total: Number(totalRow && totalRow.n) || 0,
		list: rows.map((row) => ({
			id: Number(row.id),
			kind: row.kind,
			userId: row.user_id || '',
			username: row.username || (row.user_id ? row.user_id : '游客'),
			nickname: row.nickname || (row.user_id ? row.user_id : '游客'),
			provider: row.provider || '',
			requestedModel: row.requested_model || '',
			model: row.model || '',
			status: row.status,
			latencyMs: Number(row.latency_ms) || 0,
			firstTokenMs: Number(row.first_token_ms) || 0,
			promptTokens: Number(row.prompt_tokens) || 0,
			completionTokens: Number(row.completion_tokens) || 0,
			totalTokens: Number(row.total_tokens) || 0,
			reasoningChars: Number(row.reasoning_chars) || 0,
			replyChars: Number(row.reply_chars) || 0,
			ragHits: Number(row.rag_hits) || 0,
			fallbackUsed: Boolean(row.fallback_used),
			cacheHit: Boolean(row.cache_hit),
			summary: row.summary || '',
			errorMessage: row.error_message || '',
			createdAt: Number(row.created_at) || 0
		}))
	}
}

function healthCheck() {
	const row = db.prepare('SELECT 1 AS ok').get()
	return !!(row && Number(row.ok) === 1)
}

function close() {
	if (db) {
		db.close()
		db = null
	}
}

module.exports = {
	init,
	DEMO_USERNAME,
	DEMO_USER_ID,
	isDemoUsername,
	toPublicUser,
	findById,
	findByUsername,
	createUser,
	createUserWithInvite,
	importInviteCodes,
	touchLogin,
	updateProfile,
	updatePassword,
	bumpTokenVersion,
	deleteAccount,
	resetDemoAccount,
	listFavorites,
	listFavoriteItems,
	addFavorite,
	removeFavorite,
	clearFavorites,
	countFavorites,
	toPublicRecognition,
	findRecognition,
	insertRecognition,
	listRecognitions,
	countRecognitions,
	trimRecognitions,
	deleteRecognition,
	clearRecognitions,
	countSpecies,
	countLocalSpecies,
	listGroupRows,
	listAllSpeciesRows,
	getSpeciesRow,
	getSpeciesRowsByIds,
	listSpeciesRows,
	insertFeedback,
	getAdminOverview,
	listFeedbacksAdmin,
	updateFeedbackAdmin,
	listUsersAdmin,
	listInvitesAdmin,
	insertAiCallLog,
	getAiCallTelemetry,
	listAiCallLogsAdmin,
	healthCheck,
	close
}
