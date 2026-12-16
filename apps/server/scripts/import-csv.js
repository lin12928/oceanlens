const fs = require('node:fs')
const path = require('node:path')
const { parseArgs } = require('node:util')

const monorepoDataDir = path.resolve(__dirname, '..', '..', '..', 'data')
const defaultSeedDir = fs.existsSync(monorepoDataDir) ? monorepoDataDir : path.join(__dirname, '..', 'data-seeds')
const libraryDir = fs.existsSync(monorepoDataDir) ? monorepoDataDir : path.join(__dirname, '..', 'seed')
const spotsFile = 'coastal_spots.csv'
const guidesFile = 'spot_guides.csv'
const spotColumns = [
	'name', 'category', 'district', 'lng', 'lat', 'address', 'open_time', 'tide_tip',
	'image', 'summary', 'description', 'biome_key', 'related_species_ids', 'status',
	'is_recommend', 'sort_order'
]
const guideColumns = ['spot_name', 'title', 'content', 'source', 'sort_order']
const biomeKeys = new Set(['intertidal', 'coral_reef', 'kelp_forest', 'pelagic', 'polar_deep'])
const deliverySpots = [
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

function parseCsv(text, filename = 'CSV') {
	const input = text.replace(/^\uFEFF/u, '')
	const rows = []
	let fields = []
	let field = ''
	let state = 'start'
	let line = 1
	let rowLine = 1

	function finishField() {
		fields.push(field)
		field = ''
		state = 'start'
	}

	function finishRow() {
		finishField()
		rows.push({ line: rowLine, fields })
		fields = []
	}

	// 引号内的逗号与换行属于字段内容。结束引号后只接受分隔符或记录结束。
	for (let i = 0; i < input.length; i += 1) {
		const char = input[i]
		const newline = char === '\r' && input[i + 1] === '\n' ? '\r\n' : char
		const isNewline = char === '\r' || char === '\n'
		if (char === '\0') throw new Error(filename + ':' + line + ' 含有空字节')
		if (state === 'quoted') {
			if (char === '"' && input[i + 1] === '"') {
				field += '"'
				i += 1
			} else if (char === '"') {
				state = 'closed'
			} else {
				field += newline
			}
		} else if (char === ',') {
			finishField()
		} else if (isNewline) {
			finishRow()
			rowLine = line + 1
		} else if (state === 'start' && char === '"') {
			state = 'quoted'
		} else if (state === 'closed' || char === '"') {
			throw new Error(filename + ':' + line + ' 引号位置不合法')
		} else {
			state = 'plain'
			field += char
		}
		if (isNewline) {
			line += 1
			i += newline.length - 1
		}
	}

	if (state === 'quoted') throw new Error(filename + ':' + rowLine + ' 引号未闭合')
	if (fields.length || state !== 'start') finishRow()
	return rows
}

function readRows(seedDir, filename, columns) {
	const bytes = fs.readFileSync(path.join(seedDir, filename))
	let decoded
	try {
		decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
	} catch (error) {
		throw new Error(filename + ' 必须是有效的 UTF-8 文件', { cause: error })
	}
	const [header, ...records] = parseCsv(decoded, filename)
	if (!header || header.fields.length !== columns.length ||
		!columns.every((name, index) => name === header.fields[index])) {
		throw new Error(filename + ':1 表头必须为 ' + columns.join(','))
	}
	if (!records.length) throw new Error(filename + ' 缺少数据行')
	return records.map(({ line, fields }) => {
		if (fields.length !== columns.length) {
			throw new Error(filename + ':' + line + ' 列数应为 ' + columns.length + '，实得 ' + fields.length)
		}
		return { line, values: Object.fromEntries(columns.map((name, i) => [name, fields[i]])) }
	})
}

function requireText(row, key, fail) {
	if (!row[key].trim()) fail(key + ' 不能为空')
	return row[key]
}

function requireKey(row, key, fail) {
	const value = requireText(row, key, fail)
	if (value !== value.trim()) fail(key + ' 不允许首尾空白')
	return value
}

function requireCoordinate(row, key, [min, max], fail) {
	const number = Number(row[key])
	if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/u.test(row[key]) || number < min || number > max) {
		fail(key + ' 必须为 [' + min + ', ' + max + '] 内的十进制数')
	}
	return number
}

function requireInteger(value, field, min, max, fail) {
	const number = Number(value)
	if (!/^-?\d+$/u.test(value) || !Number.isSafeInteger(number) || number < min || number > max) {
		fail(field + ' 必须为 [' + min + ', ' + max + '] 内的整数')
	}
	return number
}

function readSeedData(seedDir = defaultSeedDir, { strictDelivery = false } = {}) {
	const speciesSeed = JSON.parse(fs.readFileSync(path.join(libraryDir, 'species.json'), 'utf8'))
	const speciesIds = new Set(speciesSeed.map(item => item.id))
	const images = new Set(speciesSeed.flatMap(item =>
		(item.images || []).flatMap(image => [image.large, image.thumb].filter(Boolean))
	))
	const guideTitlesBySpot = new Map()
	const lngBounds = strictDelivery ? [117, 121] : [115, 125]
	const latBounds = strictDelivery ? [23, 27.5] : [20, 30]
	const spots = readRows(seedDir, spotsFile, spotColumns).map(({ line, values }) => {
		const fail = message => { throw new Error(spotsFile + ':' + line + ' ' + message) }
		const name = requireKey(values, 'name', fail)
		if (guideTitlesBySpot.has(name)) fail('观察点名称重复：' + name)
		guideTitlesBySpot.set(name, new Set())
		for (const key of ['category', 'district']) requireText(values, key, fail)

		const lng = requireCoordinate(values, 'lng', lngBounds, fail)
		const lat = requireCoordinate(values, 'lat', latBounds, fail)
		if (strictDelivery || values.image) {
			const match = /^\/media\/([\w-]+\.jpg)$/u.exec(values.image)
			if (!match || !images.has(match[1]) ||
				!fs.statSync(path.join(libraryDir, 'media', match[1]), { throwIfNoEntry: false })?.isFile()) {
				fail('image 必须引用物种种子中存在的 /media/*.jpg 文件')
			}
		}
		if (!biomeKeys.has(values.biome_key)) fail('biome_key 不在约定枚举中')

		const ids = values.related_species_ids ? values.related_species_ids.split('|').map(value =>
			requireInteger(value, 'related_species_ids', 1, Number.MAX_SAFE_INTEGER, fail)
		) : []
		if ((strictDelivery && !ids.length) || ids.some(id => !speciesIds.has(id))) {
			fail('related_species_ids 必须引用真实物种 ID')
		}
		if (new Set(ids).size !== ids.length) fail('related_species_ids 含重复 ID')
		const status = requireInteger(values.status, 'status', 0, 1, fail)
		const is_recommend = requireInteger(values.is_recommend, 'is_recommend', 0, 1, fail)
		const sort_order = requireInteger(values.sort_order, 'sort_order', Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, fail)
		return { ...values, lng, lat, related_species_json: JSON.stringify(ids), status, is_recommend, sort_order }
	})

	const guides = readRows(seedDir, guidesFile, guideColumns).map(({ line, values }) => {
		const fail = message => { throw new Error(guidesFile + ':' + line + ' ' + message) }
		const titles = guideTitlesBySpot.get(requireKey(values, 'spot_name', fail))
		if (!titles) fail('spot_name 未命中观察点：' + values.spot_name)
		const title = requireKey(values, 'title', fail)
		if (titles.has(title)) fail('同观察点的讲解词标题重复：' + title)
		titles.add(title)
		requireText(values, 'content', fail)
		requireText(values, 'source', fail)
		const sort_order = requireInteger(values.sort_order, 'sort_order', Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, fail)
		return { ...values, sort_order }
	})

	if (strictDelivery) {
		if (spots.length !== deliverySpots.length) throw new Error(spotsFile + ' 必须恰好提交 12 处观察点')
		if (guides.length < 25) throw new Error(guidesFile + ' 至少需要 25 篇讲解词')
		for (const [index, name] of deliverySpots.entries()) {
			const titles = guideTitlesBySpot.get(name)
			const minimum = index === 0 ? 3 : 2
			if (!titles) throw new Error(spotsFile + ' 缺少必交观察点：' + name)
			if (titles.size < minimum) throw new Error(guidesFile + ' 中 ' + name + ' 至少需要 ' + minimum + ' 篇讲解词')
		}
	}
	return { spots, guides }
}

function importSeedData(db, { spots, guides }) {
	// 先取得写事务再判重，让同时启动的两次导入按同一份已提交数据依次执行。
	db.exec('BEGIN IMMEDIATE')
	try {
		const findSpot = db.prepare('SELECT id FROM coastal_spots WHERE name = ?')
		const insertSpot = db.prepare(`
			INSERT INTO coastal_spots (
				name, category, district, lng, lat, address, open_time, tide_tip,
				image, summary, description, biome_key, related_species_json, status, is_recommend, sort_order,
				created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`)
		const findGuide = db.prepare('SELECT id FROM spot_guides WHERE spot_id = ? AND title = ?')
		const insertGuide = db.prepare(`
			INSERT INTO spot_guides (spot_id, title, content, source, sort_order, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?)
		`)
		const spotIds = new Map()
		const now = Date.now()
		const result = { spotsInserted: 0, spotsSkipped: 0, guidesInserted: 0, guidesSkipped: 0 }
		for (const spot of spots) {
			const existing = findSpot.get(spot.name)
			if (existing) {
				spotIds.set(spot.name, existing.id)
				result.spotsSkipped += 1
				continue
			}
			const inserted = insertSpot.run(
				spot.name, spot.category, spot.district, spot.lng, spot.lat, spot.address, spot.open_time,
				spot.tide_tip, spot.image, spot.summary, spot.description, spot.biome_key, spot.related_species_json,
				spot.status, spot.is_recommend, spot.sort_order, now, now
			)
			spotIds.set(spot.name, inserted.lastInsertRowid)
			result.spotsInserted += 1
		}
		for (const guide of guides) {
			const spotId = spotIds.get(guide.spot_name)
			if (spotId === undefined) throw new Error('未建立观察点 ID 映射：' + guide.spot_name)
			if (findGuide.get(spotId, guide.title)) {
				result.guidesSkipped += 1
				continue
			}
			insertGuide.run(spotId, guide.title, guide.content, guide.source, guide.sort_order, now, now)
			result.guidesInserted += 1
		}
		db.exec('COMMIT')
		return result
	} catch (error) {
		if (db.isTransaction) db.exec('ROLLBACK')
		throw error
	}
}

function runCli() {
	const { values } = parseArgs({
		options: {
			'validate-only': { type: 'boolean' },
			'seed-dir': { type: 'string' },
			db: { type: 'string' }
		}
	})
	for (const option of ['db', 'seed-dir']) {
		if (Object.hasOwn(values, option) && !values[option].trim()) {
			throw new Error('--' + option + ' 需要非空路径')
		}
	}
	const validateOnly = values['validate-only']
	const data = readSeedData(values['seed-dir'], { strictDelivery: validateOnly })
	if (validateOnly) {
		process.stdout.write('[import-csv] 验真通过：' + data.spots.length + ' 处观察点，' + data.guides.length + ' 篇讲解词。未连接数据库。\n')
		return
	}

	const { resolveDatabasePath } = require('./verify-db')
	const dbPath = resolveDatabasePath(values.db)
	if (!fs.statSync(dbPath, { throwIfNoEntry: false })?.isFile()) {
		throw new Error('数据库文件不存在，请先执行 migrate.js up：' + dbPath)
	}
	const { DatabaseSync } = require('node:sqlite')
	const db = new DatabaseSync(dbPath, { enableForeignKeyConstraints: true, timeout: 5000 })
	try {
		const result = importSeedData(db, data)
		process.stdout.write('[import-csv] 导入完成 ' + JSON.stringify(result) + '\n')
	} finally {
		db.close()
	}
}

if (require.main === module) {
	try {
		runCli()
	} catch (error) {
		process.stderr.write('[import-csv] ' + error.message + '\n')
		process.exitCode = 1
	}
}

module.exports = { parseCsv, readSeedData, importSeedData }
