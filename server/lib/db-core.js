const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const config = require('../config')
const { runMigrations } = require('../scripts/migrate')

let db = null
let activePath = ''
let _txDepth = 0

function resolveDbPath(customPath) {
	if (customPath) return String(customPath)
	if (process.env.DB_PATH) return String(process.env.DB_PATH)
	return config.DB_PATH
}

function init(customPath) {
	const targetPath = resolveDbPath(customPath)
	if (db) {
		if (!customPath || targetPath === activePath) return db
		close()
	}

	if (targetPath !== ':memory:') {
		fs.mkdirSync(path.dirname(targetPath), { recursive: true })
	}

	db = new DatabaseSync(targetPath)
	activePath = targetPath
	_txDepth = 0

	db.exec('PRAGMA journal_mode = WAL')
	db.exec('PRAGMA foreign_keys = ON')
	db.exec('PRAGMA busy_timeout = 5000')

	runMigrations(db)
	return db
}

function getDb() {
	if (!db) return init()
	return db
}

/**
 * 同步事务包装器：
 * - 维护 _txDepth 防嵌套校验，任何嵌套 transaction() 调用直接抛错并回滚外层；
 * - 禁止传入 async 回调（Promise），避免同步 BEGIN/COMMIT 边界被破坏。
 */
function transaction(fn) {
	if (typeof fn !== 'function') {
		throw new TypeError('transaction(fn) 需要传入函数')
	}
	const conn = getDb()
	if (_txDepth > 0) {
		throw new Error('不允许嵌套调用 transaction()，请把写操作收拢到最外层事务')
	}

	_txDepth += 1
	conn.exec('BEGIN')
	try {
		const result = fn(conn)
		if (result && typeof result.then === 'function') {
			throw new Error('transaction(fn) 不支持 async 函数，请保持同步 SQLite 执行')
		}
		conn.exec('COMMIT')
		return result
	} catch (error) {
		try {
			conn.exec('ROLLBACK')
		} catch (rollbackError) {}
		throw error
	} finally {
		_txDepth = Math.max(0, _txDepth - 1)
	}
}

function isInTransaction() {
	return _txDepth > 0
}

function getTxDepth() {
	return _txDepth
}

function healthCheck() {
	const row = getDb().prepare('SELECT 1 AS ok').get()
	return Boolean(row && Number(row.ok) === 1)
}

function close() {
	if (db) {
		try {
			db.close()
		} finally {
			db = null
			activePath = ''
			_txDepth = 0
		}
	}
}

module.exports = {
	init,
	getDb,
	transaction,
	isInTransaction,
	getTxDepth,
	healthCheck,
	close
}
