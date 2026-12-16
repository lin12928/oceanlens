const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const config = require('../config')

const MIGRATIONS_DIR = fs.existsSync(path.resolve(__dirname, '..', '..', '..', 'db', 'migrations'))
	? path.resolve(__dirname, '..', '..', '..', 'db', 'migrations')
	: path.join(__dirname, '..', 'migrations')
const MIGRATION_FILE_RE = /^(\d+)_(.+)\.sql$/

function computeChecksum(filePath) {
	const buf = fs.readFileSync(filePath)
	return crypto.createHash('sha256').update(buf).digest('hex')
}

function listMigrationFiles(dir = MIGRATIONS_DIR) {
	if (!fs.existsSync(dir)) return []
	const entries = fs.readdirSync(dir, { withFileTypes: true })
	const items = []
	const seenVersions = new Set()

	for (const entry of entries) {
		if (!entry.isFile()) continue
		const match = MIGRATION_FILE_RE.exec(entry.name)
		if (!match) continue
		const version = match[1]
		if (seenVersions.has(version)) {
			throw new Error(`[migrate] 发现重复迁移版本号 ${version}: ${entry.name}`)
		}
		seenVersions.add(version)
		const filePath = path.join(dir, entry.name)
		items.push({
			version,
			numericVersion: Number(version),
			name: match[2],
			file: entry.name,
			filePath,
			checksum: computeChecksum(filePath)
		})
	}

	items.sort((a, b) => a.numericVersion - b.numericVersion || a.version.localeCompare(b.version))
	return items
}

function ensureMigrationsTable(db) {
	db.exec(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			checksum TEXT NOT NULL,
			applied_at INTEGER NOT NULL,
			execution_ms INTEGER NOT NULL
		)
	`)
}

function getAppliedMap(db) {
	const rows = db.prepare(`
		SELECT version, name, checksum, applied_at, execution_ms
		FROM schema_migrations
		ORDER BY version ASC
	`).all()
	const map = new Map()
	for (const row of rows) {
		map.set(String(row.version), {
			version: String(row.version),
			name: String(row.name),
			checksum: String(row.checksum),
			appliedAt: Number(row.applied_at) || 0,
			executionMs: Number(row.execution_ms) || 0
		})
	}
	return map
}

function tableExists(db, tableName) {
	const row = db
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
		.get(tableName)
	return Boolean(row)
}

function getColumnSet(db, tableName) {
	const rows = db.prepare(`PRAGMA table_info('${tableName}')`).all()
	return new Set(rows.map((row) => String(row.name)))
}

/**
 * 幂等补齐老库可能缺失的扩展列与索引，避免 SQLite 重复 ADD COLUMN 报错。
 */
function ensureLegacyColumns(db) {
	if (tableExists(db, 'recognitions')) {
		const cols = getColumnSet(db, 'recognitions')
		if (!cols.has('thumb')) {
			db.exec("ALTER TABLE recognitions ADD COLUMN thumb TEXT NOT NULL DEFAULT ''")
		}
		if (!cols.has('client_id')) {
			db.exec('ALTER TABLE recognitions ADD COLUMN client_id TEXT')
		}
		db.exec(`
			CREATE UNIQUE INDEX IF NOT EXISTS idx_recognitions_client
			ON recognitions(user_id, client_id)
		`)
	}

	if (tableExists(db, 'feedbacks')) {
		const cols = getColumnSet(db, 'feedbacks')
		if (!cols.has('status')) {
			db.exec("ALTER TABLE feedbacks ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'")
		}
		if (!cols.has('admin_reply')) {
			db.exec("ALTER TABLE feedbacks ADD COLUMN admin_reply TEXT NOT NULL DEFAULT ''")
		}
		if (!cols.has('handled_at')) {
			db.exec('ALTER TABLE feedbacks ADD COLUMN handled_at INTEGER')
		}
	}

	if (tableExists(db, 'users')) {
		const cols = getColumnSet(db, 'users')
		if (!cols.has('status')) {
			db.exec('ALTER TABLE users ADD COLUMN status INTEGER NOT NULL DEFAULT 1')
		}
		if (!cols.has('device_id')) {
			db.exec("ALTER TABLE users ADD COLUMN device_id TEXT NOT NULL DEFAULT ''")
		}
		db.exec('CREATE INDEX IF NOT EXISTS idx_users_status ON users(status)')
	}

	if (tableExists(db, 'species')) {
		const cols = getColumnSet(db, 'species')
		if (!cols.has('status')) {
			db.exec('ALTER TABLE species ADD COLUMN status INTEGER NOT NULL DEFAULT 1')
		}
		if (!cols.has('sort_order')) {
			db.exec('ALTER TABLE species ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0')
		}
		if (!cols.has('is_recommend')) {
			db.exec('ALTER TABLE species ADD COLUMN is_recommend INTEGER NOT NULL DEFAULT 0')
		}
		db.exec('CREATE INDEX IF NOT EXISTS idx_species_status_sort ON species(status, sort_order ASC, id ASC)')
	}
}

/**
 * 校验全部已执行迁移的 SHA-256 指纹：禁止篡改或删除历史迁移文件。
 */
function verifyAppliedChecksums(db, files) {
	const applied = getAppliedMap(db)
	const fileByVersion = new Map(files.map((item) => [item.version, item]))

	for (const [version, record] of applied.entries()) {
		const file = fileByVersion.get(version)
		if (!file) {
			throw new Error(
				`[migrate] 已执行迁移 ${version} (${record.name}) 在磁盘上缺失，拒绝启动`
			)
		}
		if (file.checksum !== record.checksum) {
			throw new Error(
				`[migrate] 迁移文件 ${file.file} 校验失败（SHA-256 不一致，禁止修改已执行迁移）：` +
				`预期 ${record.checksum}，实际 ${file.checksum}`
			)
		}
	}
	return applied
}

function runMigrations(db, options = {}) {
	const migrationsDir = options.migrationsDir || MIGRATIONS_DIR
	const files = listMigrationFiles(migrationsDir)

	ensureMigrationsTable(db)
	const applied = verifyAppliedChecksums(db, files)

	const insertStmt = db.prepare(`
		INSERT INTO schema_migrations (version, name, checksum, applied_at, execution_ms)
		VALUES (?, ?, ?, ?, ?)
	`)

	const executed = []
	let skipped = 0

	for (const file of files) {
		if (applied.has(file.version)) {
			skipped += 1
			continue
		}

		const sql = fs.readFileSync(file.filePath, 'utf8')
		const startedAt = Date.now()
		db.exec('BEGIN')
		try {
			if (sql.trim()) {
				db.exec(sql)
			}
			const elapsed = Math.max(0, Date.now() - startedAt)
			insertStmt.run(file.version, file.name, file.checksum, Date.now(), elapsed)
			db.exec('COMMIT')
			executed.push({
				version: file.version,
				name: file.name,
				file: file.file,
				checksum: file.checksum,
				executionMs: elapsed
			})
		} catch (error) {
			try {
				db.exec('ROLLBACK')
			} catch (rollbackError) {}
			throw new Error(`[migrate] 执行 ${file.file} 失败：${(error && error.message) || error}`)
		}
	}

	ensureLegacyColumns(db)
	db.exec('PRAGMA user_version = 5')

	return {
		applied: executed,
		skipped,
		total: files.length
	}
}

function getMigrationStatus(db, options = {}) {
	const migrationsDir = options.migrationsDir || MIGRATIONS_DIR
	const files = listMigrationFiles(migrationsDir)

	ensureMigrationsTable(db)
	const applied = getAppliedMap(db)
	const fileVersions = new Set(files.map((item) => item.version))
	const rows = []
	let hasMismatch = false

	for (const file of files) {
		const record = applied.get(file.version)
		if (!record) {
			rows.push({
				version: file.version,
				name: file.name,
				file: file.file,
				status: 'pending',
				checksum: file.checksum,
				recordedChecksum: '',
				appliedAt: 0,
				executionMs: 0
			})
			continue
		}
		const matched = record.checksum === file.checksum
		if (!matched) hasMismatch = true
		rows.push({
			version: file.version,
			name: file.name,
			file: file.file,
			status: matched ? 'applied' : 'checksum_mismatch',
			checksum: file.checksum,
			recordedChecksum: record.checksum,
			appliedAt: record.appliedAt,
			executionMs: record.executionMs
		})
	}

	for (const [version, record] of applied.entries()) {
		if (fileVersions.has(version)) continue
		hasMismatch = true
		rows.push({
			version,
			name: record.name,
			file: `${version}_${record.name}.sql`,
			status: 'missing_file',
			checksum: '',
			recordedChecksum: record.checksum,
			appliedAt: record.appliedAt,
			executionMs: record.executionMs
		})
	}

	rows.sort((a, b) => a.version.localeCompare(b.version))
	return { rows, hasMismatch }
}

/**
 * 为老库建立基线记录（把 0001_v3_baseline.sql 登记进 schema_migrations 而不重复建表）。
 */
function baselineMigrations(db, options = {}) {
	const migrationsDir = options.migrationsDir || MIGRATIONS_DIR
	const files = listMigrationFiles(migrationsDir)
	if (!files.length) {
		return { baselined: [] }
	}

	ensureMigrationsTable(db)
	const applied = verifyAppliedChecksums(db, files)
	const baselineTarget = files.find((item) => item.version === '0001') || files[0]

	const baselined = []
	if (!applied.has(baselineTarget.version)) {
		db.prepare(`
			INSERT INTO schema_migrations (version, name, checksum, applied_at, execution_ms)
			VALUES (?, ?, ?, ?, 0)
		`).run(
			baselineTarget.version,
			baselineTarget.name,
			baselineTarget.checksum,
			Date.now()
		)
		baselined.push(baselineTarget.file)
	}

	ensureLegacyColumns(db)
	return { baselined }
}

function sanitizeSlug(text) {
	const cleaned = String(text || '')
		.trim()
		.toLowerCase()
		.replace(/\s+/g, '_')
		.replace(/[^a-z0-9_\u4e00-\u9fa5-]/g, '')
		.replace(/^_+|_+$/g, '')
	return cleaned || 'migration'
}

function createMigrationFile(description, options = {}) {
	const migrationsDir = options.migrationsDir || MIGRATIONS_DIR
	if (!fs.existsSync(migrationsDir)) {
		fs.mkdirSync(migrationsDir, { recursive: true })
	}
	const files = listMigrationFiles(migrationsDir)
	const maxNum = files.reduce((max, item) => Math.max(max, item.numericVersion), 0)
	const nextVersion = String(maxNum + 1).padStart(4, '0')
	const slug = sanitizeSlug(description)
	const fileName = `${nextVersion}_${slug}.sql`
	const filePath = path.join(migrationsDir, fileName)
	const title = String(description || slug).replace(/[\r\n]+/g, ' ').trim()

	const template = [
		`-- Migration ${nextVersion}: ${title}`,
		`-- Created at: ${new Date().toISOString()}`,
		'',
		'-- 在此编写幂等 SQL（DDL / DML），切勿修改已执行的旧迁移文件。',
		''
	].join('\n')

	fs.writeFileSync(filePath, template, 'utf8')
	return { version: nextVersion, file: fileName, filePath }
}

function openCliDb() {
	const dbPath = process.env.DB_PATH || config.DB_PATH
	if (dbPath !== ':memory:') {
		fs.mkdirSync(path.dirname(dbPath), { recursive: true })
	}
	const db = new DatabaseSync(dbPath)
	db.exec('PRAGMA journal_mode = WAL')
	db.exec('PRAGMA foreign_keys = ON')
	return { db, dbPath }
}

function printOut(line) {
	process.stdout.write(String(line) + '\n')
}

function printErr(line) {
	process.stderr.write(String(line) + '\n')
}

function runCli(argv = process.argv.slice(2)) {
	const cmd = String(argv[0] || 'status').trim().toLowerCase()

	if (cmd === 'create') {
		const desc = argv.slice(1).join(' ').trim()
		if (!desc) {
			printErr('[migrate] 用法: node server/scripts/migrate.js create "<说明>"')
			process.exitCode = 1
			return
		}
		const created = createMigrationFile(desc)
		printOut(`[migrate] 已创建迁移脚本: ${created.filePath}`)
		return
	}

	const { db, dbPath } = openCliDb()
	try {
		if (cmd === 'status') {
			const status = getMigrationStatus(db)
			printOut(`[migrate] database: ${dbPath}`)
			for (const item of status.rows) {
				const shortHash = item.checksum ? item.checksum.slice(0, 12) : 'missing'
				printOut(`  - ${item.version} (${item.file}) [${item.status}] sha256=${shortHash}`)
			}
			if (status.hasMismatch) {
				printErr('[migrate] 警告：检测到已执行迁移的 SHA-256 校验不一致或文件缺失')
				process.exitCode = 1
			}
			return
		}

		if (cmd === 'up') {
			const res = runMigrations(db)
			printOut(`[migrate] database: ${dbPath}`)
			printOut(`[migrate] 完成：新执行 ${res.applied.length} 项，跳过 ${res.skipped} 项（共 ${res.total} 项）`)
			for (const item of res.applied) {
				printOut(`  + ${item.file} (${item.executionMs}ms) sha256=${item.checksum.slice(0, 12)}`)
			}
			return
		}

		if (cmd === 'baseline') {
			const res = baselineMigrations(db)
			printOut(`[migrate] database: ${dbPath}`)
			printOut(
				res.baselined.length
					? `[migrate] 已建立基线记录: ${res.baselined.join(', ')}`
					: '[migrate] 基线记录已存在且校验通过，无需重复登记'
			)
			return
		}

		printErr('[migrate] 不支持的子命令：' + cmd)
		printErr('[migrate] 可用子命令：status | up | create "<说明>" | baseline')
		process.exitCode = 1
	} catch (error) {
		printErr((error && error.message) || String(error))
		process.exitCode = 1
	} finally {
		db.close()
	}
}

if (require.main === module) {
	runCli()
}

module.exports = {
	MIGRATIONS_DIR,
	computeChecksum,
	listMigrationFiles,
	ensureMigrationsTable,
	ensureLegacyColumns,
	verifyAppliedChecksums,
	runMigrations,
	getMigrationStatus,
	baselineMigrations,
	createMigrationFile
}
