/**
 * 步骤 5：拼装产物。
 * 输出 server/seed/species.json（按 id 排序）、server/seed/groups.json。
 */
import fs from 'node:fs'
import path from 'node:path'
import { SEED_DIR, ensureDir } from '../lib/env.mjs'
import { readOk } from '../lib/cache.mjs'
import { GROUPS, IUCN, readSpeciesCsv, readLegacyAliases, groupOf } from '../lib/data.mjs'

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
			stats: llm.stats || {},
			summary: llm.summary || '',
			intro: llm.intro || '',
			morphology: llm.morphology || '',
			habits: llm.habits || [],
			conservation: llm.conservation || '',
			funFacts: llm.funFacts || [],
			identifyTips: llm.identifyTips || [],
			similar: pickSimilar(species, speciesList, records),
			images: (media.images || []).map((image) => ({
				thumb: image.thumb,
				large: image.large,
				author: image.author,
				license: image.license,
				licenseUrl: image.licenseUrl,
				sourceUrl: image.sourceUrl
			})),
			sources,
			updatedAt: today()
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
