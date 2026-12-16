const fs = require('node:fs')
const path = require('node:path')
const config = require('../config')
const db = require('../core/db')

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
	'赤魟', '日本单鳍电鳐', '纳氏鹞鲼', '大白鲨', '虎鲨',
	'毒鲉', '玫瑰毒鲉', '豹纹蛸', '地理芋螺', '鸡心螺', '海蛇', '长棘海星', '棘冠海星'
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
	'尼莫': '眼斑双锯鱼',
	'皮皮虾': ['雀尾螳螂虾', '口虾蛄'],
	'虾蛄': ['雀尾螳螂虾', '口虾蛄'],
	'螳螂虾': '雀尾螳螂虾',
	'红树': '秋茄',
	'红树林': '秋茄',
	'生蚝': '福建牡蛎',
	'海蛎': '福建牡蛎',
	'海蛎子': '福建牡蛎',
	'花蛤': ['菲律宾蛤仔', '文蛤'],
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
	'文昌鱼': '厦门文昌鱼',
	'狮子鱼': '蓑鲉',
	'石头鱼': '玫瑰毒鲉',
	'苏眉': '波纹唇鱼',
	'苏眉鱼': '波纹唇鱼',
	'多莉': '蓝刺尾鱼',
	'蓝唐王鱼': '蓝刺尾鱼',
	'大闸蟹': '中华绒螯蟹',
	'帝王蟹': '堪察加拟石蟹',
	'象拔蚌': '太平洋潜泥蛤',
	'青口': '翡翠贻贝',
	'海虹': '翡翠贻贝',
	'竹蛏': '大竹蛏',
	'蓝龙': '大西洋海神海蛞蝓',
	'海神海蛞蝓': '大西洋海神海蛞蝓',
	'小飞象章鱼': '烟灰蛸',
	'吸血鬼乌贼': '幽灵蛸',
	'哥布林鲨': '欧氏尖吻鲛',
	'格陵兰睡鲨': '小头睡鲨',
	'琵琶鱼': '鮟鱇',
	'灯笼鱼': '灯笼鱼',
	'海牛': '西印度海牛',
	'企鹅': '帝企鹅',
	'海鹦': '北极海鹦',
	'信天翁': ['漂泊信天翁', '黑背信天翁'],
	'鹅颈藤壶': '龟足',
	'佛手螺': '龟足'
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

	// 俗称/泛称：只指向本库真实存在的物种；目标可以是数组（优先取第一个存在的）
	const byName = new Map(rows.map((species) => [species.name, species]))
	for (const [synonym, targetName] of Object.entries(EXTRA_SYNONYMS)) {
		const targets = Array.isArray(targetName) ? targetName : [targetName]
		let species = null
		for (const target of targets) {
			const found = byName.get(target)
			if (found) {
				species = found
				break
			}
		}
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

// 类群/默认视频只用于群系馆，绝不能冒充某个物种的专属视频
const GROUP_VIDEO_FILES = new Set([
	'cetacean.mp4', 'pinniped.mp4', 'shark_ray.mp4', 'fish.mp4', 'reptile.mp4', 'seabird.mp4',
	'cephalopod.mp4', 'mollusc.mp4', 'crustacean.mp4', 'cnidarian.mp4', 'echinoderm.mp4',
	'other.mp4', 'ocean-default.mp4'
])

function videoFileExists(filename) {
	const name = String(filename || '').trim()
	if (!name || name.indexOf('..') >= 0) return false
	return mediaExists('videos/' + name)
}

/** 秒 → MM:SS */
function formatDurationText(rawSeconds) {
	const total = Math.max(0, Math.round(Number(rawSeconds) || 0))
	const minutes = Math.floor(total / 60)
	const seconds = total % 60
	return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0')
}

/** MM:SS → 秒，解析失败返回 0 */
function parseDurationText(text) {
	const parts = String(text || '').split(':').map((item) => Number(item))
	if (parts.length !== 2 || !parts.every((item) => Number.isFinite(item) && item >= 0)) return 0
	return parts[0] * 60 + parts[1]
}

/** 读取可选的 server/seed/biome-videos.json；不存在/损坏时安全返回 {} */
const BIOME_META_TTL = 3000
let biomeMetaCache = { signature: '', data: {}, checkedAt: 0, loaded: false }

function readBiomeVideoMeta() {
	const file = path.join(config.SEED_DIR, 'biome-videos.json')
	if (!fs.existsSync(file)) return {}

	const now = Date.now()
	// 3 秒内且已加载过：直接复用内存对象，避免每次接口请求都同步读盘
	if (biomeMetaCache.loaded && now - biomeMetaCache.checkedAt < BIOME_META_TTL) {
		return biomeMetaCache.data
	}

	try {
		const stat = fs.statSync(file)
		const signature = String(stat.mtimeMs)
		if (biomeMetaCache.loaded && biomeMetaCache.signature === signature) {
			biomeMetaCache.checkedAt = now
			return biomeMetaCache.data
		}
		const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
		const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
		biomeMetaCache = { signature: signature, data: data, checkedAt: now, loaded: true }
		return data
	} catch (error) {
		return biomeMetaCache.loaded ? biomeMetaCache.data : {}
	}
}

/**
 * 群系长纪录片动态探测（兼容 WP14a 合入前后）：
 * - 有 videos/biome-<key>.mp4 时优先使用，否则回退群系原有类群视频；
 * - 时长/署名来自 biome-videos.json；未合入且回退旧短片时显示 00:05。
 */
function pickBiomeVideo(biome) {
	const meta = readBiomeVideoMeta()
	const entry = meta[biome.key] && typeof meta[biome.key] === 'object' ? meta[biome.key] : {}
	const hasDoc = mediaExists('videos/biome-' + biome.key + '.mp4')

	let durationSec = Number(entry.durationSec)
	let videoDuration = String(entry.videoDuration || entry.durationText || '').trim()
	if ((!Number.isFinite(durationSec) || durationSec <= 0) && videoDuration) {
		durationSec = parseDurationText(videoDuration)
	}
	if (!Number.isFinite(durationSec) || durationSec <= 0) {
		durationSec = hasDoc ? 48 : 5
	}
	if (!videoDuration) videoDuration = formatDurationText(durationSec)

	const durationText = String(entry.durationText || videoDuration || '').trim() || formatDurationText(durationSec)
	const videoSources = Array.isArray(entry.videoSources)
		? entry.videoSources.filter(Boolean)
		: []

	return {
		videoUrl: hasDoc ? '/media/videos/biome-' + biome.key + '.mp4' : biome.videoUrl,
		durationSec: durationSec,
		videoDuration: videoDuration,
		durationText: durationText,
		videoSources: videoSources
	}
}

/**
 * 严格专种专片：只认 http(s) 外链、species.video 明确指向的非类群 mp4、或 <id>.mp4。
 * 已废除 <group>.mp4 与 ocean-default.mp4 兜底；没有专属视频的物种返回 ''。
 */
function pickVideo(species) {
	if (!species) return ''
	const custom = String(species.video || '').trim()
	if (custom) {
		if (/^https?:\/\//i.test(custom)) return custom
		const cleanName = custom
			.replace(/^\/media\/videos\//i, '')
			.replace(/^videos\//i, '')
			.trim()
		if (
			!GROUP_VIDEO_FILES.has(cleanName) &&
			/^[A-Za-z0-9._-]+\.mp4$/i.test(cleanName) &&
			videoFileExists(cleanName)
		) {
			return '/media/videos/' + cleanName
		}
	}
	const byId = species.id + '.mp4'
	if (videoFileExists(byId)) return '/media/videos/' + byId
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
	const videoUrl = pickVideo(species)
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
		videoUrl: videoUrl,
		videoDuration: String(species.videoDuration || (videoUrl ? '00:15' : ''))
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
		videoDuration: summary.videoDuration,
		videoAuthor: String(species.videoAuthor || ''),
		videoLicense: String(species.videoLicense || ''),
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

/**
 * 语义搜索评分：消除全文 LIKE 把「头形似鲨鱼（抹香鲸）」「虾夷扇贝」「鲨鳐类群里的魟鱼」误召回的噪音，
 * 同时补齐「海星纲（多棘海盘车/海燕）」「海龟科（玳瑁/棱皮龟/丽龟）」等学名不含俗字的真实同类物种。
 * 返回分值：>=60 为精准命中（名称/别名/分类阶元/语义类群），25 为正文描述命中（仅当无精准命中时兜底），0 为不匹配。
 */
function scoreSpeciesByKeyword(species, rawKeyword) {
	const kw = String(rawKeyword || '').trim().toLowerCase()
	if (!kw) return 1

	const name = String(species.name || '')
	const nameLower = name.toLowerCase()
	const aliases = Array.isArray(species.aliases) ? species.aliases.map(String) : []
	const aliasLowers = aliases.map((a) => a.toLowerCase())
	const tax = species.taxonomy || {}
	const taxOrder = String(tax.order || '')
	const taxFamily = String(tax.family || '')
	const taxClass = String(tax.class || '')
	const taxPhylum = String(tax.phylum || '')
	const group = String(species.group || '')
	const hasVideoBoost = pickVideo(species) ? 4 : 0
	const hotBoost = HOT_SPECIES.indexOf(name) >= 0 ? 3 : 0
	const boost = hasVideoBoost + hotBoost

	// 1. 高频生物门类语义规则（精准召回同类全部物种、剔除比喻词与异类重字）
	if (kw === '鲨' || kw === '鲨鱼') {
		if (group !== 'shark_ray') return 0
		const isShark = /[鲨鲛]/.test(name) || aliases.some((a) => /[鲨鲛鯊鮫]/.test(a)) || /[鲨鲛鯊鮫]/.test(taxOrder + taxFamily)
		if (!isShark) return 0
		return (name.indexOf('鲨') >= 0 ? 100 : 88) + boost
	}
	if (kw === '鳐' || kw === '鳐鱼' || kw === '魟' || kw === '魟鱼' || kw === '魔鬼鱼' || kw === '蝠鲼' || kw === '鲼') {
		if (group !== 'shark_ray') return 0
		const isRay = /[鳐魟鲼鰩鱝]/.test(name) || aliases.some((a) => /[鳐魟鲼鰩鱝]/.test(a)) || /[鳐魟鲼鰩鱝]/.test(taxOrder + taxFamily)
		if (!isRay) return 0
		if ((kw === '魔鬼鱼' || kw === '蝠鲼' || kw === '鲼') && name.indexOf('鲼') >= 0) return 108 + boost
		return (name.indexOf(kw[0]) >= 0 ? 100 : 86) + boost
	}
	if (kw === '海星') {
		const isStar = name.indexOf('海星') >= 0 || aliases.some((a) => a.indexOf('海星') >= 0) || taxClass.indexOf('海星') >= 0 || taxOrder.indexOf('海盘车') >= 0 || name === '多棘海盘车' || name === '海燕'
		return isStar ? (name.indexOf('海星') >= 0 ? 100 : 90) + boost : 0
	}
	if (kw === '海胆') {
		const isUrchin = name.indexOf('海胆') >= 0 || taxClass.indexOf('海胆') >= 0
		return isUrchin ? 96 + boost : 0
	}
	if (kw === '海参') {
		const isCucumber = name.indexOf('海参') >= 0 || name.indexOf('刺参') >= 0 || taxClass.indexOf('海参') >= 0
		return isCucumber ? 96 + boost : 0
	}
	if (kw === '海龟' || kw === '乌龟') {
		const isTurtle = group === 'reptile' && /[龟玳瑁]/.test(name + taxFamily)
		return isTurtle ? (name.indexOf('海龟') >= 0 ? 102 : 92) + boost : 0
	}
	if (kw === '海蛇') {
		const isSeaSnake = group === 'reptile' && (name.indexOf('蛇') >= 0 || taxFamily.indexOf('蛇') >= 0)
		return isSeaSnake ? 98 + boost : 0
	}
	if (kw === '鲸' || kw === '鲸鱼') {
		if (name === '鲸鲨') return kw === '鲸' ? 76 + boost : 0
		if (group !== 'cetacean') return 0
		return (name.indexOf('鲸') >= 0 ? 102 : 80) + boost
	}
	if (kw === '海豚') {
		if (group !== 'cetacean') return 0
		const isDolphin = name.indexOf('海豚') >= 0 || name.indexOf('江豚') >= 0 || taxFamily.indexOf('海豚') >= 0 || aliases.some((a) => a.indexOf('海豚') >= 0)
		return isDolphin ? (name.indexOf('海豚') >= 0 ? 102 : 86) + boost : 0
	}
	if (kw === '虾') {
		if (group !== 'crustacean') return 0
		const isShrimp = /[虾蛄蝦]/.test(name + ' ' + aliases.join(' ') + ' ' + taxOrder + ' ' + taxFamily)
		return isShrimp ? (name.indexOf('虾') >= 0 ? 98 : 86) + boost : 0
	}
	if (kw === '蟹' || kw === '螃蟹') {
		if (name.indexOf('鲎') >= 0) return 68 + boost
		if (group !== 'crustacean') return 0
		const isCrab = /蟹/.test(name + ' ' + aliases.join(' ') + ' ' + taxFamily)
		return isCrab ? (name.indexOf('蟹') >= 0 ? 98 : 86) + boost : 0
	}
	if (kw === '鱼') {
		if (group !== 'fish' && group !== 'shark_ray') return 0
		return (name.indexOf('鱼') >= 0 ? 96 : 82) + boost
	}
	if (kw === '水母') {
		if (group !== 'cnidarian') return 0
		const isJelly = /水母|海蜇|海刺/.test(name + ' ' + aliases.join(' ') + ' ' + taxClass)
		return isJelly ? (name.indexOf('水母') >= 0 ? 100 : 88) + boost : 0
	}
	if (kw === '珊瑚') {
		if (group !== 'cnidarian') return 0
		const isCoral = /珊瑚|海鳃|海笔/.test(name + ' ' + aliases.join(' ') + ' ' + taxClass + ' ' + taxOrder)
		return isCoral ? (name.indexOf('珊瑚') >= 0 ? 100 : 88) + boost : 0
	}
	if (kw === '企鹅') {
		return (group === 'seabird' && (name.indexOf('企鹅') >= 0 || taxFamily.indexOf('企鹅') >= 0)) ? 100 + boost : 0
	}

	// 2. 俗称同义词表精确命中
	const synTarget = EXTRA_SYNONYMS[kw]
	if (synTarget) {
		const targets = Array.isArray(synTarget) ? synTarget : [synTarget]
		if (targets.indexOf(name) >= 0) return 115 + boost
	}

	// 3. 通用多层级相关性打分
	if (nameLower === kw) return 120 + boost
	if (nameLower.indexOf(kw) === 0) return 104 + boost
	if (nameLower.endsWith(kw)) return 98 + boost
	if (nameLower.indexOf(kw) >= 0) return 92 + boost

	if (aliasLowers.some((a) => a === kw)) return 88 + boost
	if (aliasLowers.some((a) => a.indexOf(kw) >= 0)) return 80 + boost

	const isAscii = /^[a-z0-9 .'-]+$/i.test(kw)
	if (!isAscii || kw.length >= 2) {
		const latinLower = String(species.latinName || '').toLowerCase()
		const enLower = String(species.enName || '').toLowerCase()
		if (latinLower === kw || enLower === kw) return 85 + boost
		if (isAscii && kw.length >= 3) {
			const wordRe = new RegExp('\\b' + kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
			if (wordRe.test(latinLower) || wordRe.test(enLower)) return 74 + boost
		} else if (!isAscii && (latinLower.indexOf(kw) >= 0 || enLower.indexOf(kw) >= 0)) {
			return 74 + boost
		}
	}

	if (kw.length >= 2) {
		const taxText = [taxPhylum, taxClass, taxOrder, taxFamily, species.groupName].join(' ').toLowerCase()
		if (taxText.indexOf(kw) >= 0) return 65 + boost

		// 正文描述层（如搜「活化石」「生物发光」「红树林」）：仅在缺少 >=60 精准命中时作为兜底使用
		const descText = [
			species.summary,
			species.intro,
			species.conservation
		].concat(species.funFacts || []).join(' ').toLowerCase()
		if (descText.indexOf(kw) >= 0) return 25 + boost
	}

	return 0
}

/**
 * 统一物种分页检索：支持语义排序、多维筛选，以及返回 unfilteredTotal（用于前端提示被筛选隐藏的同名物种数）。
 */
function querySpecies(options = {}) {
	const idx = getIndex()
	const zone = String(options.zone || '').trim()
	const keyword = String(options.keyword || '').trim()
	const group = String(options.group || '').trim()
	const iucn = String(options.iucn || '').trim().toUpperCase()
	const onlyLocal = Boolean(options.local)
	const size = Math.min(50, Math.max(1, Number(options.limit) || 10))
	const offset = Math.max(0, Number(options.offset) || 0)

	let keywordPool = idx.rows
	if (keyword) {
		const scored = []
		let primaryCount = 0
		for (const species of idx.rows) {
			const score = scoreSpeciesByKeyword(species, keyword)
			if (score > 0) {
				scored.push({ species, score })
				if (score >= 60) primaryCount++
			}
		}
		// 只要有 >=1 条精准名称/别名/分类命中，就剔除仅在简介比喻里提到的 25 分噪音项
		const effective = primaryCount > 0
			? scored.filter((item) => item.score >= 60)
			: scored
		effective.sort((a, b) => b.score - a.score || a.species.id - b.species.id)
		keywordPool = effective.map((item) => item.species)
	}

	const unfilteredTotal = keywordPool.length

	const filtered = keywordPool.filter((species) => {
		if (zone && resolveHabitatZone(species).key !== zone) return false
		if (group && species.group !== group) return false
		if (onlyLocal && !species.local) return false
		if (iucn && species.iucn.code !== iucn) return false
		return true
	})

	return {
		list: filtered.slice(offset, offset + size).map(toSummary),
		total: filtered.length,
		unfilteredTotal: unfilteredTotal,
		pageSize: size,
		offset: offset
	}
}

function listByZone(options = {}) {
	return querySpecies(options)
}

/* ==================== 五大生物群系 ==================== */

const BIOMES = [
	{
		key: 'intertidal',
		name: '潮间带与滩涂群系',
		subtitle: '每天两次涨落潮的海岸生命实验室',
		badge: '赶海必看',
		coverImage: '/static/zones/zone-intertidal.jpg',
		videoUrl: '/media/videos/crustacean.mp4',
		zoneKey: 'intertidal',
		intro: '潮间带是高潮线与低潮线之间每天被海水淹没、又被阳光晒干的狭长地带。这里同时承受海浪冲击、烈日暴晒、盐度骤变与天敌捕食，能定居下来的生物都有一套硬核的生存策略：藤壶用强力胶把自己永久固定在礁石上，寄居蟹背着螺壳四处换房，牡蛎层层堆叠筑成牡蛎礁。退潮后的两小时，是观察这片微缩海洋森林的最佳窗口。',
		ttsText: '欢迎来到潮间带与滩涂群系。潮间带位于高潮线与低潮线之间，一天里会被海水淹没两次，又被阳光晒干两次。藤壶是把自己粘在礁石上的甲壳动物，退潮时紧闭壳口防止失水，涨潮后伸出羽状附肢滤食浮游生物。寄居蟹需要寻找空螺壳作为移动的家，牡蛎则用钙质壳堆叠成礁，为小鱼小蟹提供庇护。赶海观察请穿防滑鞋、戴手套，涨潮前返回岸上，并把翻开的石块放回原处。',
		envMetrics: [
			{ icon: '🌊', label: '水深范围', value: '高潮线至水深 15 米' },
			{ icon: '☀️', label: '光照条件', value: '强光照 · 周期性暴露于空气' },
			{ icon: '🪨', label: '底质环境', value: '花岗岩礁石、泥滩、沙滩与潮池' },
			{ icon: '🔥', label: '生存挑战', value: '海浪冲击、烈日暴晒与盐度骤变' }
		],
		foodChain: [
			{ icon: '☀️', level: '初级生产者', role: '初级生产者', names: '硅藻 · 石莼 · 坛紫菜', name: '硅藻 · 石莼 · 坛紫菜', desc: '利用充足阳光进行光合作用' },
			{ icon: '🐚', level: '滤食与刮食者', role: '滤食与刮食者', names: '藤壶 · 福建牡蛎 · 泥蚶', name: '藤壶 · 福建牡蛎 · 泥蚶', desc: '涨潮时张开壳口过滤浮游生物与有机碎屑' },
			{ icon: '🐟', level: '中层杂食与清理者', role: '中层杂食与清理者', names: '寄居蟹 · 大弹涂鱼', name: '寄居蟹 · 大弹涂鱼', desc: '在退潮滩涂与潮池中翻找藻类与有机残骸' },
			{ icon: '🦈', level: '潮间带掠食者', role: '潮间带掠食者', names: '锯缘青蟹 · 多棘海盘车 · 白鹭', name: '锯缘青蟹 · 多棘海盘车 · 白鹭', desc: '用强螯或管足捕食贝螺与小型甲壳类' }
		],
		observationTips: [
			'提前查阅当地潮汐表，在最低潮前 2 小时到达礁石或滩涂，涨潮前务必返回岸上。',
			'翻开石头观察寄居蟹或海星后，请将石头放回原位，避免底栖生物被烈日晒死。',
			'不要徒手抓握蟹类与藤壶，壳缘和螯足容易划伤；也不要把活体贝类全部带走。'
		]
	},
	{
		key: 'coastal_air',
		name: '滨海湿地与海空群系',
		subtitle: '红树林、河口滩涂与候鸟迁飞走廊',
		badge: '候鸟迁飞',
		coverImage: '/static/zones/zone-coastal_air.jpg',
		videoUrl: '/media/videos/seabird.mp4',
		zoneKey: 'coastal_air',
		intro: '滨海湿地是陆地与海洋之间的过渡带，红树林、盐沼、河口滩涂与浅水海湾在这里交织。退潮后的泥滩富含沙蚕、螺贝与小鱼，是候鸟迁徙途中最重要的补给站；红树林用气生根稳住泥沙，也为幼鱼幼蟹提供庇护。每年秋冬，黑脸琵鹭、白鹭、银鸥与大凤头燕鸥沿着东亚—澳大利西亚迁飞路线在此停歇。',
		ttsText: '欢迎来到滨海湿地与海空群系。退潮后的滩涂是海鸟的餐厅，富含沙蚕、螺贝、小鱼和甲壳类。白鹭用细长喙快速啄食小鱼，银鸥会翻找搁浅的贝类，大凤头燕鸥则从空中俯冲入水捕鱼。黑脸琵鹭因黑色脸部与琵琶状长喙得名，是国家一级保护动物，常在浅水滩涂来回扫动喙部寻找鱼虾。观鸟请保持距离、不投喂、不使用无人机近距离追拍，让候鸟安心进食与休息。',
		envMetrics: [
			{ icon: '🌊', label: '潮汐类型', value: '正规半日潮 · 潮差可达数米' },
			{ icon: '🧂', label: '盐度范围', value: '河口低盐 5‰ 至外海 30‰ 以上' },
			{ icon: '🌿', label: '关键生境', value: '红树林、盐沼草滩、河口沙洲与浅水海湾' },
			{ icon: '🐦', label: '旗舰物种', value: '黑脸琵鹭 · 白鹭 · 银鸥 · 大凤头燕鸥' }
		],
		foodChain: [
			{ icon: '🌿', level: '初级生产者', role: '初级生产者', names: '秋茄（红树）· 盐沼藻类 · 河口浮游植物', name: '秋茄（红树）· 盐沼藻类 · 河口浮游植物', desc: '固定泥沙、光合作用并支撑碎屑食物网' },
			{ icon: '🦀', level: '底栖消费者', role: '底栖消费者', names: '沙蚕 · 泥蚶 · 招潮蟹', name: '沙蚕 · 泥蚶 · 招潮蟹', desc: '取食有机碎屑与藻类，是候鸟的主要口粮' },
			{ icon: '🐟', level: '鱼类与两栖爬行类', role: '鱼类与两栖爬行类', names: '弹涂鱼 · 鲻 · 湾鳄', name: '弹涂鱼 · 鲻 · 湾鳄', desc: '在潮沟与浅滩间穿梭，连接水陆食物网' },
			{ icon: '🐦', level: '鸟类顶级消费者', role: '鸟类顶级消费者', names: '黑脸琵鹭 · 白鹭 · 银鸥', name: '黑脸琵鹭 · 白鹭 · 银鸥', desc: '在滩涂与浅水区捕食鱼虾与底栖动物' }
		],
		observationTips: [
			'观鸟请穿颜色柔和的衣服，使用望远镜或长焦镜头，保持百米以上距离。',
			'不播放鸟鸣录音、不进入滩涂核心区，避免惊飞消耗候鸟宝贵的体力。',
			'红树林根系脆弱，请沿栈道观察，不要踩踏幼苗或采摘叶片。'
		]
	},
	{
		key: 'reef_shallow',
		name: '珊瑚礁与浅海群系',
		subtitle: '占据不足 1% 海底却养育 25% 海洋生物的“海底雨林”',
		badge: '海底雨林',
		coverImage: '/static/zones/zone-reef_shallow.jpg',
		videoUrl: '/media/videos/fish.mp4',
		zoneKey: 'reef_shallow',
		intro: '珊瑚礁由无数珊瑚虫分泌的碳酸钙骨骼堆叠而成，只占海洋面积不到 1%，却养育了约四分之一的海洋生物。珊瑚虫体内共生着虫黄藻，藻类光合作用供给养分，珊瑚则提供庇护和营养盐。清澈、温暖、阳光充足的浅海是它们生长的前提，也正因如此，海水升温与污染会让珊瑚排出虫黄藻、出现白化。',
		ttsText: '欢迎来到珊瑚礁与浅海群系。珊瑚不是植物也不是石头，而是由成千上万只珊瑚虫组成的动物群体。珊瑚虫体内共生着虫黄藻，虫黄藻通过光合作用制造养分，供给珊瑚大部分能量。珊瑚礁只占海洋面积不到百分之一，却养育了约四分之一的海洋生物。小丑鱼躲进海葵触手间获得保护，海葵则借小丑鱼游动获得更好的水流。观察珊瑚礁请勿踩踏、触摸或采集，防晒霜尽量选择对珊瑚友好的配方。',
		envMetrics: [
			{ icon: '🌊', label: '水深范围', value: '0–30 米透光层，造礁珊瑚多在水深 20 米内' },
			{ icon: '🌡️', label: '水温条件', value: '18–30℃ · 最适 23–28℃' },
			{ icon: '☀️', label: '光照条件', value: '清澈高透光 · 虫黄藻光合作用必需' },
			{ icon: '🪸', label: '生态地位', value: '不足 1% 海底面积，养育约 25% 海洋生物' }
		],
		foodChain: [
			{ icon: '🦠', level: '初级生产者', role: '初级生产者', names: '虫黄藻 · 海草 · 大型海藻', name: '虫黄藻 · 海草 · 大型海藻', desc: '光合作用固定能量，是礁区食物网基础' },
			{ icon: '🪸', level: '珊瑚与滤食者', role: '珊瑚与滤食者', names: '鹿角珊瑚 · 脑珊瑚 · 大砗磲', name: '鹿角珊瑚 · 脑珊瑚 · 大砗磲', desc: '滤食浮游生物并与虫黄藻共生' },
			{ icon: '🐠', level: '礁区杂食鱼类', role: '礁区杂食鱼类', names: '眼斑双锯鱼 · 扬幡蝴蝶鱼 · 褐蓝子鱼', name: '眼斑双锯鱼 · 扬幡蝴蝶鱼 · 褐蓝子鱼', desc: '取食藻类、珊瑚黏液与小型无脊椎动物' },
			{ icon: '🦈', level: '礁区顶级掠食者', role: '礁区顶级掠食者', names: '鞍带石斑鱼 · 灰礁鲨 · 海蛇', name: '鞍带石斑鱼 · 灰礁鲨 · 海蛇', desc: '伏击或巡游捕食礁区鱼类与甲壳类' }
		],
		observationTips: [
			'浮潜或潜水时保持中性浮力，不要踩踏珊瑚，也不要用手触摸海葵与珊瑚。',
			'防晒霜选择无氧苯酮、无桂皮酸盐的珊瑚友好配方，或改用物理防晒。',
			'不采集珊瑚、贝壳与活体海洋生物，发现白化珊瑚可拍照记录并上报。'
		]
	},
	{
		key: 'pelagic_deep',
		name: '远洋与深海大洋群系',
		subtitle: '从阳光透光层到幽暗深海的巡游巨兽与发光奇观',
		badge: '深蓝秘境',
		coverImage: '/static/zones/zone-pelagic_deep.jpg',
		videoUrl: '/media/videos/cetacean.mp4',
		zoneKey: 'pelagic_deep',
		intro: '远洋与深海是地球上最大的连续生境：上层透光层有浮游植物进行光合作用，中层微光带与无光深渊则依赖上层沉降的有机碎屑。鲸豚、金枪鱼、旗鱼与鲨鱼在这里长距离巡游，水母与大王乌贼在幽暗水层中悄然穿行。当一头巨鲸沉入海底，它的身体会化作“鲸落”，在食物稀缺的深海维持数十年的生命绿洲。',
		ttsText: '欢迎来到远洋与深海大洋群系。远洋上层是透光层，浮游植物在这里进行光合作用，是整片大洋食物网的基础。磷虾和小鱼取食浮游生物，金枪鱼、旗鱼与剑鱼高速巡游捕食，鲸豚与大白鲨位于食物链顶端。更深处是微光带与无光深渊，生物依靠上层沉降的有机碎屑生存，水母和大王乌贼在幽暗中穿行。巨鲸死亡后沉入海底形成鲸落，可维持上百种深海生物数十年，被称为深海绿洲。',
		envMetrics: [
			{ icon: '🌊', label: '水深范围', value: '透光层 0–200 米，深层可达 4000 米以上' },
			{ icon: '🌑', label: '光照条件', value: '200 米以下进入微光带，1000 米以下无光' },
			{ icon: '🌡️', label: '水温条件', value: '表层 10–28℃，深层常年 2–4℃' },
			{ icon: '⚡', label: '生存挑战', value: '食物稀缺、高压、低温与长距离巡游' }
		],
		foodChain: [
			{ icon: '🌱', level: '初级生产者', role: '初级生产者', names: '浮游植物 · 硅藻', name: '浮游植物 · 硅藻', desc: '透光层光合作用，支撑整片大洋食物网' },
			{ icon: '🦐', level: '关键次级消费者', role: '关键次级消费者', names: '南极磷虾 · 日本鳀 · 远东拟沙丁鱼', name: '南极磷虾 · 日本鳀 · 远东拟沙丁鱼', desc: '取食浮游生物，是大型掠食者的能量入口' },
			{ icon: '🐟', level: '高速巡游掠食者', role: '高速巡游掠食者', names: '太平洋蓝鳍金枪鱼 · 雨伞旗鱼 · 剑鱼', name: '太平洋蓝鳍金枪鱼 · 雨伞旗鱼 · 剑鱼', desc: '长距离追逐鱼群与头足类' },
			{ icon: '🐋', level: '顶级掠食者与清道夫', role: '顶级掠食者与清道夫', names: '抹香鲸 · 虎鲸 · 大白鲨', name: '抹香鲸 · 虎鲸 · 大白鲨', desc: '捕食大型鱼类、头足类与海兽，鲸落养活深海群落' }
		],
		observationTips: [
			'乘船观鲸豚请保持安全距离，不追逐、不包围、不投喂，让动物自主决定靠近。',
			'海上活动关注天气与风浪预警，穿救生衣，避免单独下海。',
			'减少一次性塑料使用，避免垃圾进入海洋后被鲸豚误食。'
		]
	},
	{
		key: 'fujian_coast',
		name: '福建沿海特色群系',
		subtitle: '台湾海峡西岸、泉州湾与闽南河口的本土海洋邻居',
		badge: '闽海生灵',
		coverImage: '/static/banners/banner-3.jpg',
		videoUrl: '/media/videos/cetacean.mp4',
		zoneKey: '',
		local: true,
		intro: '福建沿海位于台湾海峡西岸，泉州湾、厦门湾与闽江口带来丰富的营养物质，形成河口、红树林、滩涂与近岸浅海交织的生境。这里生活着 57 种“身边的海”邻居：被闽南渔民称作妈祖鱼的中华白海豚、古老的蓝血生物中国鲎、滩涂上的大弹涂鱼、红树林里的秋茄，以及大黄鱼、锯缘青蟹、福建牡蛎等与渔业文化紧密相连的物种。',
		ttsText: '欢迎来到福建沿海特色群系。福建沿海位于台湾海峡西岸，泉州湾、厦门湾与闽江口带来丰富营养物质，形成河口、红树林、滩涂与近岸浅海交织的生境。中华白海豚被闽南渔民称作妈祖鱼，视为出海平安的守护者；中国鲎是古老的蓝血生物，幼体在潮间带泥滩成长；大弹涂鱼用胸鳍在滩涂上爬行；秋茄是红树林的常见树种。这里还有大黄鱼、锯缘青蟹、福建牡蛎等与闽南渔业文化紧密相连的物种，观察时请保持距离、文明赶海。',
		envMetrics: [
			{ icon: '🌊', label: '潮差特征', value: '台湾海峡西岸潮差大，半日潮显著' },
			{ icon: '🌡️', label: '水温条件', value: '冬季约 13℃，夏季 28℃ 左右' },
			{ icon: '🌿', label: '关键生境', value: '泉州湾河口、红树林、滩涂与近岸浅海' },
			{ icon: '🦀', label: '特色物种', value: '中华白海豚 · 中国鲎 · 秋茄 · 大黄鱼' }
		],
		foodChain: [
			{ icon: '🌿', level: '初级生产者', role: '初级生产者', names: '河口藻类 · 秋茄 · 坛紫菜', name: '河口藻类 · 秋茄 · 坛紫菜', desc: '利用河口营养盐进行光合作用并固定泥沙' },
			{ icon: '🐚', level: '底栖消费者', role: '底栖消费者', names: '福建牡蛎 · 泥蚶 · 锯缘青蟹', name: '福建牡蛎 · 泥蚶 · 锯缘青蟹', desc: '滤食浮游生物或捕食小型贝类与蟹类' },
			{ icon: '🐟', level: '河口鱼类', role: '河口鱼类', names: '大黄鱼 · 黄鳍鲷 · 大弹涂鱼', name: '大黄鱼 · 黄鳍鲷 · 大弹涂鱼', desc: '在河口与近岸浅海索饵育肥' },
			{ icon: '🐬', level: '旗舰与顶级消费者', role: '旗舰与顶级消费者', names: '中华白海豚 · 黑脸琵鹭 · 中国鲎', name: '中华白海豚 · 黑脸琵鹭 · 中国鲎', desc: '近岸生态系统健康的指示物种' }
		],
		observationTips: [
			'泉州湾、厦门湾观豚请乘正规船舶并保持距离，不追逐、不投喂。',
			'赶海不带走中国鲎与幼鲎，发现搁浅或受伤个体及时联系当地渔业部门。',
			'红树林与滩涂为保护区核心区域，请沿栈道观察，不进入封闭滩涂。'
		]
	}
]

const BIOME_ARTICLE_IDS = {
	intertidal: [1, 6, 7, 11],
	coastal_air: [3, 11, 12],
	reef_shallow: [2, 8, 9],
	pelagic_deep: [5, 8, 9, 10],
	fujian_coast: [4, 7, 11]
}

function biomeRows(biome) {
	const rows = getIndex().rows
	if (biome.local) return rows.filter((species) => species.local)
	return rows.filter((species) => resolveHabitatZone(species).key === biome.zoneKey)
}

function toPublicBiome(biome) {
	const video = pickBiomeVideo(biome)
	return {
		key: biome.key,
		name: biome.name,
		subtitle: biome.subtitle,
		badge: biome.badge,
		coverImage: biome.coverImage,
		videoUrl: video.videoUrl,
		durationSec: video.durationSec,
		videoDuration: video.videoDuration,
		durationText: video.durationText,
		videoSources: video.videoSources,
		speciesCount: biomeRows(biome).length,
		intro: biome.intro,
		ttsText: biome.ttsText,
		envMetrics: biome.envMetrics,
		foodChain: biome.foodChain,
		observationTips: biome.observationTips
	}
}

function listBiomes() {
	return BIOMES.map(toPublicBiome)
}

function getBiome(key) {
	const biome = BIOMES.find((item) => item.key === String(key || ''))
	return biome ? toPublicBiome(biome) : null
}

/** 群系下的物种分页（支持 group / iucn / keyword 过滤） */
function listBiomeSpecies(key, options = {}) {
	const biome = BIOMES.find((item) => item.key === String(key || ''))
	if (!biome) return null
	const page = Math.max(1, Number(options.page) || 1)
	const pageSize = Math.min(50, Math.max(1, Number(options.pageSize) || 12))
	const group = String(options.group || '').trim()
	const iucn = String(options.iucn || '').trim()
	const keyword = String(options.keyword || '').trim().toLowerCase()

	const rows = biomeRows(biome).filter((species) => {
		if (group && species.group !== group) return false
		if (iucn && species.iucn.code !== iucn) return false
		if (keyword) {
			const haystack = [species.name, species.latinName, species.enName, species.summary, species.groupName]
				.concat(species.aliases).join(' ').toLowerCase()
			if (haystack.indexOf(keyword) < 0) return false
		}
		return true
	})

	const offset = (page - 1) * pageSize
	return {
		list: rows.slice(offset, offset + pageSize).map(toSummary),
		total: rows.length,
		page: page,
		pageSize: pageSize,
		hasMore: offset + pageSize < rows.length
	}
}

function getCacheStatus() {
	const indexReady = Boolean(index)
	return {
		speciesCount: indexReady ? index.rows.length : db.countSpecies(),
		localSpeciesCount: db.countLocalSpecies(),
		biomeCount: BIOMES.length,
		biomeMetaLoaded: Boolean(biomeMetaCache.loaded),
		biomeMetaAgeMs: biomeMetaCache.loaded ? Math.max(0, Date.now() - biomeMetaCache.checkedAt) : 0,
		biomeMetaTtlMs: BIOME_META_TTL
	}
}

module.exports = {
	getIndex,
	refreshIndex,
	getCacheStatus,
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
	querySpecies,
	listByZone,
	BIOMES,
	BIOME_ARTICLE_IDS,
	listBiomes,
	getBiome,
	listBiomeSpecies
}
