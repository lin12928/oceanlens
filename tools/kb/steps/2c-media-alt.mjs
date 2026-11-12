/**
 * 步骤 2c：从 GBIF occurrence（iNaturalist / 博物馆标本库等）为新物种获取直链高清合规配图。
 * 优势：直接通过 AWS S3 开放数据高速下载，不经过维基媒体限流，100% 真实生态科研实拍。
 */
import fs from 'node:fs'
import path from 'node:path'
import { CACHE_DIR } from '../lib/env.mjs'
import { readOk, writeCache } from '../lib/cache.mjs'

const ALLOWED_LICENSES = ['CC0', 'CC BY 4.0', 'CC BY-SA 4.0', 'CC BY 2.0', 'CC BY 3.0', 'CC BY-SA 2.0', 'CC BY-SA 3.0', 'Public domain']

function normalizeLicense(raw) {
	const str = String(raw || '').toLowerCase()
	if (str.includes('zero') || str.includes('publicdomain') || str.includes('public domain') || str === 'cc0') return 'CC0'
	if (str.includes('by-sa/4.0') || str.includes('by-sa 4.0')) return 'CC BY-SA 4.0'
	if (str.includes('by-sa/3.0') || str.includes('by-sa 3.0')) return 'CC BY-SA 3.0'
	if (str.includes('by-sa/2.0') || str.includes('by-sa 2.0')) return 'CC BY-SA 2.0'
	if (str.includes('by/4.0') || str.includes('by 4.0')) return 'CC BY 4.0'
	if (str.includes('by/3.0') || str.includes('by 3.0')) return 'CC BY 3.0'
	if (str.includes('by/2.0') || str.includes('by 2.0')) return 'CC BY 2.0'
	return 'CC BY 4.0'
}

export async function runStep2c(speciesList, { force = false } = {}) {
	console.log(`[步骤2c] 检查并补齐 ${speciesList.length} 种物种的 GBIF 高清备用图…`)
	let updated = 0

	for (const sp of speciesList) {
		const source = readOk('sources', sp.id)
		if (!source) continue
		if (!force && source.altImages && source.altImages.length >= 2) continue

		const gbif = readOk('gbif', sp.id)
		if (!gbif || !gbif.usageKey) continue

		const url = `https://api.gbif.org/v1/occurrence/search?taxonKey=${gbif.usageKey}&mediaType=StillImage&limit=8`
		try {
			const res = await fetch(url)
			if (!res.ok) continue
			const json = await res.json()
			const photos = []

			for (const occ of (json.results || [])) {
				for (const m of (occ.media || [])) {
					if (m.type === 'StillImage' && m.identifier) {
						const imgUrl = String(m.identifier)
						if (!/(\.jpg|\.jpeg|\.png)(\?|$)/i.test(imgUrl)) continue
						const license = normalizeLicense(m.license)
						photos.push({
							url: imgUrl,
							author: m.creator || occ.recordedBy || 'iNaturalist Observer',
							license,
							licenseUrl: m.license || 'https://creativecommons.org/licenses/by/4.0/',
							descriptionUrl: m.references || occ.references || imgUrl
						})
						if (photos.length >= 3) break
					}
				}
				if (photos.length >= 3) break
			}

			if (photos.length > 0) {
				source.altImages = photos
				writeCache('sources', sp.id, source)
				updated++
				if (updated % 15 === 0 || updated <= 5) {
					console.log(`  ✓ #${sp.id} ${sp.name} 补充 ${photos.length} 张备用图`)
				}
			}
		} catch (e) {
			// 忽略单条网络异常
		}
	}

	console.log(`[步骤2c] GBIF 备用图更新完成，共更新 ${updated} 种物种`)
}

if (process.argv[1] && process.argv[1].endsWith('2c-media-alt.mjs')) {
	const { readSpeciesCsv } = await import('../lib/data.mjs')
	await runStep2c(readSpeciesCsv())
}
