/**
 * 步骤 2：抓资料。
 * - Wikidata：中文/英文标签、中文别名、IUCN、中英文维基条目、P18 图片
 * - 分类阶元：把 GBIF 给的门纲目科拉丁名翻成中文
 * - 维基百科：中英摘要 + 英文正文前 4000 字
 * - Wikimedia Commons：候选图片的作者与许可，只留白名单内的
 */
import fs from 'node:fs'
import path from 'node:path'
import { CACHE_DIR, ensureDir } from '../lib/env.mjs'
import { readOk, writeCache } from '../lib/cache.mjs'
import { mapLimit } from '../lib/net.mjs'
import {
	resolveSpeciesWikidata,
	translateTaxonNames,
	resolveIUCN,
	fetchWikiSummary,
	fetchWikiExtract,
	fetchCommonsImage
} from '../lib/wikidata.mjs'

const WIKI_CACHE = path.join(CACHE_DIR, '_wikidata.json')

function readJsonFile(file) {
	if (!fs.existsSync(file)) return null
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'))
	} catch (error) {
		return null
	}
}

/** 许可归一：只认 CC0 / CC BY x.y / CC BY-SA x.y / Public domain */
export function normalizeLicense(raw) {
	const text = String(raw || '').replace(/\s+/g, ' ').trim()
	if (!text) return ''
	if (/^cc0\b/i.test(text) || /^cc zero/i.test(text)) return 'CC0'
	if (/^public domain/i.test(text) || /^pd\b/i.test(text) || /^pd-/i.test(text)) return 'Public domain'
	const sa = text.match(/^CC\s*BY-SA\s*(\d\.\d)/i)
	if (sa) return 'CC BY-SA ' + sa[1]
	const by = text.match(/^CC\s*BY\s*(\d\.\d)/i)
	if (by) return 'CC BY ' + by[1]
	return ''
}

const ALLOWED = [
	'CC0',
	'Public domain',
	'CC BY 2.0',
	'CC BY 2.5',
	'CC BY 3.0',
	'CC BY 4.0',
	'CC BY-SA 2.0',
	'CC BY-SA 2.5',
	'CC BY-SA 3.0',
	'CC BY-SA 4.0'
]

function wikiFileFromUrl(url) {
	const text = String(url || '')
	if (!text) return ''
	if (text.indexOf('upload.wikimedia.org') < 0) return ''
	const last = text.split('/').pop().split('?')[0]
	try {
		return decodeURIComponent(last)
	} catch (error) {
		return last
	}
}

/** 批量补齐两个映射（物种 → Wikidata 实体、分类阶元 → 中文名），一次算好写进缓存 */
export async function ensureWikidataBatch(speciesList, force = false) {
	const cached = force ? null : readJsonFile(WIKI_CACHE)
	let speciesMap = (cached && cached.species) || {}
	const missing = speciesList.filter((s) => !speciesMap[s.latin])
	if (missing.length > 0) {
		console.log('[步骤2] 增量取 ' + missing.length + ' 个新物种的 Wikidata 信息…')
		const newBatch = await resolveSpeciesWikidata(missing)
		speciesMap = { ...speciesMap, ...newBatch }
	}

	// 分类阶元每次都增量补一遍：上游补出新的纲/目时不会因为旧缓存漏翻
	const latinRanks = new Set()
	for (const species of speciesList) {
		const gbif = readOk('gbif', species.id)
		if (!gbif) continue
		for (const key of ['phylum', 'class', 'order', 'family']) {
			if (gbif[key]) latinRanks.add(gbif[key])
		}
	}
	console.log('[步骤2] 翻译分类阶元 ' + latinRanks.size + ' 个（增量）…')
	const taxaMap = await translateTaxonNames(Array.from(latinRanks))

	const payload = {
		generatedAt: new Date().toISOString(),
		species: speciesMap,
		taxa: taxaMap
	}
	ensureDir(CACHE_DIR)
	fs.writeFileSync(WIKI_CACHE, JSON.stringify(payload, null, 2), 'utf8')
	return payload
}

/** 单种资料收集 */
export async function collectOne(species, wikidata, taxa) {
	const gbif = readOk('gbif', species.id) || {}
	const info = wikidata.species[species.latin] || null

	const zhTitle = info && info.sitelinks && info.sitelinks.zhwiki ? info.sitelinks.zhwiki : (info && info.labels && info.labels.zh ? info.labels.zh : species.name)
	const enTitle = info && info.sitelinks && info.sitelinks.enwiki ? info.sitelinks.enwiki : ''

	const zhSummary = await fetchWikiSummary('zh', zhTitle)
	const enSummary = await fetchWikiSummary('en', enTitle)
	const enExtract = await fetchWikiExtract('en', enTitle, 4000)
	// 英文条目缺失时（部分物种只有中文条目），补一段中文正文当改写依据
	const zhExtract = enExtract ? '' : await fetchWikiExtract('zh', zhTitle, 3000)

	// 候选图片：Wikidata P18 优先，其次中英文页面主图
	const candidates = []
	const pushFile = (file, from) => {
		if (!file) return
		const name = file.replace(/^File:/i, '')
		if (!name) return
		// 矢量图、示意图、分布图一律跳过，详情页要的是实物照片
		if (/\.(svg|gif|tif|tiff|webm|ogv)$/i.test(name)) return
		if (/map|range|distribution|diagram|chart|skeleton|skull|taxonomy/i.test(name)) return
		if (candidates.some((item) => item.file === name)) return
		candidates.push({ file: name, from })
	}
	for (const file of (info && info.p18) || []) pushFile(file, 'wikidata-p18')
	pushFile(wikiFileFromUrl(zhSummary && zhSummary.image), 'zhwiki')
	pushFile(wikiFileFromUrl(enSummary && enSummary.image), 'enwiki')

	const images = []
	const rejected = []
	for (const candidate of candidates) {
		if (images.length >= 3) break
		let meta = null
		try {
			meta = await fetchCommonsImage(candidate.file)
		} catch (error) {
			rejected.push({ file: candidate.file, reason: 'imageinfo 失败' })
			continue
		}
		if (!meta || !meta.url) {
			rejected.push({ file: candidate.file, reason: '拿不到 imageinfo' })
			continue
		}
		const license = normalizeLicense(meta.license)
		if (!license || ALLOWED.indexOf(license) < 0) {
			rejected.push({ file: candidate.file, reason: '许可不在白名单：' + (meta.license || '未知') })
			continue
		}
		images.push({
			file: meta.file,
			url: meta.url,
			width: meta.width,
			height: meta.height,
			author: meta.artist || meta.credit || 'Wikimedia Commons 用户',
			license,
			licenseUrl: meta.licenseUrl || '',
			descriptionUrl: meta.descriptionUrl || '',
			from: candidate.from
		})
	}

	return {
		id: species.id,
		latin: species.latin,
		gbif,
		wikidata: {
			qid: (info && info.qid) || '',
			zhLabel: (info && info.labels && info.labels.zh) || '',
			enLabel: (info && info.labels && info.labels.en) || '',
			aliases: (info && info.aliases && info.aliases.zh) || [],
			iucnQid: (info && info.p141 && info.p141[0]) || '',
			zhTitle,
			enTitle
		},
		taxaZh: {
			phylum: taxa[gbif.phylum] || '',
			class: taxa[gbif.class] || '',
			order: taxa[gbif.order] || '',
			family: taxa[gbif.family] || ''
		},
		wikipedia: {
			zh: zhSummary || null,
			en: enSummary || null,
			enExtract,
			zhExtract
		},
		images,
		rejectedImages: rejected,
		missing: buildMissing(info, zhSummary, enSummary, enExtract, images)
	}
}

/** 记录资料缺口，便于 report 统计 */
function buildMissing(info, zhSummary, enSummary, enExtract, images) {
	const missing = []
	if (!info || !info.qid) missing.push('wikidata')
	if (!zhSummary || !zhSummary.extract) missing.push('wiki-zh')
	if (!enSummary || !enSummary.extract) missing.push('wiki-en')
	if (!enExtract) missing.push('wiki-en-extract')
	if (!images.length) missing.push('image')
	return missing
}

export async function runStep2(speciesList, { force = false, limit = 3 } = {}) {
	const wikidata = await ensureWikidataBatch(speciesList, force)

	// IUCN 项批量解析成代码 + 中文名
	const iucnQids = speciesList
		.map((species) => {
			const info = wikidata.species[species.latin]
			return info && info.p141 && info.p141[0] ? info.p141[0] : ''
		})
		.filter(Boolean)
	console.log('[步骤2] 解析 IUCN 等级 ' + new Set(iucnQids).size + ' 种…')
	const iucnMap = await resolveIUCN(iucnQids)

	const todo = []
	const results = []
	for (const species of speciesList) {
		if (!force) {
			const cached = readOk('sources', species.id)
			if (cached) {
				results.push(cached)
				continue
			}
		}
		todo.push(species)
	}

	const fetched = await mapLimit(todo, limit, async (species) => {
		try {
			const record = await collectOne(species, wikidata, wikidata.taxa)
			const iucnQid = record.wikidata.iucnQid
			record.iucn = iucnMap[iucnQid] || { code: '', label: '' }
			writeCache('sources', species.id, record)
			console.log(
				'  ✓ ' + species.id + ' ' + species.name +
				' | 图 ' + record.images.length + ' 张' +
				' | 缺 ' + (record.missing.length ? record.missing.join('/') : '无')
			)
			return record
		} catch (error) {
			const record = { id: species.id, error: '抓资料失败：' + (error && error.message ? error.message : String(error)) }
			writeCache('sources', species.id, record)
			console.log('  ✗ ' + species.id + ' ' + species.name + ' — ' + record.error)
			return record
		}
	})

	const all = results.concat(fetched)
	const failed = all.filter((item) => item.error)
	console.log('\n[步骤2] 抓资料完成：成功 ' + (all.length - failed.length) + ' / ' + all.length)
	if (failed.length) {
		console.log('[步骤2] 失败：')
		for (const item of failed) console.log('   - ' + item.id + ' ' + item.error)
	}
	return { results: all, failed }
}

if (process.argv[1] && process.argv[1].endsWith('2-sources.mjs')) {
	const { readSpeciesCsv } = await import('../lib/data.mjs')
	const list = readSpeciesCsv()
	const { failed } = await runStep2(list)
	if (failed.length) process.exitCode = 1
}
