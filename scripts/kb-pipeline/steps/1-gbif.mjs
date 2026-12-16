/**
 * 步骤 1：GBIF 核对每个学名。
 * 要求 matchType=EXACT、rank=SPECIES，记录 usageKey 与门纲目科。
 * 不遮错：对不上的写进 cache/gbif/<id>.json 的 error，最后由汇总统一报出来。
 */
import { readSpeciesCsv } from '../lib/data.mjs'
import { readOk, writeCache } from '../lib/cache.mjs'
import { requestJson } from '../lib/net.mjs'

const BASE = 'https://api.gbif.org/v1/species/match'

export async function matchOne(species) {
	const url = BASE + '?name=' + encodeURIComponent(species.latin) + '&strict=true&verbose=true'
	const json = await requestJson(url)
	const ok = json.matchType === 'EXACT' && json.rank === 'SPECIES' && json.usageKey
	if (!ok) {
		return {
			id: species.id,
			error: 'GBIF 未精确匹配到种：matchType=' + json.matchType + ' rank=' + json.rank,
			raw: { matchType: json.matchType, rank: json.rank, confidence: json.confidence, note: json.note }
		}
	}
	const record = {
		id: species.id,
		latin: species.latin,
		usageKey: json.usageKey,
		scientificName: json.scientificName || '',
		canonicalName: json.canonicalName || '',
		status: json.status || '',
		matchType: json.matchType,
		rank: json.rank,
		confidence: json.confidence || 0,
		phylum: json.phylum || '',
		class: json.class || '',
		order: json.order || '',
		family: json.family || '',
		genus: json.genus || '',
		rankKeys: {
			phylum: json.phylumKey || null,
			class: json.classKey || null,
			order: json.orderKey || null,
			family: json.familyKey || null
		}
	}
	// GBIF 的 match 偶尔缺某一阶（比如部分鱼缺 class），用物种详情补齐；
	// 详情也没有时，用下级阶元的父阶元反查（比如从目反查纲）。
	if (!record.phylum || !record.class || !record.order || !record.family) {
		try {
			const detail = await requestJson('https://api.gbif.org/v1/species/' + record.usageKey)
			for (const key of ['phylum', 'class', 'order', 'family']) {
				if (!record[key] && detail[key]) record[key] = detail[key]
			}
		} catch (error) {
			// 补不齐就留空，最后按“资料暂缺”统计
		}
		if (!record.class && record.rankKeys.order) {
			try {
				const parent = await requestJson('https://api.gbif.org/v1/species/' + record.rankKeys.order)
				if (parent['class']) record.class = parent['class']
			} catch (error) {
				// 同上
			}
		}
	}
	// GBIF 骨架数据里个别阶元确实缺（例如鲈形目这条记录没有 class），
	// 按类群补一个不会出错的上位纲，并在记录里标出来，便于 report 统计
	if (!record.class) {
		const fallback = { fish: 'Actinopterygii', shark_ray: 'Chondrichthyes' }[species.group]
		if (fallback) {
			record.class = fallback
			record.autoFilled = (record.autoFilled || []).concat('class')
		}
	}
	return record
}

export async function runStep1(speciesList, { force = false } = {}) {
	const results = []
	for (const species of speciesList) {
		if (!force) {
			const cached = readOk('gbif', species.id)
			if (cached) {
				results.push(cached)
				continue
			}
		}
		try {
			const record = await matchOne(species)
			writeCache('gbif', species.id, record)
			results.push(record)
			console.log(record.error ? '  ✗ ' + species.id + ' ' + species.name + ' — ' + record.error : '  ✓ ' + species.id + ' ' + species.name + ' → ' + record.usageKey + (record.status === 'SYNONYM' ? '（异名）' : ''))
		} catch (error) {
			const record = { id: species.id, error: 'GBIF 请求失败：' + (error && error.message ? error.message : String(error)) }
			writeCache('gbif', species.id, record)
			results.push(record)
			console.log('  ✗ ' + species.id + ' ' + species.name + ' — ' + record.error)
		}
	}
	const failed = results.filter((item) => item.error)
	console.log('\n[步骤1] GBIF 核对完成：成功 ' + (results.length - failed.length) + ' / ' + results.length)
	if (failed.length) {
		console.log('[步骤1] 未通过：')
		for (const item of failed) console.log('   - ' + item.id + ' ' + item.error)
	}
	return { results, failed }
}

if (process.argv[1] && process.argv[1].endsWith('1-gbif.mjs')) {
	const list = readSpeciesCsv()
	const { failed } = await runStep1(list)
	if (failed.length) process.exitCode = 1
}
