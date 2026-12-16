const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const {
	appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync
} = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { after, test } = require('node:test')

// 配置模块加载时会读取或创建密钥文件，因此在加载前把所有数据路径指向临时目录。
const configDir = mkdtempSync(join(tmpdir(), 'oceanlens-core-config-'))
process.env.DATA_DIR = configDir
process.env.DB_PATH = join(configDir, 'default.db')
after(() => rmSync(configDir, { recursive: true, force: true }))

const core = require('../core/db-core')
const { MIGRATIONS_DIR, listMigrationFiles, runMigrations, getMigrationStatus } = require('../scripts/migrate')

function tempDb(t, useCore = false) {
	const dir = mkdtempSync(join(tmpdir(), 'oceanlens-core-test-'))
	const dbPath = join(dir, 'test.db')
	let db
	t.after(() => {
		try {
			if (useCore) core.close()
			else db?.close()
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
	db = useCore ? core.init(dbPath) : new DatabaseSync(dbPath)
	return { dir, db, dbPath }
}

function runScript(name, args, env = process.env) {
	return execFileSync(process.execPath, [join(__dirname, '..', 'scripts', name), ...args], {
		encoding: 'utf8',
		env,
		timeout: 10_000
	})
}

const migrationRows = (db) => db.prepare('SELECT * FROM schema_migrations ORDER BY version').all()

test('迁移 CLI status/up 报告待执行与已执行，落盘的 SHA-256 与源文件一致，第二次 up 保留迁移记录', (t) => {
	const { dir, db, dbPath } = tempDb(t)
	const env = { ...process.env, DATA_DIR: dir, DB_PATH: dbPath }
	const files = listMigrationFiles()
	assert.ok(files.some(({ version }) => version === '0001'))
	assert.ok(files.some(({ version }) => version === '0002'))

	const pending = runScript('migrate.js', ['status'], env)
	assert.equal((pending.match(/\[pending\]/g) ?? []).length, files.length)
	assert.equal(migrationRows(db).length, 0)

	const first = runScript('migrate.js', ['up'], env)
	assert.ok(first.includes('新执行 ' + files.length + ' 项，跳过 0 项'))
	const recorded = migrationRows(db)
	assert.equal(recorded.length, files.length)
	for (const [index, file] of files.entries()) {
		const row = recorded[index]
		assert.equal(row.version, file.version)
		assert.equal(row.name, file.name)
		assert.equal(row.checksum, createHash('sha256').update(readFileSync(file.filePath)).digest('hex'))
		assert.ok(row.applied_at > 0)
		assert.ok(Number.isInteger(row.execution_ms) && row.execution_ms >= 0)
	}

	const applied = runScript('migrate.js', ['status'], env)
	assert.equal((applied.match(/\[applied\]/g) ?? []).length, files.length)
	assert.doesNotMatch(applied, /\[pending\]/)
	const second = runScript('migrate.js', ['up'], env)
	assert.ok(second.includes('新执行 0 项，跳过 ' + files.length + ' 项'))
	assert.deepEqual(migrationRows(db), recorded)
	assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type = 'table' AND name = 'coastal_spots'").get().n, 1)
})

test('篡改已执行迁移的临时副本后，status 报 SHA-256 不一致，up 拒绝且保留原迁移记录', (t) => {
	const { dir, db } = tempDb(t)
	const migrationsDir = join(dir, 'migrations')
	cpSync(MIGRATIONS_DIR, migrationsDir, { recursive: true })
	const options = { migrationsDir }
	runMigrations(db, options)
	const before = migrationRows(db)
	const original = listMigrationFiles(migrationsDir).find(({ version }) => version === '0001')
	assert.ok(original)
	appendFileSync(original.filePath, '\n-- 本用例临时文件中的字节变动\n')

	const status = getMigrationStatus(db, options)
	assert.equal(status.hasMismatch, true)
	const changed = status.rows.find(({ version }) => version === original.version)
	assert.equal(changed.status, 'checksum_mismatch')
	assert.equal(changed.recordedChecksum, original.checksum)
	assert.equal(changed.checksum, createHash('sha256').update(readFileSync(original.filePath)).digest('hex'))
	assert.notEqual(changed.checksum, original.checksum)
	assert.throws(() => runMigrations(db, options), /0001.*SHA-256/)
	assert.deepEqual(migrationRows(db), before)
})

test('单个迁移中途失败时回滚该迁移的 DDL 和数据，并保留前一版本', (t) => {
	const { dir, db } = tempDb(t)
	const migrationsDir = join(dir, 'migrations')
	mkdirSync(migrationsDir)
	writeFileSync(join(migrationsDir, '0001_marker.sql'), [
		'CREATE TABLE migration_marker (id INTEGER PRIMARY KEY);',
		'INSERT INTO migration_marker (id) VALUES (1);'
	].join('\n'))
	writeFileSync(join(migrationsDir, '0002_failure.sql'), [
		'CREATE TABLE partial_table (id INTEGER PRIMARY KEY);',
		'INSERT INTO migration_marker (id) VALUES (2);',
		'INSERT INTO migration_marker (id) VALUES (1);'
	].join('\n'))

	assert.throws(() => runMigrations(db, { migrationsDir }), /0002_failure\.sql.*UNIQUE constraint failed/)
	assert.deepEqual(migrationRows(db).map(({ version }) => version), ['0001'])
	assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'partial_table'").get(), undefined)
	assert.deepEqual(db.prepare('SELECT id FROM migration_marker').all().map(({ id }) => id), [1])
})

function transactionFixture(t) {
	const { db } = tempDb(t, true)
	db.exec('CREATE TABLE tx_test (value TEXT NOT NULL)')
	return {
		insert: (value) => db.prepare('INSERT INTO tx_test (value) VALUES (?)').run(value),
		values: () => db.prepare('SELECT value FROM tx_test ORDER BY rowid').all().map(({ value }) => value)
	}
}

test('事务提交后写入可见，返回值透传，事务深度恢复', (t) => {
	const { insert, values } = transactionFixture(t)
	const result = { inserted: true }
	assert.equal(core.isInTransaction(), false)
	assert.equal(core.transaction(() => {
		assert.equal(core.isInTransaction(), true)
		assert.equal(core.getTxDepth(), 1)
		insert('已提交')
		return result
	}), result)
	assert.deepEqual(values(), ['已提交'])
	assert.equal(core.getTxDepth(), 0)
})

test('事务回调异常后回滚所有写入并保留原异常，连接随后仍可正常提交', (t) => {
	const { insert, values } = transactionFixture(t)
	const reason = new Error('用例主动中断')
	insert('事务前的记录')
	assert.throws(() => core.transaction(() => {
		insert('临时写入一')
		insert('临时写入二')
		throw reason
	}), (error) => error === reason)
	assert.deepEqual(values(), ['事务前的记录'])
	assert.equal(core.isInTransaction(), false)
	core.transaction(() => insert('后续写入'))
	assert.deepEqual(values(), ['事务前的记录', '后续写入'])
})

test('禁止嵌套事务，内层回调零执行且外层回滚，随后可正常提交', (t) => {
	const { insert, values } = transactionFixture(t)
	let reachedInner = false
	assert.throws(() => core.transaction(() => {
		insert('外层尚未提交')
		core.transaction(() => {
			reachedInner = true
			insert('内层')
		})
	}), /不允许嵌套/)
	assert.equal(reachedInner, false)
	assert.deepEqual(values(), [])
	assert.equal(core.getTxDepth(), 0)
	core.transaction(() => insert('出错后'))
	assert.deepEqual(values(), ['出错后'])
})

test('同步事务拒绝 Promise 返回值并回滚已经执行的写入', (t) => {
	const { insert, values } = transactionFixture(t)
	assert.throws(() => core.transaction(() => {
		insert('等待异步结果')
		return Promise.resolve()
	}), /不支持 async/)
	assert.deepEqual(values(), [])
	assert.equal(core.getTxDepth(), 0)
})

const spotHeaders = 'name,category,district,lng,lat,address,open_time,tide_tip,image,summary,description,biome_key,related_species_ids,status,is_recommend,sort_order'
const guideHeaders = 'spot_name,title,content,source,sort_order'
const spotName = '临时, "礁石"观察点'
const description = '第一行，有说明\r\n第二行带 "引号"'

function writeCsv(name, headers, rows) {
	const entries = rows.map((row) => row.map((cell) => '"' + String(cell).replaceAll('"', '""') + '"').join(','))
	writeFileSync(name, '\uFEFF' + [headers, ...entries].join('\r\n') + '\r\n')
}

function writeSeedFixture(dir, { spots = [spotName, '临时潮滩'], coordinate = [118.674, 24.957], orphan = false } = {}) {
	const seedDir = join(dir, 'csv')
	mkdirSync(seedDir)
	writeCsv(join(seedDir, 'coastal_spots.csv'), spotHeaders, spots.map((name, index) => [
		name, '海湾礁石', '泉州洛江', ...coordinate, '临时地址', '视现场管理', '留意潮汐',
		'/media/1-1.jpg', '合成验收摘要', description, 'intertidal', '1|2', 1, 0, index
	]))
	const guides = spots.flatMap((name) => [
		[orphan ? '未登记观察点' : name, '相同讲解词标题', description, '合成验收资料', 1],
		[name, '另一篇讲解词', description, '合成验收资料', 2]
	])
	if (spots.length === 12) guides.push([spots[0], '第三篇讲解词', description, '合成验收资料', 3])
	writeCsv(join(seedDir, 'spot_guides.csv'), guideHeaders, guides)
	return seedDir
}

function importCsv(seedDir, dbPath, ...options) {
	return runScript('import-csv.js', ['--seed-dir', seedDir, '--db', dbPath, ...options])
}

function spawnScript(name, args) {
	const result = spawnSync(process.execPath, [join(__dirname, '..', 'scripts', name), ...args], {
		encoding: 'utf8',
		timeout: 10_000
	})
	assert.ifError(result.error)
	assert.equal(result.signal, null)
	return result
}

test('CSV CLI 处理 BOM、逗号、引号和多行字段，按观察点和讲解词标题两次幂等导入', (t) => {
	const { dir, db, dbPath } = tempDb(t)
	runMigrations(db)
	const seedDir = writeSeedFixture(dir)
	importCsv(seedDir, dbPath)
	const spots = db.prepare('SELECT * FROM coastal_spots ORDER BY id').all()
	const guides = db.prepare('SELECT * FROM spot_guides ORDER BY id').all()
	assert.equal(spots.length, 2)
	assert.equal(guides.length, 4)
	assert.equal(spots[0].name, spotName)
	assert.equal(spots[0].description, description)
	assert.deepEqual(JSON.parse(spots[0].related_species_json), [1, 2])
	assert.equal(guides[0].content, description)
	assert.deepEqual(guides.filter(({ title }) => title === '相同讲解词标题').map(({ spot_id }) => spot_id),
		spots.map(({ id }) => id))

	importCsv(seedDir, dbPath)
	assert.deepEqual(db.prepare('SELECT * FROM coastal_spots ORDER BY id').all(), spots)
	assert.deepEqual(db.prepare('SELECT * FROM spot_guides ORDER BY id').all(), guides)
	assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])

	const verification = runScript('verify-db.js', ['--db', dbPath])
	assert.match(verification, /schema_migrations：存在，行数 [1-9]\d*/)
	assert.match(verification, /coastal_spots：存在，行数 2\b/)
	assert.match(verification, /spot_guides：存在，行数 4\b/)
})

test('讲解词写入中途失败时，观察点和此前写入的讲解词一起回滚', (t) => {
	const { dir, db, dbPath } = tempDb(t)
	runMigrations(db)
	const seedDir = writeSeedFixture(dir)
	db.exec("CREATE TRIGGER stop_second_guide BEFORE INSERT ON spot_guides WHEN NEW.sort_order = 2 BEGIN SELECT RAISE(ABORT, 'fixture stop'); END")
	const result = spawnScript('import-csv.js', ['--seed-dir', seedDir, '--db', dbPath])
	assert.equal(result.status, 1)
	assert.match(result.stderr, /fixture stop/)
	assert.equal(db.prepare('SELECT count(*) AS n FROM coastal_spots').get().n, 0)
	assert.equal(db.prepare('SELECT count(*) AS n FROM spot_guides').get().n, 0)
})

const deliverySpotNames = [
	'泉州洛阳桥红树林滩涂',
	'石狮六胜塔与石湖古港礁石带',
	'丰泽蟳埔蚵壳厝滩涂',
	'惠安崇武古城海岸潮间带',
	'晋江围头湾浅海生态区',
	'泉州湾河口湿地自然保护区',
	'厦门五缘湾红树林湿地',
	'厦门鼓浪屿西南礁石潮间带',
	'平潭坛南湾蓝眼泪观察点',
	'平潭东庠岛潮间带礁石滩',
	'宁德霞浦北岐滩涂湿地',
	'漳州东山岛马銮湾海草床'
]

test('验真模式接受符合校验规则的合成整批数据，而且无需打开 DB', (t) => {
	const { dir } = tempDb(t)
	const seedDir = writeSeedFixture(dir, { spots: deliverySpotNames })
	const unavailableDb = join(dir, 'uncreated', 'offline.db')
	importCsv(seedDir, unavailableDb, '--validate-only')
	assert.equal(existsSync(join(dir, 'uncreated')), false)
})

test('验真模式拒绝经纬度颠倒，错误指出坐标列，未接触 DB 路径', (t) => {
	const { dir } = tempDb(t)
	const seedDir = writeSeedFixture(dir, { spots: deliverySpotNames, coordinate: [24.957, 118.674] })
	const unavailableDb = join(dir, 'uncreated', 'offline.db')
	const result = spawnScript('import-csv.js', ['--validate-only', '--seed-dir', seedDir, '--db', unavailableDb])
	assert.equal(result.status, 1)
	assert.match(result.stderr, /lng|经度/)
	assert.equal(existsSync(join(dir, 'uncreated')), false)
})

test('验真模式拒绝讲解词引用的观察点从未在 CSV 中登记', (t) => {
	const { dir } = tempDb(t)
	const seedDir = writeSeedFixture(dir, { spots: deliverySpotNames, orphan: true })
	const unavailableDb = join(dir, 'uncreated', 'offline.db')
	const result = spawnScript('import-csv.js', ['--validate-only', '--seed-dir', seedDir, '--db', unavailableDb])
	assert.equal(result.status, 1)
	assert.match(result.stderr, /spot_guides\.csv/)
	assert.match(result.stderr, /未登记观察点|spot_name/)
	assert.equal(existsSync(join(dir, 'uncreated')), false)
})

test('验库 CLI 为缺失表返回非零并列出表名，遇到不存在的数据库也不创建文件', (t) => {
	const { dbPath, dir } = tempDb(t)
	const missingTables = spawnScript('verify-db.js', ['--db', dbPath])
	assert.equal(missingTables.status, 1)
	assert.match(missingTables.stdout, /schema_migrations：缺失/)
	assert.match(missingTables.stdout, /coastal_spots：缺失/)

	const absentDb = join(dir, 'missing.db')
	const missingDb = spawnScript('verify-db.js', ['--db', absentDb])
	assert.equal(missingDb.status, 1)
	assert.match(missingDb.stderr, /数据库文件不存在/)
	assert.equal(existsSync(absentDb), false)
})
