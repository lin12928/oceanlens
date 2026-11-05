const { DatabaseSync } = require('node:sqlite')
const crypto = require('node:crypto')
const { DB_PATH } = require('../config')
const { hashPassword } = require('./password')

let db = null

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
`

function init() {
	if (db) return db
	db = new DatabaseSync(DB_PATH)
	db.exec('PRAGMA journal_mode = WAL')
	db.exec('PRAGMA foreign_keys = ON')
	db.exec(SCHEMA)
	migrate()
	seed()
	return db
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
	db.exec('PRAGMA user_version = 2')
}

function seed() {
	const row = db.prepare('SELECT COUNT(*) AS n FROM users').get()
	if (row && Number(row.n) > 0) return

	const now = Date.now()
	const { salt, hash } = hashPassword('cxk123456')
	db.prepare(`
		INSERT INTO users
			(id, username, nickname, student_id, avatar, bio, password_hash, password_salt, token_version, created_at, last_login_at)
		VALUES
			(?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
	`).run(
		'u_seed_2502580009',
		'2502580009',
		'陈宏毅',
		'2502580009',
		'',
		'热爱海洋的探索者',
		hash,
		salt,
		now,
		now
	)
	console.log('[db] seeded demo user: 2502580009')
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

function touchLogin(id) {
	const now = Date.now()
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
	toPublicUser,
	findById,
	findByUsername,
	createUser,
	touchLogin,
	updateProfile,
	updatePassword,
	bumpTokenVersion,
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
	healthCheck,
	close
}
