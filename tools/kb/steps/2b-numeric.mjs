/**
 * 步骤 2b：用 Wikidata 的数量型声明与百科文本补充体长 / 体重 / 寿命 / 水深。
 *
 * 维基百科的 Speciesbox 并不总是带这些数字（无脊椎动物、藻类尤其缺），
 * 而 Wikidata 上常常有结构化声明：
 *   P2043 体长 / 尺寸、P2067 质量、P2250 寿命、P2044 海拔/水深、P4511 垂直深度。
 * 同时从中英文维基摘要与正文中提取常见的数字模式（体长、体重、寿命、水深）。
 * 这里换算成中文带单位的描述，写进 sources 缓存的 wikidataNumeric；
 * 第 5 步拼装时只在模型写了"资料暂缺"的字段上用它兜底，不覆盖模型给出的内容。
 */
import fs from 'node:fs'
import path from 'node:path'
import { CACHE_DIR } from '../lib/env.mjs'
import { readOk, writeCache } from '../lib/cache.mjs'
import { requestJson } from '../lib/net.mjs'

const WD_API = 'https://www.wikidata.org/w/api.php'
const NUMERIC_CACHE = path.join(CACHE_DIR, '_wd-numeric.json')

/** 单位 QID → 中文单位 */
const UNIT_LABEL = {
	Q11573: '米',
	Q174728: '厘米',
	Q218593: '毫米',
	Q11570: '千克',
	Q41803: '克',
	Q577: '年',
	Q24564698: '天',
	Q47018901: '月'
}

function chunk(list, size) {
	const out = []
	for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
	return out
}

function readJson(file, fallback) {
	if (!fs.existsSync(file)) return fallback
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'))
	} catch (error) {
		return fallback
	}
}

/** 把 Wikidata 的 quantity 变成「2–4 米」这种描述；上下限都有就写成区间 */
function formatQuantity(claim, unitMap) {
	const value = claim && claim.mainsnak && claim.mainsnak.datavalue ? claim.mainsnak.datavalue.value : null
	if (!value || value.amount === undefined) return ''
	const amount = Number(String(value.amount).replace('+', ''))
	if (!Number.isFinite(amount) || amount <= 0) return ''
	const lower = value.lowerBound !== undefined ? Number(String(value.lowerBound).replace('+', '')) : null
	const upper = value.upperBound !== undefined ? Number(String(value.upperBound).replace('+', '')) : null
	const unitQid = value.unit ? String(value.unit).split('/').pop() : ''
	const unit = unitMap[unitQid] || ''
	const round = (n) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10)
	if (lower && upper && Math.abs(upper - amount) > 0.0001) {
		return round(lower) + '–' + round(upper) + ' ' + unit
	}
	return round(amount) + ' ' + unit
}

function firstUsable(claims) {
	for (const claim of claims || []) {
		const text = formatQuantity(claim, UNIT_LABEL)
		if (text) return text.trim()
	}
	return ''
}

/** 从维基文本中提取常见数字模式（水深、体长、体重、寿命） */
function extractPatternsFromText(text) {
	if (!text) return {}
	const res = {}
	const s = String(text)

	// 水深：水深 0–200 米、生活于水深 50 到 100 米、潮间带至水深 50 米
	const depthMatch = s.match(/(?:(?:生活[于在]|栖息[于在]|分布[于在]|水深)[^，。；\n]{0,10}?)(\d+(?:\.\d+)?(?:\s*[–—~-至到]\s*\d+(?:\.\d+)?)?\s*(?:米|m)(?:\s*(?:深|左右|之间))?)/i)
	if (depthMatch) {
		const val = depthMatch[1].trim()
		if (val) res.depth = (val.includes('米') ? val : val + ' 米')
	}

	// 体长：体长 15–30 厘米、体长可达 2 米
	const lenMatch = s.match(/(?:体长|全长|体盘宽|伞径|甲宽|壳长)(?:约|通常|一般|可达|为)?\s*(\d+(?:\.\d+)?(?:\s*[–—~-至到]\s*\d+(?:\.\d+)?)?\s*(?:米|厘米|毫米|公分|cm|m|mm))/i)
	if (lenMatch) {
		res.length = lenMatch[1].trim()
	}

	// 体重：体重 100–300 克、体重可达 50 千克
	const wtMatch = s.match(/(?:体重|重量)(?:约|通常|一般|可达|为)?\s*(\d+(?:\.\d+)?(?:\s*[–—~-至到]\s*\d+(?:\.\d+)?)?\s*(?:千克|公斤|克|吨|kg|g))/i)
	if (wtMatch) {
		res.weight = wtMatch[1].trim()
	}

	// 寿命：寿命 10–20 年、寿命可达 50 年
	const lifeMatch = s.match(/(?:寿命|能活)(?:约|通常|一般|可达|为)?\s*(\d+(?:\s*[–—~-至到]\s*\d+)?\s*(?:年|个月|天))/i)
	if (lifeMatch) {
		res.lifespan = lifeMatch[1].trim()
	}

	return res
}

export async function runStep2b(speciesList, { force = false } = {}) {
	const cache = force ? {} : readJson(NUMERIC_CACHE, {})
	const qidFile = path.join(CACHE_DIR, '_species-qid.json')
	const qidMap = readJson(qidFile, {})

	const need = []
	for (const species of speciesList) {
		const entry = qidMap[species.latin]
		const qid = entry && entry.qid ? entry.qid : ''
		if (!qid) continue
		if (!cache[qid] || !('depth' in cache[qid])) need.push(qid)
	}

	if (need.length > 0) {
		for (const group of chunk(Array.from(new Set(need)), 50)) {
			const url = WD_API + '?action=wbgetentities&format=json&props=claims&ids=' + group.join('|')
			try {
				const json = await requestJson(url)
				for (const [qid, entity] of Object.entries(json.entities || {})) {
					const claims = (entity && entity.claims) || {}
					cache[qid] = {
						length: firstUsable(claims.P2043),
						weight: firstUsable(claims.P2067),
						lifespan: firstUsable(claims.P2250),
						depth: firstUsable(claims.P4511) || firstUsable(claims.P2044)
					}
				}
				fs.writeFileSync(NUMERIC_CACHE, JSON.stringify(cache, null, 2), 'utf8')
				console.log('  Wikidata 数量声明：已取 ' + Object.keys(cache).length + ' 个实体')
			} catch (err) {
				console.log('  Wikidata API 暂不可达或超时，沿用本地缓存：' + (err && err.message))
			}
		}
	}

	let filled = 0
	for (const species of speciesList) {
		const entry = qidMap[species.latin]
		const qid = entry && entry.qid ? entry.qid : ''
		const numeric = qid ? { ...(cache[qid] || {}) } : {}
		const source = readOk('sources', species.id)
		if (!source) continue

		// 维基文本模式补充
		const texts = [
			source.wikipedia && source.wikipedia.zh && source.wikipedia.zh.extract,
			source.wikipedia && source.wikipedia.zhExtract,
			source.wikipedia && source.wikipedia.en && source.wikipedia.en.extract,
			source.wikipedia && source.wikipedia.enExtract
		].filter(Boolean).join('\n')

		const textPatterns = extractPatternsFromText(texts)
		if (!numeric.length && textPatterns.length) numeric.length = textPatterns.length
		if (!numeric.weight && textPatterns.weight) numeric.weight = textPatterns.weight
		if (!numeric.lifespan && textPatterns.lifespan) numeric.lifespan = textPatterns.lifespan
		if (!numeric.depth && textPatterns.depth) numeric.depth = textPatterns.depth

		if (numeric && (numeric.length || numeric.weight || numeric.lifespan || numeric.depth)) {
			source.wikidataNumeric = numeric
			filled++
		} else {
			source.wikidataNumeric = null
		}
		writeCache('sources', species.id, source)
	}
	console.log('\n[步骤2b] 有 Wikidata/百科文本数字声明的物种：' + filled + ' / ' + speciesList.length)
	return { filled }
}

if (process.argv[1] && process.argv[1].endsWith('2b-numeric.mjs')) {
	const { readSpeciesCsv } = await import('../lib/data.mjs')
	await runStep2b(readSpeciesCsv(), { force: process.argv.includes('--force') })
}
