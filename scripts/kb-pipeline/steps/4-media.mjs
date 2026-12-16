/**
 * 步骤 4：配图下载、双重去重与压缩处理（WP13a 升级版）。
 *
 * 特性：
 * 1. 按物种重要度设定目标配图数：#1/#2/#3 及全部专种视频旗舰物种 4 张，其余物种默认 3 张；
 * 2. 双重去重：同时校验归一化 URL/文件名 key 与原图 SHA-1 内容哈希，彻底杜绝同物种重复图；
 * 3. 下载校验：异步并发 curl（优先走本机代理 127.0.0.1:7890，失败退回直连 fetch），校验真实图片魔数；
 * 4. 压缩控制：统一交由 resize.py 压至缩略图 ≤18KB、大图 ≤54KB，并清理未被任何物种引用的孤儿 .jpg。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { execFile as execFileCb, execFileSync } from 'node:child_process'
import { CACHE_DIR, KB_DIR, MEDIA_DIR, ROOT, USER_AGENT, ensureDir } from '../lib/env.mjs'
import { readOk, writeCache } from '../lib/cache.mjs'
import { sleep, mapLimit, requestJson } from '../lib/net.mjs'
import { normalizeStrictLicense, normalizeImageKey, isNonPhotoTitle } from './2c-media-alt.mjs'

const execFile = promisify(execFileCb)
const ORIG_DIR = path.join(CACHE_DIR, 'media', 'orig')
const DEFAULT_PER_SPECIES = Number(process.env.KB_MEDIA_PER_SPECIES || 3)
const LARGE_RECOMPRESS_THRESHOLD = 72 * 1024
const THUMB_RECOMPRESS_THRESHOLD = 20 * 1024
const PROXY_URL = process.env.KB_HTTP_PROXY || 'http://127.0.0.1:7890'

function sha1File(filePath) {
	return crypto.createHash('sha1').update(fs.readFileSync(filePath)).digest('hex')
}

function isValidImageFile(filePath) {
	if (!fs.existsSync(filePath)) return false
	const size = fs.statSync(filePath).size
	if (size < 1024) return false
	const fd = fs.openSync(filePath, 'r')
	const head = Buffer.alloc(12)
	fs.readSync(fd, head, 0, 12, 0)
	fs.closeSync(fd)
	const isJpg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
	const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
	const isWebp = head.slice(0, 4).toString('ascii') === 'RIFF' && head.slice(8, 12).toString('ascii') === 'WEBP'
	return isJpg || isPng || isWebp
}

function isValidImageBuffer(buf) {
	if (!buf || buf.length < 1024) return false
	const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
	const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
	const isWebp = buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP'
	return isJpg || isPng || isWebp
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

/** 候选下载地址：Commons 优先缩略图 CDN，iNaturalist 优先 1024px large.jpg 提速 4 倍 */
function candidatesOf(image) {
	const raw = String(image.url || '').trim()
	const url = cleanUrl(raw)
	if (url.includes('inaturalist-open-data.s3.amazonaws.com/photos/') && /\/original\.(jpg|jpeg|png)$/i.test(url)) {
		const largeUrl = url.replace(/\/original\.(jpg|jpeg|png)$/i, '/large.jpg')
		return [largeUrl, url]
	}
	if (!url.includes('wikimedia.org')) {
		return [raw]
	}
	const filename = image.file || path.basename(url)
	const thumb1280 = cdnThumbUrl(url, 1280)
	const thumb800 = cdnThumbUrl(url, 800)
	const fp1200 = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(filename)}?width=1200`
	const list = [thumb1280, thumb800, url, fp1200]
	return Array.from(new Set(list.filter(Boolean)))
}

async function downloadOne(url, dest) {
	let last = null
	ensureDir(path.dirname(dest))
	const isWiki = /wiki(pedia|media|data)\.org/i.test(url)

	for (let attempt = 0; attempt <= 1; attempt++) {
		if (PROXY_URL) {
			try {
				const { stdout } = await execFile(
					'curl.exe',
					['-sSL', '--proxy', PROXY_URL, '--max-time', '15', '-A', USER_AGENT, '-w', '%{http_code}', '-o', dest, url],
					{ timeout: 18000 }
				)
				const code = Number(String(stdout || '').trim().slice(-3))
				if (isValidImageFile(dest)) {
					return fs.statSync(dest).size
				}
				if (fs.existsSync(dest)) fs.unlinkSync(dest)
				if (code === 404 || code === 410 || code === 403) {
					throw new Error('HTTP ' + code)
				}
			} catch (err) {
				last = err
				if (fs.existsSync(dest)) try { fs.unlinkSync(dest) } catch {}
				if (/HTTP (404|410|403)/.test(String(err.message))) break
			}
		}

		// Wikimedia 等站点直连必超时，不再走无代理 fetch 空等 15s
		if (!isWiki) {
			try {
				const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(12000) })
				if (response.status === 429) {
					last = new Error('HTTP 429')
					await sleep(3000 * (attempt + 1))
					continue
				}
				if (!response.ok) throw new Error('HTTP ' + response.status)
				const buffer = Buffer.from(await response.arrayBuffer())
				if (!isValidImageBuffer(buffer)) throw new Error('非有效图片内容')
				fs.writeFileSync(dest, buffer)
				return buffer.length
			} catch (error) {
				last = error
			}
		}

		if (attempt < 1) await sleep(600)
	}
	throw last || new Error('下载失败')
}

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

/** Commons 兜底搜索（返回多个非重复候选） */
async function searchCommonsFallback(species, limit = 6) {
	const queries = [species.latin]
	if (species.latin === 'Parargyrops edita') queries.unshift('Evynnis cardinalis')
	const results = []
	const seen = new Set()

	for (const q of queries) {
		if (results.length >= limit) break
		try {
			const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${encodeURIComponent(q)}&prop=imageinfo&iiprop=url|extmetadata|size|mime&format=json`
			const res = await requestJson(apiUrl)
			const pages = Object.values((res.query && res.query.pages) || {})
			for (const p of pages) {
				if (results.length >= limit) break
				const info = p.imageinfo && p.imageinfo[0]
				if (!info || !info.url) continue
				if (!/^image\/(jpeg|png)$/i.test(info.mime || '')) continue
				const title = p.title || ''
				if (isNonPhotoTitle(title)) continue
				if ((info.width || 0) < 300 || (info.height || 0) < 200) continue
				const meta = info.extmetadata || {}
				const rawLic = (meta.LicenseShortName && meta.LicenseShortName.value) || ''
				const lic = normalizeStrictLicense(rawLic.replace(/<[^>]+>/g, ''))
				if (!lic) continue
				const file = title.replace(/^File:/i, '')
				const k = normalizeImageKey(file)
				if (!k || seen.has(k)) continue
				seen.add(k)
				const authorRaw = (meta.Artist && meta.Artist.value) || info.user || 'Wikimedia Commons'
				const author = authorRaw.replace(/<[^>]+>/g, '').trim() || 'Wikimedia Commons'
				results.push({
					file,
					url: info.url,
					author: author.slice(0, 120),
					license: lic,
					licenseUrl: (meta.LicenseUrl && meta.LicenseUrl.value) || 'https://creativecommons.org/licenses/by-sa/4.0/',
					descriptionUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`
				})
			}
		} catch {}
	}
	return results
}

export async function runStep4(speciesList, { force = false } = {}) {
	ensureDir(ORIG_DIR)
	ensureDir(MEDIA_DIR)

	// 清理上次意外中断残留的 .tmp 文件
	for (const f of fs.readdirSync(ORIG_DIR)) {
		if (f.endsWith('.tmp')) {
			try { fs.unlinkSync(path.join(ORIG_DIR, f)) } catch {}
		}
	}

	const flagships = getFlagshipIds()
	const jobs = []
	const planned = []
	let downloadFail = 0
	let dedupSkipped = 0
	let processed = 0

	console.log(`[步骤4] 开始处理 ${speciesList.length} 种物种配图（并发=6，旗舰/核心=4张，其余=${DEFAULT_PER_SPECIES}张）…`)

	await mapLimit(speciesList, 6, async (species) => {
		const targetCount = flagships.has(species.id) ? 4 : DEFAULT_PER_SPECIES
		const source = readOk('sources', species.id) || {}
		const cachedMedia = force ? null : readOk('media', species.id)

		const keptImages = []
		const seenUrlKeys = new Set()
		const seenOrigHashes = new Set()
		const seenOutHashes = new Set()
		const usedIndices = new Set()

		// 1) 保留既有缓存中合法、存在且不重复的图片（先去重）
		if (cachedMedia && Array.isArray(cachedMedia.images)) {
			for (const img of cachedMedia.images) {
				if (keptImages.length >= targetCount) break
				const lic = normalizeStrictLicense(img.license)
				if (!lic) continue
				if (isNonPhotoTitle(img.sourceUrl) || isNonPhotoTitle(img.commonsFile)) continue

				const altMatch = (source.altImages || []).find((a) => normalizeImageKey(a.descriptionUrl || a.url) === normalizeImageKey(img.sourceUrl))
				if (!altMatch && String(img.sourceUrl || '').includes('inaturalist.org/photos/')) {
					continue
				}

				const uKey = normalizeImageKey(img.commonsFile || img.sourceUrl)
				if (!uKey || seenUrlKeys.has(uKey)) {
					dedupSkipped++
					continue
				}

				const thumbPath = path.join(MEDIA_DIR, img.thumb)
				const largePath = path.join(MEDIA_DIR, img.large)
				if (!isValidImageFile(largePath)) continue

				const mIdx = String(img.large || '').match(/^\d+-(\d+)\.jpg$/)
				const slot = mIdx ? Number(mIdx[1]) : (keptImages.length + 1)
				const origPath = path.join(ORIG_DIR, safeName(`${species.id}-${slot}`) + '.jpg')

				const outHash = sha1File(largePath)
				if (seenOutHashes.has(outHash)) {
					dedupSkipped++
					continue
				}

				let origHash = ''
				if (isValidImageFile(origPath)) {
					origHash = sha1File(origPath)
					if (seenOrigHashes.has(origHash)) {
						dedupSkipped++
						continue
					}
					seenOrigHashes.add(origHash)
				}

				seenUrlKeys.add(uKey)
				seenOutHashes.add(outHash)
				usedIndices.add(slot)
				keptImages.push({ ...img, license: lic })

				const largeSize = fs.statSync(largePath).size
				const thumbSize = fs.existsSync(thumbPath) ? fs.statSync(thumbPath).size : Infinity
				if (largeSize > LARGE_RECOMPRESS_THRESHOLD || thumbSize > THUMB_RECOMPRESS_THRESHOLD) {
					const srcForResize = isValidImageFile(origPath) ? origPath : largePath
					jobs.push({ src: srcForResize, thumb: thumbPath, large: largePath })
				}
			}
		}

		// 2) 若仍未达到 targetCount，从 sources 候选池补足
		if (keptImages.length < targetCount) {
			const commonsQueue = (source.images || []).slice()
			const altQueue = (source.altImages || []).map((item) => ({
				url: item.url,
				author: item.author,
				license: item.license,
				licenseUrl: item.licenseUrl,
				descriptionUrl: item.descriptionUrl,
				file: ''
			}))
			const candidates = altQueue.concat(commonsQueue)

			let nextSlot = 1
			const allocSlot = () => {
				while (usedIndices.has(nextSlot)) nextSlot++
				usedIndices.add(nextSlot)
				return nextSlot
			}

			for (const cand of candidates) {
				if (keptImages.length >= targetCount) break
				const lic = normalizeStrictLicense(cand.licenseUrl || cand.license)
				if (!lic) continue
				if (isNonPhotoTitle(cand.file || cand.url)) continue
				const uKey = normalizeImageKey(cand.file || cand.url)
				if (!uKey || seenUrlKeys.has(uKey)) continue

				const slot = allocSlot()
				const base = `${species.id}-${slot}`
				const tmpDest = path.join(ORIG_DIR, safeName(base + '.tmp'))
				const dest = path.join(ORIG_DIR, safeName(base) + '.jpg')
				const thumb = path.join(MEDIA_DIR, `${base}-thumb.jpg`)
				const large = path.join(MEDIA_DIR, `${base}.jpg`)

				try {
					await downloadImage(cand, tmpDest)
					const origHash = sha1File(tmpDest)
					if (seenOrigHashes.has(origHash)) {
						fs.unlinkSync(tmpDest)
						seenUrlKeys.add(uKey)
						dedupSkipped++
						usedIndices.delete(slot)
						continue
					}
					fs.renameSync(tmpDest, dest)
					seenUrlKeys.add(uKey)
					seenOrigHashes.add(origHash)
					jobs.push({ src: dest, thumb, large })
					keptImages.push({
						thumb: `${base}-thumb.jpg`,
						large: `${base}.jpg`,
						author: cand.author || 'Wikimedia Commons',
						license: lic,
						licenseUrl: cand.licenseUrl || (lic === 'CC0' ? 'https://creativecommons.org/publicdomain/zero/1.0/' : 'https://creativecommons.org/licenses/by-sa/4.0/'),
						sourceUrl: cand.descriptionUrl || cand.url,
						commonsFile: cand.file || undefined
					})
				} catch {
					if (fs.existsSync(tmpDest)) try { fs.unlinkSync(tmpDest) } catch {}
					usedIndices.delete(slot)
					downloadFail++
				}
			}

			// 3) 若仍不足 3 张，按需触发 Commons 实时兜底搜索（默认关闭以免限流卡顿，设 KB_COMMONS_FALLBACK=1 开启）
			if (process.env.KB_COMMONS_FALLBACK === '1' && keptImages.length < Math.min(3, targetCount)) {
				const extraCommons = await searchCommonsFallback(species, 6)
				for (const cand of extraCommons) {
					if (keptImages.length >= targetCount) break
					const uKey = normalizeImageKey(cand.file || cand.url)
					if (!uKey || seenUrlKeys.has(uKey)) continue
					const slot = allocSlot()
					const base = `${species.id}-${slot}`
					const tmpDest = path.join(ORIG_DIR, safeName(base + '.tmp'))
					const dest = path.join(ORIG_DIR, safeName(base) + '.jpg')
					const thumb = path.join(MEDIA_DIR, `${base}-thumb.jpg`)
					const large = path.join(MEDIA_DIR, `${base}.jpg`)
					try {
						await downloadImage(cand, tmpDest)
						const origHash = sha1File(tmpDest)
						if (seenOrigHashes.has(origHash)) {
							fs.unlinkSync(tmpDest)
							seenUrlKeys.add(uKey)
							dedupSkipped++
							usedIndices.delete(slot)
							continue
						}
						fs.renameSync(tmpDest, dest)
						seenUrlKeys.add(uKey)
						seenOrigHashes.add(origHash)
						jobs.push({ src: dest, thumb, large })
						keptImages.push({
							thumb: `${base}-thumb.jpg`,
							large: `${base}.jpg`,
							author: cand.author,
							license: cand.license,
							licenseUrl: cand.licenseUrl,
							sourceUrl: cand.descriptionUrl,
							commonsFile: cand.file
						})
					} catch {
						if (fs.existsSync(tmpDest)) try { fs.unlinkSync(tmpDest) } catch {}
						usedIndices.delete(slot)
					}
				}
			}
		}

		// 4) 兜底：若仍 0 图且 id <= 25，用本地 static/species/ 图
		if (keptImages.length === 0 && species.id <= 25) {
			const galleryPng = path.join(ROOT, 'static', 'species', `${species.id}-gallery.png`)
			const mainPng = path.join(ROOT, 'static', 'species', `${species.id}.png`)
			const fallbackSrc = fs.existsSync(galleryPng) ? galleryPng : (fs.existsSync(mainPng) ? mainPng : null)
			if (fallbackSrc) {
				const base = `${species.id}-1`
				const thumb = path.join(MEDIA_DIR, `${base}-thumb.jpg`)
				const large = path.join(MEDIA_DIR, `${base}.jpg`)
				jobs.push({ src: fallbackSrc, thumb, large })
				keptImages.push({
					thumb: `${base}-thumb.jpg`,
					large: `${base}.jpg`,
					author: 'CXK+ Project',
					license: 'CC0',
					licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
					sourceUrl: 'https://commons.wikimedia.org/'
				})
			}
		}

		planned.push({ species, images: keptImages })
		processed++
		if (processed % 20 === 0 || processed === speciesList.length) {
			console.log(`  进度 ${processed}/${speciesList.length}（待压图任务 ${jobs.length}，去重拦截 ${dedupSkipped}，失败 ${downloadFail}）`)
		}
	})

	if (jobs.length) {
		const jobsFile = path.join(CACHE_DIR, 'media', 'jobs.json')
		ensureDir(path.dirname(jobsFile))
		fs.writeFileSync(jobsFile, JSON.stringify(jobs, null, 2), 'utf8')
		console.log(`\n[步骤4] 调用 Pillow 压缩处理 ${jobs.length} 张图…`)
		const stdout = execFileSync('uv', ['run', '--with', 'pillow', 'python', path.join(KB_DIR, 'resize.py'), jobsFile], {
			cwd: KB_DIR,
			encoding: 'utf8',
			maxBuffer: 64 * 1024 * 1024,
			stdio: ['ignore', 'pipe', 'pipe']
		})
		const summary = JSON.parse(stdout.trim().split(/\r?\n/).pop())
		console.log('[步骤4] Pillow 完成：成功 ' + summary.ok + ' / ' + jobs.length + '，输出 ' + summary.files.length + ' 个文件')
		for (const item of summary.failed) console.log('   - 处理失败：' + item.src + ' ' + item.error)
	}

	const referencedFiles = new Set()
	const results = []
	for (const item of planned) {
		const seenFinalHash = new Set()
		const seenFinalUrl = new Set()
		const finalImages = []
		for (const image of item.images) {
			const thumb = path.join(MEDIA_DIR, image.thumb)
			const large = path.join(MEDIA_DIR, image.large)
			if (!fs.existsSync(thumb) || !fs.existsSync(large)) continue
			const uKey = normalizeImageKey(image.commonsFile || image.sourceUrl)
			const h = sha1File(large)
			if ((uKey && seenFinalUrl.has(uKey)) || seenFinalHash.has(h)) {
				dedupSkipped++
				continue
			}
			if (uKey) seenFinalUrl.add(uKey)
			seenFinalHash.add(h)
			finalImages.push(image)
			referencedFiles.add(image.thumb)
			referencedFiles.add(image.large)
		}
		const record = { id: item.species.id, images: finalImages }
		writeCache('media', item.species.id, record)
		results.push(record)
	}

	let orphanRemoved = 0
	if (speciesList.length >= 250 && fs.existsSync(MEDIA_DIR)) {
		for (const f of fs.readdirSync(MEDIA_DIR)) {
			if (!f.endsWith('.jpg')) continue
			if (!referencedFiles.has(f)) {
				fs.unlinkSync(path.join(MEDIA_DIR, f))
				orphanRemoved++
			}
		}
	}

	const ge3 = results.filter((r) => r.images.length >= 3).length
	const pairs = results.reduce((s, r) => s + r.images.length, 0)
	const noImage = results.filter((item) => !item.images.length)
	console.log(`\n[步骤4] 完成：有图 ${results.length - noImage.length}/${results.length}，≥3张图 ${ge3} 种，共 ${pairs} 对图，去重剔除 ${dedupSkipped} 张，清理孤儿文件 ${orphanRemoved} 个，下载失败 ${downloadFail}`)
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
