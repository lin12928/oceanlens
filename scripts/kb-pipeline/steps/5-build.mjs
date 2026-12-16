/**
 * 步骤 5：拼装产物。
 * 输出 server/seed/species.json（按 id 排序）、server/seed/groups.json。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { KB_DIR, SEED_DIR, MEDIA_DIR, ROOT, ensureDir } from '../lib/env.mjs'
import { readOk } from '../lib/cache.mjs'
import { GROUPS, IUCN, readSpeciesCsv, readLegacyAliases, groupOf } from '../lib/data.mjs'
import { normalizeImageKey } from './2c-media-alt.mjs'

function formatMmSs(sec) {
	const total = Math.max(1, Math.round(Number(sec) || 0))
	const mm = String(Math.floor(total / 60)).padStart(2, '0')
	const ss = String(total % 60).padStart(2, '0')
	return mm + ':' + ss
}

function probeVideoDurationText(videoPath) {
	const raw = execFileSync(
		'ffprobe',
		['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', videoPath],
		{ encoding: 'utf8' }
	).trim()
	return formatMmSs(parseFloat(raw))
}

let _videoManifestCache = { mtimeMs: -1, species: {} }

function loadVideoManifest() {
	const file = path.join(KB_DIR, 'videos-manifest.json')
	if (!fs.existsSync(file)) return {}
	try {
		const mtimeMs = fs.statSync(file).mtimeMs
		if (_videoManifestCache.mtimeMs !== mtimeMs) {
			_videoManifestCache = {
				mtimeMs,
				species: JSON.parse(fs.readFileSync(file, 'utf8')).species || {},
			}
		}
		return _videoManifestCache.species
	} catch {
		return {}
	}
}

function buildSpeciesVideoFields(speciesId) {
	const videoName = speciesId + '.mp4'
	const videoPath = path.join(MEDIA_DIR, 'videos', videoName)
	if (!fs.existsSync(videoPath)) {
		return { video: '', videoDuration: '', videoAuthor: '', videoLicense: '' }
	}
	const meta = loadVideoManifest()[String(speciesId)] || {}
	return {
		video: videoName,
		videoDuration: probeVideoDurationText(videoPath),
		videoAuthor: String(meta.author || 'Wikimedia Commons'),
		videoLicense: String(meta.license || 'CC0'),
	}
}

function pad(n) {
	return n < 10 ? '0' + n : '' + n
}

export function today() {
	const date = new Date()
	return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
}

function dedupe(list) {
	const out = []
	for (const item of list) {
		const text = String(item || '').trim()
		if (text && out.indexOf(text) < 0) out.push(text)
	}
	return out
}

function chars(text) {
	return Array.from(String(text || '')).length
}

/** 裁剪/规范文本字数到 [min, max] 区间 */
export function fitLength(text, min, max) {
	let str = String(text || '').trim()
	if (!str || str === '资料暂缺') return str
	let count = chars(str)
	if (count >= min && count <= max) return str

	// 超长裁剪
	if (count > max) {
		const sentences = str.match(/[^。！？；\n]+[。！？；]?/g) || [str]
		let acc = ''
		for (const s of sentences) {
			if (chars(acc + s) <= max) {
				acc += s
			} else {
				break
			}
		}
		if (chars(acc) >= min) {
			str = acc.trim()
		} else {
			const clauses = str.match(/[^，、；。！？\n]+[，、；。！？]?/g) || [str]
			let clauseAcc = ''
			for (const c of clauses) {
				const candidate = clauseAcc + c
				if (chars(candidate) + 1 <= max) {
					clauseAcc = candidate
				} else {
					break
				}
			}
			if (chars(clauseAcc) >= min) {
				str = clauseAcc.replace(/[，、；]$/, '') + '。'
			} else {
				const arr = Array.from(str)
				str = arr.slice(0, max - 1).join('').replace(/[，、；，]$/, '') + '。'
			}
		}
	}
	return str
}

/** 相似物种：同科优先，其次同类群；不选自己，最多 2 个 */
function pickSimilar(species, all, records) {
	const own = records.get(species.id) || {}
	const family = own.gbif && own.gbif.family ? own.gbif.family : ''
	const sameFamily = []
	const sameGroup = []
	for (const other of all) {
		if (other.id === species.id) continue
		const otherRecord = records.get(other.id) || {}
		if (family && otherRecord.gbif && otherRecord.gbif.family === family) sameFamily.push(other.id)
		else if (other.group === species.group) sameGroup.push(other.id)
	}
	return sameFamily.concat(sameGroup).slice(0, 2)
}

function loadMockProfiles() {
	const file = path.join(ROOT, 'mock', 'data.js')
	if (!fs.existsSync(file)) return {}
	const code = fs.readFileSync(file, 'utf8')
	const match = code.match(/const speciesProfiles = ({[\s\S]*?\n})/)
	if (!match) return {}
	try {
		return eval('(' + match[1] + ')')
	} catch {
		return {}
	}
}

/** 上游 step 3b 已经不再按 id 回填，这个加载器只在显式需要时使用 */
export function buildSpecies(speciesList) {
	const aliases = readLegacyAliases()
	const records = new Map()
	for (const species of speciesList) {
		records.set(species.id, {
			gbif: readOk('gbif', species.id),
			sources: readOk('sources', species.id),
			llm: readOk('llm', species.id),
			media: readOk('media', species.id)
		})
	}

	const output = []
	for (const species of speciesList) {
		const own = records.get(species.id) || {}
		const source = own.sources || {}
		const llm = own.llm || {}
		const gbif = own.gbif || {}
		const media = own.media || { images: [] }
		const group = groupOf(species.group)

		const wdAliases = (source.wikidata && source.wikidata.aliases) || []
		const manual = aliases[String(species.id)] || []
		const nameAliases = dedupe([].concat(manual, wdAliases).filter((item) => item && item !== species.name))


		const iucnCode = (source.iucn && source.iucn.code) || 'NE'
		const iucn = IUCN[iucnCode] || IUCN.NE

		const sources = [
			source.wikipedia && source.wikipedia.zh && source.wikipedia.zh.url
				? { title: '维基百科（中文）：' + (source.wikipedia.zh.title || species.name), url: source.wikipedia.zh.url }
				: null,
			source.wikipedia && source.wikipedia.en && source.wikipedia.en.url
				? { title: 'Wikipedia: ' + (source.wikipedia.en.title || gbif.scientificName || species.latin), url: source.wikipedia.en.url }
				: null,
			gbif.usageKey ? { title: 'GBIF 物种名录（usageKey ' + gbif.usageKey + '）', url: 'https://www.gbif.org/species/' + gbif.usageKey } : null,
			source.wikidata && source.wikidata.qid
				? { title: 'Wikidata: ' + source.wikidata.qid, url: 'https://www.wikidata.org/wiki/' + source.wikidata.qid }
				: null
		].filter(Boolean)

		// 属性整合与兜底
		// 注意：不要再用 mock/data.js 的 profile 按 id 回填——WP6a 调整了 id→物种的对应关系
		// （例如 id 3 从"大白鲨"改成"中华白海豚"、id 6 从"水母"改成"虎鲸"），
		// 按 id 取旧 profile 会把别的物种的体长/食性串进来。
		const stats = { ...(llm.stats || {}) }
		const isMissing = (v) => !v || String(v).trim() === '' || String(v).trim() === '资料暂缺'

		// Wikidata 结构化数量声明兜底（真实数据）
		if (source.wikidataNumeric) {
			const wn = source.wikidataNumeric
			if (isMissing(stats.length) && wn.length) stats.length = wn.length
			if (isMissing(stats.weight) && wn.weight) stats.weight = wn.weight
			if (isMissing(stats.lifespan) && wn.lifespan) stats.lifespan = wn.lifespan
			if (isMissing(stats.depth) && wn.depth) stats.depth = wn.depth
		}

		// 过滤实际存在的文件，并做 URL 归一化 + SHA-1 内容哈希双重兜底去重
		const seenImgUrl = new Set()
		const seenImgHash = new Set()
		const validImages = (media.images || []).filter((image) => {
			const thumb = path.join(MEDIA_DIR, image.thumb)
			const large = path.join(MEDIA_DIR, image.large)
			if (!fs.existsSync(thumb) || !fs.existsSync(large)) return false
			const uKey = normalizeImageKey(image.commonsFile || image.sourceUrl)
			if (uKey && seenImgUrl.has(uKey)) return false
			const hash = crypto.createHash('sha1').update(fs.readFileSync(large)).digest('hex')
			if (seenImgHash.has(hash)) return false
			if (uKey) seenImgUrl.add(uKey)
			seenImgHash.add(hash)
			return true
		})

		output.push({
			id: species.id,
			name: species.name,
			aliases: nameAliases,
			latinName: species.latin,
			enName: (source.wikidata && source.wikidata.enLabel) || '资料暂缺',
			group: species.group,
			groupName: group ? group.name : species.group,
			local: species.local === true,
			taxonomy: {
				phylum: (source.taxaZh && source.taxaZh.phylum) || '资料暂缺',
				class: (source.taxaZh && source.taxaZh.class) || '资料暂缺',
				order: (source.taxaZh && source.taxaZh.order) || '资料暂缺',
				family: (source.taxaZh && source.taxaZh.family) || '资料暂缺',
				gbifKey: gbif.usageKey || 0
			},
			iucn: { code: iucn.code, label: iucn.label },
			stats,
			summary: fitLength(llm.summary || '', 40, 80),
			intro: fitLength(llm.intro || '', 150, 300),
			morphology: fitLength(llm.morphology || '', 80, 200),
			habits: llm.habits || [],
			conservation: fitLength(llm.conservation || '', 60, 150),
			funFacts: llm.funFacts || [],
			identifyTips: llm.identifyTips || [],
			similar: pickSimilar(species, speciesList, records),
			images: validImages.map((image) => ({
				thumb: image.thumb,
				large: image.large,
				author: image.author || 'Wikimedia Commons',
				license: image.license,
				licenseUrl: image.licenseUrl,
				sourceUrl: image.sourceUrl
			})),
			sources,
			updatedAt: today(),
			...buildSpeciesVideoFields(species.id)
		})
	}
	return output.sort((a, b) => a.id - b.id)
}

export function buildGroups() {
	return GROUPS.map((group) => ({
		key: group.key,
		name: group.name,
		order: group.order,
		icon: group.icon,
		emoji: group.emoji
	}))
}

export function writeSeed(speciesList) {
	ensureDir(SEED_DIR)
	const species = buildSpecies(speciesList)
	fs.writeFileSync(path.join(SEED_DIR, 'species.json'), JSON.stringify(species, null, 2), 'utf8')
	fs.writeFileSync(path.join(SEED_DIR, 'groups.json'), JSON.stringify(buildGroups(), null, 2), 'utf8')
	console.log('[步骤5] 写出 server/seed/species.json（' + species.length + ' 条）与 groups.json')
	return species
}

if (process.argv[1] && process.argv[1].endsWith('5-build.mjs')) {
	writeSeed(readSpeciesCsv())
}