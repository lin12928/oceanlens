/**
 * 知识库配图收集与补全（WP13a：多图去重 + Wikimedia Commons & GBIF 双源扩充）
 * 目标：为全部 300 种海洋生物补齐充足的合规 CC 白名单实拍候选图（至少 6~8 个唯一候选），
 * 以便步骤 4（4-media.mjs）完成严格 URL 归一化 + SHA-1 文件哈希双重去重下载。
 */
import fs from 'node:fs'
import path from 'node:path'
import { CACHE_DIR, MEDIA_DIR } from '../lib/env.mjs'
import { readOk, writeCache } from '../lib/cache.mjs'
import { mapLimit, requestJson, sleep } from '../lib/net.mjs'
import { readSpeciesCsv } from '../lib/data.mjs'

/**
 * 严格白名单许可归因：严禁将 BY-NC / BY-ND 映射成 BY！
 * 仅允许 CC0 / Public domain / CC BY 2.0~4.0 / CC BY-SA 2.0~4.0。
 */
export function normalizeStrictLicense(raw) {
	const s = String(raw || '').replace(/\s+/g, ' ').trim().toLowerCase()
	if (!s) return ''
	if (s.includes('by-nc') || s.includes('by-nd') || s.includes('/nc/') || s.includes('/nd/') || s.includes('all rights') || s.includes('copyright by')) {
		return ''
	}
	if (s.includes('zero') || s.includes('publicdomain') || s.includes('public domain') || s === 'cc0' || /^pd\b/.test(s) || /^pd-/.test(s)) {
		return 'CC0'
	}
	if (s.includes('by-sa/4.0') || s.includes('by-sa 4.0')) return 'CC BY-SA 4.0'
	if (s.includes('by-sa/3.0') || s.includes('by-sa 3.0')) return 'CC BY-SA 3.0'
	if (s.includes('by-sa/2.5') || s.includes('by-sa 2.5')) return 'CC BY-SA 2.5'
	if (s.includes('by-sa/2.0') || s.includes('by-sa 2.0')) return 'CC BY-SA 2.0'
	if (s.includes('by/4.0') || s.includes('by 4.0')) return 'CC BY 4.0'
	if (s.includes('by/3.0') || s.includes('by 3.0')) return 'CC BY 3.0'
	if (s.includes('by/2.5') || s.includes('by 2.5')) return 'CC BY 2.5'
	if (s.includes('by/2.0') || s.includes('by 2.0')) return 'CC BY 2.0'
	return ''
}

/**
 * URL 与文件名归一化 key：用于同物种候选图去重
 * 解决空格与下划线（Tursiops truncatus vs Tursiops_truncatus）、thumb 缩略图与原图重复、URL 编码差异。
 */
export function normalizeImageKey(urlOrFile) {
	const raw = String(urlOrFile || '').trim().split('#')[0]
	const mImgId = raw.match(/[?&](?:imageId|id)=([^&#]+)/i)
	if (mImgId && raw.includes('ala.org.au')) {
		return 'ala:' + mImgId[1].toLowerCase()
	}
	let s = raw.split('?')[0]
	if (!s) return ''
	try {
		s = decodeURIComponent(s)
	} catch {}

	if (s.includes('commons.wikimedia.org/wiki/Special:FilePath/')) {
		s = s.split('Special:FilePath/').pop()
	} else if (s.includes('commons.wikimedia.org/wiki/File:')) {
		s = s.split('/wiki/File:').pop()
	} else if (s.includes('upload.wikimedia.org/')) {
		const parts = s.split('/')
		s = parts[parts.length - 1]
		if (/^\d+px-/.test(s)) s = s.replace(/^\d+px-/, '')
	} else if (/^file:/i.test(s)) {
		s = s.replace(/^file:/i, '')
	} else if (s.includes('inaturalist-open-data.s3.amazonaws.com/photos/')) {
		const m = s.match(/photos\/(\d+)\//)
		if (m) return 'inat:' + m[1]
	} else if (s.includes('inaturalist.org/photos/')) {
		const m = s.match(/photos\/(\d+)/)
		if (m) return 'inat:' + m[1]
	}

	return s.replace(/ /g, '_').toLowerCase()
}

export function isNonPhotoTitle(nameOrUrl) {
	const s = String(nameOrUrl || '')
	if (/\.(svg|gif|tif|tiff|webm|ogv|mp3|ogg|wav|pdf)$/i.test(s.split('?')[0])) return true
	if (/(^|[^a-z])(map|range|distribution|diagram|chart|skeleton|skull|stamp|logo|icon|sound|audio|cladogram|phylogeny|anatomy|illustration|drawing|plate)([^a-z]|$)/i.test(s)) {
		return true
	}
	return false
}

function getFlagshipIds() {
	const videoDir = path.join(MEDIA_DIR, 'videos')
	const set = new Set([1, 2, 3])
	if (fs.existsSync(videoDir)) {
		for (const f of fs.readdirSync(videoDir)) {
			if (/^\d+\.mp4$/.test(f)) set.add(Number(f.replace('.mp4', '')))
		}
	}
	return set
}

function stripHtml(text) {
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

/** 从 GBIF occurrence 搜索自由许可的高清实拍（每次 occurrence 最多取 1 张以保证不同角度/场景） */
async function fetchGbifPhotos(usageKey, want = 8) {
	if (!usageKey) return []
	const out = []
	const seenKey = new Set()
	const urls = [
		`https://api.gbif.org/v1/occurrence/search?taxonKey=${usageKey}&mediaType=StillImage&license=CC0_1_0&license=CC_BY_4_0&limit=30`,
		`https://api.gbif.org/v1/occurrence/search?taxonKey=${usageKey}&mediaType=StillImage&limit=40`
	]

	for (const url of urls) {
		if (out.length >= want) break
		try {
			const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
			if (!res.ok) continue
			const json = await res.json()
			for (const occ of (json.results || [])) {
				if (out.length >= want) break
				for (const m of (occ.media || [])) {
					if (m.type !== 'StillImage' || !m.identifier) continue
					const imgUrl = String(m.identifier).trim()
					if (!/(\.jpg|\.jpeg|\.png)(\?|$)/i.test(imgUrl)) continue
					if (isNonPhotoTitle(imgUrl)) continue
					const lic = normalizeStrictLicense(m.license)
					if (!lic) continue
					const k = normalizeImageKey(imgUrl)
					if (!k || seenKey.has(k)) continue
					seenKey.add(k)
					out.push({
						url: imgUrl,
						author: m.creator || occ.recordedBy || 'iNaturalist Observer',
						license: lic,
						licenseUrl: m.license || (lic === 'CC0' ? 'https://creativecommons.org/publicdomain/zero/1.0/' : 'https://creativecommons.org/licenses/by/4.0/'),
						descriptionUrl: m.references || occ.references || imgUrl
					})
					break // 每次观察事件仅选 1 张，避免同一时刻连拍重复
				}
			}
		} catch {}
	}
	return out
}

/** 从 Wikimedia Commons API 搜索高分辨率白名单实拍照片 */
async function fetchCommonsPhotos(species, want = 10) {
	const queries = [species.latin]
	if (species.latin === 'Parargyrops edita') queries.unshift('Evynnis cardinalis')
	const out = []
	const seenKey = new Set()

	for (const q of queries) {
		if (out.length >= want) break
		try {
			const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=15&gsrsearch=${encodeURIComponent(q)}&prop=imageinfo&iiprop=url|extmetadata|size|mime&format=json`
			const json = await requestJson(apiUrl)
			const pages = Object.values((json.query && json.query.pages) || {})
			for (const p of pages) {
				if (out.length >= want) break
				const info = p.imageinfo && p.imageinfo[0]
				if (!info || !info.url) continue
				const mime = info.mime || ''
				if (!/^image\/(jpeg|png)$/i.test(mime)) continue
				const title = p.title || ''
				if (isNonPhotoTitle(title)) continue
				if ((info.width || 0) < 320 || (info.height || 0) < 220) continue
				const meta = info.extmetadata || {}
				const rawLic = (meta.LicenseShortName && meta.LicenseShortName.value) || ''
				const lic = normalizeStrictLicense(stripHtml(rawLic))
				if (!lic) continue
				const file = title.replace(/^File:/i, '')
				const k = normalizeImageKey(file)
				if (!k || seenKey.has(k)) continue
				seenKey.add(k)
				const author = stripHtml((meta.Artist && meta.Artist.value) || info.user || 'Wikimedia Commons') || 'Wikimedia Commons'
				out.push({
					file,
					url: info.url,
					width: info.width || 0,
					height: info.height || 0,
					author: author.slice(0, 120),
					license: lic,
					licenseUrl: stripHtml((meta.LicenseUrl && meta.LicenseUrl.value) || ''),
					descriptionUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
					from: 'commons-search'
				})
			}
		} catch {}
	}
	return out
}

export async function runStep2c(speciesList, { force = false } = {}) {
	const flagships = getFlagshipIds()
	console.log(`[步骤2c] 启动多源去重扩充（目标 ${speciesList.length} 种，其中旗舰/核心种 ${flagships.size} 种需 ≥4 图）…`)

	// 第一阶段：清理既有缓存中的重复图 & 非法 NC 许可，并统计每物种还差多少候选图
	const needGbif = []
	for (const sp of speciesList) {
		const source = readOk('sources', sp.id)
		if (!source) continue

		const seen = new Set()
		const cleanSrcImgs = []
		for (const im of (source.images || [])) {
			if (isNonPhotoTitle(im.file || im.url)) continue
			const lic = normalizeStrictLicense(im.license)
			if (!lic) continue
			const k = normalizeImageKey(im.file || im.url)
			if (!k || seen.has(k)) continue
			seen.add(k)
			cleanSrcImgs.push({ ...im, license: lic })
		}

		const cleanAltImgs = []
		for (const im of (source.altImages || [])) {
			if (isNonPhotoTitle(im.url)) continue
			const lic = normalizeStrictLicense(im.licenseUrl || im.license)
			if (!lic) continue
			const k = normalizeImageKey(im.url)
			if (!k || seen.has(k)) continue
			seen.add(k)
			cleanAltImgs.push({ ...im, license: lic })
		}

		source.images = cleanSrcImgs
		source.altImages = cleanAltImgs
		writeCache('sources', sp.id, source)

		const desired = flagships.has(sp.id) ? 8 : 6
		if (force || (cleanSrcImgs.length + cleanAltImgs.length) < desired) {
			needGbif.push(sp)
		}
	}

	console.log(`[步骤2c] 阶段 1：并发请求 GBIF 补充候选图（待补物种 ${needGbif.length} 种）…`)
	let gbifAdded = 0
	await mapLimit(needGbif, 8, async (sp) => {
		const source = readOk('sources', sp.id)
		const gbif = readOk('gbif', sp.id)
		if (!source || !gbif || !gbif.usageKey) return

		const desired = flagships.has(sp.id) ? 8 : 6
		const seen = new Set()
		for (const im of source.images) seen.add(normalizeImageKey(im.file || im.url))
		for (const im of source.altImages) seen.add(normalizeImageKey(im.url))

		const fetched = await fetchGbifPhotos(gbif.usageKey, desired)
		let changed = false
		for (const p of fetched) {
			const k = normalizeImageKey(p.url)
			if (!k || seen.has(k)) continue
			seen.add(k)
			source.altImages.push(p)
			changed = true
			if (source.images.length + source.altImages.length >= desired + 2) break
		}
		if (changed) {
			writeCache('sources', sp.id, source)
			gbifAdded++
		}
	})
	console.log(`[步骤2c] GBIF 阶段完成，新补入 ${gbifAdded} 种物种候选图`)

	// 第二阶段：仍不足 5 个候选图（或旗舰种不足 7 个）的，走 Wikimedia Commons API 搜索补全
	const needCommons = []
	for (const sp of speciesList) {
		const source = readOk('sources', sp.id)
		if (!source) continue
		const total = (source.images || []).length + (source.altImages || []).length
		const minWanted = flagships.has(sp.id) ? 7 : 5
		if (total < minWanted) needCommons.push({ sp, minWanted })
	}

	console.log(`[步骤2c] 阶段 2：Commons 搜索补全候选图（待补物种 ${needCommons.length} 种）…`)
	let commonsAdded = 0
	let idx = 0
	for (const { sp, minWanted } of needCommons) {
		idx++
		const source = readOk('sources', sp.id)
		const seen = new Set()
		for (const im of source.images) seen.add(normalizeImageKey(im.file || im.url))
		for (const im of source.altImages) seen.add(normalizeImageKey(im.url))

		const fetched = await fetchCommonsPhotos(sp, 10)
		let changed = false
		for (const p of fetched) {
			const k = normalizeImageKey(p.file || p.url)
			if (!k || seen.has(k)) continue
			seen.add(k)
			source.images.push(p)
			changed = true
			if (source.images.length + source.altImages.length >= minWanted + 2) break
		}
		if (changed) {
			writeCache('sources', sp.id, source)
			commonsAdded++
		}
		if (idx % 20 === 0 || idx === needCommons.length) {
			console.log(`  Commons 进度 ${idx}/${needCommons.length}（累计新补 ${commonsAdded} 种）`)
		}
		await sleep(300)
	}

	// 汇总覆盖情况
	let ge3 = 0, ge4 = 0, lt3 = 0
	for (const sp of speciesList) {
		const s = readOk('sources', sp.id)
		const n = s ? (s.images.length + s.altImages.length) : 0
		if (n >= 4) ge4++
		if (n >= 3) ge3++
		else lt3++
	}
	console.log(`[步骤2c] 候选图汇总：≥4候选=${ge4}，≥3候选=${ge3}，<3候选=${lt3}`)
}

if (process.argv[1] && process.argv[1].endsWith('2c-media-alt.mjs')) {
	const ids = process.argv.slice(2).map(Number).filter(Boolean)
	const list = readSpeciesCsv()
	const target = ids.length ? list.filter((item) => ids.includes(item.id)) : list
	await runStep2c(target)
}
