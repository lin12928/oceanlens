/**
 * 步骤 3：大模型改写。
 * 输入只有第 1–2 步抓到的结构化资料，输出固定 JSON；
 * 资料里没有的字段必须写"资料暂缺"，禁止编造数字。
 */
import { readOk, writeCache } from '../lib/cache.mjs'
import { chatJson, extractJson } from '../lib/llm.mjs'
import { mapLimit } from '../lib/net.mjs'

const REQUIRED_STATS = ['length', 'weight', 'lifespan', 'depth', 'distribution', 'habitat', 'diet']

const SYSTEM = `你是中文海洋生物科普图书的编辑。你只根据用户给的资料，为手机 App 写一条物种词条。
硬性要求：
1. 只能使用用户给出的资料，不得引入资料以外的知识；资料里没有的信息一律写"资料暂缺"，绝对不许编造数字。
2. 不得逐句复制维基百科或摘要原文，要用自己的话重新组织，读起来像科普读物。
3. 全部用简体中文。不要出现英文整句，不要出现"作为 AI""根据资料"之类的字样。
4. 只输出一个 JSON 对象，不要输出解释、不要用 markdown 代码块。`

function buildPrompt(species, source, extra) {
	const gbif = source.gbif || {}
	const wd = source.wikidata || {}
	const taxa = source.taxaZh || {}
	const zh = (source.wikipedia && source.wikipedia.zh && source.wikipedia.zh.extract) || ''
	const en = (source.wikipedia && source.wikipedia.en && source.wikipedia.en.extract) || ''
	const body = (source.wikipedia && source.wikipedia.enExtract) || (source.wikipedia && source.wikipedia.zhExtract) || ''

	return `请为下面的物种写词条。

【基础信息】
中文名：${species.name}
学名：${species.latin}
英文名：${wd.enLabel || '资料暂缺'}
别名：${(extra.aliases || []).join('、') || '资料暂缺'}
类群：${extra.groupName}
分类：${[taxa.phylum, taxa.class, taxa.order, taxa.family].filter(Boolean).join(' / ') || '资料暂缺'}
IUCN 保护等级：${extra.iucnLabel || '资料暂缺'}
分布地（GBIF）：${gbif.scientificName || species.latin}

【中文百科摘要】
${zh || '资料暂缺'}

【英文百科摘要】
${en || '资料暂缺'}

【英文百科正文节选】
${body || '资料暂缺'}

【输出格式】
{
  "stats": {
    "length": "体长，带单位与范围，资料没有就写资料暂缺",
    "weight": "体重，同上",
    "lifespan": "寿命，同上",
    "depth": "栖息水深，同上",
    "distribution": "分布海域，可以用一两句概括资料里的分布",
    "habitat": "栖息环境",
    "diet": "食性"
  },
  "summary": "40–80 字，一句话抓住最有辨识度的特征",
  "intro": "150–300 字，综合介绍",
  "morphology": "80–200 字，外形与身体结构",
  "habits": [["食性", "40–80 字"], ["活动", "40–80 字"], ["社会性", "40–80 字"]],
  "conservation": "60–150 字，保护现状与主要威胁",
  "funFacts": ["三条有趣的冷知识，每条 20–60 字"],
  "identifyTips": ["两条辨认要点，每条 15–40 字，写清野外怎么和相似物种区分"]
}

注意：
- 每个字段都要有内容；确实查不到就写"资料暂缺"，不要留空。
- 字数要求必须满足（中文按字计）。
- funFacts 必须正好 3 条，identifyTips 必须正好 2 条，habits 必须正好 3 组。
- 数字必须来自资料；资料只给数量级时不要擅自精确化。`
}

function normalizeOutput(raw) {
	const out = raw && typeof raw === 'object' ? raw : {}
	const stats = {}
	for (const key of REQUIRED_STATS) {
		const value = out.stats && out.stats[key]
		stats[key] = typeof value === 'string' && value.trim() ? value.trim() : '资料暂缺'
	}
	const habits = Array.isArray(out.habits)
		? out.habits
			.filter((item) => Array.isArray(item) && item.length >= 2)
			.map((item) => [String(item[0]).trim(), String(item[1]).trim()])
		: []
	const funFacts = Array.isArray(out.funFacts) ? out.funFacts.map((item) => String(item).trim()).filter(Boolean) : []
	const identifyTips = Array.isArray(out.identifyTips) ? out.identifyTips.map((item) => String(item).trim()).filter(Boolean) : []
	return {
		stats,
		summary: String(out.summary || '').trim(),
		intro: String(out.intro || '').trim(),
		morphology: String(out.morphology || '').trim(),
		habits,
		conservation: String(out.conservation || '').trim(),
		funFacts,
		identifyTips
	}
}

export async function rewriteOne(species, extra) {
	const source = readOk('sources', species.id)
	if (!source) throw new Error('缺少第 2 步资料缓存')
	const prompt = buildPrompt(species, source, extra)
	let lastError = null
	// 模型偶尔会吐出小段不合法 JSON（多一个引号之类），重抽一次通常就好
	for (let attempt = 0; attempt < 2; attempt++) {
		const result = await chatJson({
			system: SYSTEM,
			user: prompt,
			session: 'kb-' + species.id,
			temperature: attempt === 0 ? 0.3 : 0.1,
			// 中文长文 + JSON 结构，2600 会被截断，留足 8k
			maxTokens: 8000
		})
		try {
			const parsed = normalizeOutput(extractJson(result.content))
			return Object.assign(parsed, { id: species.id, usage: result.usage || null })
		} catch (error) {
			lastError = error
			const tail = String(result.content || '').slice(-300)
			console.log('    · ' + species.id + ' 第 ' + (attempt + 1) + ' 次解析失败：' + (error && error.message) + '｜尾部：' + tail.replace(/\s+/g, ' ').slice(0, 120))
		}
	}
	throw new Error((lastError && lastError.message) || '改写失败')
}

export async function runStep3(speciesList, { force = false, limit = 3 } = {}) {
	const records = []
	const pending = []
	for (const species of speciesList) {
		if (!force) {
			const cached = readOk('llm', species.id)
			if (cached) {
				records.push(cached)
				continue
			}
		}
		pending.push(species)
	}

	const groupName = (key) => {
		const map = {
			cetacean: '鲸豚',
			pinniped: '鳍足类与海獭等海洋哺乳动物',
			shark_ray: '鲨鱼与鳐鲼',
			fish: '硬骨鱼',
			reptile: '海龟与海蛇',
			seabird: '海鸟',
			cephalopod: '头足类',
			mollusc: '贝螺类软体动物',
			crustacean: '甲壳类',
			cnidarian: '水母、珊瑚与海葵',
			echinoderm: '棘皮动物',
			other: '其他海洋生物'
		}
		return map[key] || key
	}

	let index = 0
	const results = await mapLimit(pending, limit, async (species) => {
		index++
		const source = readOk('sources', species.id) || {}
		const aliases = Array.from(new Set([].concat(source.wikidata && source.wikidata.aliases ? source.wikidata.aliases : [], species.aliases || [])))
		const extra = {
			aliases,
			groupName: groupName(species.group),
			iucnLabel: source.iucn && source.iucn.label ? source.iucn.label : ''
		}
		try {
			const record = await rewriteOne(species, extra)
			writeCache('llm', species.id, record)
			console.log('  ✓ ' + species.id + ' ' + species.name + '（' + index + '/' + pending.length + '）')
			return record
		} catch (error) {
			const record = { id: species.id, error: '改写失败：' + (error && error.message ? error.message : String(error)) }
			writeCache('llm', species.id, record)
			console.log('  ✗ ' + species.id + ' ' + species.name + ' — ' + record.error)
			return record
		}
	})

	const all = records.concat(results)
	const failed = all.filter((item) => item.error)
	console.log('\n[步骤3] 改写完成：成功 ' + (all.length - failed.length) + ' / ' + all.length)
	if (failed.length) {
		console.log('[步骤3] 失败：')
		for (const item of failed) console.log('   - ' + item.id + ' ' + item.error)
	}
	return { results: all, failed }
}

if (process.argv[1] && process.argv[1].endsWith('3-llm.mjs')) {
	const { readSpeciesCsv } = await import('../lib/data.mjs')
	const ids = process.argv.slice(2).map(Number).filter(Boolean)
	const list = readSpeciesCsv()
	const target = ids.length ? list.filter((item) => ids.includes(item.id)) : list
	const { failed } = await runStep3(target)
	if (failed.length) process.exitCode = 1
}
