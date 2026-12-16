/**
 * 离线兜底物种常量与福建特色词条（从 api/species.js 剥离，保持接口层精简）。
 */
/** 12 个类群，与后端 groups 接口的 key 对齐 */
export const GROUP_DEFS = [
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

export const GROUP_NAME = GROUP_DEFS.reduce((map, item) => {
	map[item.key] = item.name
	return map
}, {})

/** IUCN 等级中文名，离线兜底也要能显示"VU · 易危" */
export const IUCN_LABEL = {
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
export const LEGACY_META = {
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
export const LEGACY_LOCAL_IDS = [1, 4, 10, 16, 18, 22]

export const LOCAL_ONLY = [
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
