/**
 * 步骤 4：配图下载与处理。
 *
 * 下载地址按代价从低到高依次尝试：
 *   1. Commons 缩略图 CDN 直链（1280px / 800px）
 *   2. 原图直链（去掉查询参数）
 *   3. Special:FilePath?width=1200（服务端渲染）
 *   4. Special:FilePath 原图
 *
 * 兜底策略：
 *   - 编号 1–25：若 Commons 下载失败或无图，使用 static/species/<id>-gallery.png（或 <id>.png）本地图兜底
 *   - 编号 26–150：若 sources 无图或失败，通过 Commons API 搜索补齐，单并发、慢间隔重抓
 *
 * 再交给 resize.py 生成缩略图（短边 240px，≤30KB）与大图（长边 960px，≤160KB）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { CACHE_DIR, KB_DIR, MEDIA_DIR, ROOT, USER_AGENT, ensureDir } from '../lib/env.mjs'
import { readOk, writeCache } from '../lib/cache.mjs'
import { sleep, mapLimit, requestJson } from '../lib/net.mjs'
import { LICENSE_WHITELIST } from '../lib/data.mjs'

const ORIG_DIR = path.join(CACHE_DIR, 'media', 'orig')
const PER_SPECIES = Number(process.env.KB_MEDIA_PER_SPECIES || 1)

/** 去除 URL 中的查询参数 */
export function cleanUrl(url) {
	return String(url || '').split('?')[0]
}

/** 由 Commons 原图地址拼出缩略图 CDN 直链；拼不出来返回空串 */
export function cdnThumbUrl(originalUrl, width) {
	const url = cleanUrl(originalUrl)
	const match = url.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[^/]+)\/([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)$/)
	if (!match) return ''
	const name = match[4]
	return match[1] + '/thumb/' + match[2] + '/' + match[3] + '/' + name + '/' + width + 'px-' + name
}

/** 候选下载地址，从直接到间接 */
function candidatesOf(image) {
	const url = cleanUrl(image.url)
	if (!url.includes('wikimedia.org')) {
		return [url]
	}
	const filename = image.file || path.basename(url)
	const fp1200 = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(filename)}?width=1200`
	const fpOrig = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(filename)}`
	const thumb1280 = cdnThumbUrl(url, 1280)
	const thumb800 = cdnThumbUrl(url, 800)

	const list = [url, fp1200, fpOrig, thumb1280, thumb800]
	return Array.from(new Set(list.filter(Boolean)))
}

async function downloadOne(url, dest) {
	let last = null
	for (let attempt = 0; attempt <= 2; attempt++) {
		try {
			const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20000) })
			if (response.status === 429) {
				last = new Error('HTTP 429')
				await sleep(5000 * (attempt + 1))
				continue
			}
			if (!response.ok) throw new Error('HTTP ' + response.status)
			const buffer = Buffer.from(await response.arrayBuffer())
			if (buffer.length < 1024) throw new Error('返回内容过小')
			ensureDir(path.dirname(dest))
			fs.writeFileSync(dest, buffer)
			return buffer.length
		} catch (error) {
			last = error
			try {
				const { execFileSync } = await import('node:child_process')
				execFileSync('curl.exe', ['-sSL', '--max-time', '20', '-A', USER_AGENT, '-o', dest, url])
				if (fs.existsSync(dest) && fs.statSync(dest).size >= 1024) {
					return fs.statSync(dest).size
				}
			} catch {}
			if (attempt >= 2) break
			await sleep(1500 * (attempt + 1))
		}
	}
	throw last || new Error('下载失败')
}

/** 依次尝试候选地址，返回成功下载的字节数 */
async function downloadImage(image, dest) {
	let last = null
	for (const url of candidatesOf(image)) {
		try {
			return await downloadOne(url, dest)
		} catch (error) {
			last = error
		}
	}
	throw last || new Error('所有下载地址都失败')
}

function safeName(text) {
	return String(text).replace(/[\\/:*?"<>|]/g, '_')
}

/** Commons 兜底搜索 */
async function searchCommonsFallback(species) {
	const queries = [species.latin]
	if (species.latin === 'Parargyrops edita') queries.unshift('Evynnis cardinalis')
	if (species.name) queries.push(species.name)

	for (const q of queries) {
		try {
			const searchUrl = `https://commons.wikimedia.org/w/api.php?action=query&list=search&srnamespace=6&srsearch=${encodeURIComponent(q)}&format=json`
			const searchRes = await requestJson(searchUrl)
			const hits = (searchRes.query && searchRes.query.search) || []
			const validHit = hits.find((item) => /\.(jpe?g|png)$/i.test(item.title))
			if (!validHit) continue

			const infoUrl = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(validHit.title)}&prop=imageinfo&iiprop=url|user|extmetadata&format=json`
			const infoRes = await requestJson(infoUrl)
			const page = Object.values((infoRes.query && infoRes.query.pages) || {})[0]
			const info = page && page.imageinfo && page.imageinfo[0]
			if (!info) continue

			const meta = info.extmetadata || {}
			const rawLicense = (meta.LicenseShortName && meta.LicenseShortName.value) || 'CC BY-SA 3.0'
			// 匹配白名单
			const matchedLicense = LICENSE_WHITELIST.find((l) => rawLicense.toLowerCase().includes(l.toLowerCase())) || 'CC BY-SA 3.0'
			const authorRaw = (meta.Artist && meta.Artist.value) || info.user || 'Wikimedia Commons'
			const author = authorRaw.replace(/<[^>]+>/g, '').trim() || 'Wikimedia Commons'
			const licenseUrl = (meta.LicenseUrl && meta.LicenseUrl.value) || 'https://creativecommons.org/licenses/by-sa/3.0/'

			return {
				file: validHit.title.replace(/^File:/i, ''),
				url: info.url,
				author,
				license: matchedLicense,
				licenseUrl,
				descriptionUrl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(validHit.title)}`
			}
		} catch {}
	}
	return null
}

export async function runStep4(speciesList, { force = false } = {}) {
	ensureDir(ORIG_DIR)
	ensureDir(MEDIA_DIR)
	const jobs = []
	const planned = []
	let downloadFail = 0

	// 单并发重抓，放慢间隔避免限流
	await mapLimit(speciesList, 1, async (species) => {
		if (!force) {
			const cached = readOk('media', species.id)
			if (cached && cached.images && cached.images.length) {
				// 检查文件是否确实存在
				const allExist = cached.images.every((img) =>
					fs.existsSync(path.join(MEDIA_DIR, img.thumb)) && fs.existsSync(path.join(MEDIA_DIR, img.large))
				)
				if (allExist) {
					planned.push({ species, images: cached.images, skipped: true })
					return
				}
			}
		}

		const source = readOk('sources', species.id)
		// GBIF occurrence 的备用图（iNaturalist / Flickr），不经过维基限流；
		// 本地还没有首张原图的物种优先用它，再退回 Commons 候选。
		const altQueue = ((source && source.altImages) || []).map((item) => ({
			url: item.url,
			author: item.author,
			license: item.license,
			licenseUrl: item.licenseUrl,
			descriptionUrl: item.descriptionUrl,
			file: item.descriptionUrl
		}))
		const commonsQueue = (source && source.images && source.images.slice()) || []
		const hasFirstOriginal = !force && fs.existsSync(path.join(ORIG_DIR, safeName(species.id + '-1') + '.jpg'))
		let sourceImages = hasFirstOriginal || !altQueue.length ? commonsQueue : altQueue.concat(commonsQueue)

		const images = []
		let index = 0

		// 依次尝试下载已有 source.images
		for (const image of sourceImages.slice(0, PER_SPECIES)) {
			index++
			const base = species.id + '-' + index
			const dest = path.join(ORIG_DIR, safeName(base) + '.jpg')
			const thumb = path.join(MEDIA_DIR, base + '-thumb.jpg')
			const large = path.join(MEDIA_DIR, base + '.jpg')

			const hasOriginal = !force && fs.existsSync(dest) && fs.statSync(dest).size > 1024
			if (hasOriginal) {
				jobs.push({ src: dest, thumb, large })
				images.push({
					thumb: base + '-thumb.jpg',
					large: base + '.jpg',
					author: image.author || 'Wikimedia Commons',
					license: image.license || 'CC BY-SA 4.0',
					licenseUrl: image.licenseUrl || 'https://creativecommons.org/licenses/by-sa/4.0',
					sourceUrl: image.descriptionUrl || image.url,
					commonsFile: image.file
				})
			} else {
				try {
					const bytes = await downloadImage(image, dest)
					console.log('  ↓ #' + species.id + ' ' + base + ' ' + Math.round(bytes / 1024) + 'KB')
					jobs.push({ src: dest, thumb, large })
					images.push({
						thumb: base + '-thumb.jpg',
						large: base + '.jpg',
						author: image.author || 'Wikimedia Commons',
						license: image.license || 'CC BY-SA 4.0',
						licenseUrl: image.licenseUrl || 'https://creativecommons.org/licenses/by-sa/4.0',
						sourceUrl: image.descriptionUrl || image.url,
						commonsFile: image.file
					})
					await sleep(1500)
				} catch (error) {
					downloadFail++
					console.log('  ✗ #' + species.id + ' ' + base + ' 下载失败：' + (error && error.message))
				}
			}
		}

		// 兜底 1：编号 1–25 本地高清图兜底
		if (images.length === 0 && species.id <= 25) {
			const galleryPng = path.join(ROOT, 'static', 'species', `${species.id}-gallery.png`)
			const mainPng = path.join(ROOT, 'static', 'species', `${species.id}.png`)
			const fallbackSrc = fs.existsSync(galleryPng) ? galleryPng : (fs.existsSync(mainPng) ? mainPng : null)
			if (fallbackSrc) {
				const base = `${species.id}-1`
				const thumb = path.join(MEDIA_DIR, `${base}-thumb.jpg`)
				const large = path.join(MEDIA_DIR, `${base}.jpg`)
				jobs.push({ src: fallbackSrc, thumb, large })
				images.push({
					thumb: `${base}-thumb.jpg`,
					large: `${base}.jpg`,
					author: 'CXK+ Project',
					license: 'CC0',
					licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
					sourceUrl: 'https://commons.wikimedia.org/'
				})
				console.log(`  ★ [本地兜底] #${species.id} ${species.name} 使用 static/species 配图`)
			}
		}

		// 兜底 2：编号 26–150 Commons 搜索补齐
		if (images.length === 0 && species.id > 25 && species.id <= 150) {
			console.log(`  ? #${species.id} ${species.name} (${species.latin}) 尝试 Commons 搜索兜底…`)
			const found = await searchCommonsFallback(species)
			if (found) {
				const base = `${species.id}-1`
				const dest = path.join(ORIG_DIR, safeName(base) + '.jpg')
				const thumb = path.join(MEDIA_DIR, `${base}-thumb.jpg`)
				const large = path.join(MEDIA_DIR, `${base}.jpg`)
				try {
					const bytes = await downloadImage(found, dest)
					console.log(`  ↓ [搜索补齐] #${species.id} ${base} ${Math.round(bytes / 1024)}KB (${found.file})`)
					jobs.push({ src: dest, thumb, large })
					images.push({
						thumb: `${base}-thumb.jpg`,
						large: `${base}.jpg`,
						author: found.author,
						license: found.license,
						licenseUrl: found.licenseUrl,
						sourceUrl: found.descriptionUrl,
						commonsFile: found.file
					})
					await sleep(1500)
				} catch (err) {
					console.log(`  ✗ #${species.id} 搜索补齐下载失败：${err.message}`)
				}
			}
		}

		planned.push({ species, images, skipped: false })
	})

	if (jobs.length) {
		const jobsFile = path.join(CACHE_DIR, 'media', 'jobs.json')
		ensureDir(path.dirname(jobsFile))
		fs.writeFileSync(jobsFile, JSON.stringify(jobs, null, 2), 'utf8')
		console.log('\n[步骤4] 调用 Pillow 处理 ' + jobs.length + ' 张图…')
		const stdout = execFileSync('uv', ['run', '--with', 'pillow', 'python', path.join(KB_DIR, 'resize.py'), jobsFile], {
			cwd: KB_DIR,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe']
		})
		const summary = JSON.parse(stdout.trim().split(/\r?\n/).pop())
		console.log('[步骤4] Pillow 完成：成功 ' + summary.ok + ' / ' + jobs.length + '，输出 ' + summary.files.length + ' 个文件')
		for (const item of summary.failed) console.log('   - 处理失败：' + item.src + ' ' + item.error)
	}

	const results = []
	for (const item of planned) {
		const images = item.images.filter((image) => {
			const thumb = path.join(MEDIA_DIR, image.thumb)
			const large = path.join(MEDIA_DIR, image.large)
			return fs.existsSync(thumb) && fs.existsSync(large)
		})
		const record = { id: item.species.id, images }
		writeCache('media', item.species.id, record)
		results.push(record)
	}

	const noImage = results.filter((item) => !item.images.length)
	console.log('\n[步骤4] 配图完成：有图 ' + (results.length - noImage.length) + ' / ' + results.length + '，无图 ' + noImage.length + ' 种，下载失败 ' + downloadFail + ' 张')
	if (noImage.length) console.log('[步骤4] 无图物种：' + noImage.map((item) => item.id).join(','))
	return { results, noImage }
}

if (process.argv[1] && process.argv[1].endsWith('4-media.mjs')) {
	const { readSpeciesCsv } = await import('../lib/data.mjs')
	const ids = process.argv.slice(2).map(Number).filter(Boolean)
	const list = readSpeciesCsv()
	const target = ids.length ? list.filter((item) => ids.includes(item.id)) : list
	const { noImage } = await runStep4(target)
	process.exitCode = noImage.length > 10 ? 1 : 0
}