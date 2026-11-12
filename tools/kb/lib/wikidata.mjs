/**
 * Wikidata / 维基百科 / Wikimedia Commons 取数封装。
 *
 * 说明：WDQS（query.wikidata.org/sparql）在本机网络下对 P225 的查询一律返回空，
 * 所以统一改走 Wikidata Action API（wbsearchentities / wbgetentities）+ 维基 REST，
 * 结果按名字缓存，重跑不会重复打。
 */
import fs from 'node:fs'
import path from 'node:path'
import { requestJson } from './net.mjs'
import { CACHE_DIR, ensureDir } from './env.mjs'

const WD_API = 'https://www.wikidata.org/w/api.php'
const SPLIT = 25

const SEARCH_CACHE = path.join(CACHE_DIR, '_wd-search.json')
const ENTITY_CACHE = path.join(CACHE_DIR, '_wd-entities.json')
const TAXA_CACHE = path.join(CACHE_DIR, '_taxa-zh.json')
const SPECIES_QID_CACHE = path.join(CACHE_DIR, '_species-qid.json')

function readJson(file, fallback) {
	if (!fs.existsSync(file)) return fallback
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'))
	} catch (error) {
		return fallback
	}
}

function writeJson(file, value) {
	ensureDir(path.dirname(file))
	fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8')
}

function chunk(list, size) {
	const out = []
	for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
	return out
}

/** Wikidata 的 zh 标签可能是繁体，优先取 zh-hans / zh-cn 的简体标签 */
export function pickZhLabel(labels) {
	const source = labels || {}
	const order = ['zh-hans', 'zh-cn', 'zh', 'zh-hant']
	for (const key of order) {
		if (source[key] && source[key].value) return source[key].value
	}
	return ''
}

/** 按名字搜 Wikidata 条目（结果缓存到 _wd-search.json） */
export async function searchEntities(term, language = 'en', limit = 5) {
	const cache = readJson(SEARCH_CACHE, {})
	const key = language + '|' + term
	if (cache[key]) return cache[key]

	const url = WD_API + '?action=wbsearchentities&format=json&type=item&limit=' + limit +
		'&language=' + language + '&uselang=' + language + '&search=' + encodeURIComponent(term)
	const json = await requestJson(url)
	const hits = (json.search || []).map((item) => ({
		id: item.id,
		label: item.label || '',
		description: item.description || ''
	}))
	cache[key] = hits
	writeJson(SEARCH_CACHE, cache)
	return hits
}

/** 批量取实体（props 含 labels/aliases/claims/sitelinks 时只保留需要的字段） */
export async function getEntities(ids) {
	const cache = readJson(ENTITY_CACHE, {})
	const missing = ids.filter((id) => !cache[id])
	for (const group of chunk(missing, SPLIT)) {
		const url = WD_API + '?action=wbgetentities&format=json&languages=zh%7Czh-hans%7Czh-cn%7Cen' +
			'&props=labels%7Caliases%7Cclaims%7Csitelinks&ids=' + group.join('|')
		const json = await requestJson(url)
		for (const [id, entity] of Object.entries(json.entities || {})) {
			if (!entity || entity.missing !== undefined) {
				cache[id] = { missing: true }
				continue
			}
			const p225 = ((entity.claims && entity.claims.P225) || [])
				.map((claim) => claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value)
				.filter(Boolean)
			const p141 = ((entity.claims && entity.claims.P141) || [])
				.map((claim) => claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value && claim.mainsnak.datavalue.value.id)
				.filter(Boolean)
			const p18 = ((entity.claims && entity.claims.P18) || [])
				.map((claim) => claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value)
				.filter(Boolean)
			const zhAlias = []
			for (const lang of ['zh-hans', 'zh-cn', 'zh']) {
				const list = (entity.aliases && entity.aliases[lang]) || []
				for (const item of list) if (item.value && zhAlias.indexOf(item.value) < 0) zhAlias.push(item.value)
			}
			cache[id] = {
				qid: id,
				labels: {
					zh: pickZhLabel(entity.labels),
					en: entity.labels && entity.labels.en ? entity.labels.en.value : ''
				},
				aliases: {
					zh: zhAlias,
					en: ((entity.aliases && entity.aliases.en) || []).map((item) => item.value).filter(Boolean)
				},
				p225,
				p141,
				p18,
				sitelinks: {
					zhwiki: entity.sitelinks && entity.sitelinks.zhwiki ? entity.sitelinks.zhwiki.title : '',
					enwiki: entity.sitelinks && entity.sitelinks.enwiki ? entity.sitelinks.enwiki.title : ''
				}
			}
		}
		writeJson(ENTITY_CACHE, cache)
	}
	const result = {}
	for (const id of ids) if (cache[id] && !cache[id].missing) result[id] = cache[id]
	return result
}

/**
 * 学名 → Wikidata 实体。
 *
 * wbsearchentities 只搜标签和别名，搜不到 P225（分类名），很多物种会漏；
 * 所以先用学名去英文维基查条目（批量 50 个一次，跟重定向），
 * 用 pageprops.wikibase_item 拿到 QID，再用 P225 复核。
 */
export async function resolveSpeciesWikidata(speciesList) {
	const cache = readJson(SPECIES_QID_CACHE, {})
	const latins = Array.from(new Set(speciesList.map((item) => item.latin)))
	const pending = latins.filter((latin) => !cache[latin])

	// 1) 批量按标题查英文维基
	for (const group of chunk(pending, SPLIT)) {
		const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageprops' +
			'&ppprop=wikibase_item&titles=' + encodeURIComponent(group.join('|'))
		try {
			const json = await requestJson(url)
			const back = {}
			for (const item of (json.query && json.query.normalized) || []) back[item.to] = item.from
			for (const item of (json.query && json.query.redirects) || []) back[item.to] = back[item.from] || item.from
			for (const page of Object.values((json.query && json.query.pages) || {})) {
				const latin = back[page.title] || page.title
				const qid = page.pageprops && page.pageprops.wikibase_item ? page.pageprops.wikibase_item : ''
				cache[latin] = { qid, title: page.title, missing: page.missing !== undefined }
			}
		} catch (error) {
			// 整批失败后面逐条补
		}
		writeJson(SPECIES_QID_CACHE, cache)
	}

	// 2) 英文维基没有条目时，退一步用维基搜索找最可能的标题
	for (const latin of pending.filter((item) => !cache[item] || !cache[item].qid)) {
		try {
			const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=1&srsearch=' +
				encodeURIComponent(latin)
			const json = await requestJson(url)
			const hit = json.query && json.query.search && json.query.search[0]
			if (!hit) {
				cache[latin] = { qid: '', title: '', missing: true }
				continue
			}
			const detail = await requestJson('https://en.wikipedia.org/w/api.php?action=query&format=json&prop=pageprops&ppprop=wikibase_item&titles=' + encodeURIComponent(hit.title))
			const page = Object.values((detail.query && detail.query.pages) || {})[0] || {}
			cache[latin] = {
				qid: page.pageprops && page.pageprops.wikibase_item ? page.pageprops.wikibase_item : '',
				title: page.title || hit.title,
				missing: false,
				viaSearch: true
			}
		} catch (error) {
			cache[latin] = { qid: '', title: '', missing: true }
		}
		writeJson(SPECIES_QID_CACHE, cache)
	}

	// 3) 批量取实体并复核 P225
	const qids = Array.from(new Set(Object.values(cache).map((item) => item.qid).filter(Boolean)))
	console.log('  Wikidata 实体 ' + qids.length + ' 个，开始批量取详情…')
	const entities = await getEntities(qids)

	const resolved = {}
	for (const species of speciesList) {
		const entry = cache[species.latin] || {}
		const entity = entry.qid ? entities[entry.qid] : null
		if (!entity) {
			resolved[species.latin] = null
			continue
		}
		// P225 一致最稳；英文维基标题就是学名时也认（分类条目常见）；
		// 学名在英文维基是重定向时（如 Balaenoptera edeni → Bryde's whale，条目 P225 是异名）也认，
		// 因为查询就是拿这个学名去问的，重定向本身就说明了对应关系
		const latin = species.latin.toLowerCase()
		const sameP225 = entity.p225.some((name) => String(name).toLowerCase() === latin)
		const titleIsLatin = String(entry.title || '').toLowerCase() === latin
		const viaRedirect = !!entry.title && !sameP225 && !titleIsLatin
		if (sameP225 || titleIsLatin || viaRedirect) {
			resolved[species.latin] = Object.assign({}, entity, {
				verified: sameP225 ? 'p225' : titleIsLatin ? 'title' : 'redirect'
			})
		} else {
			resolved[species.latin] = null
		}
	}
	const ok = Object.values(resolved).filter(Boolean).length
	console.log('  Wikidata 学名核对：命中 ' + ok + ' / ' + speciesList.length)
	return resolved
}

/**
 * 分类阶元中文名。
 * 路径：英文维基跨语言链接 → 中文维基标题 → 用标题批量查 Wikidata 实体 → 取 labels.zh（简体）。
 * 这样避开了"英文维基标题是拉丁名但中文条目是繁体"的问题。
 */
export async function translateTaxonNames(latinNames) {
	const cache = readJson(TAXA_CACHE, {})
	const pending = Array.from(new Set(latinNames.filter(Boolean))).filter((name) => !cache[name])

	// 1) 拉丁名 → 英文维基 → 中文维基标题（重定向要映射回原始拉丁名）
	const zhTitles = {}
	for (const group of chunk(pending, SPLIT)) {
		const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&prop=langlinks&lllang=zh&redirects=1&titles=' +
			encodeURIComponent(group.join('|'))
		try {
			const json = await requestJson(url)
			const back = {}
			for (const item of (json.query && json.query.normalized) || []) back[item.to] = item.from
			for (const item of (json.query && json.query.redirects) || []) {
				back[item.to] = back[item.from] || item.from
			}
			for (const page of Object.values((json.query && json.query.pages) || {})) {
				const link = page.langlinks && page.langlinks[0] && page.langlinks[0]['*']
				if (!link) continue
				const latin = back[page.title] || page.title
				zhTitles[latin] = link
			}
		} catch (error) {
			// 这一批没拿到就走下面逐个搜
		}
	}

	// 2) 中文维基标题 → Wikidata 实体 → 简体标签（zh-hans / zh-cn 优先）
	const titles = Array.from(new Set(Object.values(zhTitles)))
	const titleToLabel = {}
	for (const group of chunk(titles, SPLIT)) {
		const url = WD_API + '?action=wbgetentities&format=json&languages=zh%7Czh-hans%7Czh-cn%7Cen&props=labels%7Csitelinks' +
			'&sites=zhwiki&titles=' + encodeURIComponent(group.join('|'))
		try {
			const json = await requestJson(url)
			for (const entity of Object.values(json.entities || {})) {
				if (!entity || entity.missing !== undefined) continue
				const title = entity.sitelinks && entity.sitelinks.zhwiki ? entity.sitelinks.zhwiki.title : ''
				const zh = pickZhLabel(entity.labels)
				if (title && zh) titleToLabel[title] = zh
			}
		} catch (error) {
			// 忽略
		}
	}

	for (const [latin, zhTitle] of Object.entries(zhTitles)) {
		// 优先用实体简体标签，没有就用中文维基标题
		cache[latin] = titleToLabel[zhTitle] || zhTitle
	}
	writeJson(TAXA_CACHE, cache)

	// 3) 还缺的逐个用中文搜
	for (const name of pending.filter((item) => !cache[item])) {
		try {
			const hits = await searchEntities(name, 'zh', 3)
			const cjk = hits.find((hit) => /[\u4e00-\u9fa5]/.test(hit.label))
			cache[name] = cjk ? cjk.label : ''
		} catch (error) {
			cache[name] = ''
		}
		writeJson(TAXA_CACHE, cache)
	}
	return cache
}

/** Wikidata 的 IUCN 项 QID → { code, label }。按英文标签匹配，不写死 QID 表。 */
const IUCN_BY_EN_LABEL = {
	extinct: 'EX',
	'extinct in the wild': 'EW',
	'critically endangered': 'CR',
	endangered: 'EN',
	vulnerable: 'VU',
'near threatened': 'NT',
	'near threatened species': 'NT',
	'least concern': 'LC',
	'least concern species': 'LC',
	'data deficient': 'DD',
	'not evaluated': 'NE'
}

const IUCN_LABEL_ZH = {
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

const IUCN_CACHE = path.join(CACHE_DIR, '_iucn.json')

export async function resolveIUCN(qids) {
	const cache = readJson(IUCN_CACHE, {})
	const missing = Array.from(new Set(qids.filter(Boolean))).filter((id) => !cache[id])
	for (const group of chunk(missing, SPLIT)) {
		const url = WD_API + '?action=wbgetentities&format=json&languages=en%7Czh-hans%7Czh' + '&props=labels&ids=' + group.join('|')
		const json = await requestJson(url)
		for (const [id, entity] of Object.entries(json.entities || {})) {
			const en = (entity.labels && entity.labels.en && entity.labels.en.value ? entity.labels.en.value : '').toLowerCase().trim()
			const code = IUCN_BY_EN_LABEL[en] || ''
			cache[id] = code ? { code, label: IUCN_LABEL_ZH[code] || code } : { code: '', label: '' }
		}
		writeJson(IUCN_CACHE, cache)
	}
	const result = {}
	for (const id of qids.filter(Boolean)) if (cache[id]) result[id] = cache[id]
	return result
}

/** 维基百科页面摘要（REST） */
export async function fetchWikiSummary(lang, title) {
	if (!title) return null
	const url = 'https://' + lang + '.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title)
	try {
		const json = await requestJson(url)
		return {
			title: json.title || title,
			extract: json.extract || '',
			description: json.description || '',
			url: (json.content_urls && json.content_urls.desktop && json.content_urls.desktop.page) || ('https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(title)),
			image: (json.originalimage && (json.originalimage.source || json.originalimage.thumbnail)) || (json.thumbnail && json.thumbnail.source) || ''
		}
	} catch (error) {
		return { title, error: String(error && error.message ? error.message : error) }
	}
}

/**
 * 英文维基正文前 N 字（改写依据）。
 * 用 revisions 取 wikitext 再粗略清洗：比 prop=extracts 便宜得多，不会拖慢整轮。
 */
export async function fetchWikiExtract(lang, title, chars = 4000) {
	if (!title) return ''
	const url = 'https://' + lang + '.wikipedia.org/w/api.php?action=query&format=json&prop=revisions&rvslots=main&rvprop=content&redirects=1&titles=' +
		encodeURIComponent(title)
	try {
		const json = await requestJson(url)
		const pages = (json.query && json.query.pages) || {}
		const first = Object.values(pages)[0]
		const revision = first && first.revisions && first.revisions[0]
		const content = revision && revision.slots && revision.slots.main ? revision.slots.main['*'] || '' : ''
		return cleanWikitext(content).slice(0, chars)
	} catch (error) {
		return ''
	}
}

/** 粗清洗 wikitext：先把分类信息框的参数保留成纯文本，再清掉模板与链接语法 */
function cleanWikitext(text) {
	const raw = String(text || '')
	const infobox = extractInfobox(raw)
	const body = raw
		.replace(/\{\{[\s\S]*?\}\}/g, ' ')
		.replace(/\{\|[\s\S]*?\|\}/g, ' ')
		.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
		.replace(/\[\[File:[^\]]*\]\]/gi, ' ')
		.replace(/\[\[(?:Image|Category):[^\]]*\]\]/gi, ' ')
		.replace(/'''?/g, '')
		.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, ' ')
		.replace(/<ref[^>]*\/>/gi, ' ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/^[=]{2,}.*?[=]{2,}$/gm, ' ')
		.replace(/\n{2,}/g, '\n')
		.replace(/[ \t]{2,}/g, ' ')
		.trim()
	return (infobox ? '【分类信息框】\n' + infobox + '\n\n' : '') + body
}

/** 从 Speciesbox / Taxobox 里抽 |key=value，体长体重这些数字都在这里，不能当模板删掉 */
function extractInfobox(text) {
	const match = text.match(/\{\{\s*(?:Speciesbox|Taxobox|Automatic\s+taxobox|Autotaxobox|Infobox\s+species)[\s\S]*?\n\}\}/i)
	if (!match) return ''
	const block = match[0]
	const out = []
	const re = /\|\s*([A-Za-z_]+)\s*=\s*([^\n|]+)/g
	let hit
	while ((hit = re.exec(block)) !== null) {
		const key = hit[1].trim()
		let value = hit[2].trim()
		if (!value || /^[a-z_]+$/.test(value)) continue
		value = value
			.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
			.replace(/<ref[\s\S]*?<\/ref>/gi, '')
			.replace(/<[^>]+>/g, '')
			.replace(/\s+/g, ' ')
			.trim()
		if (value) out.push(key + ': ' + value)
	}
	return out.slice(0, 24).join('\n')
}

export function stripHtml(text) {
	return String(text || '')
		.replace(/<[^>]*>/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&nbsp;/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
}

/** Commons 图片信息：原图地址 + 作者 + 许可 */
export async function fetchCommonsImage(fileName) {
	const title = 'File:' + String(fileName).replace(/^File:/i, '')
	const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url%7Cextmetadata%7Csize&titles=' +
		encodeURIComponent(title)
	const json = await requestJson(url)
	const pages = (json.query && json.query.pages) || {}
	const page = Object.values(pages)[0]
	const info = page && page.imageinfo && page.imageinfo[0]
	if (!info) return null
	const meta = info.extmetadata || {}
	const pick = (key) => (meta[key] && meta[key].value ? stripHtml(meta[key].value) : '')
	return {
		file: title.replace(/^File:/, ''),
		url: info.url || '',
		width: info.width || 0,
		height: info.height || 0,
		artist: pick('Artist'),
		credit: pick('Credit'),
		license: pick('LicenseShortName'),
		licenseUrl: pick('LicenseUrl'),
		descriptionUrl: info.descriptionurl || ('https://commons.wikimedia.org/wiki/' + encodeURIComponent(title)),
		usageTerms: pick('UsageTerms')
	}
}
