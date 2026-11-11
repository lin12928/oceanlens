const fs = require('node:fs')
const path = require('node:path')
const config = require('../config')
const db = require('./db')

/**
 * 海洋生物知识库的内存视图。
 * - 启动导入种子后首次访问时建立索引，之后只读；
 * - 负责名称/别名匹配、物种序列化与问答知识提示词拼装。
 */

const PLACEHOLDER_IMAGE = '/static/species/placeholder-1.png'

const IUCN_LEVELS = [
	['CR', '极危'],
	['EN', '濒危'],
	['VU', '易危'],
	['NT', '近危'],
	['LC', '无危'],
	['DD', '数据缺乏'],
	['NE', '未评估']
]

const HOT_SPECIES = ['宽吻海豚', '蓝鲸', '中华白海豚', '虎鲸', '大白鲨', '绿海龟']
const LOCAL_SPECIES = ['中华白海豚', '中国鲎', '厦门文昌鱼', '大黄鱼', '大弹涂鱼', '锯缘青蟹']

/** 四生境生态分区 */
const HABITAT_ZONES = [
	{ key: 'intertidal', name: '潮间带与滩涂', icon: 'beach', desc: '礁石、泥滩、红树林与赶海常见生物' },
	{ key: 'coastal_air', name: '滨海湿地与海空', icon: 'bird', desc: '海岸飞鸟、湿地水禽与海岛繁殖鸟类' },
	{ key: 'reef_shallow', name: '珊瑚礁与浅海', icon: 'coral', desc: '珊瑚礁群落、海草床与近岸浅海生物' },
	{ key: 'pelagic_deep', name: '远洋与深海', icon: 'wave', desc: '大洋巡游巨兽、中深层鱼类与深海奇观' }
]
const ZONE_MAP = {}
HABITAT_ZONES.forEach((zone) => { ZONE_MAP[zone.key] = zone })

const COASTAL_NAMES = new Set(['海鬣蜥', '湾鳄'])
const INTERTIDAL_NAMES = new Set([
	'中国鲎', '大弹涂鱼', '红鳍东方鲀', '暗纹东方鲀', '鲻', '秋茄', '坛紫菜', '石莼', '羊栖菜', '黄海葵', '绿海葵'
])
const REEF_OVERRIDES = new Set(['大砗磲', '锦绣龙虾'])
const PELAGIC_OVERRIDES = new Set(['南极磷虾'])
const REEF_RAYS = new Set(['赤魟', '日本单鳍电鳐', '纳氏鹞鲼'])
const PELAGIC_NAMES = new Set([
	'带鱼', '太平洋蓝鳍金枪鱼', '黄鳍金枪鱼', '雨伞旗鱼', '剑鱼', '翻车鲀', '银鲳', '鳓',
	'远东拟沙丁鱼', '日本鳀', '卵形鲳鲹', '军曹鱼', '大王乌贼', '南极磷虾'
])

/** 接触安全等级 */
const SAFETY_LEVELS = {
	danger: {
		level: 'danger',
		label: '高危 · 严禁触碰或自行食用',
		tip: '具刺丝囊毒素、神经毒素或强攻击性，野外切勿徒手触碰或捕捞食用。'
	},
	caution: {
		level: 'caution',
		label: '留意 · 具硬刺、锐壳或强螯',
		tip: '外壳锋利或具棘刺、强力螯足，赶海观察时请勿徒手抓握，避免划伤或夹伤。'
	},
	safe: {
		level: 'safe',
		label: '生态保护 · 请保持距离文明观察',
		tip: '观察时请勿投喂、追逐或破坏其栖息微生境，共同守护蔚蓝海岸。'
	}
}
const DANGER_NAMES = new Set([
	'箱水母', '僧帽水母', '狮鬃水母', '紫海刺水母', '海月水母', '灯塔水母',
	'红鳍东方鲀', '暗纹东方鲀', '蓝环章鱼', '青环海蛇',
	'赤魟', '日本单鳍电鳐', '纳氏鹞鲼', '大白鲨', '虎鲨'
])
const CAUTION_NAMES = new Set([
	'紫海胆', '马粪海胆', '冠海胆', '中国鲎', '三疣梭子蟹', '锯缘青蟹', '寄居蟹',
	'口虾蛄', '藤壶', '福建牡蛎', '鹿角珊瑚'
])
const CAUTION_PATTERN = /海胆|鲎|蟹|虾蛄|藤壶|牡蛎|珊瑚|海葵|砗磲/

/** 常见俗称/泛称 → 本库中文名；目标不存在时自动忽略。 */
const EXTRA_SYNONYMS = {
	'海鸥': '银鸥',
	'白鹭': '白鹭',
	'琵鹭': '黑脸琵鹭',
	'黑面琵鹭': '黑脸琵鹭',
	'燕鸥': '大凤头燕鸥',
	'企鹅': '帝企鹅',
	'海鹦': '北极海鹦',
	'信天翁': '黑背信天翁',
	'鲣鸟': '蓝脚鲣鸟',
	'寄居蟹': '寄居蟹',
	'藤壶': '藤壶',
	'珊瑚': '鹿角珊瑚',
	'海葵': '黄海葵',
	'跳跳鱼': '大弹涂鱼',
	'弹涂鱼': '大弹涂鱼',
	'马蹄蟹': '中国鲎',
	'鲎': '中国鲎',
	'中华鲎': '中国鲎',
	'小丑鱼': '眼斑双锯鱼',
	'皮皮虾': '口虾蛄',
	'虾蛄': '口虾蛄',
	'红树': '秋茄',
	'红树林': '秋茄',
	'生蚝': '福建牡蛎',
	'海蛎': '福建牡蛎',
	'海蛎子': '福建牡蛎',
	'花蛤': '文蛤',
	'蛤蜊': '文蛤',
	'鲍鱼': '皱纹盘鲍',
	'扇贝': '虾夷扇贝',
	'贻贝': '紫贻贝',
	'紫菜': '坛紫菜',
	'海草': '大叶藻',
	'海胆': '紫海胆',
	'海星': '蓝指海星',
	'海参': '仿刺参',
	'章鱼': '真蛸',
	'乌贼': '曼氏无针乌贼',
	'鱿鱼': '太平洋褶柔鱼',
	'水母': '海月水母',
	'鲸鱼': '蓝鲸',
	'鲨鱼': '大白鲨',
	'海豚': '宽吻海豚',
	'梭子蟹': '三疣梭子蟹',
	'青蟹': '锯缘青蟹',
	'文昌鱼': '厦门文昌鱼'
}

let index = null

function mediaDir() {
	return path.join(config.SEED_DIR, 'media')
}

function mediaExists(filename) {
	if (!filename) return false
	try {
		return fs.existsSync(path.join(mediaDir(), String(filename)))
	} catch (error) {
		return false
	}
}

function safeArray(json) {
	try {
		const value = JSON.parse(json)
		return Array.isArray(value) ? value.map(String) : []
	} catch (error) {
		return []
	}
}

function parseRow(row) {
	if (!row) return null
	let detail = {}
	try {
		detail = JSON.parse(row.detail_json) || {}
	} catch (error) {
		detail = {}
	}
	return Object.assign({}, detail, {
		id: Number(row.id),
		name: String(row.name || ''),
		aliases: safeArray(row.aliases_json),
		latinName: String(row.latin_name || ''),
		enName: String(row.en_name || ''),
		group: String(row.group_key || ''),
		groupName: String(row.group_name || ''),
		local: Number(row.is_local) === 1,
		iucn: {
			code: String(row.iucn_code || 'NE'),
			label: String(row.iucn_label || '未评估')
		},
		summary: String(row.summary || ''),
		updatedAt: String(row.updated_at || '')
	})
}

function buildIndex() {
	const rows = db.listAllSpeciesRows().map(parseRow).filter(Boolean)
	const byId = new Map()
	const exact = new Map()
	const candidates = []

	for (const species of rows) {
		byId.set(species.id, species)
		const terms = new Set([species.name, species.latinName].concat(species.aliases))
		for (const term of terms) {
			const text = String(term || '').trim()
			if (text.length < 2) continue
			candidates.push({ term: text, lower: text.toLowerCase(), id: species.id })
			const key = text.toLowerCase()
			if (!exact.has(key)) exact.set(key, species.id)
		}
	}

	// 长词优先，保证「中华白海豚」先于「白海豚」命中
	candidates.sort((a, b) => b.term.length - a.term.length || a.id - b.id)

	// 俗称/泛称：只指向本库真实存在的物种；单字（如「鲎」）只进精确表，避免过度包含匹配
	const byName = new Map(rows.map((species) => [species.name, species]))
	for (const [synonym, targetName] of Object.entries(EXTRA_SYNONYMS)) {
		const species = byName.get(targetName)
		if (!species) continue
		const text = String(synonym || '').trim()
		if (!text) continue
		const key = text.toLowerCase()
		if (!exact.has(key)) exact.set(key, species.id)
		if (text.length >= 2) {
			candidates.push({ term: text, lower: text.toLowerCase(), id: species.id })
		}
	}
	candidates.sort((a, b) => b.term.length - a.term.length || a.id - b.id)
	return { rows, byId, exact, candidates }
}

function getIndex() {
	if (!index) index = buildIndex()
	return index
}

/** 种子更新后（同进程重导入）调用；正常启动只建一次。 */
function refreshIndex() {
	index = null
	return getIndex()
}

function pickImage(species) {
	const first = species && Array.isArray(species.images) ? species.images[0] : null
	if (first && first.thumb && mediaExists(first.thumb)) return '/media/' + first.thumb
	return PLACEHOLDER_IMAGE
}

function pickHeroImage(species) {
	const first = species && Array.isArray(species.images) ? species.images[0] : null
	if (first && first.large && mediaExists(first.large)) return '/media/' + first.large
	return PLACEHOLDER_IMAGE
}

/* ==================== 物种介绍视频 ==================== */

function videoFileExists(filename) {
	const name = String(filename || '').trim()
	if (!name || name.indexOf('..') >= 0) return false
	return mediaExists('videos/' + name)
}

/**
 * 视频匹配优先级：species.video（文件名/http/已有 /media 路径）
 * → videos/<id>.mp4 → videos/<group>.mp4 → videos/ocean-default.mp4。
 */
function pickVideo(species) {
	if (!species) return ''
	const custom = String(species.video || '').trim()
	if (custom) {
		if (/^https?:\/\//i.test(custom) || custom.indexOf('/media/') === 0) return custom
		if (/^[A-Za-z0-9._-]+$/.test(custom) && videoFileExists(custom)) {
			return '/media/videos/' + custom
		}
	}
	const byId = species.id + '.mp4'
	if (videoFileExists(byId)) return '/media/videos/' + byId
	const byGroup = species.group + '.mp4'
	if (videoFileExists(byGroup)) return '/media/videos/' + byGroup
	if (videoFileExists('ocean-default.mp4')) return '/media/videos/ocean-default.mp4'
	return ''
}

function hasRealImage(species) {
	const first = species && Array.isArray(species.images) ? species.images[0] : null
	return !!(first && first.thumb && mediaExists(first.thumb))
}

/* ==================== 四生境与安全等级 ==================== */

function resolveHabitatZone(species) {
	if (!species) return ZONE_MAP.reef_shallow
	const name = species.name
	const group = species.group
	if (group === 'seabird' || group === 'pinniped' || COASTAL_NAMES.has(name)) return ZONE_MAP.coastal_air
	if (INTERTIDAL_NAMES.has(name)) return ZONE_MAP.intertidal
	if (group === 'mollusc' && !REEF_OVERRIDES.has(name)) return ZONE_MAP.intertidal
	if (group === 'crustacean' && !REEF_OVERRIDES.has(name) && !PELAGIC_OVERRIDES.has(name)) return ZONE_MAP.intertidal
	if (group === 'echinoderm') return ZONE_MAP.intertidal
	if (PELAGIC_NAMES.has(name) || group === 'cetacean' || name.indexOf('水母') >= 0) return ZONE_MAP.pelagic_deep
	if (PELAGIC_OVERRIDES.has(name)) return ZONE_MAP.pelagic_deep
	if (group === 'shark_ray') return REEF_RAYS.has(name) ? ZONE_MAP.reef_shallow : ZONE_MAP.pelagic_deep
	return ZONE_MAP.reef_shallow
}

function resolveSafety(species) {
	const name = species ? String(species.name || '') : ''
	if (DANGER_NAMES.has(name) || name.indexOf('水母') >= 0 || name.indexOf('海蛇') >= 0) return SAFETY_LEVELS.danger
	if (CAUTION_NAMES.has(name) || CAUTION_PATTERN.test(name)) return SAFETY_LEVELS.caution
	return SAFETY_LEVELS.safe
}

/** 未收录物种按名称猜生境，用于识别结果的科普简卡 */
function guessZoneByName(rawName) {
	const name = String(rawName || '')
	if (/蟹|贝|螺|蛤|蚝|蛎|藤壶|海胆|海星|海参|鲎|蛏|鲍|沙|滩/.test(name)) return ZONE_MAP.intertidal
	if (/鸥|鹭|鸟|燕鸥|企鹅|海鹦|信天翁|鸭|鹬|海雕/.test(name)) return ZONE_MAP.coastal_air
	if (/鲸|鲨|海豚|金枪鱼|旗鱼|剑鱼|水母|乌贼|章鱼|鱼$/.test(name)) return ZONE_MAP.pelagic_deep
	return ZONE_MAP.reef_shallow
}

function guessSafetyByName(rawName) {
	const name = String(rawName || '')
	if (/水母|海蛇|鲀|蓝环章鱼|鲨/.test(name)) return SAFETY_LEVELS.danger
	if (/海胆|鲎|蟹|虾蛄|藤壶|牡蛎|珊瑚|海葵/.test(name)) return SAFETY_LEVELS.caution
	return SAFETY_LEVELS.safe
}

/** 识别结果未命中本库时返回的 AI 科普简卡（生境 + 安全提示） */
function buildUnlistedCard(rawName) {
	const name = String(rawName || '').trim()
	if (!name) return null
	return {
		name: name,
		unlisted: true,
		habitatZone: guessZoneByName(name),
		safety: guessSafetyByName(name),
		summary: '该物种暂未收录进本地知识库，可以继续向 AI 提问获取科普信息。'
	}
}

function findSpeciesByName(name) {
	const target = String(name || '').trim()
	if (!target) return null
	const idx = getIndex()
	for (const species of idx.rows) {
		if (species.name === target) return species
	}
	return null
}

function toSummary(species) {
	if (!species) return null
	const summary = species.summary || ''
	const image = pickImage(species)
	const heroImage = pickHeroImage(species)
	return {
		id: species.id,
		name: species.name,
		aliases: (species.aliases || []).slice(),
		latinName: species.latinName,
		enName: species.enName,
		group: species.group,
		groupName: species.groupName,
		category: species.groupName,
		local: !!species.local,
		iucn: { code: species.iucn.code, label: species.iucn.label },
		protectionLevel: 'IUCN ' + species.iucn.code + ' · ' + species.iucn.label,
		summary: summary,
		desc: summary,
		habitatZone: resolveHabitatZone(species),
		safety: resolveSafety(species),
		image: image,
		thumb: image,
		heroImage: heroImage,
		bigImage: heroImage,
		videoUrl: pickVideo(species)
	}
}

/** 识别结果 matched / 对话 refs 共用的精简卡片 */
function toMatched(species) {
	if (!species) return null
	return {
		id: species.id,
		name: species.name,
		latinName: species.latinName,
		groupName: species.groupName,
		local: !!species.local,
		iucn: { code: species.iucn.code, label: species.iucn.label },
		summary: species.summary || '',
		habitatZone: resolveHabitatZone(species),
		safety: resolveSafety(species),
		image: pickImage(species)
	}
}

function escapeHtml(text) {
	return String(text)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
}

function resolveSimilar(similar) {
	if (!Array.isArray(similar) || !similar.length) return []
	const idx = getIndex()
	const out = []
	for (const rawId of similar) {
		const species = idx.byId.get(Number(rawId))
		if (!species) continue
		out.push({
			id: species.id,
			name: species.name,
			latinName: species.latinName,
			groupName: species.groupName,
			iucn: { code: species.iucn.code, label: species.iucn.label },
			image: pickImage(species)
		})
	}
	return out
}

function toDetail(species) {
	if (!species) return null
	const summary = toSummary(species)
	const images = (species.images || []).map((image) => Object.assign({}, image, {
		thumbUrl: image.thumb ? '/media/' + image.thumb : '',
		largeUrl: image.large ? '/media/' + image.large : ''
	}))
	const gallery = images.map((image) => image.largeUrl).filter(Boolean)
	const paragraphs = [species.intro, species.morphology, species.conservation]
		.map((text) => String(text || '').trim())
		.filter(Boolean)

	return Object.assign({}, summary, {
		taxonomy: species.taxonomy || {},
		stats: species.stats || {},
		intro: species.intro || '',
		morphology: species.morphology || '',
		habits: species.habits || '',
		conservation: species.conservation || '',
		funFacts: Array.isArray(species.funFacts) ? species.funFacts : [],
		identifyTips: Array.isArray(species.identifyTips) ? species.identifyTips : [],
		images: images,
		videoUrl: pickVideo(species),
		sources: Array.isArray(species.sources) ? species.sources : [],
		updatedAt: species.updatedAt || '',
		similarSpecies: resolveSimilar(species.similar),
		gallery: gallery.length ? gallery : [summary.heroImage],
		descriptionNodes: paragraphs.map((text) => '<p>' + escapeHtml(text) + '</p>').join('')
	})
}

function getSpeciesById(id) {
	return getIndex().byId.get(Number(id)) || null
}

function getSummariesByIds(ids) {
	const idx = getIndex()
	return (ids || [])
		.map((id) => idx.byId.get(Number(id)))
		.filter(Boolean)
		.map(toSummary)
}

function getRowsByIds(ids) {
	const idx = getIndex()
	return (ids || []).map((id) => idx.byId.get(Number(id))).filter(Boolean)
}

function summarizeRows(rows) {
	return (rows || [])
		.map((row) => (row && row.detail_json !== undefined ? parseRow(row) : row))
		.filter(Boolean)
		.map(toSummary)
}

/**
 * 识别结果 → 本库物种：先精确匹配中文名/别名/学名，再按包含关系做最长匹配。
 */
function matchSpeciesByName(rawName) {
	const name = String(rawName || '').trim()
	if (!name) return null
	const idx = getIndex()
	const exactId = idx.exact.get(name.toLowerCase())
	if (exactId) return toMatched(idx.byId.get(exactId))
	if (name.length < 2) return null

	const lower = name.toLowerCase()
	for (const candidate of idx.candidates) {
		if (lower.indexOf(candidate.lower) >= 0 || candidate.lower.indexOf(lower) >= 0) {
			return toMatched(idx.byId.get(candidate.id))
		}
	}
	return null
}

/**
 * 从提问文本里提取提到的物种，长词优先、按物种去重，最多 limit 条完整详情。
 */
function extractMentionedSpecies(text, limit = 3) {
	const source = String(text || '').toLowerCase()
	if (source.length < 2) return []
	const max = Math.max(1, Math.min(10, Number(limit) || 3))
	const idx = getIndex()
	const out = []
	const seen = new Set()

	for (const candidate of idx.candidates) {
		if (out.length >= max) break
		if (seen.has(candidate.id)) continue
		if (source.indexOf(candidate.lower) < 0) continue
		const species = idx.byId.get(candidate.id)
		if (!species) continue
		seen.add(candidate.id)
		out.push(toDetail(species))
	}
	return out
}

/** 问答用的知识提示词（每物种 10 行，最多 3 种）。 */
function buildKnowledgePrompt(speciesList) {
	if (!Array.isArray(speciesList) || !speciesList.length) return ''
	const blocks = speciesList.map((species, position) => {
		const stats = species.stats || {}
		const taxonomy = species.taxonomy || {}
		const classification = [taxonomy.phylum, taxonomy.class, taxonomy.order, taxonomy.family, species.groupName]
			.filter(Boolean)
			.join(' / ')
		const tips = Array.isArray(species.identifyTips) && species.identifyTips.length
			? species.identifyTips.join('；')
			: '资料暂缺'
		return [
			'【' + (position + 1) + '】' + species.name + (species.latinName ? '（' + species.latinName + '）' : ''),
			'分类：' + (classification || '资料暂缺'),
			'IUCN：' + species.iucn.code + ' ' + species.iucn.label + (species.local ? '；福建沿海物种' : ''),
			'体长：' + (stats.length || '资料暂缺') + '；体重：' + (stats.weight || '资料暂缺') +
				'；寿命：' + (stats.lifespan || '资料暂缺') + '；栖息深度：' + (stats.depth || '资料暂缺'),
			'分布：' + (stats.distribution || '资料暂缺'),
			'食性：' + (stats.diet || '资料暂缺'),
			'简介：' + (species.summary || '资料暂缺'),
			'形态：' + (species.morphology || '资料暂缺'),
			'辨认要点：' + tips,
			'保护现状：' + (species.conservation || '资料暂缺')
		].join('\n')
	})
	return blocks.join('\n\n')
}

function groupSummary() {
	const idx = getIndex()
	const groupCounts = new Map()
	const iucnCounts = new Map()
	const zoneCounts = new Map()
	for (const species of idx.rows) {
		groupCounts.set(species.group, (groupCounts.get(species.group) || 0) + 1)
		iucnCounts.set(species.iucn.code, (iucnCounts.get(species.iucn.code) || 0) + 1)
		const zone = resolveHabitatZone(species)
		zoneCounts.set(zone.key, (zoneCounts.get(zone.key) || 0) + 1)
	}
	const groups = db.listGroupRows().map((row) => ({
		key: row.key,
		name: row.name,
		order: Number(row.sort_order),
		icon: row.icon,
		emoji: row.emoji,
		count: groupCounts.get(row.key) || 0
	}))
	const iucnLevels = IUCN_LEVELS.map(([code, label]) => ({
		code,
		label,
		count: iucnCounts.get(code) || 0
	}))
	const habitatZones = HABITAT_ZONES.map((zone) => ({
		key: zone.key,
		name: zone.name,
		icon: zone.icon,
		desc: zone.desc,
		count: zoneCounts.get(zone.key) || 0
	}))
	return {
		total: idx.rows.length,
		localCount: idx.rows.filter((species) => species.local).length,
		groups,
		iucnLevels,
		habitatZones
	}
}

function dateHash(dateKey) {
	let hash = 0
	for (const char of String(dateKey)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
	return hash
}

function todayKey() {
	const now = new Date()
	const month = now.getMonth() + 1
	const day = now.getDate()
	return now.getFullYear() + '-' + (month < 10 ? '0' + month : month) + '-' + (day < 10 ? '0' + day : day)
}

function pickByNames(rows, names, limit, preferImages = true) {
	const byName = new Map(rows.map((species) => [species.name, species]))
	const picked = []
	const seen = new Set()
	for (const name of names) {
		const species = byName.get(name)
		if (!species || seen.has(species.id)) continue
		picked.push(species)
		seen.add(species.id)
		if (picked.length >= limit) return picked
	}
	const pool = preferImages ? rows.filter(hasRealImage).concat(rows.filter((species) => !hasRealImage(species))) : rows
	for (const species of pool) {
		if (picked.length >= limit) break
		if (seen.has(species.id)) continue
		picked.push(species)
		seen.add(species.id)
	}
	return picked
}

function homeData() {
	const idx = getIndex()
	const rows = idx.rows
	const localRows = rows.filter((species) => species.local)
	const withImages = rows.filter(hasRealImage)
	const dateKey = todayKey()
	const daily = withImages.length
		? withImages[dateHash(dateKey) % withImages.length]
		: rows[0] || null
	const hot = pickByNames(rows, HOT_SPECIES, 6)
	const local = pickByNames(localRows, LOCAL_SPECIES, 6)

	const banners = [
		{
			id: 1,
			title: '探索 ' + rows.length + ' 种海洋生物图鉴',
			subtitle: '12 个类群 · 潮间带至深海全覆盖',
			image: '/static/banners/banner-1.jpg',
			link: '/pages/list/list'
		},
		{
			id: 2,
			title: 'AI 多通道智能识物',
			subtitle: '海鱼鲸豚 · 藤壶蟹贝 · 滨海飞羽一键辨识',
			image: '/static/banners/banner-2.jpg',
			link: '/pkg-identify/identify/identify'
		},
		{
			id: 3,
			title: '福建沿海特色物种专题',
			subtitle: localRows.length + ' 种闽海本土代表生物图鉴',
			image: '/static/banners/banner-3.jpg',
			link: '/pages/list/list?local=1'
		}
	]

	return {
		banners,
		dailySpecies: daily
			? Object.assign(toSummary(daily), { funFact: (daily.funFacts || [])[0] || '' })
			: null,
		hotSpecies: hot.map(toSummary),
		localSpecies: local.map(toSummary),
		totalSpecies: rows.length,
		localTotal: localRows.length
	}
}

function listByZone(options = {}) {
	const zone = String(options.zone || '').trim()
	const idx = getIndex()
	const keyword = String(options.keyword || '').trim().toLowerCase()
	const group = String(options.group || '').trim()
	const iucn = String(options.iucn || '').trim()
	const size = Math.min(50, Math.max(1, Number(options.limit) || 10))
	const offset = Math.max(0, Number(options.offset) || 0)

	const matched = idx.rows.filter((species) => {
		if (resolveHabitatZone(species).key !== zone) return false
		if (group && species.group !== group) return false
		if (options.local && !species.local) return false
		if (iucn && species.iucn.code !== iucn) return false
		if (keyword) {
			const haystack = [
				species.name, species.latinName, species.enName, species.summary, species.groupName
			].concat(species.aliases).join(' ').toLowerCase()
			if (haystack.indexOf(keyword) < 0) return false
		}
		return true
	})

	return {
		list: matched.slice(offset, offset + size).map(toSummary),
		total: matched.length,
		pageSize: size,
		offset: offset
	}
}

module.exports = {
	getIndex,
	refreshIndex,
	mediaExists,
	pickVideo,
	HABITAT_ZONES,
	ZONE_MAP,
	resolveHabitatZone,
	resolveSafety,
	buildUnlistedCard,
	toSummary,
	toDetail,
	toMatched,
	getSpeciesById,
	getSummariesByIds,
	getRowsByIds,
	summarizeRows,
	matchSpeciesByName,
	extractMentionedSpecies,
	buildKnowledgePrompt,
	groupSummary,
	homeData,
	listByZone
}
