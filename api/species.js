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

/**
 * 类群通用视频黑名单。
 *
 * 素材库里的 /media/videos/<group>.mp4 是"按类群拍的通用短片"（cetacean.mp4 就是海豚在游），
 * 它是群系页可用的环境影像，但绝不能当成某个物种的专属视频——否则会出现
 * 「蓝鲸详情页放海豚视频」这种挂羊头卖狗肉的问题（真机反馈 6.jpg）。
 */
const GROUP_VIDEO_NAMES = [
	'cetacean.mp4',
	'pinniped.mp4',
	'shark_ray.mp4',
	'fish.mp4',
	'reptile.mp4',
	'seabird.mp4',
	'cephalopod.mp4',
	'mollusc.mp4',
	'crustacean.mp4',
	'cnidarian.mp4',
	'echinoderm.mp4',
	'other.mp4',
	'ocean-default.mp4'
]

/** 取路径末端的文件名（去掉 query），用于判断是不是类群通用片 */
function videoFileName(rawUrl) {
	const text = String(rawUrl || '').split('?')[0].split('#')[0]
	const index = text.lastIndexOf('/')
	return index >= 0 ? text.slice(index + 1) : text
}

function isGroupVideo(rawUrl) {
	const name = videoFileName(rawUrl).toLowerCase()
	return GROUP_VIDEO_NAMES.indexOf(name) >= 0
}

/**
 * 物种专属视频解析。
 *
 * 只有真的存在「某个物种自己的短片」时才返回可播地址：
 *   - 没有 rawUrl → 返回 ''（**不再拼 /media/videos/<group>.mp4 兜底**）；
 *   - rawUrl 指向类群通用片 → 返回 ''（脏缓存里带进来的也要挡掉）；
 *   - 其余情况按 resolveMediaUrl 的规则补齐服务端来源。
 */
export function resolveSpeciesVideoUrl(rawUrl, id) {
	if (!rawUrl) return ''
	if (isGroupVideo(rawUrl)) return ''
	const text = String(rawUrl)
	if (/^https?:\/\//i.test(text)) return text
	if (text.indexOf('/media/') === 0) return resolveMediaUrl(text, id)
	// 形如 '2.mp4' 的裸文件名：物种视频也放 /media/videos 下
	if (/^[A-Za-z0-9._-]+\.(mp4|m4v|webm|mov)$/i.test(text)) return resolveMediaUrl('/media/videos/' + text, id)
	return text
}

/**
 * 群系影像解析。
 *
 * 群系专题页允许（也应该）用类群通用短片当环境影像，所以这里保留
 * 「没有就按 videoGroup 拼 /media/videos/<group>.mp4」的兜底逻辑。
 */
export function resolveBiomeVideoUrl(rawUrl, videoGroup, id) {
	const key = String(videoGroup || '').trim() || 'ocean-default'
	const fallback = '/media/videos/' + key + '.mp4'
	const source = rawUrl && !isGroupVideo(rawUrl) ? String(rawUrl) : fallback
	// 后端可能只给裸文件名（如 biome-intertidal.mp4）：补上视频目录再走媒体解析
	const normalized = /^[A-Za-z0-9._-]+\.(mp4|m4v|webm|mov)$/i.test(source) && source.indexOf('/') < 0
		? '/media/videos/' + source
		: source
	return resolveMediaUrl(normalized, id)
}

/**
 * 兼容旧签名的导出：`resolveVideoUrl(rawUrl, group, id)`。
 * 历史上物种与群系共用它，正是"物种挂类群视频"的根源；
 * 现在统一转给群系口径，**物种侧请改用 resolveSpeciesVideoUrl**。
 */
export function resolveVideoUrl(rawUrl, group, id) {
	return resolveBiomeVideoUrl(rawUrl, group, id)
}

/**
 * 图片去重用的 key：优先取文件名，取不到就退回整条 URL。
 * 后端可能用 /media/1-1.jpg、/media/1-3.jpg 指向同一张图，
 * 这里按文件名归一，避免缩略条里出现两张一模一样的图。
 */
function imageKeyOf(url) {
	const text = String(url || '').trim()
	if (!text) return ''
	const clean = text.split('?')[0].split('#')[0]
	const index = clean.lastIndexOf('/')
	return (index >= 0 ? clean.slice(index + 1) : clean).toLowerCase()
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
/* ============================ 四生境与野外安全 ============================ */

/**
 * 四生境分区：把 150 种从"海里"扩到"从潮间带到深海"的完整视野。
 * 后端（WP8a）如果下发 habitatZone 就直接用；没下发时前端按名称关键词 + 类群推导，
 * 保证任何时候卡片上都有生境标签，不出现空白。
 */
export const HABITAT_ZONES = [
	{ key: 'intertidal', name: '潮间带与滩涂', sub: '藤壶 · 寄居蟹 · 贝蟹 · 红树林', badge: '赶海常见' },
	{ key: 'coastal_air', name: '滨海湿地与海空', sub: '白鹭 · 黑脸琵鹭 · 海鸥 · 海兽', badge: '观鸟湿地' },
	{ key: 'reef_shallow', name: '珊瑚礁与浅海', sub: '珊瑚 · 海葵 · 小丑鱼 · 海龟', badge: '浅海潜游' },
	{ key: 'pelagic_deep', name: '远洋与深海', sub: '蓝鲸 · 虎鲸 · 鲨鳐 · 大王乌贼', badge: '深海巨兽' }
]

const ZONE_BY_KEY = HABITAT_ZONES.reduce((map, item) => {
	map[item.key] = item
	return map
}, {})

/** 名称关键词 → 生境，命中优先级高于类群兜底 */
const ZONE_KEYWORDS = [
	{
		zone: 'intertidal',
		words: ['藤壶', '寄居蟹', '牡蛎', '蛤', '蛏', '蚶', '贻贝', '扇贝', '螺', '蟹', '鲎', '文昌鱼', '海鞘', '石莼', '紫菜', '海带', '秋茄', '弹涂鱼', '沙蚕', '沙蟹', '招潮']
	},
	{
		zone: 'coastal_air',
		words: ['白鹭', '琵鹭', '鸥', '燕鸥', '鲣鸟', '海雀', '鹈鹕', '军舰鸟', '鸻', '鹬', '鹭', '海豹', '海狮', '海象', '海獭', '中华白海豚', '江豚']
	},
	{
		zone: 'reef_shallow',
		words: ['珊瑚', '海葵', '小丑鱼', '蝴蝶鱼', '海马', '海龟', '海星', '海胆', '海参', '章鱼', '乌贼', '砗磲', '龙虾', '石斑鱼', '雀鲷', '海兔', '海蛞蝓', '海蛇尾']
	},
	{
		zone: 'pelagic_deep',
		words: ['鲸', '海豚', '鲨', '鳐', '鲼', '金枪鱼', '旗鱼', '剑鱼', '大王乌贼', '水母', '翻车鱼', '带鱼', '鲭', '鲣']
	}
]

/** 类群兜底：关键词都没命中时按大类放进最贴近的生境 */
const ZONE_BY_GROUP = {
	cetacean: 'pelagic_deep',
	pinniped: 'coastal_air',
	seabird: 'coastal_air',
	shark_ray: 'pelagic_deep',
	fish: 'pelagic_deep',
	reptile: 'reef_shallow',
	cnidarian: 'reef_shallow',
	echinoderm: 'reef_shallow',
	cephalopod: 'reef_shallow',
	crustacean: 'intertidal',
	mollusc: 'intertidal',
	other: 'intertidal'
}

/** 按名称与类群推导生境，返回 HABITAT_ZONES 里的完整条目 */
export function deriveHabitatZone(name, group) {
	const text = String(name || '')
	for (const rule of ZONE_KEYWORDS) {
		if (rule.words.some((word) => text.indexOf(word) >= 0)) return ZONE_BY_KEY[rule.zone]
	}
	return ZONE_BY_KEY[ZONE_BY_GROUP[group] || 'intertidal']
}

/** 按 key 取生境定义，页面与接口共用 */
export function getHabitatZone(key) {
	return ZONE_BY_KEY[String(key || '')] || null
}

/**
 * 野外观察与接触安全提示。
 * 分三档：剧毒/高危严禁触碰、可能夹刺需留意、性情温和仍建议远观。
 */
const SAFETY_LEVELS = {
	danger: {
		level: 'danger',
		label: '高危 · 严禁触碰',
		color: '#D92D20',
		bg: '#FEF3F2',
		tip: '含剧毒刺细胞或毒素，赶海、潜水时请保持距离，不要徒手触碰、不要捡拾活体；若不慎受伤请立即用海水冲洗并尽快就医。'
	},
	caution: {
		level: 'caution',
		label: '留意 · 避免夹刺',
		color: '#B54708',
		bg: '#FFFAEB',
		tip: '可能夹伤、刺伤或蜇伤。翻石、抓取时戴厚手套并穿包脚鞋，不要把手伸进石缝与洞穴，离开时把石头放回原处。'
	},
	safe: {
		level: 'safe',
		label: '温和 · 远观为宜',
		color: '#027A48',
		bg: '#ECFDF3',
		tip: '性情温和，但仍应保持距离观察：不追逐、不投喂、不带走活体，随手带走垃圾与废弃渔网。'
	}
}

const DANGER_WORDS = ['箱水母', '僧帽水母', '芋螺', '河豚', '河鲀', '石头鱼', '毒鲉', '蓝环章鱼', '蓑鲉', '火珊瑚', '海蛇']
const CAUTION_WORDS = ['水母', '海蜇', '蟹', '龙虾', '虾蛄', '海胆', '魟', '鲼', '鲎', '海葵', '章鱼', '乌贼', '鲨', '鳐', '海鳝', '藤壶', '牡蛎', '贻贝']

/** 按名称推导安全等级；后端下发 safety 时以服务端为准 */
export function deriveSafety(name) {
	const text = String(name || '')
	if (DANGER_WORDS.some((word) => text.indexOf(word) >= 0)) return Object.assign({}, SAFETY_LEVELS.danger)
	if (CAUTION_WORDS.some((word) => text.indexOf(word) >= 0)) return Object.assign({}, SAFETY_LEVELS.caution)
	return Object.assign({}, SAFETY_LEVELS.safe)
}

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
	const rawMediaImages = images.map((item, index) => {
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

	// 同一张图可能以不同 URL（如 1-1 与 1-3 指向同一源）重复下发：按文件名去重
	const seenMedia = {}
	const mediaImages = rawMediaImages.filter((item) => {
		const key = imageKeyOf(item.large || item.thumb)
		if (!key) return true
		if (seenMedia[key]) return false
		seenMedia[key] = true
		return true
	})

	const legacyImages = mediaImages.length
		? mediaImages.map((item) => item.large)
		: [resolveMediaUrl(raw.image, id), '/static/species/placeholder-1.png']

	const speciesVideoUrl = resolveSpeciesVideoUrl(raw.videoUrl || raw.video, id)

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
		image: resolveMediaUrl(raw.image || raw.thumb || (mediaImages[0] && mediaImages[0].thumb), id),
		thumb: resolveMediaUrl(raw.thumb || raw.image || (mediaImages[0] && mediaImages[0].thumb), id),
		bigImage: resolveMediaUrl(raw.bigImage || raw.heroImage || raw.image || (mediaImages[0] && mediaImages[0].large), id),
		videoUrl: speciesVideoUrl,
		// 真实时长与开源实拍署名：后端有就原样透传，没有则按有无视频给一个合理默认
		videoDuration: String(raw.videoDuration || raw.durationText || raw.duration || (speciesVideoUrl ? '00:15' : '')),
		videoAuthor: String(raw.videoAuthor || ''),
		videoLicense: String(raw.videoLicense || ''),
		images: mediaImages.length ? legacyImages : toArray(raw.images),
		mediaImages: mediaImages,
		sources: toArray(raw.sources),
		descriptionNodes: raw.descriptionNodes || null,
		legacyStats: raw.legacyStats || null,
		// 生境与安全：服务端下发就用服务端的，没下发按名称/类群推导
		habitatZone: raw.habitatZone || deriveHabitatZone(raw.name, group),
		safety: raw.safety || deriveSafety(raw.name)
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
		isHot: detail.isHot === true,
		habitatZone: detail.habitatZone || deriveHabitatZone(detail.name, detail.group),
		safety: detail.safety || deriveSafety(detail.name)
	}
}

/** 同组相似物种：详情页没有后端 similar 时用来兜底 */
function localSimilar(detail, limit = 3) {
	return getLocalCards()
		.filter((item) => item.id !== detail.id && item.group && item.group === detail.group)
		.slice(0, limit)
		.map((item) => ({ id: item.id, name: item.name, latinName: item.latinName, thumb: item.thumb, iucn: item.iucn }))
}

/**
 * 离线兜底卡片（惰性单例）。
 *
 * 以前这里是顶层常量，模块一被 import 就要把 25 个物种的富文本详情全部构建一遍——
 * 哪怕这次访问走的是在线接口、一次都用不到。改成第一次真正需要兜底时才计算，
 * 之后复用同一份结果，首屏解析阶段就不用为离线数据买单。
 */
let localCardsCache = null

function getLocalCards() {
	if (localCardsCache) return localCardsCache
	localCardsCache = speciesList.map((item) => toCard(buildLocalDetail(item.id))).concat(
		LOCAL_ONLY.map((item) => toCard(normalizeSpecies(item, item.id)))
	)
	return localCardsCache
}

function localHome() {
	const localCards = getLocalCards().filter((item) => item.local)
	// "每日一物种"按日期取模，同一天进来看到的是同一个，跨天会换
	const dayIndex = Math.floor(Date.now() / 86400000) % getLocalCards().length
	return {
		banners: bannerList.slice(),
		dailySpecies: getLocalCards()[dayIndex] ? buildLocalDetail(getLocalCards()[dayIndex].id) : null,
		hotSpecies: getLocalCards().filter((item) => item.isHot).slice(0, 6),
		localSpecies: localCards.slice(0, 4),
		totalSpecies: getLocalCards().length,
		localTotal: localCards.length
	}
}

function localGroups() {
	const counts = {}
	getLocalCards().forEach((item) => {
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
	const zone = String(opts.zone || '').trim()

	const filtered = getLocalCards().filter((item) => {
		if (local && !item.local) return false
		if (group && item.group !== group) return false
		if (iucn && (!item.iucn || item.iucn.code !== iucn)) return false
		if (zone && (!item.habitatZone || item.habitatZone.key !== zone)) return false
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
		.map((id) => getLocalCards().find((item) => String(item.id) === String(id)))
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
async function fetchHomeDataRaw() {
	const remote = await getRemote('/species/home')
	if (remote && (remote.dailySpecies || remote.hotSpecies || remote.localSpecies || remote.banners)) {
		const fallback = localHome()
		return {
			banners: toArray(remote.banners).length ? toArray(remote.banners) : fallback.banners,
			dailySpecies: normalizeSpecies(remote.dailySpecies, remote.dailySpecies && remote.dailySpecies.id),
			hotSpecies: pickList(remote.hotSpecies).map((item) => normalizeSpecies(item, item.id)).filter(Boolean),
			localSpecies: pickList(remote.localSpecies).map((item) => normalizeSpecies(item, item.id)).filter(Boolean),
			totalSpecies: Number(remote.totalSpecies) || getLocalCards().length,
			localTotal: Number(remote.localTotal) || getLocalCards().filter((item) => item.local).length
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
	const list = home.hotSpecies.length ? home.hotSpecies : getLocalCards().filter((item) => item.isHot)
	return list.slice(0, limit)
}

/** 一次拉全量物种池，供后端不支持的筛选（生境）在本地兜底；同一会话只拉一次 */
let zonePoolPromise = null

async function fetchZonePool() {
	if (zonePoolPromise) return zonePoolPromise
	zonePoolPromise = (async () => {
		const all = []
		// 后端单页上限 50，最多翻 4 页拿满 150 条
		for (let page = 1; page <= 4; page++) {
			const remote = await getRemote('/species', { page: page, pageSize: 50 })
			const list = pickList(remote)
			if (!list.length) break
			list.forEach((item) => {
				const normalized = normalizeSpecies(item, item.id)
				if (normalized) all.push(normalized)
			})
			if (list.length < 50) break
		}
		return all
	})().catch(() => [])
	return zonePoolPromise
}

/** 与后端同口径的本地筛选：关键词 / 类群 / 福建沿海 / 保护等级 */
function matchLocalFilters(item, opts) {
	const keyword = String(opts.keyword || '').trim()
	const group = String(opts.group || '').trim()
	const iucn = String(opts.iucn || '').trim().toUpperCase()
	if (opts.local === true && item.local !== true) return false
	if (group && item.group !== group) return false
	if (iucn && (!item.iucn || item.iucn.code !== iucn)) return false
	if (keyword) {
		const haystack = [item.name, item.latinName, item.groupName, item.summary].join(' ')
		if (haystack.indexOf(keyword) < 0) return false
	}
	return true
}

/** 12 个类群及其物种数 */
async function fetchSpeciesGroupsRaw() {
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
 * 物种列表（分页 + 关键词 + 类群 + 福建沿海 + 保护等级 + 生境）。
 * 旧签名 fetchSpeciesList(page, pageSize, keyword) 也兼容：只传三个数字/字符串时自动识别。
 */
export async function fetchSpeciesList(pageOrOptions = {}, pageSizeArg, keywordArg) {
	// 新签名传对象；老调用点传 (page, pageSize, keyword) 也认
	const opts = typeof pageOrOptions === 'number' || typeof pageOrOptions === 'string'
		? { page: pageOrOptions, pageSize: pageSizeArg, keyword: keywordArg }
		: (pageOrOptions || {})
	const page = Math.max(1, Number(opts.page) || 1)
	const pageSize = Math.max(1, Number(opts.pageSize) || 10)
	const zone = String(opts.zone || '').trim()

	const params = { page: page, pageSize: pageSize }
	if (opts.keyword) params.keyword = String(opts.keyword).trim()
	if (opts.group) params.group = opts.group
	if (opts.local === true) params.local = 1
	if (opts.iucn) params.iucn = String(opts.iucn).toUpperCase()
	if (zone) params.zone = zone

	const remote = await getRemote('/species', params)
	const list = pickList(remote)

	if (zone) {
		const data = list.map((item) => normalizeSpecies(item, item.id)).filter(Boolean)
		if (remote && remote.total !== undefined) {
			const total = Number(remote.total) || 0
			const unfilteredTotal = remote.unfilteredTotal !== undefined ? Number(remote.unfilteredTotal) : total
			return {
				data: data,
				total: total,
				unfilteredTotal: unfilteredTotal,
				page: page,
				pageSize: pageSize,
				hasMore: remote.hasMore !== undefined ? remote.hasMore === true : page * pageSize < total
			}
		}

		const pool = await fetchZonePool()
		const filtered = pool.filter((item) =>
			item.habitatZone && item.habitatZone.key === zone && matchLocalFilters(item, opts)
		)
		const start = (page - 1) * pageSize
		const pageData = filtered.slice(start, start + pageSize)
		return {
			data: pageData,
			total: filtered.length,
			unfilteredTotal: filtered.length,
			page: page,
			pageSize: pageSize,
			hasMore: start + pageData.length < filtered.length
		}
	}

	if (list.length || (remote && Number(remote.total) >= 0)) {
		const data = list.map((item) => normalizeSpecies(item, item.id)).filter(Boolean)
		const total = Number(remote && (remote.total !== undefined ? remote.total : remote.count)) || data.length
		const unfilteredTotal = remote && remote.unfilteredTotal !== undefined ? Number(remote.unfilteredTotal) : total
		const hasMore = remote && remote.hasMore !== undefined
			? remote.hasMore === true
			: page * pageSize < total
		return { data: data, total: total, unfilteredTotal: unfilteredTotal, page: page, pageSize: pageSize, hasMore: hasMore }
	}
	return localList({ page, pageSize, keyword: opts.keyword, group: opts.group, local: opts.local, iucn: opts.iucn, zone: zone })
}

/** 物种详情：后端没有或字段不全时用本地同 id 兜底 */
async function fetchSpeciesDetailRaw(id) {
	const remote = await getRemote('/species/' + encodeURIComponent(id))
	const normalized = normalizeSpecies(remote, id)
	if (normalized && (normalized.summary || normalized.intro || normalized.latinName || normalized.mediaImages.length)) {
		if (!normalized.similar.length) normalized.similar = localSimilar(normalized)
		return normalized
	}

	const numericId = Number(id)
	const localCard = getLocalCards().find((item) => Number(item.id) === numericId)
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

	const hit = getLocalCards().find((item) => {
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

/* ============================ 海洋科普微专栏 ============================ */

/**
 * 12 篇科普专栏的离线兜底数据。
 * 优先请求后端 /species/articles，拿不到就用这份内置富图文内容，
 * 保证专栏入口任何时候都能点开、都有实拍配图与本节要点可读。
 * 前 6 篇顺序与后端 id: 1..6 严格一一对应，7..12 与后端 id: 7..12 对齐，确保 slugIdx + 1 映射零错位；
 * related / speciesId 对应 server/seed/species.json 的真实物种 id，配图均已核验存在于 server/seed/media/。
 */
const LOCAL_ARTICLES = [
	{
		id: 'intertidal-guide',
		title: '潮间带赶海观察指南：礁石上的藤壶、寄居蟹与牡蛎',
		subtitle: '退潮后的两小时，是一片垂直分布的迷你森林',
		summary: '退潮后的两小时，是一片垂直分布的迷你森林。学会看懂潮位线，赶海就不只是捡贝壳。',
		category: '潮间带观察',
		minutes: 6,
		cover: '/media/118-1.jpg',
		author: '观海识物编辑部',
		lead: '潮间带是陆地与海洋之间那条会呼吸的缝。它每天两次被海水淹没、两次暴露在空气里，住在这里的生物都得同时扛住干燥、暴晒、浪击和捕食者。看懂它们怎么"排班"，是赶海最有意思的部分。',
		sections: [
			{
				title: '一条垂直的生存阶梯',
				paragraphs: [
					'从高潮线走到低潮线，短短十几米，环境差异比从山脚到山顶还剧烈。最上面是藤壶与滨螺的地盘，它们能闭壳保水熬过数小时暴晒；中间是牡蛎与贻贝组成的"水泥层"，靠彼此挤压抵御浪击；最下面才轮到海葵、海星和藻类。',
					'所以"越往下物种越丰富"是对的，但越往下也越危险：湿滑的藻面、突然涨回来的潮水，都在下面等着。'
				],
				keyPoint: '潮间带生物按耐旱力从高潮线到低潮线呈垂直带状分布，低潮带生物丰富但湿滑涨潮风险更高。'
			},
			{
				title: '藤壶：把自己浇筑在石头上',
				paragraphs: [
					'藤壶是甲壳动物，和虾蟹是亲戚，只是成年后不再搬家。它用自身分泌的胶质把自己粘死在礁石上，只留一对羽毛状的蔓足伸出壳口滤食。',
					'退潮时它会紧闭壳板保住体内水分，看起来像一块白色小火山。别小看这层壳：船底一旦被它占领，油耗能涨两成，这也是它成为著名"污损生物"的原因。'
				],
				image: '/media/118-2.jpg',
				caption: '附着在潮间带礁石表面的藤壶钙质外壳群落',
				author: 'Annette Sønvisen',
				license: 'CC BY 4.0',
				speciesId: 118,
				speciesName: '藤壶',
				keyPoint: '藤壶属于甲壳类动物，成体分泌强力胶质永久固着在礁石表面，靠羽状蔓足滤食海水浮游生物。'
			},
			{
				title: '寄居蟹：一辈子在找房子',
				paragraphs: [
					'寄居蟹的腹部柔软无壳，必须钻进空螺壳里保护自己。随着长大要不断换更大的壳，遇到合适的会"验房"：翻过来看壳口、敲一敲、量一量。',
					'更有意思的是壳上的"室友"：有些海葵会附着在寄居蟹的壳上，随它移动、吃它剩下的食物，寄居蟹则获得刺细胞的保护——这是典型的互利共生。观察时请把翻开的石头放回原位，空壳也请放回去。'
				],
				image: '/media/115-2.jpg',
				caption: '寄居蟹背负空螺壳在潮间带浅水礁石间爬行觅食',
				author: 'Rory Wilson',
				license: 'CC BY 4.0',
				speciesId: 115,
				speciesName: '寄居蟹',
				keyPoint: '寄居蟹需终生寻找合适空螺壳护身，甚至会与海葵互利共生，赶海留住空壳就是保护它的"房源"。'
			},
			{
				title: '牡蛎礁：被低估的海岸基础设施',
				paragraphs: [
					'成片的牡蛎壳堆叠成礁，是天然的消浪堤。它们滤食水中的藻类与悬浮物，一只成年牡蛎一天能过滤上百升海水。',
					'福建沿海的牡蛎养殖与野生牡蛎礁世代共存，但采捕、围填与污染让天然礁体大幅减少。赶海时看到的"整片白壳"，往往就是一段还在生长的海岸防线。'
				],
				image: '/media/94-3.jpg',
				caption: '成片固着生长、构筑潮间带微栖息地的牡蛎礁群',
				author: 'Jorge Lobo & Claudia Hollatz',
				license: 'CC BY 4.0',
				speciesId: 94,
				speciesName: '福建牡蛎',
				keyPoint: '成片牡蛎礁既能消浪护岸，又能高效过滤海水悬浮物，为幼鱼幼蟹提供宝贵的缝隙庇护所。'
			}
		],
		related: [
			{ id: 118, name: '藤壶' },
			{ id: 115, name: '寄居蟹' },
			{ id: 94, name: '福建牡蛎' },
			{ id: 141, name: '中国鲎' }
		]
	},
	{
		id: 'coral-symbiosis',
		title: '珊瑚不是植物也不是石头：虫黄藻与珊瑚礁的共生奇迹',
		subtitle: '一座珊瑚礁，是无数微小生命共同建造的"海底城市"',
		summary: '珊瑚虫体内住着上百万个单细胞藻类，它们交换的是一顿饭，也是一整片礁盘。',
		category: '珊瑚礁生态',
		minutes: 7,
		cover: '/media/127-1.jpg',
		author: '观海识物编辑部',
		lead: '很多人第一次浮潜看到珊瑚，会以为那是彩色的岩石。其实每一丛珊瑚都是由成千上万个只有几毫米的珊瑚虫建成的，而它们真正的"房东"是住在体内的虫黄藻。',
		sections: [
			{
				title: '一场双赢的交换',
				paragraphs: [
					'珊瑚虫是动物，靠触手捕食浮游生物；但它们九成以上的能量来自体内的虫黄藻。藻类进行光合作用，把糖类交给珊瑚虫；珊瑚虫则提供庇护所和氮磷养分。',
					'这种共生让珊瑚礁以"贫瘠海水中的绿洲"著称——热带海域营养盐稀薄，正是这套内部循环撑起了整个礁盘生态系统。'
				],
				image: '/media/120-2.jpg',
				caption: '鹿角珊瑚分支状钙质骨骼与密集伸展的水螅体',
				author: 'Cricket Raspet',
				license: 'CC BY 4.0',
				speciesId: 120,
				speciesName: '鹿角珊瑚',
				keyPoint: '珊瑚虫是动物而非植物或岩石，体内共生的虫黄藻通过光合作用为它提供九成以上能量。'
			},
			{
				title: '白化：一场驱逐室友的事故',
				paragraphs: [
					'当水温持续偏高 1–2℃，虫黄藻的光合系统会失控产生毒素，珊瑚虫只能把它们赶出去。失去藻类色素的珊瑚露出白色的骨骼，这就是"珊瑚白化"。',
					'白化不等于死亡：短期降温后珊瑚可以重新招募藻类恢复；但如果高温持续数周，珊瑚就会饿死。'
				],
				image: '/media/127-2.jpg',
				caption: '形态宛如大脑沟回的脑珊瑚表面共生着大量虫黄藻',
				author: 'Dan Schofield',
				license: 'CC BY 4.0',
				speciesId: 127,
				speciesName: '脑珊瑚',
				keyPoint: '水温持续偏高会迫使珊瑚排出虫黄藻并露出白色碳酸钙骨骼，若热浪久不退去便会成片死亡。'
			},
			{
				title: '造礁的速度与代价',
				paragraphs: [
					'造礁石珊瑚每年只能长几毫米到几厘米，一片成熟礁盘往往需要几百年到上千年。台风可以一夜折断它们，而恢复要按十年计。',
					'福建东山、平潭一带的珊瑚群落处于热带礁分布的北缘，物种数不及南海，但对研究气候变化下的礁体北移很有价值。'
				],
				image: '/media/38-2.jpg',
				caption: '眼斑双锯鱼躲在珊瑚礁与海葵带刺触手间形成庇护共生',
				author: 'Chris Spain',
				license: 'CC0',
				speciesId: 38,
				speciesName: '眼斑双锯鱼',
				keyPoint: '造礁珊瑚每年仅生长几毫米，却为小丑鱼等约四分之一海洋生物撑起千年尺度的立体栖息家园。'
			},
			{
				title: '观察时别做的事',
				paragraphs: [
					'不要踩踏、不要抚摸；看到断枝可以扶正，但不要掰断带走。',
					'珊瑚一旦长时间离开海水就会死亡，下水前也请选用不危害礁体的物理防晒，让它在原地继续生长。'
				],
				keyPoint: '浮潜观礁切忌踩踏触碰与折断珊瑚，远离含二苯酮的化学防晒能有效减轻珊瑚礁压力。'
			}
		],
		related: [
			{ id: 127, name: '脑珊瑚' },
			{ id: 120, name: '鹿角珊瑚' },
			{ id: 38, name: '眼斑双锯鱼' },
			{ id: 128, name: '红珊瑚' }
		]
	},
	{
		id: 'coastal-birds',
		title: '滨海飞羽：在滩涂与海空之间觅食的黑脸琵鹭与海鸟们',
		subtitle: '潮沟、鱼塘与滩涂构成一张关键的"候鸟补给网"',
		summary: '潮沟、鱼塘与滩涂构成一张"候鸟补给网"。黑脸琵鹭每年往返数千公里，只为赶上退潮。',
		category: '滨海湿地',
		minutes: 6,
		cover: '/media/79-1.jpg',
		author: '观海识物编辑部',
		lead: '把望远镜对准退潮后的滩涂，你会看到一场按潮汐排班的觅食接力：先是鸻鹬类在浅水区快速点啄，接着鹭类缓步压上，最后是琵鹭用勺子一样的嘴在水里左右扫动。',
		sections: [
			{
				title: '黑脸琵鹭：一张自带"扫荡模式"的嘴',
				paragraphs: [
					'黑脸琵鹭最醒目的特征是那副长而扁平、末端像勺子的喙。它把喙半张着插入浅水，左右扫动，靠触觉捕捉小鱼虾——这种"触觉觅食"让它能在浑浊水体里高效进食。',
					'全球种群一度不足 300 只，近年回升到 6000 只上下，仍被 IUCN 列为濒危（EN）。福建闽江口、福清湾、泉州湾都是它越冬的重要停歇地。'
				],
				image: '/media/79-2.jpg',
				caption: '黑脸琵鹭标志性黑色扁平匙状长喙便于在浑水扫觅',
				author: 'Jacob She',
				license: 'CC BY 4.0',
				speciesId: 79,
				speciesName: '黑脸琵鹭',
				keyPoint: '黑脸琵鹭借助扁平匙状长喙在浑水区左右扫动进行触觉捕食，福建河口湿地是其关键越冬站点。'
			},
			{
				title: '为什么是"闽南的冬天"',
				paragraphs: [
					'闽南沿海的滩涂、鱼塘和红树林正好落在东亚—澳大利西亚候鸟迁飞区的节点上。冬季水温相对温和、潮差大、滩涂生产力高，对候鸟来说是最划算的越冬站。',
					'观鸟的最佳时段是涨潮前两小时：鸟被潮水赶到高处，距离更近、打扰更少。'
				],
				keyPoint: '闽南滨海湿地处于东亚—澳大利西亚迁飞线要冲，涨潮前两小时往往能以更少干扰观察到鸟群。'
			},
			{
				title: '白鹭与它的邻居们',
				paragraphs: [
					'白鹭是福建沿海最日常的风景，常在滩涂、稻田与鱼塘间来回。它脑后那两根细长的饰羽只在繁殖季出现，是判断成鸟与亚成鸟的好线索。',
					'同一片湿地还住着苍鹭、大白鹭、燕鸥、鸻鹬等。它们通过"喙长 + 腿长 + 觅食动作"分层，减少相互竞争。'
				],
				image: '/media/78-2.jpg',
				caption: '白鹭涉水立于滨海浅滩搜寻小鱼与底栖甲壳动物',
				author: 'Sheelagh Halsey',
				license: 'CC BY 4.0',
				speciesId: 78,
				speciesName: '白鹭',
				keyPoint: '同一片滨海湿地的鹭类、鸥类与鸻鹬通过喙长、腿长和水深生态位分化实现和平共存。'
			},
			{
				title: '观鸟礼仪',
				paragraphs: [
					'保持 30 米以上距离，不追逐、不播放鸟鸣录音引诱；无人机在候鸟停歇地普遍被劝阻。',
					'一次受惊起飞，候鸟可能多消耗掉一整天觅食换来的能量，文明远观才是最好的守护。'
				],
				image: '/media/84-2.jpg',
				caption: '大凤头燕鸥等滨海候鸟高度依赖完整的河口湿地中继站',
				author: 'Maria Duynisveld',
				license: 'CC BY 4.0',
				speciesId: 84,
				speciesName: '大凤头燕鸥',
				keyPoint: '文明观鸟应保持 30 米以上距离，禁止追逐、放录音或低飞无人机，以免惊飞耗尽候鸟迁徙体力。'
			}
		],
		related: [
			{ id: 79, name: '黑脸琵鹭' },
			{ id: 78, name: '白鹭' },
			{ id: 84, name: '大凤头燕鸥' }
		]
	},
	{
		id: 'pink-dolphin',
		title: '“妈祖鱼”为什么是粉红色的？泉州湾与闽南海域的守护故事',
		subtitle: '中华白海豚并非先天粉白，而是皮下血管与近海共同写下的故事',
		summary: '中华白海豚并不真的"白"。粉色来自皮下血管，而它与妈祖信仰、闽南渔村的联结比体色更动人。',
		category: '闽海故事',
		minutes: 5,
		cover: '/media/3-1.jpg',
		author: '观海识物编辑部',
		lead: '闽南渔民把中华白海豚称作"妈祖鱼"：它常在渔船附近游弋，被认为是妈祖派来护航的使者。至今不少渔村仍保留"不捕、不伤"的老规矩。',
		sections: [
			{
				title: '粉色的真相',
				paragraphs: [
					'中华白海豚出生时是深灰色，随着年龄增长逐渐褪去色素，到成年几乎全身浅色。皮肤变薄后，皮下血管的颜色透出来，加上运动时血流加快，就成了我们看到的粉白或粉红。',
					'所以"越粉越老"这句民间说法大体是对的：粉红色是成年个体的标志。'
				],
				image: '/media/3-2.jpg',
				caption: '中华白海豚游弋近岸水域，成体皮下充血呈柔和粉红色',
				author: 'Long Vu',
				license: 'CC BY 4.0',
				speciesId: 3,
				speciesName: '中华白海豚',
				keyPoint: '中华白海豚幼体呈深灰色，成年后色素退去，散热充血的皮下毛细血管令其呈现温柔粉红色。'
			},
			{
				title: '为什么离不开河口',
				paragraphs: [
					'它是少数常年生活在河口咸淡水交汇区的小型海豚，靠回声定位在浑浊水域捕食鲻鱼、石首鱼等近岸鱼类。',
					'这也意味着它的栖息地恰好是人类活动最密集的区域：港口、航道、围填海、渔网，全都与它重叠。'
				],
				image: '/media/1-2.jpg',
				caption: '近海海豚依靠回声定位与高度社会协作穿梭河口外海',
				author: 'Peter Asprey , http://www.peter-asprey.com/',
				license: 'CC BY-SA 3.0',
				speciesId: 1,
				speciesName: '宽吻海豚',
				keyPoint: '中华白海豚偏爱水深 30 米以内的河口咸淡水交汇区，栖息地与港口航运高度重叠而倍加脆弱。'
			},
			{
				title: '闽南的种群处境',
				paragraphs: [
					'厦门—泉州—漳州近海是中华白海豚的重要分布区之一。种群监测长期依赖目视调查与照片识别，个体数量少、繁殖率低，任何一次意外死亡对种群都是重创。',
					'IUCN 将其列为易危（VU），我国列为国家一级保护野生动物。'
				],
				image: '/media/4-2.jpg',
				caption: '同样生活于近岸河口的东亚江豚共享脆弱浅海生境',
				author: '夏仲归',
				license: 'CC BY 4.0',
				speciesId: 4,
				speciesName: '东亚江豚',
				keyPoint: '厦门、泉州与漳州近海是中华白海豚与东亚江豚共同的家园，低繁殖率决定其经不起误捕损耗。'
			},
			{
				title: '普通人的三件事',
				paragraphs: [
					'乘船出海时配合船长减速、不追逐围堵；发现搁浅或受伤个体立即联系当地渔政或海洋部门，不要徒手推回。',
					'日常生活中少用一次性塑料，河口漂浮垃圾与网具缠绕是近岸鲸豚最主要的威胁之一。'
				],
				keyPoint: '文明观豚减速避让、搁浅及时上报专业救援、减少河口塑料排放，人人都能守护"妈祖鱼"。'
			}
		],
		related: [
			{ id: 3, name: '中华白海豚' },
			{ id: 1, name: '宽吻海豚' },
			{ id: 4, name: '东亚江豚' },
			{ id: 142, name: '厦门文昌鱼' }
		]
	},
	{
		id: 'whale-fall',
		title: '鲸落：一头巨鲸留给深海百年的温柔生态绿洲',
		subtitle: '当巨鲸沉入海底，它的身体会成为一整个深海生态系统',
		summary: '一具鲸尸沉到海底，会按"软组织—骨脂—硫化物"三个阶段养活一整套生态系，持续几十年到上百年。',
		category: '深海生态',
		minutes: 6,
		cover: '/media/2-1.jpg',
		author: '观海识物编辑部',
		lead: '在食物极度匮乏的深海，一具鲸的尸体就像突然降落的补给站。科学家把它分解的过程命名为"鲸落"（whale fall）。',
		sections: [
			{
				title: '第一阶段：移动清道夫',
				paragraphs: [
					'鲸尸刚沉底时，盲鳗、睡鲨与端足类会在几个月内迅速啃食掉九成软组织。',
					'在黑暗贫瘠的深海底，这顿长达数月的高蛋白盛宴营养最为集中，周边生物密度也会瞬间飙升。'
				],
				image: '/media/5-2.jpg',
				caption: '深潜巨鲸抹香鲸生命终点沉入数千米深海底形成鲸落',
				author: 'River Ahlquist',
				license: 'CC BY 4.0',
				speciesId: 5,
				speciesName: '抹香鲸',
				keyPoint: '鲸尸沉底初期吸引盲鳗、睡鲨等食腐动物快速清除九成软组织，拉开深海能量补给序幕。'
			},
			{
				title: '第二阶段：机会主义者',
				paragraphs: [
					'软组织吃完后，多毛类蠕虫与甲壳类动物钻进残骸周边的有机沉积物里，捡食残留碎屑。',
					'这一阶段步伐放缓却能持续数年，许多只在深海有机富集区现身的小型无脊椎动物借此繁衍一代又一代。'
				],
				keyPoint: '机会主义阶段可持续数年，多毛类与甲壳动物在残骸周边富营养泥沙中建立起过渡群落。'
			},
			{
				title: '第三阶段：化能自养',
				paragraphs: [
					'鲸骨富含脂质，厌氧分解会缓慢释放硫化氢。硫化细菌靠它合成有机物，进而养活贻贝、管虫、铠甲虾——和热液喷口、冷泉是同一套逻辑。',
					'这一阶段最长，可达几十年甚至上百年。也正因为在深海中提供了"硫化物绿洲"，鲸落被认为是深海物种扩散的踏脚石。'
				],
				image: '/media/131-2.jpg',
				caption: '底栖食腐无脊椎动物聚集遗骸周围形成微型生态网',
				author: 'Niko Ioannidis',
				license: 'CC BY 4.0',
				speciesId: 131,
				speciesName: '多棘海盘车',
				keyPoint: '厌氧菌分解鲸骨脂质释放硫化氢，撑起不靠阳光即可运转数十至上百年的深海化能自养绿洲。'
			},
			{
				title: '为什么鲸落越来越少见',
				paragraphs: [
					'近现代商业捕鲸曾让大型鲸类种群锐减九成以上，自然沉入深海的鲸落数量也随之骤降。',
					'今天我们保护蓝鲸与抹香鲸、设立大洋保护区，很大程度也是在守住这套维系深海生态连通性的百年基石。'
				],
				image: '/media/2-2.jpg',
				caption: '蓝鲸等大型须鲸支撑着表层到深海海底的跨层营养循环',
				author: 'Egor Dyukarev',
				license: 'CC BY 4.0',
				speciesId: 2,
				speciesName: '蓝鲸',
				keyPoint: '大型鲸种群数量直接决定深海鲸落频率，恢复鲸群也是修复表层至深海底跨层生态循环的关键。'
			}
		],
		related: [
			{ id: 2, name: '蓝鲸' },
			{ id: 5, name: '抹香鲸' },
			{ id: 131, name: '多棘海盘车' },
			{ id: 6, name: '虎鲸' }
		]
	},
	{
		id: 'beach-safety',
		title: '海边安全必修课：水母、海胆、魔鬼鱼与剧毒生物防范指南',
		subtitle: '赶海很有趣，但先学会和这些"带刺的邻居"保持距离',
		summary: '赶海与潜水最常见的受伤，大多来自"想摸一下"。认清这些生物，能把风险降到最低。',
		category: '安全科普',
		minutes: 5,
		cover: '/media/123-1.jpg',
		author: '观海识物编辑部',
		lead: '海边绝大多数伤害不是生物主动攻击，而是人靠得太近、伸手去摸。了解几种高风险的沿海生物，比"勇敢"更有用。',
		sections: [
			{
				title: '水母与箱水母：看不见的刺细胞',
				paragraphs: [
					'水母的触手上密布刺细胞，接触瞬间弹出刺丝注入毒液。箱水母毒性极强，可致心肺骤停，搁浅死亡后的触手仍可能触发毒刺。',
					'被蜇后用大量海水冲洗（不要用淡水或酒精），借助工具小心去除残留触手，并尽快就医；下水前先留意海滩警示旗与当日水母通报。'
				],
				image: '/media/123-2.jpg',
				caption: '半透明立方水母拖曳细长带刺丝囊触手极难水中察觉',
				author: 'Augier, Jon',
				license: 'CC BY 4.0',
				speciesId: 123,
				speciesName: '箱水母',
				keyPoint: '水母触手含高压刺丝囊，被蜇后务必用大量海水冲洗而非淡水或酒精，以免刺激剩余刺细胞继续放毒。'
			},
			{
				title: '海胆与魔鬼鱼：会扎人的刺',
				paragraphs: [
					'海胆的棘刺折断在皮肤里会引起感染，踩踏与翻石是最常见场景——穿厚底包脚鞋能避免绝大部分伤害。',
					'魟类（俗称魔鬼鱼）常潜伏在浅滩泥沙里，尾部生有带倒钩的毒棘，受踩踏才反击。涉水行走时采用"拖步"，提前把沙面震动传给底栖生物让它们游走。'
				],
				image: '/media/133-2.jpg',
				caption: '礁石缝隙常藏尖刺紫海胆，赶海务必穿戴防滑厚底鞋与手套',
				author: 'Saryu Mae 前 朝琉',
				license: 'CC BY 4.0',
				speciesId: 133,
				speciesName: '紫海胆',
				keyPoint: '礁石赶海穿防滑厚底鞋、涉沙滩采用"拖步"前进，是避开紫海胆尖刺与潜沙魟鱼的最实用技巧。'
			},
			{
				title: '芋螺与河鲀：吃出来的风险',
				paragraphs: [
					'芋螺用毒针捕食，活体采集曾有致死案例；河鲀内脏含耐高温的河鲀毒素且暂无特效解药，切勿自行烹食。',
					'这两类与潜沙带毒棘的赤魟同样应以"严禁触碰 / 严禁随意食用"为铁律，不要因为外形鲜艳或好奇而尝试。'
				],
				image: '/media/34-2.jpg',
				caption: '伏沙赤魟尾部生有锯齿状毒棘，与毒贝毒鱼同样切忌触碰',
				author: 'The Trustees of the Natural History Museum, London',
				license: 'CC BY 4.0',
				speciesId: 34,
				speciesName: '赤魟',
				keyPoint: '赤魟尾棘、剧毒芋螺与野生河鲀均含致命毒素且高温不解毒，野生个体务必不摸不采不食。'
			},
			{
				title: '三条通用守则',
				paragraphs: [
					'一看不碰：任何不认识的海边生物都只用眼睛看；二穿装备：包脚防滑鞋加防割手套缺一不可。',
					'三留余地：出发前查潮汐表，涨潮前提前 40 分钟撤离，永远给潮水留出退路。'
				],
				keyPoint: '赶海安全底线是"看不懂不伸手、穿戴包脚鞋手套护具、提前算好潮汐留出安全退路"。'
			}
		],
		related: [
			{ id: 123, name: '箱水母' },
			{ id: 133, name: '紫海胆' },
			{ id: 34, name: '赤魟' },
			{ id: 141, name: '中国鲎' }
		]
	},
	{
		id: 'horseshoe-crab-blue-blood',
		title: '四亿年的蓝色血液：中国鲎为什么被称为潮间带“活化石”？',
		subtitle: '从泥滩幼体到医学试剂，一只马蹄蟹穿越了恐龙时代',
		summary: '中国鲎的蓝色血液来自含铜的血蓝蛋白，它既是四亿年几乎未变的活化石，也曾因鲎试剂被大量捕捞。认识它，才能守住闽南潮间带的古老邻居。',
		category: '闽海古生物',
		minutes: 7,
		cover: '/media/141-1.jpg',
		author: '观海识物编辑部',
		lead: '在福建金门、泉州湾与北部湾的沙泥滩上，偶尔能看见背着马蹄形铁盔、拖着长剑尾缓慢爬行的身影——它不是螃蟹，而是比恐龙早两亿年登场的中国鲎。',
		sections: [
			{
				title: '一副马蹄形盔甲，四亿年几乎没换设计',
				paragraphs: [
					'中国鲎属于肢口纲，身体分成头胸甲、腹甲和剑尾三部分，外形像一只带长针的马蹄铁。它的祖先在四亿多年前的奥陶纪就已出现，比恐龙早得多；今天的中国鲎仍保留着相似的体型和书鳃结构，因此被称为"活化石"。',
					'注意那根长长的剑尾并不是进攻武器，主要用来在风浪或泥沙翻倒时撑起身体翻身，并在爬行时帮它感知水流方向。'
				],
				image: '/media/141-2.jpg',
				caption: '背覆马蹄形几丁质背甲与长剑尾的中国鲎在浅滩爬行',
				author: '林正文',
				license: 'CC BY 4.0',
				speciesId: 141,
				speciesName: '中国鲎',
				keyPoint: '中国鲎是现存最古老的节肢动物之一，剑尾用于翻身和定向而非攻击，千万不要抓握或折断。'
			},
			{
				title: '蓝色血液与鲎试剂',
				paragraphs: [
					'鲎的血液含血蓝蛋白，靠铜离子运输氧气，遇到空气会呈独特的淡蓝色。更特别的是，鲎血中的变形细胞遇到细菌内毒素会迅速凝固。',
					'科学家据此开发出高灵敏度"鲎试剂"，用于检测疫苗、输液和医疗器械是否被细菌污染。过去取血放归造成部分个体衰弱死亡，如今全球已积极推广人工重组试剂来替代采血。'
				],
				image: '/media/239-2.jpg',
				caption: '同为数亿年"活化石"的珍珠鹦鹉螺与鲎共同保留古老体构',
				author: 'bughntr',
				license: 'CC BY-SA 4.0',
				speciesId: 239,
				speciesName: '珍珠鹦鹉螺',
				keyPoint: '鲎血因含铜血蓝蛋白而呈蓝色，曾支撑全球疫苗内毒素检测，如今人工重组试剂正逐步取代采血。'
			},
			{
				title: '在潮间带泥滩长大的幼鲎',
				paragraphs: [
					'每年春夏，成年鲎会成对聚集到潮间带高潮线的沙泥滩产卵。幼鲎孵化后要在滩涂里生活近十年、经历十多次蜕壳才能性成熟。',
					'填海造陆、滩涂硬化、底质污染和非法捕捞让幼鲎的"育婴房"不断缩小，中国鲎已被我国列为国家二级保护野生动物。'
				],
				image: '/media/141-3.jpg',
				caption: '幼鲎需在潮间带泥滩经历十多年十多次蜕壳方能性成熟',
				author: 'Aiken Lau',
				license: 'CC0',
				speciesId: 141,
				speciesName: '中国鲎',
				keyPoint: '幼鲎需要长达十年的泥滩生长期才能繁殖，保护潮间带软泥滩涂就是保护中国鲎种群的未来。'
			},
			{
				title: '遇见“马蹄蟹”的正确方式',
				paragraphs: [
					'赶海时看到中国鲎，请只远观、不抓取、不带走，更不要把剑尾当玩具。它没有毒，但被强行抓握极易在挣扎中受伤。',
					'繁殖季成对出现的"夫妻鲎"更不能拆散；若发现搁浅或受伤个体，请联系当地渔业与海洋部门救助。'
				],
				keyPoint: '中国鲎为国家二级保护野生动物，赶海偶遇应不捕不抓不拆散成对个体，共护四亿年海岸活化石。'
			}
		],
		related: [
			{ id: 141, name: '中国鲎' },
			{ id: 239, name: '珍珠鹦鹉螺' },
			{ id: 142, name: '厦门文昌鱼' }
		]
	},
	{
		id: 'shark-misconceptions',
		title: '被电影误解的海洋顶级掠食者：鲨鱼真的爱攻击人类吗？',
		subtitle: '被放大的是恐惧，被忽略的是它们在食物网里的关键位置',
		summary: '《大白鲨》塑造了"嗜血怪物"的刻板印象，但鲨鱼种类多样、食谱各异，人类并不在它们的常规菜单上。了解真实风险与保护现状，比恐惧更重要。',
		category: '鲨鳐真相',
		minutes: 7,
		cover: '/media/23-1.jpg',
		author: '观海识物编辑部',
		lead: '提起鲨鱼，很多人脑海里立刻浮现电影里的血盆大口。但在真实海洋中，绝大多数鲨鱼并不把人类当成猎物，反而是渔业过捕下最脆弱的顶级调节者。',
		sections: [
			{
				title: '“鲨鱼”不是一种鱼',
				paragraphs: [
					'鲨鱼和鳐鱼同属软骨鱼纲，全球有数百种，体长从不到半米的小型底栖鲨到十几米的鲸鲨都有。',
					'大白鲨、虎鲨等大型肉食性掠食者只是其中少数；世界最大鱼类鲸鲨专吃浮游生物和小鱼，双吻前口蝠鲼则是优雅的滤食性鳐类，绝不能用电影里的单一形象概括全部鲨鳐。'
				],
				image: '/media/26-2.jpg',
				caption: '世界最大鱼类鲸鲨其实是性情温和的浮游生物滤食者',
				author: 'Abe Khao Lak',
				license: 'CC BY-SA 4.0',
				speciesId: 26,
				speciesName: '鲸鲨',
				keyPoint: '全球鲨鱼有数百种，从温顺滤食的鲸鲨到远洋掠食者食性各异，不能以偏概全妖魔化。'
			},
			{
				title: '人类不在它们的常规菜单上',
				paragraphs: [
					'鲨鱼对人血的执念远没有影视渲染的那么夸张。它们主要依靠灵敏嗅觉、侧线感知水流振动，以及吻部周围的劳伦氏壶腹探测微弱生物电场来定位猎物。',
					'绝大多数咬人事件发生在能见度差的水域把冲浪者误认作海豹，或鲨鱼受惊防卫之时，全球年均无端袭击远少于日常交通意外。'
				],
				image: '/media/23-2.jpg',
				caption: '大白鲨主要捕食高脂肪海洋哺乳动物，较少视人类为猎物',
				author: 'Cricket Raspet',
				license: 'CC BY 4.0',
				speciesId: 23,
				speciesName: '大白鲨',
				keyPoint: '鲨鱼靠嗅觉、侧线和劳伦氏壶腹电感受器搜寻高脂海兽与鱼群，多数咬人事件源自浑水误判。'
			},
			{
				title: '顶级掠食者的生态价值',
				paragraphs: [
					'大型鲨鱼通过捕食老弱病残鱼群维持猎物种群健康，并借由跨洋迁徙把营养物质带往不同海域。',
					'由于鲨鱼普遍生长慢、性成熟晚、每胎幼崽极少，一旦遭遇鱼翅贸易和延绳钓误捕导致种群坍塌，恢复往往需要几十年。'
				],
				image: '/media/29-2.jpg',
				caption: '无沟双髻鲨作为顶级软骨鱼维系珊瑚礁与大洋食物网稳态',
				author: 'Dan Schofield',
				license: 'CC BY 4.0',
				speciesId: 29,
				speciesName: '无沟双髻鲨',
				keyPoint: '鲨鱼处于食物网顶端且繁殖缓慢，过度捕捞与误捕会引发整条海洋生态链失衡。'
			},
			{
				title: '观鲨与潜水的安全守则',
				paragraphs: [
					'潜水偶遇鲨鱼或蝠鲼时保持镇定，切勿追逐、触摸、投喂或猛打闪光灯，留出足够的逃离通道。',
					'冲浪者避开河口浑水及黎明黄昏时段下水即可大幅降低误认风险；而真正保护鲨鳐的方式，是拒绝鱼翅消费并支持可持续渔业。'
				],
				image: '/media/25-2.jpg',
				caption: '保持安全观察距离、不追逐触摸同样适用于优雅游弋的蝠鲼',
				author: 'jon hanson from london, UK',
				license: 'CC BY-SA 2.0',
				speciesId: 25,
				speciesName: '双吻前口蝠鲼',
				keyPoint: '潜水观鲨保持数米距离不拦截退路、避开浑水黎明下水并拒绝鱼翅，是对鲨鳐最好的尊重。'
			}
		],
		related: [
			{ id: 23, name: '大白鲨' },
			{ id: 26, name: '鲸鲨' },
			{ id: 29, name: '无沟双髻鲨' },
			{ id: 25, name: '双吻前口蝠鲼' }
		]
	},
	{
		id: 'octopus-nine-brains',
		title: '九个大脑与三颗心脏：章鱼与乌贼的“外星级”伪装智慧',
		subtitle: '当一条触手有自己的想法，身体就成了一台分布式计算机',
		summary: '章鱼有一个中央脑和八条触手上的神经节，三颗心脏维持蓝色血液循环，皮肤里的色素细胞让它在一秒内换装。头足类的智慧，是另一种演化路线。',
		category: '无脊椎智慧',
		minutes: 8,
		cover: '/media/85-1.jpg',
		author: '观海识物编辑部',
		lead: '如果没有骨骼支撑、没有漫长寿命，动物能演化出多高的智力？章鱼和乌贼用分布式的神经系统和毫秒级变装给出了惊艳答案。',
		sections: [
			{
				title: '“九个大脑”到底怎么数',
				paragraphs: [
					'章鱼的中枢神经系统集中在头部，包含一个较大的中央脑；同时八条腕足里各有一条粗大神经索与独立神经节，负责局部触觉与吸盘抓握。',
					'这种"1 个中央脑 + 8 个腕足神经节"的分布式架构，让腕足在中央脑授权后能自行摸索礁缝与开盖取食，反应速度比把每条信息都传回总部再下令快得多。'
				],
				image: '/media/85-2.jpg',
				caption: '真蛸每条腕足均分布独立神经节，拥有极强触觉自主执行力',
				author: 'Juan Rodríguez',
				license: 'CC BY 4.0',
				speciesId: 85,
				speciesName: '真蛸',
				keyPoint: '真蛸约六成以上神经元分布在八条腕足的神经节中，实现高效自主探索与触觉协同。'
			},
			{
				title: '三颗心脏与蓝色血液',
				paragraphs: [
					'章鱼体内有两颗鳃心负责把血液泵过鳃部进行气体交换，再由一颗主心脏把含氧血送往全身。',
					'血液中的血蓝蛋白依靠铜离子运氧而呈淡蓝色，在低温低氧海水中输氧效率很高；但血液较黏稠，因此章鱼偏爱短距离喷射冲刺与伏击，而非长途高速巡游。'
				],
				keyPoint: '章鱼拥有两颗鳃心与一颗主心，含铜血蓝蛋白使其血液呈蓝色并适配低温水域，但更擅长短时爆发。'
			},
			{
				title: '一秒钟换一身“衣服”',
				paragraphs: [
					'章鱼皮肤下密布可被肌肉瞬间拉开的色素细胞，搭配虹彩反光细胞与白色细胞，能在毫秒至一秒内切换色彩和花纹。',
					'它甚至能竖起皮肤乳突模拟礁石、珊瑚或海藻凹凸质感；而带剧毒的蓝环章鱼则会亮起鲜艳蓝环发出警戒信号。'
				],
				image: '/media/85-3.jpg',
				caption: '真蛸皮肤下数百万色素囊可在毫秒内切换肤色完成拟态',
				author: 'Juan Rodríguez',
				license: 'CC BY 4.0',
				speciesId: 85,
				speciesName: '真蛸',
				keyPoint: '通过肌肉牵拉色素囊与皮肤乳突变形，章鱼能在瞬间复制环境色泽与粗糙纹理完成伪装。'
			},
			{
				title: '鹦鹉螺：另一种“保守”的头足类',
				paragraphs: [
					'与舍弃外壳、追求敏捷高智的章鱼和乌贼不同，珍珠鹦鹉螺至今保留着螺旋多室钙质外壳与简单针孔眼，靠调节壳室气体浮力悬浮水中。',
					'它是头足类中更古老的分支，也提醒我们"高智商"并不是自然界唯一的通关策略。水下遇到头足类切勿强行逗弄迫使其喷墨，这会耗费大量能量。'
				],
				image: '/media/239-2.jpg',
				caption: '与舍弃外壳的章鱼不同，珍珠鹦鹉螺仍保留螺旋多室外壳',
				author: 'bughntr',
				license: 'CC BY-SA 4.0',
				speciesId: 239,
				speciesName: '珍珠鹦鹉螺',
				keyPoint: '珍珠鹦鹉螺保留多室外壳调节浮力，代表头足类另一条稳健的演化支；观察时勿逼迫其喷墨耗能。'
			}
		],
		related: [
			{ id: 85, name: '真蛸' },
			{ id: 86, name: '曼氏无针乌贼' },
			{ id: 239, name: '珍珠鹦鹉螺' },
			{ id: 91, name: '蓝环章鱼' }
		]
	},
	{
		id: 'deep-sea-bioluminescence',
		title: '永夜海沟里的冷光灯火：深海生物为什么要自己发光？',
		subtitle: '在没有阳光的深度，光是最通用的语言',
		summary: '深海大部分区域终年无光，许多生物却演化出生物发光：诱饵、伪装、求偶与警告都靠一束冷光完成。它也是人类探索深海时最直观的生命信号。',
		category: '深海生态',
		minutes: 8,
		cover: '/media/275-1.jpg',
		author: '观海识物编辑部',
		lead: '潜过海面下两百米，太阳的光谱便迅速熄灭；到了千米以下，便是永恒的漆黑与冰冷。但深海从不寂寞，绝大多数居民都会用冷光互相打信号。',
		sections: [
			{
				title: '阳光到不了的“永夜带”',
				paragraphs: [
					'海面下 200 米左右进入微光层，1000 米以下彻底进入无光永夜带。这里的食物主要靠上层沉降下来的有机碎屑与"海雪"。',
					'由于生物密度极低，能在茫茫黑水里相遇一次很不容易，自备光源便成了捕食、认亲、求偶和防身最高效的语言。'
				],
				keyPoint: '海面下千米以下终年无阳光照射，资源稀缺、相遇概率低，使生物发光成了深海最通用的交流手段。'
			},
			{
				title: '冷光是怎么产生的',
				paragraphs: [
					'生物发光通常是荧光素在荧光素酶催化下与氧气发生化学反应，能量几乎全转化成可见光而不散发热量，所以被称为"冷光"。',
					'由于蓝绿光在海水中穿透最远、吸收最少，深海胶质水母与鱼类大多发出蓝青色荧光，如多管发光水母伞缘就会泛起流动光环。'
				],
				image: '/media/275-2.jpg',
				caption: '多管发光水母伞缘分布荧光素酶与绿色荧光蛋白释放冷光',
				author: 'Cricket Raspet',
				license: 'CC BY 4.0',
				speciesId: 275,
				speciesName: '多管发光水母',
				keyPoint: '荧光素酶催化反应能高效产生几乎无热耗的蓝绿色冷光，这种波段在深海中穿透距离最远。'
			},
			{
				title: '诱饵、隐身与“反照明”',
				paragraphs: [
					'深海鮟鱇用头顶发光钓竿引诱小鱼，中层鱼类则在腹部排满发光器，发出与上方微弱天光亮度一致的光芒，从下方仰视时就能隐去黑影，这叫"反照明伪装"。',
					'而在完全无光的深海捕猎时，欧氏尖吻鲛等底栖软骨鱼还会用长吻电感受器侦测微弱生物电，人类科考潜器则提倡改用低强度红光以减少对生物视网膜的惊扰。'
				],
				image: '/media/28-2.jpg',
				caption: '栖居中深层黑暗带的欧氏尖吻鲛依靠长吻电感受器侦测猎物',
				author: 'Michigan State University/USFWS',
				license: 'CC0',
				speciesId: 28,
				speciesName: '欧氏尖吻鲛',
				keyPoint: '发光既可当捕食诱饵和惊吓光幕，也能在腹部进行"反照明伪装"帮鱼群融入上方微光。'
			},
			{
				title: '深海并不遥远',
				paragraphs: [
					'深海拥有地球最大体积的生物栖息空间，如大王乌贼等巨兽仍保有动物界最大的眼球用来捕捉微弱冷光，但仍有海量物种等待发现。',
					'深海底拖网、深海采矿与不断下沉的微塑料同样会破坏缓慢生长的深海群落。减少一次性塑料、关注可持续渔业，就是普通人保护深海的方式。'
				],
				image: '/media/92-2.jpg',
				caption: '深海巨兽大王乌贼拥有动物界最大眼球以捕捉微弱生物荧光',
				author: 'Audrey Lacey',
				license: 'CC BY 4.0',
				speciesId: 92,
				speciesName: '大王乌贼',
				keyPoint: '大王乌贼演化出篮球般巨大的眼睛捕捉深海微光；减少塑料排放与底拖网破坏是在守卫遥远深渊。'
			}
		],
		related: [
			{ id: 275, name: '多管发光水母' },
			{ id: 28, name: '欧氏尖吻鲛' },
			{ id: 92, name: '大王乌贼' },
			{ id: 5, name: '抹香鲸' }
		]
	},
	{
		id: 'mangrove-blue-carbon',
		title: '海上森林与蓝碳宝库：秋茄、弹涂鱼与招潮蟹的红树林共生网',
		subtitle: '一半在海水里，一半在空气中，红树林撑起整片海岸',
		summary: '红树林用支柱根和呼吸根在潮间带站稳，秋茄的"胎生苗"随潮水漂流扎根；弹涂鱼、招潮蟹与白骨壤共同织成一张高生产力的滨海食物网。',
		category: '红树林生态',
		minutes: 7,
		cover: '/media/147-1.jpg',
		author: '观海识物编辑部',
		lead: '福建泉州湾洛阳江、九龙江口与宁德三都澳沿海，涨潮时只露出一片片翠绿树冠，退潮后露出盘根错节的淤泥湿地——这就是海岸卫士红树林。',
		sections: [
			{
				title: '在咸水里站住的树',
				paragraphs: [
					'红树林不是一种树，而是一类高度适应高盐、缺氧淤泥和每天两次潮水冲刷的海岸木本植物群落。',
					'有的树种长出交错支柱根抗风稳固，有的生出向上呼吸根在空气里透气，叶片还能主动排出多余盐分。福建最常见的秋茄，枝干垂下气生根扎入滩涂，织就独特的"海上森林"。'
				],
				image: '/media/145-2.jpg',
				caption: '支柱根与板状根交错扎入滩涂淤泥，助秋茄抵御潮汐冲击',
				author: '黃美滿',
				license: 'CC BY 4.0',
				speciesId: 145,
				speciesName: '秋茄',
				keyPoint: '秋茄等红树靠支柱根稳固树体、泌盐腺排盐并借助呼吸根在缺氧淤泥里换气，形成潮间带防波林。'
			},
			{
				title: '胎生苗：把起跑线提前',
				paragraphs: [
					'秋茄和白骨壤等红树演化出奇特的"胎生现象"：种子还挂在母树上就萌发成粗壮胚轴，攒足养分后才脱落。',
					'落入泥滩的胚轴几小时就能迅速扎根；若被潮水带走，也能在海水里漂流数周保持活力，直到遇上合适滩涂定居，大大提高幼苗成活率。'
				],
				image: '/media/293-2.jpg',
				caption: '前沿高盐滩涂的白骨壤凭借密集指状呼吸根在缺氧泥沼透气',
				author: 'ronavery',
				license: 'CC BY 4.0',
				speciesId: 293,
				speciesName: '白骨壤',
				keyPoint: '红树种子在母树上先萌发成笔状胎生胚轴，入泥即扎根、漂流可保活，巧妙避开海浪淘洗期。'
			},
			{
				title: '弹涂鱼、招潮蟹与白骨壤的共生网',
				paragraphs: [
					'退潮后的红树林泥滩热闹非凡：大弹涂鱼用强壮胸鳍撑起身体在泥面跳跃啃食硅藻，甚至能攀附树干；招潮蟹挥舞巨螯守护洞口、翻动泥沙促进有机质分解。',
					'锯缘青蟹潜伏在根系水沟伏击小鱼小虾，而红树根系又为幼鱼幼蟹遮风避敌。根、泥、鱼、蟹和微生物共同组成高产出的"滨海育幼场"。'
				],
				image: '/media/45-2.jpg',
				caption: '能爬树打洞的大弹涂鱼与青蟹共同疏松并肥沃红树林底泥',
				author: 'observe-syz',
				license: 'CC0',
				speciesId: 45,
				speciesName: '大弹涂鱼',
				keyPoint: '大弹涂鱼与招潮蟹打洞疏松缺氧底泥、加快养分循环，反过来滋养红树根系并吸引候鸟觅食。'
			},
			{
				title: '蓝碳：把碳锁进泥里',
				paragraphs: [
					'红树林、盐沼与海草床合称三大"蓝碳"生态系统。由于淤泥长期被海水淹没缺氧，红树落叶与根系固定的碳分解极慢，能在海底封存数百年甚至更久。',
					'红树林还能消浪减灾、净化水质并为水鸟提供夜栖地。走栈道观鸟观蟹、不踩踏滩涂红树幼苗，是对这片蓝碳宝库最直接的呵护。'
				],
				keyPoint: '红树林把光合固定的碳长期锁进缺氧底泥实现高效"蓝碳"封存，游览请走木栈道勿踩幼苗。'
			}
		],
		related: [
			{ id: 145, name: '秋茄' },
			{ id: 293, name: '白骨壤' },
			{ id: 45, name: '大弹涂鱼' },
			{ id: 107, name: '锯缘青蟹' }
		]
	},
	{
		id: 'polar-penguin-survival',
		title: '零下四十度的生命奇迹：帝企鹅与极地海兽如何熬过漫长极夜？',
		subtitle: '在南极的黑暗与暴风雪里，生命用脂肪、羽毛和集体取暖对抗严寒',
		summary: '帝企鹅在南极冬季繁殖，雄鸟靠脂肪和"企鹅堆"孵蛋；虎鲸、座头鲸与环斑海豹则用脂肪层和洄游应对极夜。极地生命的关键，是把能量用到极致。',
		category: '极地海洋',
		minutes: 7,
		cover: '/media/77-1.jpg',
		author: '观海识物编辑部',
		lead: '当南极大陆进入长达数月的极夜、暴风雪将气温压到零下四十度以下时，有一群不飞的海鸟却偏偏选在此时产蛋育雏。',
		sections: [
			{
				title: '帝企鹅：在最冷的季节生宝宝',
				paragraphs: [
					'帝企鹅在南极深冬繁殖：雌鸟产下一枚蛋后便返回大洋觅食，雄鸟小心把蛋托在脚背上，用腹部厚实的育儿袋皮褶牢牢盖住。',
					'在接下来约两个月零下几十度的黑夜与暴风雪中，雄鸟不吃不喝站立孵化，全靠皮下脂肪撑过严冬，体重往往减掉接近一半，直到雏鸟破壳才与归来的雌鸟换班。'
				],
				image: '/media/77-2.jpg',
				caption: '帝企鹅依靠高密度防水外羽与绒羽在南极冬季守护企鹅蛋',
				author: 'Ingvild Riska',
				license: 'CC BY 4.0',
				speciesId: 77,
				speciesName: '帝企鹅',
				keyPoint: '雄性帝企鹅在极夜暴风雪中禁食约两个月将蛋托在脚背孵化，只为让幼鸟赶上暖季充足食物。'
			},
			{
				title: '企鹅堆：把彼此当暖炉',
				paragraphs: [
					'没有任何一只帝企鹅能独自熬过南极极夜。它们会紧紧挤成成百上千只的"企鹅堆"——外圈个体替大家挡住刺骨寒风，再缓慢轮换挤进温暖中心取暖。',
					'外羽密集防水、内层绒羽蓬松锁温，加上脚部的逆流热交换血管防止冰面带走体温，使整个群体把能量散失压到极限。'
				],
				image: '/media/77-3.jpg',
				caption: '成百上千只帝企鹅轮换由外向内走入保暖群中心减少热散失',
				author: 'Ingvild Riska',
				license: 'CC BY 4.0',
				speciesId: 77,
				speciesName: '帝企鹅',
				keyPoint: '帝企鹅群通过外圈与中心持续轮换取暖，结合防水羽毛和逆流热交换将热量损耗降至最低。'
			},
			{
				title: '极地海兽的保温装备',
				paragraphs: [
					'生活在南北两极海域的虎鲸、座头鲸与环斑海豹同样披着厚实的皮下脂肪层，既是天然羽绒服也是长途迁徙的能量库；鲸类的鳍肢和尾鳍也靠逆流热交换留住核心体温。',
					'极夜期间浮游植物减弱，整个极地食物网高度依赖磷虾串联，环斑海豹守着海冰呼吸孔过冬，而虎鲸也会沿浮冰边缘群体协作围猎。'
				],
				image: '/media/20-2.jpg',
				caption: '极地环斑海豹依托厚实皮下脂肪层与海冰呼吸孔过冬',
				author: 'Wikimedia Commons 用户',
				license: 'CC0',
				speciesId: 20,
				speciesName: '环斑海豹',
				keyPoint: '极地海兽凭借厚实脂层与逆流热交换维持恒温，其生存食物链深度绑定冰下磷虾和海冰通道。'
			},
			{
				title: '气候变化下的极地未来',
				paragraphs: [
					'全球变暖带来的海冰过早消融会直接打乱磷虾与冰缘鱼类的分布，如果南极海冰在雏鸟尚未换上防水成羽前提前破裂，整片栖息地的幼鸟存活率都会骤降。',
					'同时沿浮冰游弋猎食的虎鲸等顶级捕食者也面临生境重组。减少碳排放、支持极地保护区，就是守住地球两端最后的冰雪王国。'
				],
				image: '/media/6-2.jpg',
				caption: '群体协作狩猎浮冰猎物的虎鲸同样面临极地海冰缩减挑战',
				author: 'Albino.orca',
				license: 'CC BY-SA 3.0',
				speciesId: 6,
				speciesName: '虎鲸',
				keyPoint: '极地海冰是帝企鹅育雏地板与磷虾庇护所，气候变暖导致的过早融冰正牵动整片极地食物网。'
			}
		],
		related: [
			{ id: 77, name: '帝企鹅' },
			{ id: 20, name: '环斑海豹' },
			{ id: 6, name: '虎鲸' },
			{ id: 7, name: '座头鲸' }
		]
	}
]

/**
 * 统一归一化专栏单节结构：
 * - 在线接口与离线 LOCAL_ARTICLES 共用，保证图文配图、CC 署名、物种直达与本节要点字段零丢弃。
 */
function normalizeArticleSection(section) {
	const s = section && typeof section === 'object' ? section : {}
	const paragraphs = Array.isArray(s.paragraphs) && s.paragraphs.length
		? s.paragraphs
		: String(s.body || '').split(/\n+/).filter(Boolean)
	return {
		title: s.title || s.heading || '',
		paragraphs: paragraphs,
		image: s.image ? resolveMediaUrl(s.image) : '',
		caption: s.caption || '',
		author: s.author || '',
		license: s.license || '',
		speciesId: s.speciesId ? Number(s.speciesId) : null,
		speciesName: s.speciesName || '',
		keyPoint: s.keyPoint || ''
	}
}

function countArticleImages(cover, sections) {
	const coverCount = cover ? 1 : 0
	return coverCount + toArray(sections).filter((s) => s && s.image).length
}

function toLocalArticleSummary(item) {
	return {
		id: item.id,
		title: item.title,
		subtitle: item.subtitle || item.summary || '',
		summary: item.summary,
		category: item.category,
		minutes: item.minutes,
		cover: resolveMediaUrl(item.cover),
		imageCount: countArticleImages(item.cover, item.sections)
	}
}

function normalizeArticleSummary(item) {
	const raw = item && typeof item === 'object' ? item : {}
	const rawCover = raw.cover || raw.coverImage
	return {
		id: raw.id || raw.slug || '',
		title: raw.title || '',
		subtitle: raw.subtitle || raw.summary || '',
		summary: raw.summary || raw.subtitle || raw.excerpt || '',
		category: raw.category || '海洋科普',
		minutes: Number(raw.minutes || raw.readMinutes) || 5,
		cover: rawCover ? resolveMediaUrl(rawCover) : '/static/species/placeholder-1.png',
		imageCount: Number(raw.imageCount) || (rawCover ? 1 : 0)
	}
}

/**
 * 后端是否已经提供专栏接口（WP8a 的 /species/articles）。
 * 没上线前不发起请求：既避免每次进首页都留一条 404，也保证专栏内容随时可读。
 * WP8a 合并后改 true，就会优先用后端文章。
 */
const ARTICLES_API_READY = true

/** 专栏列表：优先后端，失败回退内置 12 篇 */
async function fetchArticlesRaw() {
	const remote = ARTICLES_API_READY ? await getRemote('/species/articles') : null
	const list = remote && Array.isArray(remote.list) ? remote.list : pickList(remote)
	if (list.length) {
		return list.map(normalizeArticleSummary)
	}
	return LOCAL_ARTICLES.map(toLocalArticleSummary)
}

/** 专栏详情：优先后端，失败回退内置正文 */
async function fetchArticleDetailRaw(id) {
	const key = String(id || '')
	if (!key) return null
	const slugIdx = LOCAL_ARTICLES.findIndex((item) => String(item.id) === key)
	const apiId = /^\d+$/.test(key) ? key : (slugIdx >= 0 ? String(slugIdx + 1) : key)
	const remote = ARTICLES_API_READY ? await getRemote('/species/articles/' + encodeURIComponent(apiId)) : null
	if (remote && remote.title) {
		const sections = toArray(remote.sections).map(normalizeArticleSection)
		const related = toArray(remote.related || remote.relatedSpecies).map((r) => ({
			id: r.id,
			name: r.name,
			latinName: r.latinName || '',
			groupName: r.groupName || '',
			iucn: r.iucn || null,
			thumb: resolveMediaUrl(r.thumb || r.image, r.id)
		}))
		const rawCover = remote.cover || remote.coverImage
		return {
			id: remote.id || key,
			title: remote.title,
			subtitle: remote.subtitle || remote.summary || '',
			summary: remote.summary || '',
			category: remote.category || '海洋科普',
			minutes: Number(remote.minutes || remote.readMinutes) || 5,
			cover: rawCover ? resolveMediaUrl(rawCover) : '/static/species/placeholder-1.png',
			imageCount: Number(remote.imageCount) || countArticleImages(rawCover, sections),
			author: remote.author || '观海识物编辑部',
			lead: remote.lead || remote.subtitle || remote.summary || '',
			ttsText: remote.ttsText || '',
			sections: sections,
			related: related
		}
	}
	const numIdx = /^\d+$/.test(key) ? Number(key) - 1 : -1
	const local = (slugIdx >= 0 ? LOCAL_ARTICLES[slugIdx] : null) || (numIdx >= 0 && LOCAL_ARTICLES[numIdx] ? LOCAL_ARTICLES[numIdx] : LOCAL_ARTICLES[0])
	const sections = toArray(local.sections).map(normalizeArticleSection)
	return Object.assign({}, local, {
		subtitle: local.subtitle || local.summary || '',
		cover: resolveMediaUrl(local.cover),
		imageCount: countArticleImages(local.cover, sections),
		sections: sections,
		related: toArray(local.related)
	})
}

/* ============================ 五大生物群系 ============================ */

/**
 * 后端群系与信息流接口（/api/species/biomes、/biomes/:key、/feed）已与 WP10a 联调开通，
 * 优先请求服务端数据；断网或异常时静默回退到内置档案与本地物种池。
 */
const BIOME_API_READY = true

/**
 * 群系/信息流用的静默请求：失败只返回 null，**不触发全局熔断**。
 * 物种接口的 getRemote 一旦失败会关掉整个会话的远端请求，
 * 如果让 404 的群系接口也走它，会把 /api/species 列表一起带崩（实测物种卡片全空）。
 */
async function getOptionalRemote(path, data) {
	if (!BIOME_API_READY) return null
	try {
		const payload = await request({ url: path, method: 'GET', data: data, auth: false, timeout: 8000 })
		return payload === undefined ? null : payload
	} catch (error) {
		return null
	}
}

/**
 * 五大群系档案。
 *
 * 视频用的是按类群生成的分类短片（/media/videos/<group>.mp4）：目前素材库按类群出片，
 * 没有逐群系的纪录片，所以每个群系挑一部最贴近的类群短片当"群系影像"，
 * 文案里也写清楚它是类群短片，不假装是群系专属纪录片。
 */
const BIOME_PROFILES = [
	{
		key: 'intertidal',
		name: '潮间带与滩涂',
		subtitle: '一天两次被海水淹没又露出的生存带',
		badge: '赶海常见',
		coverImage: '/static/zones/zone-intertidal.jpg',
		videoGroup: 'crustacean',
		depthLabel: '0m（随潮汐升降）',
		intro:
			'潮间带是陆地与海洋之间那条会呼吸的缝。退潮时它暴露在空气里，涨潮时又被海水淹没，住在这里的生物必须同时扛住干燥、暴晒、浪击与捕食者，于是进化出闭壳保水、粘石固着、钻沙躲藏这些本领。',
		ttsText:
			'这里是潮间带与滩涂，一天两次被海水淹没、又两次露出水面。藤壶把自己粘死在礁石上，退潮时紧闭壳板保住水分；寄居蟹背着螺壳到处找更大的房子；成片的牡蛎堆成天然的消浪堤。走到这里请穿包脚鞋，翻开的石头记得放回原处。',
		envMetrics: [
			{ icon: '🌊', label: '水深范围', value: '0 米，随潮汐在 0–5 米间升降' },
			{ icon: '☀️', label: '光照条件', value: '全日照，退潮时直射暴晒数小时' },
			{ icon: '🪨', label: '底质环境', value: '礁石、沙泥滩、红树林根系交错' },
			{ icon: '🔥', label: '生存挑战', value: '干燥脱水、温差剧烈、浪击与人为踩踏' }
		],
		foodChain: [
			{ level: '初级生产者', icon: '☀️', names: '硅藻 · 石莼 · 紫菜 · 红树落叶' },
			{ level: '初级消费者', icon: '🐚', names: '藤壶 · 牡蛎 · 缢蛏 · 滨螺' },
			{ level: '次级捕食者', icon: '🦀', names: '招潮蟹 · 玉螺 · 沙蚕 · 弹涂鱼' },
			{ level: '顶级掠食者', icon: '🦅', names: '白鹭 · 苍鹭 · 人类赶海者' }
		],
		observationTips: [
			'退潮后 1–2 小时是最佳观察窗口，务必在涨潮前 40 分钟撤离，潮水推进速度远快于想象。',
			'穿包脚防滑鞋、戴防割手套；翻开的礁石与空螺壳请原样放回，那里可能是寄居蟹的"房源"。',
			'遇到鲎、文昌鱼等保护物种只远观、不捕捉，发现搁浅个体请联系当地渔政。'
		]
	},
	{
		key: 'coastal_air',
		name: '滨海湿地与海空',
		subtitle: '候鸟补给线与海兽出没的边缘带',
		badge: '观鸟湿地',
		coverImage: '/static/zones/zone-coastal_air.jpg',
		videoGroup: 'seabird',
		depthLabel: '0–5m 浅水 + 上方空域',
		intro:
			'河口、滩涂、鱼塘与红树林拼成一片高生产力的湿地，也是东亚—澳大利西亚候鸟迁飞线上的关键补给站。每年秋冬，数以万计的鸻鹬与鹭类在这里停歇、觅食、越冬。',
		ttsText:
			'这里是滨海湿地与海空。退潮后的滩涂像一张巨大的餐桌，先是鸻鹬类在浅水里快速点啄，接着鹭类缓步压上，最后是黑脸琵鹭用它勺子一样的长嘴在水里左右扫动。观鸟请保持三十米以上距离，不要追逐，也不要播放鸟鸣录音。',
		envMetrics: [
			{ icon: '🌊', label: '水深范围', value: '0–5 米浅水，潮沟最深约 10 米' },
			{ icon: '☀️', label: '光照条件', value: '开阔无遮挡，日照充足' },
			{ icon: '🌾', label: '底质与植被', value: '细沙淤泥滩、盐沼草与红树林' },
			{ icon: '🔥', label: '生存挑战', value: '潮位剧变、围填开发、人为惊扰' }
		],
		foodChain: [
			{ level: '初级生产者', icon: '☀️', names: '硅藻 · 盐沼草 · 红树 · 浮游植物' },
			{ level: '初级消费者', icon: '🐚', names: '沙蚕 · 小虾蟹 · 螺类 · 浮游动物' },
			{ level: '次级捕食者', icon: '🐟', names: '鲻鱼 · 弹涂鱼 · 小型鸻鹬' },
			{ level: '顶级掠食者', icon: '🦅', names: '黑脸琵鹭 · 白鹭 · 游隼 · 海雕' }
		],
		observationTips: [
			'最佳时段是涨潮前两小时：鸟被潮水赶到高处，距离更近、打扰更少。',
			'带 8 倍以上双筒望远镜，保持 30 米以上距离，不要追逐、不要用无人机靠近鸟群。',
			'红树林根系区域泥泞湿滑，务必沿木栈道行走，不要踩踏幼苗。'
		]
	},
	{
		key: 'reef_shallow',
		name: '珊瑚礁与浅海',
		subtitle: '阳光透光层里的高密度生命城市',
		badge: '浅海潜游',
		coverImage: '/static/zones/zone-reef_shallow.jpg',
		videoGroup: 'cnidarian',
		depthLabel: '0–50m 透光层',
		intro:
			'珊瑚虫与虫黄藻的共生，让热带贫瘠海水里长出地球上物种密度最高的生态系统之一。造礁珊瑚每年只长几毫米，一片成熟礁盘却要长上千年。',
		ttsText:
			'这里是珊瑚礁与浅海。每一丛珊瑚都由成千上万个只有几毫米的珊瑚虫建成，而它们真正的房东，是住在体内的虫黄藻。藻类光合作用供给糖分，珊瑚虫提供庇护与养分。水温持续升高一两度，珊瑚就会把藻类赶出去，露出白色骨骼，这就是珊瑚白化。',
		envMetrics: [
			{ icon: '🌊', label: '水深范围', value: '0–50 米，最繁盛在 5–20 米' },
			{ icon: '☀️', label: '光照条件', value: '强光透光层，需充足光合有效辐射' },
			{ icon: '🪸', label: '底质环境', value: '珊瑚礁盘、礁坡、砂质礁间通道' },
			{ icon: '🔥', label: '生存挑战', value: '海水升温白化、酸化、踩踏与采捕' }
		],
		foodChain: [
			{ level: '初级生产者', icon: '☀️', names: '虫黄藻 · 海藻 · 浮游植物' },
			{ level: '初级消费者', icon: '🐚', names: '珊瑚虫 · 海葵 · 海胆 · 贝类' },
			{ level: '次级捕食者', icon: '🐟', names: '蝴蝶鱼 · 雀鲷 · 章鱼 · 海鳝' },
			{ level: '顶级掠食者', icon: '🦈', names: '礁鲨 · 石斑鱼 · 海龟 · 梭子鱼' }
		],
		observationTips: [
			'不踩踏、不抚摸珊瑚；防晒请提前涂好或选物理防晒，避免下水后溶出。',
			'看到断枝可以扶正，但不要掰断带走；珊瑚长时间离开海水就会死亡。',
			'保持中性浮力，与礁盘留出一臂距离，避免脚蹼扬起泥沙覆盖珊瑚。'
		]
	},
	{
		key: 'pelagic_deep',
		name: '远洋与深海',
		subtitle: '从透光层一路坠入两千米的黑暗',
		badge: '深海巨兽',
		coverImage: '/static/zones/zone-pelagic_deep.jpg',
		videoGroup: 'cetacean',
		depthLabel: '200–2000m+ 无光带',
		intro:
			'越过大陆架就是远洋，再往下是永夜般的深海。这里没有阳光，食物靠上层沉降的碎屑与"鲸落"这样的偶发事件输入，生物演化出发光、巨型化与极低代谢等生存策略。',
		ttsText:
			'这里是远洋与深海。越过大陆架，海面之下两百度米就几乎没有阳光，再往下是永夜。食物主要靠上层沉降的碎屑，以及鲸落这样偶发的补给。一头巨鲸沉到海底，会在几十年里养活盲鳗、睡鲨、管虫与铠甲虾，科学家把它叫做鲸落。',
		envMetrics: [
			{ icon: '🌊', label: '水深范围', value: '200–2000 米以上，最深超过 10000 米' },
			{ icon: '🌑', label: '光照条件', value: '200 米以下无光，靠生物发光' },
			{ icon: '🌡️', label: '水文条件', value: '低温 2–4℃、高盐、巨大水压' },
			{ icon: '🔥', label: '生存挑战', value: '食物极度匮乏、高压、低温、缺氧' }
		],
		foodChain: [
			{ level: '初级生产者', icon: '☀️', names: '上层浮游植物（沉降碎屑输入）' },
			{ level: '初级消费者', icon: '🦐', names: '磷虾 · 桡足类 · 小型乌贼' },
			{ level: '次级捕食者', icon: '🐟', names: '金枪鱼 · 旗鱼 · 中深层鱼类' },
			{ level: '顶级掠食者', icon: '🦈', names: '虎鲸 · 抹香鲸 · 大白鲨 · 大王乌贼' }
		],
		observationTips: [
			'远洋观测以船基调查为主，普通人可参与公民科学项目上报鲸类目击记录。',
			'赏鲸船请选择有"负责任观鲸"承诺的运营方，不追逐、不围堵、不投喂。',
			'深海生态恢复极慢，减少一次性塑料与深海鱼类的非必要消费是最直接的帮助。'
		]
	},
	{
		key: 'fujian_coast',
		name: '福建沿海特色群系',
		subtitle: '闽海千里岸线上的地方物种与渔村记忆',
		badge: '闽海特色',
		coverImage: '/static/banners/banner-3.jpg',
		videoGroup: 'fish',
		depthLabel: '0–100m 近岸与河口',
		intro:
			'福建海岸线曲折，闽江、九龙江、晋江入海带来大量营养盐，形成从滩涂、红树林到近岸渔场的完整序列。这里既有中华白海豚、中国鲎这样的旗舰物种，也有大黄鱼、缢蛏、坛紫菜这些与渔村生活绑定的经济物种。',
		ttsText:
			'这里是福建沿海特色群系。闽南渔民把中华白海豚叫做妈祖鱼，认为它是妈祖派来护航的使者，至今不少渔村仍保留不捕不伤的老规矩。这一带还有被称为活化石的中国鲎、全国知名的厦门文昌鱼，以及与渔业共同生长的大黄鱼和坛紫菜。',
		envMetrics: [
			{ icon: '🌊', label: '水深范围', value: '0–100 米近岸与河口咸淡水区' },
			{ icon: '☀️', label: '光照条件', value: '透光良好，河口浑浊区能见度低' },
			{ icon: '⛰️', label: '底质与地形', value: '基岩海岸、沙泥滩、红树林、内湾' },
			{ icon: '🔥', label: '生存挑战', value: '围填海、航运、渔业误捕、水质污染' }
		],
		foodChain: [
			{ level: '初级生产者', icon: '☀️', names: '浮游植物 · 坛紫菜 · 海带 · 秋茄' },
			{ level: '初级消费者', icon: '🦐', names: '中国对虾 · 缢蛏 · 泥蚶 · 桡足类' },
			{ level: '次级捕食者', icon: '🐟', names: '大黄鱼 · 黄鳍鲷 · 三疣梭子蟹' },
			{ level: '顶级掠食者', icon: '🐬', names: '中华白海豚 · 东亚江豚 · 鲨类' }
		],
		observationTips: [
			'闽南沿海观豚请配合船长减速，不追逐围堵，保持 100 米以上距离。',
			'赶海与采捕请遵守禁渔期与最小可捕规格，幼体与抱卵个体一律放回。',
			'发现搁浅鲸豚或受伤鲎，请立即联系当地渔政或海洋渔业部门，不要徒手推回。'
		]
	}
]

const BIOME_BY_KEY = BIOME_PROFILES.reduce((map, item) => {
	map[item.key] = item
	return map
}, {})

/** 群系 → 关联专栏关键词，用于挑出该群系的科普文章 */
const BIOME_ARTICLE_TAGS = {
	intertidal: ['潮间带', '安全'],
	coastal_air: ['滨海', '湿地'],
	reef_shallow: ['珊瑚礁', '珊瑚'],
	pelagic_deep: ['深海', '生态'],
	fujian_coast: ['闽海', '安全', '潮间带']
}

/**
 * 食物链归一。
 *
 * 后端不同版本返回的字段名不一致：新的是 { icon, level, names, desc }，
 * 旧的是 { role, name, desc }。前端只读 level/names 时，旧数据就会变成
 * 4 个只有序号的空白条目（真机 9.jpg）。这里把两种字段名统一成一套。
 */
function normalizeFoodChain(list) {
	const fallbackIcons = ['☀️', '🐚', '🐟', '🦈']
	return toArray(list).slice(0, 4).map((node, index) => {
		const item = node && typeof node === 'object' ? node : { names: String(node || '') }
		return {
			icon: item.icon || fallbackIcons[index] || '🌊',
			level: item.level || item.role || ('营养级 ' + (index + 1)),
			names: item.names || item.name || '',
			desc: item.desc || ''
		}
	})
}

/** 环境指标归一：老数据可能没有 icon，按固定顺序补默认图标 */
function normalizeEnvMetrics(list) {
	const fallbackIcons = ['🌊', '☀️', '🪨', '🔥']
	return toArray(list).slice(0, 4).map((node, index) => {
		const item = node && typeof node === 'object' ? node : { value: String(node || '') }
		return {
			icon: item.icon || fallbackIcons[index] || '🌊',
			label: item.label || '',
			value: item.value || ''
		}
	})
}

/** 把档案补成对外契约：视频地址、物种数、环境指标等 */
function biomeCard(profile, speciesCount) {
	if (!profile) return null
	return {
		key: profile.key,
		name: profile.name,
		subtitle: profile.subtitle,
		badge: profile.badge,
		coverImage: resolveMediaUrl(profile.coverImage),
		videoUrl: resolveBiomeVideoUrl('', profile.videoGroup),
		// 群系纪录片时长与开源实拍来源：内置档案没有就按 45~70 秒的片长给 00:48
		durationText: String(profile.durationText || profile.videoDuration || '00:48'),
		videoSources: toArray(profile.videoSources),
		depthLabel: profile.depthLabel,
		intro: profile.intro,
		ttsText: profile.ttsText,
		envMetrics: normalizeEnvMetrics(profile.envMetrics),
		foodChain: normalizeFoodChain(profile.foodChain),
		observationTips: toArray(profile.observationTips),
		speciesCount: Number(speciesCount) || 0
	}
}

/** 某个群系下的物种（本地池筛选；fujian_coast 用 local 标记） */
function biomeSpecies(biomeKey, list) {
	const source = Array.isArray(list) ? list : []
	if (biomeKey === 'fujian_coast') return source.filter((item) => item.local === true)
	return source.filter((item) => item.habitatZone && item.habitatZone.key === biomeKey)
}

/** 五大群系总览：后端优先，404/断网回退内置档案 */
async function fetchBiomesRaw() {
	const remote = await getOptionalRemote('/species/biomes')
	const remoteList = pickList(remote)
	if (remoteList.length) {
		return remoteList.map((item) => {
			const key = item.key || item.id || ''
			const local = BIOME_BY_KEY[key]
			const count = Number(item.speciesCount) || 0
			if (local) {
				return Object.assign(biomeCard(local, count), {
					name: item.name || local.name,
					subtitle: item.subtitle || local.subtitle,
					badge: item.badge || local.badge,
					coverImage: item.coverImage ? resolveMediaUrl(item.coverImage) : resolveMediaUrl(local.coverImage),
					videoUrl: resolveBiomeVideoUrl(item.videoUrl, local.videoGroup),
					durationText: String(item.durationText || item.videoDuration || local.durationText || '00:48'),
					videoSources: toArray(item.videoSources),
					intro: item.intro || local.intro,
					ttsText: item.ttsText || local.ttsText,
					envMetrics: normalizeEnvMetrics(toArray(item.envMetrics).length ? item.envMetrics : local.envMetrics),
					foodChain: normalizeFoodChain(toArray(item.foodChain).length ? item.foodChain : local.foodChain),
					observationTips: toArray(item.observationTips).length ? toArray(item.observationTips) : toArray(local.observationTips),
					speciesCount: count
				})
			}
			return {
				key: key,
				name: item.name || key,
				subtitle: item.subtitle || '',
				badge: item.badge || '',
				coverImage: item.coverImage ? resolveMediaUrl(item.coverImage) : '/static/zones/zone-intertidal.jpg',
				videoUrl: resolveBiomeVideoUrl(item.videoUrl, item.videoGroup),
				durationText: String(item.durationText || item.videoDuration || '00:48'),
				videoSources: toArray(item.videoSources),
				depthLabel: item.depthLabel || (item.envMetrics && item.envMetrics[0] ? item.envMetrics[0].value : ''),
				intro: item.intro || '',
				ttsText: item.ttsText || item.intro || '',
				envMetrics: normalizeEnvMetrics(item.envMetrics),
				foodChain: normalizeFoodChain(item.foodChain),
				observationTips: toArray(item.observationTips),
				speciesCount: count
			}
		})
	}
	const pool = await fetchZonePool()
	return BIOME_PROFILES.map((profile) => biomeCard(profile, biomeSpecies(profile.key, pool).length))
}

/** 群系深度专题：档案 + 该群系物种分页 + 关联专栏 */
async function fetchBiomeDetailRaw(key, options = {}) {
	const opts = options || {}
	const biomeKey = String(key || 'intertidal')
	const page = Math.max(1, Number(opts.page) || 1)
	const pageSize = Math.max(1, Number(opts.pageSize) || 12)
	const iucn = String(opts.iucn || '').trim().toUpperCase()

	const remote = await getOptionalRemote('/species/biomes/' + encodeURIComponent(biomeKey), {
		page: page,
		pageSize: pageSize,
		iucn: iucn
	})
	const profile = BIOME_BY_KEY[biomeKey] || BIOME_BY_KEY.intertidal

	if (remote && remote.name && Array.isArray(remote.speciesList)) {
		const count = Number(remote.speciesCount) || Number(remote.total) || remote.speciesList.length
		// 先算基础档案：下面 Object.assign 里要引用它的默认时长/来源，
		// 直接引用 detail 会踩 const 的暂时性死区（TDZ），页面会静默白屏
		const baseDetail = biomeCard(profile, count)
		const detail = Object.assign({}, baseDetail, {
			key: remote.key || biomeKey,
			name: remote.name || profile.name,
			subtitle: remote.subtitle || profile.subtitle,
			badge: remote.badge || profile.badge,
			intro: remote.intro || profile.intro,
			ttsText: remote.ttsText || profile.ttsText,
			coverImage: remote.coverImage ? resolveMediaUrl(remote.coverImage) : resolveMediaUrl(profile.coverImage),
			videoUrl: resolveBiomeVideoUrl(remote.videoUrl, profile.videoGroup),
			durationText: String(remote.durationText || remote.videoDuration || baseDetail.durationText || '00:48'),
			videoSources: toArray(remote.videoSources).length ? toArray(remote.videoSources) : baseDetail.videoSources,
			envMetrics: normalizeEnvMetrics(toArray(remote.envMetrics).length ? remote.envMetrics : profile.envMetrics),
			foodChain: normalizeFoodChain(toArray(remote.foodChain).length ? remote.foodChain : profile.foodChain),
			observationTips: toArray(remote.observationTips).length ? toArray(remote.observationTips) : toArray(profile.observationTips),
			speciesCount: count
		})
		const remoteArticles = toArray(remote.articles).map(normalizeArticleSummary)
		const list = remote.speciesList.map((s) => toCard(normalizeSpecies(s, s.id)))
		const total = Number(remote.total) || list.length
		return Object.assign({}, detail, {
			species: {
				list: list,
				total: total,
				page: Number(remote.page) || page,
				pageSize: Number(remote.pageSize) || pageSize,
				hasMore: remote.hasMore === true
			},
			articles: remoteArticles.length ? remoteArticles : LOCAL_ARTICLES.slice(0, 2).map(toLocalArticleSummary)
		})
	}

	const pool = await fetchZonePool()
	let detail = biomeCard(profile, biomeSpecies(biomeKey, pool).length)
	if (remote && remote.name) {
		detail = Object.assign({}, detail, {
			name: remote.name || detail.name,
			subtitle: remote.subtitle || detail.subtitle,
			intro: remote.intro || detail.intro,
			ttsText: remote.ttsText || detail.ttsText,
			coverImage: remote.coverImage ? resolveMediaUrl(remote.coverImage) : detail.coverImage,
			videoUrl: remote.videoUrl ? resolveBiomeVideoUrl(remote.videoUrl, profile.videoGroup) : detail.videoUrl,
			envMetrics: normalizeEnvMetrics(toArray(remote.envMetrics).length ? remote.envMetrics : detail.envMetrics),
			foodChain: normalizeFoodChain(toArray(remote.foodChain).length ? remote.foodChain : detail.foodChain),
			observationTips: toArray(remote.observationTips).length ? toArray(remote.observationTips) : detail.observationTips
		})
	}

	let species = biomeSpecies(biomeKey, pool)
	if (iucn) species = species.filter((item) => item.iucn && item.iucn.code === iucn)
	const start = (page - 1) * pageSize
	const list = species.slice(start, start + pageSize)

	const tags = BIOME_ARTICLE_TAGS[biomeKey] || []
	const articles = LOCAL_ARTICLES
		.filter((item) => tags.some((tag) => String(item.category || '').indexOf(tag) >= 0 || String(item.title || '').indexOf(tag) >= 0))
		.slice(0, 3)
		.map(toLocalArticleSummary)

	return Object.assign({}, detail, {
		species: {
			list: list,
			total: species.length,
			page: page,
			pageSize: pageSize,
			hasMore: start + list.length < species.length
		},
		articles: articles.length ? articles : LOCAL_ARTICLES.slice(0, 2).map(toLocalArticleSummary)
	})
}

/* ============================ 首页混合信息流 ============================ */

/** 稳定的小哈希随机数：同一个 seed 每次洗出同样的顺序，便于复现问题 */
function seededRandom(seed) {
	let state = (Number(seed) || 1) >>> 0
	return function next() {
		state = (state + 0x6d2b79f5) >>> 0
		let t = state
		t = Math.imul(t ^ (t >>> 15), t | 1)
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

function shuffleWith(list, random) {
	const copy = list.slice()
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1))
		const tmp = copy[i]
		copy[i] = copy[j]
		copy[j] = tmp
	}
	return copy
}

/**
 * 生态影像卡。
 *
 * 只产出两类卡：
 *   1. 五大群系的环境影像（biomeKey 非空、speciesId 为 0，允许用类群通用短片）；
 *   2. 真的拥有专属短片（pool 里 videoUrl 非空）的物种。
 * 绝不给没有专属视频的物种配一条类群短片来"凑数"——那正是蓝鲸放海豚视频的来源。
 */
function buildVideoCards(pool) {
	const cards = BIOME_PROFILES.map((profile, index) => ({
		cardType: 'video',
		id: 'video-biome-' + profile.key,
		title: profile.name + '生态影像',
		subtitle: profile.subtitle,
		cover: profile.coverImage,
		videoUrl: resolveBiomeVideoUrl('', profile.videoGroup),
		duration: profile.durationText || '00:48',
		biomeKey: profile.key,
		speciesId: 0,
		groupName: profile.name,
		sortKey: index
	}))

	const withVideo = pool.filter((item) => item && item.videoUrl)
	withVideo.forEach((item, index) => {
		cards.push({
			cardType: 'video',
			id: 'video-species-' + item.id,
			title: item.name + '实拍短片',
			subtitle: item.summary || '',
			cover: item.thumb || item.image || '',
			videoUrl: item.videoUrl,
			duration: item.videoDuration || '00:15',
			biomeKey: '',
			speciesId: item.id,
			groupName: item.groupName || '',
			sortKey: 100 + index
		})
	})
	return cards
}

/** 群系卡 */
function buildBiomeCards(pool) {
	return BIOME_PROFILES.map((profile, index) => {
		const count = biomeSpecies(profile.key, pool).length
		return {
			cardType: 'biome',
			id: 'biome-' + profile.key,
			biomeKey: profile.key,
			title: profile.name,
			subtitle: profile.subtitle,
			badge: profile.badge,
			cover: profile.coverImage,
			depthLabel: profile.depthLabel,
			speciesCount: count,
			sortKey: 200 + index
		}
	})
}

/** 专栏卡 */
function buildArticleCards() {
	return LOCAL_ARTICLES.map((item, index) => ({
		cardType: 'article',
		id: item.id,
		title: item.title,
		subtitle: item.subtitle || item.summary,
		badge: '约 ' + item.minutes + ' 分钟',
		category: item.category,
		cover: resolveMediaUrl(item.cover),
		imageCount: countArticleImages(item.cover, item.sections),
		sortKey: 300 + index
	}))
}

/** 物种奇趣卡：带一张真实图 + 一条冷知识 */
function buildSpeciesCards(pool) {
	return pool.map((item) => ({
		cardType: 'species',
		id: item.id,
		title: item.name,
		subtitle: (Array.isArray(item.funFacts) && item.funFacts[0]) || item.summary || '',
		latinName: item.latinName,
		cover: item.thumb || item.image,
		iucn: item.iucn,
		local: item.local === true,
		groupName: item.groupName,
		sortKey: 400 + item.id
	}))
}

/** 归一化后端 /api/species/feed 返回的四类卡片字段，对齐首页瀑布流模板契约 */
function normalizeRemoteFeedCard(item) {
	if (!item || typeof item !== 'object') return null
	const type = item.cardType || 'species'
	if (type === 'video') {
		const spId = Number(item.speciesId !== undefined ? item.speciesId : item.id) || 0
		const bKey = item.biomeKey || (item.habitatZone && item.habitatZone.key) || ''
		const vUrl = (!spId && bKey)
			? resolveBiomeVideoUrl(item.videoUrl, item.videoGroup || 'cetacean')
			: resolveSpeciesVideoUrl(item.videoUrl, spId || item.id)
		return {
			cardType: 'video',
			id: item.feedId || ('vid-' + item.id),
			speciesId: spId,
			biomeKey: bKey,
			title: item.title || item.name || '',
			subtitle: item.subtitle || item.funFact || item.summary || '',
			cover: resolveMediaUrl(item.cover || item.heroImage || item.thumb, spId || item.id),
			videoUrl: vUrl,
			duration: item.duration || item.durationText || '00:15',
			groupName: item.groupName || '',
			viewsText: item.viewsText || ''
		}
	}
	if (type === 'biome') {
		const bKey = item.biomeKey || item.key || 'intertidal'
		const localBiome = BIOME_BY_KEY[bKey]
		return {
			cardType: 'biome',
			id: item.feedId || ('biome-' + bKey),
			biomeKey: bKey,
			title: item.title || item.name || '',
			subtitle: item.subtitle || '',
			badge: item.badge || (localBiome && localBiome.badge) || '群系专题',
			cover: resolveMediaUrl(item.cover || item.coverImage || (localBiome && localBiome.coverImage)),
			depthLabel: item.depthLabel || (localBiome && localBiome.depthLabel) || item.metricPreview || '',
			speciesCount: Number(item.speciesCount) || 0
		}
	}
	if (type === 'article') {
		const mins = Number(item.readMinutes || item.minutes) || 5
		return {
			cardType: 'article',
			id: item.id,
			title: item.title || '',
			subtitle: item.subtitle || item.summary || '',
			category: item.category || '海洋科普',
			badge: item.badge || ('约 ' + mins + ' 分钟'),
			cover: resolveMediaUrl(item.cover || item.coverImage)
		}
	}
	return {
		cardType: 'species',
		id: item.id,
		title: item.title || item.name || '',
		subtitle: item.subtitle || item.funFact || item.summary || '',
		latinName: item.latinName || '',
		cover: resolveMediaUrl(item.cover || item.thumb || item.heroImage || item.image, item.id),
		iucn: item.iucn || parseIucn(''),
		local: item.local === true,
		groupName: item.groupName || ''
	}
}

/**
 * 首页混合信息流。
 * tab: all | video | biome | article | local
 * 后端 /species/feed 优先，404 或断网时用本地池按 seed 洗牌混排并分页。
 */
async function fetchHomeFeedRaw(options = {}) {
	const opts = options || {}
	const tab = String(opts.tab || 'all')
	const page = Math.max(1, Number(opts.page) || 1)
	const pageSize = Math.max(1, Number(opts.pageSize) || 12)
	const seed = Number(opts.seed) || 0

	const remote = await getOptionalRemote('/species/feed', { tab: tab, page: page, pageSize: pageSize, seed: seed })
	if (remote && Array.isArray(remote.list || remote.data)) {
		const rawList = pickList(remote)
		const normalized = rawList.map(normalizeRemoteFeedCard).filter(Boolean)
		return {
			list: normalized,
			page: Number(remote.page) || page,
			total: Number(remote.total) || normalized.length,
			hasMore: remote.hasMore !== undefined ? remote.hasMore === true : normalized.length === pageSize
		}
	}

	const pool = await fetchZonePool()
	let cards = []
	if (tab === 'video') cards = buildVideoCards(pool)
	else if (tab === 'biome') cards = buildBiomeCards(pool)
	else if (tab === 'article') cards = buildArticleCards()
	else if (tab === 'local') cards = buildSpeciesCards(pool.filter((item) => item.local === true))
	else {
		// 综合推荐：四类卡交错混排，保证第一页就能同时看到四种卡
		const speciesPool = pool.filter((item) => item.thumb && item.thumb.indexOf('placeholder') < 0)
		cards = [].concat(
			buildBiomeCards(pool),
			buildVideoCards(pool),
			buildArticleCards(),
			buildSpeciesCards(speciesPool.length ? speciesPool : pool)
		)
	}

	// 用 seed 稳定洗牌；同一 seed + 同一 tab 顺序可复现
	const random = seededRandom(seed || 1)
	let ordered = shuffleWith(cards, random)

	// 综合推荐做"分层交错"：每 4 张里至少各有一张群系/视频/专栏/物种
	if (tab === 'all') {
		const buckets = {
			biome: ordered.filter((c) => c.cardType === 'biome'),
			video: ordered.filter((c) => c.cardType === 'video'),
			article: ordered.filter((c) => c.cardType === 'article'),
			species: ordered.filter((c) => c.cardType === 'species')
		}
		const mixed = []
		let i = 0
		while (mixed.length < ordered.length) {
			const order = ['video', 'biome', 'species', 'species', 'article', 'species']
			const pickType = order[i % order.length]
			const bucket = buckets[pickType]
			if (bucket && bucket.length) mixed.push(bucket.shift())
			else {
				// 该类型取完了就从还有货的桶里挑一个，避免死循环
				const fallbackKey = Object.keys(buckets).find((k) => buckets[k].length)
				if (!fallbackKey) break
				mixed.push(buckets[fallbackKey].shift())
			}
			i++
		}
		ordered = mixed
	}

	const start = (page - 1) * pageSize
	const list = ordered.slice(start, start + pageSize)
	return {
		list: list,
		page: page,
		total: ordered.length,
		hasMore: start + list.length < ordered.length
	}
}

/* ============================ 只读请求缓存层（SWR + 并发合并） ============================ */

/**
 * 新鲜期：60 秒内再次打开同一个页面直接用内存里的结果，不发请求。
 * 选 60s 是因为项目数据是"图鉴"类近乎静态的内容，一分钟内变化可忽略，
 * 又能保证用户下拉刷新/换一批之后不会看到过时数据太久。
 */
const CACHE_TTL = 60 * 1000

/** 缓存条目上限：超了就淘汰最早写入的一条，防止长时间使用内存一直涨 */
const CACHE_LIMIT = 120

const cacheStore = new Map()
const inflightMap = new Map()

function cacheGet(key) {
	const hit = cacheStore.get(key)
	if (!hit) return undefined
	if (Date.now() - hit.time > CACHE_TTL) {
		cacheStore.delete(key)
		return undefined
	}
	// 命中后移到队尾，实现最简单的 LRU
	cacheStore.delete(key)
	cacheStore.set(key, hit)
	return hit.value
}

function cacheSet(key, value) {
	if (cacheStore.size >= CACHE_LIMIT) {
		const oldest = cacheStore.keys().next().value
		cacheStore.delete(oldest)
	}
	cacheStore.set(key, { time: Date.now(), value: value })
}

/**
 * 带缓存的请求。
 *
 * - 命中新鲜缓存：立刻返回，0 网络耗时；
 * - 同一个 key 已有请求在飞：直接复用那个 Promise（首屏多个组件同时要首页数据时只发一次）；
 * - 都没有：真正发一次，成功后写入缓存。
 */
function cachedRequest(key, loader) {
	const hit = cacheGet(key)
	if (hit !== undefined) return Promise.resolve(hit)
	if (inflightMap.has(key)) return inflightMap.get(key)
	const task = Promise.resolve()
		.then(loader)
		.then((value) => {
			cacheSet(key, value)
			return value
		})
		.finally(() => {
			inflightMap.delete(key)
		})
	inflightMap.set(key, task)
	return task
}

/** 首页聚合数据（轮播/每日物种/热门/福建沿海/总数） */
export function fetchHomeData() {
	return cachedRequest('home', () => fetchHomeDataRaw())
}

/** 类群分类与计数 */
export function fetchSpeciesGroups() {
	return cachedRequest('groups', () => fetchSpeciesGroupsRaw())
}

/** 物种详情：按 id 分 key，不同物种互不影响 */
export function fetchSpeciesDetail(id) {
	return cachedRequest('detail:' + String(id), () => fetchSpeciesDetailRaw(id))
}

/** 科普专栏列表 */
export function fetchArticles() {
	return cachedRequest('articles', () => fetchArticlesRaw())
}

/** 单篇专栏：注意 id 里可能带 slug，统一转字符串当 key */
export function fetchArticleDetail(id) {
	return cachedRequest('article:' + String(id), () => fetchArticleDetailRaw(id))
}

/** 五大群系总览 */
export function fetchBiomes() {
	return cachedRequest('biomes', () => fetchBiomesRaw())
}

/**
 * 群系详情：key 里带上分页与 IUCN 过滤条件。
 * 这三个参数不同，结果就不同，必须分开缓存，否则翻到第 2 页会拿到第 1 页的数据。
 */
export function fetchBiomeDetail(key, options = {}) {
	const opts = options || {}
	const cacheKey = 'biome:' + String(key) + ':' + (Number(opts.page) || 1) + ':' + (Number(opts.pageSize) || 12) + ':' + String(opts.iucn || '')
	return cachedRequest(cacheKey, () => fetchBiomeDetailRaw(key, options))
}

/**
 * 首页混合信息流。
 * seed 参与 key：用户点「换一批」会换 seed，等于换了一个缓存 key，
 * 所以每次洗牌都能立刻拿到新顺序，而同一个 seed 翻页则复用已算好的流。
 */
export function fetchHomeFeed(options = {}) {
	const opts = options || {}
	const cacheKey = 'feed:' + String(opts.tab || 'all') + ':' + (Number(opts.page) || 1) + ':' + (Number(opts.pageSize) || 12) + ':' + (Number(opts.seed) || 0)
	return cachedRequest(cacheKey, () => fetchHomeFeedRaw(options))
}