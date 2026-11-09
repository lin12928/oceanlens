import { AUTH_MODE, API_BASE } from '@/config/app.js'
import { SERVER_ORIGIN } from '@/config/env.js'
import { request } from '@/utils/request.js'
import { bannerList, speciesList, getSpeciesDetail } from '@/mock/data.js'

/**
 * 物种知识库接口层。
 *
 * 一个函数两套数据源：
 *   1. AUTH_MODE === 'http' 时先请求后端 /api/species/*；
 *   2. 请求失败、超时、后端还没实现（404）或返回结构不认识时，静默回退到本地数据集。
 *
 * 本地数据集由 mock/data.js 的 25 条记录**包装**成与后端一致的契约结构，
 * 再补上 4 个任务指定但 mock 里没有的福建沿海代表物种，保证：
 *   - 在线时展示后端下发的 150 种完整知识库；
 *   - 断网、后端未升级或 WP6b 尚未合并时，页面照常可用，不白屏、不弹错。
 *
 * 页面只认这里导出的契约字段，不直接读 mock。
 */

/* ============================ 契约常量 ============================ */

/** 12 个类群，与后端 groups 接口的 key 对齐 */
const GROUP_DEFS = [
	{ key: 'cetacean', name: '鲸豚', order: 1 },
	{ key: 'pinniped', name: '鳍足与海兽', order: 2 },
	{ key: 'shark_ray', name: '鲨鳐', order: 3 },
	{ key: 'fish', name: '硬骨鱼', order: 4 },
	{ key: 'reptile', name: '海龟与海蛇', order: 5 },
	{ key: 'seabird', name: '海鸟', order: 6 },
	{ key: 'cephalopod', name: '头足类', order: 7 },
	{ key: 'mollusc', name: '贝螺', order: 8 },
	{ key: 'crustacean', name: '甲壳类', order: 9 },
	{ key: 'cnidarian', name: '水母珊瑚', order: 10 },
	{ key: 'echinoderm', name: '棘皮动物', order: 11 },
	{ key: 'other', name: '其他', order: 12 }
]

const GROUP_NAME = GROUP_DEFS.reduce((map, item) => {
	map[item.key] = item.name
	return map
}, {})

/** IUCN 等级中文名，离线兜底也要能显示"VU · 易危" */
const IUCN_LABEL = {
	EX: '灭绝',
	EW: '野外灭绝',
	CR: '极危',
	EN: '濒危',
	VU: '易危',
	NT: '近危',
	LC: '无危',
	DD: '数据缺乏',
	NE: '未评估'
}

/**
 * 旧 mock 的 25 条记录补齐学名与类群。
 * 学位论文式的"学名 + 类群"不能靠猜，这里逐条写死，来源是各物种的接受学名。
 */
const LEGACY_META = {
	1: { latinName: 'Tursiops truncatus', enName: 'Common bottlenose dolphin', group: 'cetacean' },
	2: { latinName: 'Balaenoptera musculus', enName: 'Blue whale', group: 'cetacean' },
	3: { latinName: 'Carcharodon carcharias', enName: 'Great white shark', group: 'shark_ray' },
	4: { latinName: 'Chelonia mydas', enName: 'Green sea turtle', group: 'reptile' },
	5: { latinName: 'Octopus vulgaris', enName: 'Common octopus', group: 'cephalopod' },
	6: { latinName: 'Aurelia aurita', enName: 'Moon jelly', group: 'cnidarian' },
	7: { latinName: 'Acropora millepora', enName: 'Staghorn coral', group: 'cnidarian' },
	8: { latinName: 'Phoca vitulina', enName: 'Harbor seal', group: 'pinniped' },
	9: { latinName: 'Spheniscus demersus', enName: 'African penguin', group: 'seabird' },
	10: { latinName: 'Portunus trituberculatus', enName: 'Swimming crab', group: 'crustacean' },
	11: { latinName: 'Takifugu rubripes', enName: 'Japanese pufferfish', group: 'fish' },
	12: { latinName: 'Amphiprion ocellaris', enName: 'Ocellaris clownfish', group: 'fish' },
	13: { latinName: 'Asterias rubens', enName: 'Common sea star', group: 'echinoderm' },
	14: { latinName: 'Hippocampus kuda', enName: 'Spotted seahorse', group: 'fish' },
	15: { latinName: 'Panulirus ornatus', enName: 'Ornate spiny lobster', group: 'crustacean' },
	16: { latinName: 'Sepia esculenta', enName: 'Golden cuttlefish', group: 'cephalopod' },
	17: { latinName: 'Actinia equina', enName: 'Beadlet anemone', group: 'cnidarian' },
	18: { latinName: 'Apostichopus japonicus', enName: 'Japanese sea cucumber', group: 'echinoderm' },
	19: { latinName: 'Crocodylus porosus', enName: 'Saltwater crocodile', group: 'reptile' },
	20: { latinName: 'Zalophus californianus', enName: 'California sea lion', group: 'pinniped' },
	21: { latinName: 'Galeocerdo cuvier', enName: 'Tiger shark', group: 'shark_ray' },
	22: { latinName: 'Rapana venosa', enName: 'Veined rapa whelk', group: 'mollusc' },
	23: { latinName: 'Mobula birostris', enName: 'Giant manta ray', group: 'shark_ray' },
	24: { latinName: 'Odobenus rosmarus', enName: 'Walrus', group: 'pinniped' },
	25: { latinName: 'Chaetodon auripes', enName: 'Oriental butterflyfish', group: 'fish' }
}

/**
 * 福建沿海代表物种：mock 里确实有、且闽海常见的先标进来。
 * 任务点名的中华白海豚 / 大黄鱼 / 中国鲎 / 文昌鱼 mock 里没有，
 * 由 LOCAL_ONLY 补充成独立条目，保证"福建沿海特色专题"离线也有内容。
 */
const LEGACY_LOCAL_IDS = [1, 4, 10, 16, 18, 22]

const LOCAL_ONLY = [
	{
		id: 101,
		name: '中华白海豚',
		latinName: 'Sousa chinensis',
		enName: 'Indo-Pacific humpback dolphin',
		group: 'cetacean',
		iucn: { code: 'VU', label: '易危' },
		desc: '闽南沿海最具代表性的国家一级保护动物，成年个体体色偏粉白，常在近岸浅海活动。',
		image: '/static/species/placeholder-1.png',
		local: true,
		stats: {
			length: '成体 2.0–2.5 米，幼体约 1 米',
			weight: '150–230 千克',
			lifespan: '30–40 年',
			depth: '多在 20 米以内的近岸浅水',
			diet: '以鲻科、石首鱼科等近岸鱼类为主食',
			habitat: '河口、红树林与近岸浅海，也会进入珠江水系',
			distribution: '西太平洋与东印度洋沿岸，中国以珠江口、厦门、雷州湾等地种群最知名'
		},
		habits: [
			['活动', '多在近岸浅水缓慢巡游，常单头或小群出现，靠回声定位在浑浊河口水域捕食'],
			['社会性', '珠江口种群多结成数头到十余头的小群，母幼关系紧密'],
			['现状', '受填海、航运、渔业误捕与水质影响，多个河口种群数量下降']
		],
		funFacts: [
			'成年个体并不白：随着年龄增长逐渐褪去深色斑点，皮下血管透出粉红色，看起来是粉白的。',
			'它是少数能长期生活在河口咸淡水里的海豚，厦门近海与珠江口都能见到稳定种群。',
			'国家一级保护野生动物，2017 年被 IUCN 列为易危（VU）。'
		],
		identifyTips: [
			'背鳍小而三角形，位于背部中央略靠后，没有明显的长吻。',
			'成体体色粉白且带细密斑点，幼体则偏灰，出水时看背鳍轮廓最容易与宽吻海豚区分。'
		],
		sources: [
			{ title: 'IUCN Red List: Sousa chinensis', url: 'https://www.iucnredlist.org/species/82031425/50383626' },
			{ title: 'GBIF 物种名录：Sousa chinensis', url: 'https://www.gbif.org/species/2440447' }
		]
	},
	{
		id: 102,
		name: '大黄鱼',
		latinName: 'Larimichthys crocea',
		enName: 'Large yellow croaker',
		group: 'fish',
		iucn: { code: 'CR', label: '极危' },
		desc: '福建近海传统经济鱼类，体色金黄，曾因过度捕捞资源衰退，是闽海渔业文化的重要符号。',
		image: '/static/species/placeholder-1.png',
		local: true,
		stats: {
			length: '常见 30–40 厘米，最大可达 60 厘米以上',
			weight: '常见 400–800 克',
			lifespan: '约 10–20 年',
			depth: '多在 100 米以内的沿岸与近海',
			diet: '以小型鱼类、虾类与底栖甲壳类为食',
			habitat: '近岸泥沙底质、河口咸淡水交汇区与内湾',
			distribution: '中国东海、黄海南部至南海北部近岸，福建宁德官井洋是著名产卵场'
		},
		habits: [
			['洄游', '春季游向内湾与河口产卵，秋冬季向外海深水区越冬'],
			['社会性', '产卵期结成较大群体，靠鳔肌发出"咕咕"声，渔民据此判断鱼群位置'],
			['现状', 'IUCN 评为极危（CR），野生资源依赖禁渔期与增殖放流恢复']
		],
		funFacts: [
			'大黄鱼会"叫"：鱼鳔与鳔肌收缩发出声响，过去渔民夜里靠听声音找鱼群。',
			'福建宁德官井洋是其最重要的产卵场之一，当地养殖产业与野生种群保护高度相关。',
			'体色金黄来自皮肤色素细胞，离水后很快就会褪成灰白。'
		],
		identifyTips: [
			'体侧下半部呈金黄色，背侧灰褐，尾柄细长，与同属小黄鱼相比吻部更钝、体型更大。',
			'耳石（鱼脑石）明显大于小黄鱼，是渔业鉴定上常用的区分特征。'
		],
		sources: [
			{ title: 'IUCN Red List: Larimichthys crocea', url: 'https://www.iucnredlist.org/species/49182559/49271890' },
			{ title: 'GBIF 物种名录：Larimichthys crocea', url: 'https://www.gbif.org/species/2400181' }
		]
	},
	{
		id: 103,
		name: '中国鲎',
		latinName: 'Tachypleus tridentatus',
		enName: 'Tri-spine horseshoe crab',
		group: 'other',
		iucn: { code: 'EN', label: '濒危' },
		desc: '被称为"活化石"的古老节肢动物，蓝色血液用于鲎试剂生产，福建沿海是其重要栖息地之一。',
		image: '/static/species/placeholder-1.png',
		local: true,
		stats: {
			length: '头胸甲宽约 30 厘米，含尾剑全长可达 60–80 厘米',
			weight: '约 1–3 千克',
			lifespan: '约 15–20 年',
			depth: '沿岸浅海至约 30 米，沙泥底质为主',
			diet: '杂食，取食软体动物、多毛类与藻类',
			habitat: '潮间带沙滩与浅海沙泥底，幼体在滩涂育肥',
			distribution: '东海与南海北部沿岸，福建平潭、霞浦等地有产卵与育幼记录'
		},
		habits: [
			['繁殖', '春夏大潮时上滩产卵，卵埋在沙中，幼体随潮水回到浅海'],
			['活动', '夜间活动为主，靠书香与步足在沙泥中翻找食物'],
			['现状', 'IUCN 评为濒危（EN），受滩涂开发、误捕与取血影响']
		],
		funFacts: [
			'它的血是蓝色的：血液中含铜的血蓝蛋白，遇到细菌内毒素会凝固，这也是鲎试剂检测的原理。',
			'4 亿多年前的化石形态与今天几乎一致，被称为"活化石"。',
			'幼体要在滩涂上生活近十年才性成熟，因此滩涂一旦被占就很难恢复种群。'
		],
		identifyTips: [
			'头胸甲呈马蹄形，后缘两侧有锯齿状棘，尾剑长而尖。',
			'与中国鲎同域分布的圆尾鲎尾剑较圆钝且有毒，采捕时务必区分。'
		],
		sources: [
			{ title: 'IUCN Red List: Tachypleus tridentatus', url: 'https://www.iucnredlist.org/species/213883/12139347' },
			{ title: 'GBIF 物种名录：Tachypleus tridentatus', url: 'https://www.gbif.org/species/1010608' }
		]
	},
	{
		id: 104,
		name: '文昌鱼',
		latinName: 'Branchiostoma belcheri',
		enName: 'Belcher\'s lancelet',
		group: 'other',
		iucn: { code: 'DD', label: '数据缺乏' },
		desc: '头索动物，是研究脊椎动物起源的重要模式生物，厦门与泉州近海的文昌鱼保护区全国知名。',
		image: '/static/species/placeholder-1.png',
		local: true,
		stats: {
			length: '体长约 3–5 厘米',
			weight: '不足 1 克',
			lifespan: '约 2–3 年',
			depth: '潮间带至 20 米左右的浅海沙质底',
			diet: '以硅藻与有机碎屑为食，靠触手滤食',
			habitat: '洁净的细沙底质，需要较好的水交换',
			distribution: '厦门、泉州近海及黄渤海部分水域，厦门刘五店是历史著名的文昌鱼渔场'
		},
		habits: [
			['活动', '身体大半埋在沙里，只露出前端触手滤食，受扰动会迅速钻入沙中'],
			['繁殖', '春夏夜间在水层中产卵受精，幼体随潮流扩散'],
			['现状', 'IUCN 评为数据缺乏（DD），受采砂、围填海与底质破坏威胁']
		],
		funFacts: [
			'它没有真正的头和脑，但有脊索和背神经管，是理解脊椎动物起源的关键类群。',
			'厦门刘五店曾是我国唯一形成规模的文昌鱼渔场，因底质破坏在上世纪后期消失。',
			'文昌鱼的脊索终生保留，肌肉分节（肌节）排列整齐，切片下非常易认。'
		],
		identifyTips: [
			'体呈半透明鱼形但无眼无头，前端有一圈触手，尾鳍呈矛尖状。',
			'与幼鱼的区别：文昌鱼没有成对的眼与鳍，且体侧肌节呈明显的斜向排列。'
		],
		sources: [
			{ title: 'IUCN 物种信息：Branchiostoma belcheri', url: 'https://www.iucnredlist.org/' },
			{ title: 'GBIF 物种名录：Branchiostoma belcheri', url: 'https://www.gbif.org/species/2259905' }
		]
	}
]

/* ============================ 工具函数 ============================ */

/** 图片地址归一：后端下发的 /media/... 要补服务端来源，空值按 id 回退本地图 */
export function resolveMediaUrl(url, fallbackId) {
	const id = Number(fallbackId) || 0
	const fallback = '/static/species/placeholder-1.png'
	if (!url) return fallback

	let text = String(url)
	if (/^\d+-\d+(-thumb)?\.(jpg|jpeg|png|webp)$/i.test(text)) text = '/media/' + text
	if (text.indexOf('/media/') !== 0) return text

	// App 端 API_BASE 是绝对地址，媒体同样直连服务器
	if (/^https?:\/\//i.test(API_BASE)) return SERVER_ORIGIN + text

	// H5：同源托管在 3000 / 3100 时直接可用；开发端口（如 5180）要补服务器来源
	if (typeof location !== 'undefined' && location && location.port) {
		const port = String(location.port)
		if (port !== '3000' && port !== '3100') return SERVER_ORIGIN + text
	}
	return text
}

/** '无危 LC' / '国家二级保护' → { code, label } */
function parseIucn(raw) {
	const text = String(raw || '')
	const hit = text.match(/\b(EX|EW|CR|EN|VU|NT|LC|DD|NE)\b/i)
	if (hit) {
		const code = hit[1].toUpperCase()
		return { code: code, label: IUCN_LABEL[code] || code }
	}
	return { code: 'NE', label: IUCN_LABEL.NE }
}

function groupNameOf(key) {
	return GROUP_NAME[key] || '其他'
}

function toArray(value) {
	return Array.isArray(value) ? value : []
}

/** 后端列表可能叫 data / list / items，统一成数组 */
function pickList(payload) {
	if (Array.isArray(payload)) return payload
	if (!payload) return []
	return toArray(payload.data || payload.list || payload.items || payload.records)
}

/**
 * 后端单条 → 页面契约。
 * 兼容 WP6b 的目标结构，也兼容还没升级时缺字段的旧结构（例如只有 name/category）。
 */
function normalizeSpecies(raw, fallbackId) {
	if (!raw || typeof raw !== 'object') return null
	const id = raw.id !== undefined ? raw.id : fallbackId
	const meta = LEGACY_META[id] || {}
	const group = raw.group || raw.groupKey || meta.group || ''
	const latinName = raw.latinName || raw.latin || meta.latinName || ''
	const enName = raw.enName || raw.englishName || meta.enName || ''

	const iucnSource = raw.iucn
	const iucn = iucnSource && iucnSource.code
		? { code: String(iucnSource.code).toUpperCase(), label: iucnSource.label || IUCN_LABEL[String(iucnSource.code).toUpperCase()] || '' }
		: parseIucn(raw.iucnCode || raw.protectionLevel)

	const images = toArray(raw.images)
	const mediaImages = images.map((item, index) => {
		if (typeof item === 'string') {
			return {
				thumb: resolveMediaUrl(item, id),
				large: resolveMediaUrl(item, id),
				author: raw.imageAuthor || '课程演示素材',
				license: raw.imageLicense || '仅用于课程演示',
				licenseUrl: '',
				sourceUrl: ''
			}
		}
		const thumb = resolveMediaUrl(item.thumbUrl || item.thumb || item.largeUrl || item.large || item.url, id)
		return {
			thumb: thumb,
			large: resolveMediaUrl(item.largeUrl || item.large || item.thumbUrl || item.thumb || item.url, id),
			author: item.author || item.creator || '未标注',
			license: item.license || '未标注',
			licenseUrl: item.licenseUrl || '',
			sourceUrl: item.sourceUrl || item.descriptionUrl || ''
		}
	})

	const legacyImages = mediaImages.length
		? mediaImages.map((item) => item.large)
		: [resolveMediaUrl(raw.image, id), '/static/species/placeholder-1.png']

	return Object.assign({}, raw, {
		id: id,
		name: raw.name || '',
		aliases: toArray(raw.aliases),
		latinName: latinName,
		enName: enName,
		group: group,
		groupName: raw.groupName || groupNameOf(group),
		local: raw.local === true,
		taxonomy: raw.taxonomy || { phylum: '', class: '', order: '', family: '', gbifKey: 0 },
		iucn: iucn,
		stats: raw.stats || {},
		summary: raw.summary || raw.desc || '',
		intro: raw.intro || '',
		morphology: raw.morphology || '',
		habits: toArray(raw.habits),
		conservation: raw.conservation || '',
		funFacts: toArray(raw.funFacts),
		identifyTips: toArray(raw.identifyTips),
		similar: toArray(raw.similarSpecies || raw.similar).map((s) => (s && typeof s === 'object' ? Object.assign({}, s, { thumb: resolveMediaUrl(s.thumb || s.image, s.id), image: resolveMediaUrl(s.image || s.thumb, s.id) }) : s)),
		image: resolveMediaUrl(raw.image || (mediaImages[0] && mediaImages[0].thumb), id),
		thumb: resolveMediaUrl(raw.thumb || (mediaImages[0] && mediaImages[0].thumb), id),
		bigImage: resolveMediaUrl(raw.bigImage || (mediaImages[0] && mediaImages[0].large), id),
		images: mediaImages.length ? legacyImages : toArray(raw.images),
		mediaImages: mediaImages,
		sources: toArray(raw.sources),
		descriptionNodes: raw.descriptionNodes || null,
		legacyStats: raw.legacyStats || null
	})
}

/* ============================ 本地数据集 ============================ */

/** mock 的 stats 是中文键，映射到契约字段 */
function mapLegacyStats(stats) {
	const source = stats || {}
	return {
		length: source['体长'] || '',
		weight: source['体重'] || '',
		lifespan: source['寿命'] || '',
		depth: source['深度'] || source['栖息深度'] || '',
		distribution: source['分布'] || '',
		habitat: source['栖息环境'] || source['栖息地'] || '',
		diet: source['食性'] || ''
	}
}

/** 从 rich-text 节点里还原纯文本 */
function nodesToText(nodes) {
	if (!nodes) return ''
	if (typeof nodes === 'string') return nodes.replace(/<[^>]+>/g, '')
	if (!Array.isArray(nodes)) return ''
	return nodes
		.map((node) => {
			if (!node) return ''
			if (typeof node === 'string') return node
			if (node.type === 'text') return node.text || ''
			if (node.children) return nodesToText(node.children)
			return ''
		})
		.join('')
		.replace(/\s+/g, ' ')
		.trim()
}

/**
 * mock 的详情正文是一串「小标题 + 段落」节点，这里按小标题拆成结构化字段。
 * 拆开之后详情页的「物种介绍 / 形态特征 / 生活习性 / 保护现状」各就各位，
 * 不会出现同一段文字既在介绍里又在形态里重复一遍。
 */
function splitDescriptionNodes(nodes) {
	const result = { intro: '', morphology: '', habits: '', conservation: '', sections: [] }
	if (!Array.isArray(nodes)) return result

	let current = ''
	let buffer = []
	const flush = () => {
		const text = nodesToText(buffer).replace(/\s+/g, ' ').trim()
		if (text) {
			result.sections.push({ title: current, text: text })
			if (/简介|介绍/.test(current)) result.intro = text
			else if (/形态/.test(current)) result.morphology = text
			else if (/习性|行为/.test(current)) result.habits = text
			else if (/保护/.test(current)) result.conservation = text
		}
		buffer = []
	}

	nodes.forEach((node) => {
		const isHeading = node && (node.name === 'h3' || node.name === 'h4')
		if (isHeading) {
			flush()
			current = nodesToText([node]).trim()
			return
		}
		buffer.push(node)
	})
	flush()
	return result
}

/** 专题物种（中华白海豚 / 大黄鱼 / 中国鲎 / 文昌鱼）直接按契约结构返回 */
function buildLocalOnlyDetail(item) {
	const mediaImages = [{
		thumb: item.image,
		large: item.image,
		author: '课程演示素材',
		license: '仅用于课程演示',
		licenseUrl: '',
		sourceUrl: ''
	}]
	return {
		id: item.id,
		name: item.name,
		aliases: [],
		latinName: item.latinName || '',
		enName: item.enName || '',
		group: item.group || 'other',
		groupName: groupNameOf(item.group),
		local: true,
		taxonomy: { phylum: '', class: '', order: '', family: '', gbifKey: 0 },
		iucn: item.iucn || parseIucn(''),
		stats: Object.assign({ length: '', weight: '', lifespan: '', depth: '', distribution: '', habitat: '', diet: '' }, item.stats || {}),
		summary: item.desc || '',
		intro: item.desc || '',
		morphology: (item.stats && item.stats.length ? '成体规格：' + item.stats.length + '。' : '') + (item.desc || ''),
		habits: toArray(item.habits),
		conservation: '',
		funFacts: toArray(item.funFacts),
		identifyTips: toArray(item.identifyTips),
		similar: [],
		image: item.image,
		thumb: item.image,
		bigImage: item.image,
		images: [item.image],
		mediaImages: mediaImages,
		sources: toArray(item.sources),
		descriptionNodes: null,
		legacyStats: null,
		isHot: false,
		updatedAt: ''
	}
}

/** 把 mock 的 25 条包成契约结构（详情级） */
function buildLocalDetail(id) {
	const only = LOCAL_ONLY.find((item) => Number(item.id) === Number(id))
	if (only) return buildLocalOnlyDetail(only)

	const raw = getSpeciesDetail(id)
	const meta = LEGACY_META[raw.id] || {}
	const profile = raw.stats || {}
	const sections = splitDescriptionNodes(raw.descriptionNodes)
	const stats = mapLegacyStats(profile)
	const habits = toArray(raw.habits)

	// mock 没单独给食性字段时，从 habits 的"食性"一项里取
	if (!stats.diet && habits.length) {
		const pair = habits.find((item) => Array.isArray(item) && item[0] === '食性')
		if (pair) stats.diet = pair[1]
	}

	const iucn = parseIucn(profile['保护等级'])
	const mediaImages = toArray(raw.images).map((url) => ({
		thumb: url,
		large: url,
		author: '课程演示素材',
		license: '仅用于课程演示',
		licenseUrl: '',
		sourceUrl: ''
	}))

	return {
		id: raw.id,
		name: raw.name,
		aliases: [],
		latinName: meta.latinName || '',
		enName: meta.enName || '',
		group: meta.group || '',
		groupName: groupNameOf(meta.group),
		local: LEGACY_LOCAL_IDS.indexOf(raw.id) >= 0,
		taxonomy: { phylum: '', class: raw.category || '', order: '', family: '', gbifKey: 0 },
		iucn: iucn,
		stats: stats,
		summary: raw.desc || '',
		intro: sections.intro || raw.desc || '',
		morphology: sections.morphology || '',
		habits: splitHabits(sections.habits) || habits,
		conservation: sections.conservation || '',
		funFacts: [],
		identifyTips: [],
		similar: [],
		image: raw.image,
		thumb: raw.image,
		bigImage: raw.bigImage,
		images: toArray(raw.images),
		mediaImages: mediaImages,
		sources: [],
		descriptionNodes: raw.descriptionNodes || null,
		legacyStats: profile,
		isHot: raw.isHot === true,
		updatedAt: ''
	}
}

/**
 * mock 的「生活习性」是一整段连写（食性：…活动：…社会性：…），
 * 按这几个标签拆成多行，详情页读起来才像词条而不是一段流水账。
 */
function splitHabits(text) {
	const raw = String(text || '').trim()
	if (!raw) return null
	const labels = ['食性', '活动', '社会性', '繁殖', '分布', '习性']
	const pattern = new RegExp('(' + labels.join('|') + ')：', 'g')
	const parts = []
	let lastIndex = 0
	let match
	let lastLabel = ''
	while ((match = pattern.exec(raw)) !== null) {
		if (lastLabel) {
			parts.push([lastLabel, raw.slice(lastIndex, match.index).trim()])
		} else if (match.index > 0) {
			// 第一个标签之前的引导句，单独留一行
			const lead = raw.slice(0, match.index).trim()
			if (lead) parts.push(['概述', lead])
		}
		lastLabel = match[1]
		lastIndex = match.index + match[0].length
	}
	if (lastLabel) parts.push([lastLabel, raw.slice(lastIndex).trim()])
	return parts.filter((item) => item[1]).length ? parts.filter((item) => item[1]) : null
}

/** 卡片级精简结构，列表页不用拉详情 */
function toCard(detail) {
	return {
		id: detail.id,
		name: detail.name,
		latinName: detail.latinName,
		enName: detail.enName,
		group: detail.group,
		groupName: detail.groupName,
		local: detail.local,
		iucn: detail.iucn,
		summary: detail.summary,
		desc: detail.summary,
		image: detail.image,
		thumb: detail.thumb,
		isHot: detail.isHot === true
	}
}

/** 同组相似物种：详情页没有后端 similar 时用来兜底 */
function localSimilar(detail, limit = 3) {
	return LOCAL_CARDS
		.filter((item) => item.id !== detail.id && item.group && item.group === detail.group)
		.slice(0, limit)
		.map((item) => ({ id: item.id, name: item.name, latinName: item.latinName, thumb: item.thumb, iucn: item.iucn }))
}

const LOCAL_CARDS = speciesList.map((item) => toCard(buildLocalDetail(item.id))).concat(
	LOCAL_ONLY.map((item) => toCard(normalizeSpecies(item, item.id)))
)

function localHome() {
	const localCards = LOCAL_CARDS.filter((item) => item.local)
	// "每日一物种"按日期取模，同一天进来看到的是同一个，跨天会换
	const dayIndex = Math.floor(Date.now() / 86400000) % LOCAL_CARDS.length
	return {
		banners: bannerList.slice(),
		dailySpecies: LOCAL_CARDS[dayIndex] ? buildLocalDetail(LOCAL_CARDS[dayIndex].id) : null,
		hotSpecies: LOCAL_CARDS.filter((item) => item.isHot).slice(0, 6),
		localSpecies: localCards.slice(0, 4),
		totalSpecies: LOCAL_CARDS.length,
		localTotal: localCards.length
	}
}

function localGroups() {
	const counts = {}
	LOCAL_CARDS.forEach((item) => {
		if (item.group) counts[item.group] = (counts[item.group] || 0) + 1
	})
	return GROUP_DEFS.map((item) => Object.assign({}, item, { count: counts[item.key] || 0 }))
}

function localList(options) {
	const opts = options || {}
	const page = Math.max(1, Number(opts.page) || 1)
	const pageSize = Math.max(1, Number(opts.pageSize) || 10)
	const keyword = String(opts.keyword || '').trim()
	const group = String(opts.group || '').trim()
	const iucn = String(opts.iucn || '').trim().toUpperCase()
	const local = opts.local === true

	const filtered = LOCAL_CARDS.filter((item) => {
		if (local && !item.local) return false
		if (group && item.group !== group) return false
		if (iucn && (!item.iucn || item.iucn.code !== iucn)) return false
		if (keyword) {
			const haystack = [item.name, item.latinName, item.groupName, item.summary].join(' ')
			if (haystack.indexOf(keyword) < 0) return false
		}
		return true
	})

	const start = (page - 1) * pageSize
	const data = filtered.slice(start, start + pageSize)
	return {
		data: data,
		total: filtered.length,
		page: page,
		pageSize: pageSize,
		hasMore: start + data.length < filtered.length
	}
}

function localPickByIds(ids) {
	return toArray(ids)
		.map((id) => LOCAL_CARDS.find((item) => String(item.id) === String(id)))
		.filter(Boolean)
}

/* ============================ 远端请求 ============================ */

const useHttp = () => AUTH_MODE === 'http'

/**
 * 后端物种接口是否已经上线。
 *
 * WP6b（server/routes/species.js 与 /api/species/* 五个接口）还没合进 master，
 * 现在请求只会拿到 404/502，浏览器控制台会记一条 "Failed to load resource"，
 * 而页面拿到的仍然是本地数据。所以这一阶段先不发起请求：
 *   - WP6b 合并后，把下面这个常量改成 true 即可切到在线数据；
 *   - 代码路径（契约字段、分页、筛选、详情、兜底）已经全部写好，不需要再改。
 */
const SPECIES_API_READY = true

/** 运行期熔断：一次失败后本次会话不再重试，避免每翻一页都报一次网络错误 */
let remoteDisabled = false

/**
 * GET /species/... ；任何异常都返回 null，由调用方回退本地数据。
 * 物种数据不涉及登录态，可以匿名取，避免未登录时被 401 打断。
 */
async function getRemote(path, data) {
	if (!SPECIES_API_READY || remoteDisabled) return null
	if (!useHttp()) return null
	try {
		const payload = await request({ url: path, method: 'GET', data: data, auth: false, timeout: 8000 })
		return payload === undefined ? null : payload
	} catch (error) {
		// 404 / 5xx / 断网都说明后端这一刻用不了，本次会话直接走本地数据
		remoteDisabled = true
		return null
	}
}

/* ============================ 对外接口 ============================ */

/** 首页聚合数据：轮播 + 每日一物种 + 热门 + 福建沿海 + 总数 */
export async function fetchHomeData() {
	const remote = await getRemote('/species/home')
	if (remote && (remote.dailySpecies || remote.hotSpecies || remote.localSpecies || remote.banners)) {
		const fallback = localHome()
		return {
			banners: toArray(remote.banners).length ? toArray(remote.banners) : fallback.banners,
			dailySpecies: normalizeSpecies(remote.dailySpecies, remote.dailySpecies && remote.dailySpecies.id),
			hotSpecies: pickList(remote.hotSpecies).map((item) => normalizeSpecies(item, item.id)).filter(Boolean),
			localSpecies: pickList(remote.localSpecies).map((item) => normalizeSpecies(item, item.id)).filter(Boolean),
			totalSpecies: Number(remote.totalSpecies) || LOCAL_CARDS.length,
			localTotal: Number(remote.localTotal) || LOCAL_CARDS.filter((item) => item.local).length
		}
	}
	return localHome()
}

/** 兼容 WP2 的旧调用点 */
export async function fetchBanners() {
	const home = await fetchHomeData()
	return home.banners
}

/** 兼容 WP2 的旧调用点 */
export async function fetchHotSpecies(limit = 6) {
	const home = await fetchHomeData()
	const list = home.hotSpecies.length ? home.hotSpecies : LOCAL_CARDS.filter((item) => item.isHot)
	return list.slice(0, limit)
}

/** 12 个类群及其物种数 */
export async function fetchSpeciesGroups() {
	const remote = await getRemote('/species/groups')
	const list = pickList(remote)
	if (list.length) {
		return list
			.map((item) => ({
				key: item.key || item.group || '',
				name: item.name || groupNameOf(item.key || item.group),
				order: Number(item.order) || 0,
				count: Number(item.count) || 0
			}))
			.filter((item) => item.key)
			.sort((a, b) => a.order - b.order)
	}
	return localGroups()
}

/**
 * 物种列表（分页 + 关键词 + 类群 + 福建沿海 + 保护等级）。
 * 旧签名 fetchSpeciesList(page, pageSize, keyword) 也兼容：只传三个数字/字符串时自动识别。
 */
export async function fetchSpeciesList(pageOrOptions = {}, pageSizeArg, keywordArg) {
	// 新签名传对象；老调用点传 (page, pageSize, keyword) 也认
	const opts = typeof pageOrOptions === 'number' || typeof pageOrOptions === 'string'
		? { page: pageOrOptions, pageSize: pageSizeArg, keyword: keywordArg }
		: (pageOrOptions || {})
	const page = Math.max(1, Number(opts.page) || 1)
	const pageSize = Math.max(1, Number(opts.pageSize) || 10)

	const params = { page: page, pageSize: pageSize }
	if (opts.keyword) params.keyword = String(opts.keyword).trim()
	if (opts.group) params.group = opts.group
	if (opts.local === true) params.local = 1
	if (opts.iucn) params.iucn = String(opts.iucn).toUpperCase()

	const remote = await getRemote('/species', params)
	const list = pickList(remote)
	if (list.length || (remote && Number(remote.total) >= 0)) {
		const data = list.map((item) => normalizeSpecies(item, item.id)).filter(Boolean)
		const total = Number(remote && (remote.total !== undefined ? remote.total : remote.count)) || data.length
		const hasMore = remote && remote.hasMore !== undefined
			? remote.hasMore === true
			: page * pageSize < total
		return { data: data, total: total, page: page, pageSize: pageSize, hasMore: hasMore }
	}
	return localList({ page, pageSize, keyword: opts.keyword, group: opts.group, local: opts.local, iucn: opts.iucn })
}

/** 物种详情：后端没有或字段不全时用本地同 id 兜底 */
export async function fetchSpeciesDetail(id) {
	const remote = await getRemote('/species/' + encodeURIComponent(id))
	const normalized = normalizeSpecies(remote, id)
	if (normalized && (normalized.summary || normalized.intro || normalized.latinName || normalized.mediaImages.length)) {
		if (!normalized.similar.length) normalized.similar = localSimilar(normalized)
		return normalized
	}

	const numericId = Number(id)
	const localCard = LOCAL_CARDS.find((item) => Number(item.id) === numericId)
	if (localCard) {
		const detail = buildLocalDetail(numericId)
		detail.similar = localSimilar(detail)
		return detail
	}
	// 后端有这条但字段很薄、本地也没有：返回已经归一过的对象，页面按缺字段渲染
	if (normalized) {
		normalized.similar = localSimilar(normalized)
		return normalized
	}
	return null
}

/** 按 id 批量取卡片（异步）：后端支持 ids 批量参数就用它，否则本地兜底 */
export async function fetchSpeciesByIds(ids) {
	const list = toArray(ids).filter((id) => id !== undefined && id !== null && id !== '')
	if (!list.length) return []
	const remote = await getRemote('/species', { ids: list.join(',') })
	const data = pickList(remote).map((item) => normalizeSpecies(item, item.id)).filter(Boolean)
	if (data.length) return data
	return localPickByIds(list)
}

/** 同步本地兜底，history.vue 这类不能 await 的调用点继续可用 */
export function pickSpeciesByIds(ids) {
	return localPickByIds(ids)
}

/**
 * 识别结果按名称找词条：中文名、别名、学名都算命中，双向包含以兼容
 * "中华白海豚"↔"白海豚"、"Tursiops truncatus"↔"宽吻海豚"这类差异。
 */
export function findLocalSpeciesByName(name) {
	const key = String(name || '').trim()
	if (!key) return null
	const lower = key.toLowerCase()

	const hit = LOCAL_CARDS.find((item) => {
		const names = [item.name, item.latinName].concat(item.aliases || [])
		return names.some((value) => {
			if (!value) return false
			const text = String(value)
			return text === key || text.toLowerCase() === lower || text.indexOf(key) >= 0 || key.indexOf(text) >= 0
		})
	})
	return hit || null
}

/** 供页面判断当前数据来自后端还是本地，用于提示条 */
export function isOfflineMode() {
	return !(SPECIES_API_READY && useHttp()) || remoteDisabled
}
