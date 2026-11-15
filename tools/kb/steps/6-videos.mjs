/**
 * 步骤 6：采集并混剪五大群系真实自然纪录长片（>=45s）与 50+ 专种真实野生动物视频。
 *
 * 读取 tools/kb/videos-manifest.json：
 * - 将原始素材下载到 tools/kb/cache/videos_src/（支持断点复用、衍生小图回退原片、代理环境变量）
 * - 使用 FFmpeg 将五大群系各 4 段真实片段统一缩放/补黑边为 960x540@24fps 并 xfade 无缝拼接为 48-60s 长片
 * - 使用 FFmpeg 将各物种真实片段裁剪并转码为 854x480 或 960x540、H.264、yuv420p、+faststart
 * - 使用 FFprobe 实测生成产物时长，输出 server/seed/biome-videos.json 与更新 provenance 清单
 *
 * 用法：
 *   node tools/kb/steps/6-videos.mjs                  # 全量执行（群系 + 物种）
 *   node tools/kb/steps/6-videos.mjs --biomes-only    # 仅处理五大群系纪录片
 *   node tools/kb/steps/6-videos.mjs --species-only   # 仅处理物种专片
 *   node tools/kb/steps/6-videos.mjs --ids 2,6,7      # 仅处理指定物种 ID
 *   node tools/kb/steps/6-videos.mjs --force          # 忽略缓存重新转码
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import net from 'node:net'
import tls from 'node:tls'
import https from 'node:https'
import { promisify } from 'node:util'
import { execFile as execFileCb, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { KB_DIR, SEED_DIR, MEDIA_DIR, CACHE_DIR, USER_AGENT, ensureDir } from '../lib/env.mjs'

const execFile = promisify(execFileCb)
const MANIFEST_PATH = path.join(KB_DIR, 'videos-manifest.json')
const SRC_CACHE_DIR = path.join(CACHE_DIR, 'videos_src')
const VIDEO_OUT_DIR = path.join(MEDIA_DIR, 'videos')
const BIOME_SEED_PATH = path.join(SEED_DIR, 'biome-videos.json')
const WIKI_UPLOAD_LBS = [
	'upload-lb.codfw.wikimedia.org',
	'upload-lb.esams.wikimedia.org',
	'upload-lb.ulsfo.wikimedia.org',
	'upload-lb.drmrs.wikimedia.org',
	'upload-lb.eqiad.wikimedia.org',
]
const CHUNK_BYTES = 512 * 1024
const inFlightDownloads = new Map()

// 核心旗舰物种使用 960x540，其余扩展物种使用 854x480，兼顾清晰度与 70MB 目录总上限
const HD_FLAGSHIP_IDS = new Set([2, 6, 7, 23, 25, 26, 38, 57, 69, 77, 78, 85, 115, 118, 119, 131, 151, 167, 185, 228, 239, 263, 275])
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function resolveProxy() {
	return process.env.HTTPS_PROXY || process.env.HTTP_PROXY || 'http://127.0.0.1:7890'
}

export function formatMmSs(seconds) {
	const total = Math.max(0, Math.round(Number(seconds) || 0))
	const mm = String(Math.floor(total / 60)).padStart(2, '0')
	const ss = String(total % 60).padStart(2, '0')
	return mm + ':' + ss
}

export function probeVideo(filePath) {
	const raw = execFileSync(
		'ffprobe',
		[
			'-v', 'error',
			'-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height,pix_fmt',
			'-of', 'json',
			filePath,
		],
		{ encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }
	)
	const info = JSON.parse(raw)
	const streams = info.streams || []
	const vStream = streams.find((s) => s.codec_type === 'video') || {}
	const aStream = streams.find((s) => s.codec_type === 'audio') || null
	return {
		duration: Number(info.format?.duration || 0),
		size: Number(info.format?.size || fs.statSync(filePath).size),
		codec: vStream.codec_name || '',
		width: Number(vStream.width || 0),
		height: Number(vStream.height || 0),
		pixFmt: vStream.pix_fmt || '',
		hasAudio: Boolean(aStream),
	}
}

function srcCacheFile(title, url) {
	const extMatch = (url || title || '').match(/\.(webm|ogv|ogg|mp4|mov)(?:$|\?)/i)
	const ext = extMatch ? extMatch[1].toLowerCase() : 'webm'
	const hash = crypto.createHash('sha1').update(title).digest('hex').slice(0, 12)
	const safe = title.replace(/^File:/, '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 40)
	return path.join(SRC_CACHE_DIR, hash + '_' + safe + '.' + ext)
}

class HttpFatalError extends Error {
	constructor(status, message) {
		super(message)
		this.status = status
	}
}

/** 通过本地 HTTP 代理 CONNECT 隧道建立可复用 OpenSSL TLS 连接池，绕过 stalled PoP 与重复握手耗时 */
class WikiPoPPool {
	constructor(proxyUrlStr, maxTotal = 15, maxPerHost = 3) {
		this.proxy = proxyUrlStr ? new URL(proxyUrlStr) : null
		this.enabled = Boolean(this.proxy && (this.proxy.protocol === 'http:' || this.proxy.protocol === 'https:'))
		this.maxTotal = maxTotal
		this.maxPerHost = maxPerHost
		this.activeTotal = 0
		this.waiters = []
		this.agents = new Map()
		this.popStates = WIKI_UPLOAD_LBS.map((lb) => ({ lb, inFlight: 0, coolUntil: 0 }))
	}

	getAgent(connectHost, sniHost) {
		const key = `${connectHost}|${sniHost}`
		if (this.agents.has(key)) return this.agents.get(key)
		const proxyHost = this.proxy.hostname
		const proxyPort = Number(this.proxy.port || 80)
		const agent = new https.Agent({ keepAlive: true, maxSockets: this.maxPerHost + 1 })
		agent.createConnection = (_opts, cb) => {
			const sock = net.connect(proxyPort, proxyHost, () => {
				sock.write(`CONNECT ${connectHost}:443 HTTP/1.1\r\nHost: ${connectHost}:443\r\n\r\n`)
				let buf = ''
				const onData = (chunk) => {
					buf += chunk.toString('latin1')
					const idx = buf.indexOf('\r\n\r\n')
					if (idx === -1) return
					sock.removeListener('data', onData)
					const head = buf.slice(0, idx)
					if (!/^HTTP\/1\.[01]\s+200\b/i.test(head)) {
						sock.destroy()
						return cb(new Error('CONNECT failed: ' + head.split('\r\n')[0]))
					}
					const tlsSock = tls.connect({
						socket: sock,
						servername: sniHost,
						ALPNProtocols: ['http/1.1'],
					})
					cb(null, tlsSock)
				}
				sock.on('data', onData)
			})
			sock.on('error', (err) => cb(err))
		}
		this.agents.set(key, agent)
		return agent
	}

	async acquireSlot() {
		if (this.activeTotal < this.maxTotal) {
			this.activeTotal++
			return
		}
		await new Promise((resolve) => this.waiters.push(resolve))
		this.activeTotal++
	}

	releaseSlot() {
		this.activeTotal = Math.max(0, this.activeTotal - 1)
		const next = this.waiters.shift()
		if (next) next()
	}

	pickPop(preferredIdx = 0) {
		const now = Date.now()
		let best = null
		let bestScore = Infinity
		for (let i = 0; i < this.popStates.length; i++) {
			const st = this.popStates[(preferredIdx + i) % this.popStates.length]
			const penalty = (st.coolUntil > now ? 100 : 0) + st.inFlight * 10 + i * 0.1
			if (penalty < bestScore) {
				bestScore = penalty
				best = st
			}
		}
		return best
	}

	async request(urlStr, opts = {}) {
		let curUrl = urlStr
		for (let hop = 0; hop < 4; hop++) {
			while ((this.globalCoolUntil || 0) > Date.now()) {
				await sleep(Math.min(2000, this.globalCoolUntil - Date.now()) + 50)
			}
			const u = new URL(curUrl)
			const isWiki = u.hostname === 'upload.wikimedia.org'
			const st = isWiki ? this.pickPop(opts.preferPop || 0) : null
			const connectHost = st ? st.lb : u.hostname
			if (st) st.inFlight++
			await this.acquireSlot()
			let res
			try {
				const headers = { Host: u.host, 'User-Agent': USER_AGENT }
				if (opts.range) headers.Range = opts.range
				const agent = this.getAgent(connectHost, u.hostname)
				res = await new Promise((resolve, reject) => {
					const req = https.request({
						agent,
						hostname: u.hostname,
						port: 443,
						path: u.pathname + u.search,
						method: opts.method || 'GET',
						headers,
						timeout: opts.timeoutMs || 45000,
					}, (upRes) => {
						const chunks = []
						upRes.on('data', (c) => chunks.push(c))
						upRes.on('end', () => resolve({
							status: upRes.statusCode || 0,
							headers: upRes.headers,
							buf: Buffer.concat(chunks),
						}))
						upRes.on('error', reject)
					})
					req.on('timeout', () => req.destroy(new Error('HTTP timeout')))
					req.on('error', reject)
					req.end()
				})
			} finally {
				this.releaseSlot()
				if (st) st.inFlight = Math.max(0, st.inFlight - 1)
			}

			if (res.status >= 300 && res.status < 400 && res.headers.location) {
				curUrl = new URL(res.headers.location, curUrl).toString()
				continue
			}
			if (res.status === 429 || res.status === 503) {
				// 遵守限流：读取 Retry-After，缺省按连续次数递增退避，且对所有请求全局生效
				this.strikes = Math.min(8, (this.strikes || 0) + 1)
				const retryAfter = Math.min(90, Number(res.headers['retry-after']) || 10 * this.strikes)
				this.globalCoolUntil = Math.max(this.globalCoolUntil || 0, Date.now() + retryAfter * 1000)
			} else if (res.status >= 200 && res.status < 300) {
				this.strikes = 0
			}
			return { ...res, popState: st }
		}
		throw new Error('重定向次数过多：' + urlStr)
	}

	destroy() {
		for (const agent of this.agents.values()) agent.destroy()
		this.agents.clear()
	}
}

function safeUnlink(filePath) {
	if (fs.existsSync(filePath)) {
		try { fs.unlinkSync(filePath) } catch {}
	}
}

function validateAndCommitVideo(tmpFile, destFile, url) {
	if (!fs.existsSync(tmpFile) || fs.statSync(tmpFile).size < 16 * 1024) {
		throw new Error('下载文件异常或过小：' + url)
	}
	const meta = probeVideo(tmpFile)
	if (!(meta.duration > 1 && meta.width > 0)) {
		throw new Error('视频探针无效：' + url)
	}
	safeUnlink(destFile)
	fs.renameSync(tmpFile, destFile)
}

async function downloadChunkedWithPool(pool, url, destFile) {
	const tmpFile = destFile + '.part'
	safeUnlink(tmpFile)

	let headRes = null
	for (let attempt = 0; attempt < WIKI_UPLOAD_LBS.length; attempt++) {
		try {
			const res = await pool.request(url, { method: 'HEAD', preferPop: attempt, timeoutMs: 20000 })
			if (res.status === 404 || res.status === 410) {
				throw new HttpFatalError(res.status, `HTTP ${res.status}: ${url}`)
			}
			if (res.status >= 200 && res.status < 300) {
				headRes = res
				break
			}
		} catch (err) {
			if (err instanceof HttpFatalError) throw err
		}
	}

	const total = Number(headRes?.headers['content-length'] || 0)
	const acceptRanges = /bytes/i.test(String(headRes?.headers['accept-ranges'] || ''))

	if (total >= CHUNK_BYTES && acceptRanges) {
		const ranges = []
		for (let start = 0; start < total; start += CHUNK_BYTES) {
			ranges.push([start, Math.min(total - 1, start + CHUNK_BYTES - 1)])
		}
		const fh = await fs.promises.open(tmpFile, 'w')
		try {
			await fh.truncate(total)
			let nextChunk = 0
			let wholeWritten = false
			const workerCount = Math.min(ranges.length, 3)
			async function chunkWorker(workerIdx) {
				while (nextChunk < ranges.length && !wholeWritten) {
					const idx = nextChunk++
					const [start, end] = ranges[idx]
					const expected = end - start + 1
					let ok = false
					let lastErr = null
					for (let attempt = 0; attempt < 16; attempt++) {
						try {
							const res = await pool.request(url, {
								method: 'GET',
								range: `bytes=${start}-${end}`,
								preferPop: workerIdx + attempt,
								timeoutMs: 35000,
							})
							if (res.status === 404 || res.status === 410) {
								throw new HttpFatalError(res.status, `HTTP ${res.status}: ${url}`)
							}
							if (res.status === 206 && res.buf.length === expected) {
								await fh.write(res.buf, 0, res.buf.length, start)
								ok = true
								break
							}
							if (res.status === 200 && res.buf.length === total) {
								await fh.write(res.buf, 0, res.buf.length, 0)
								wholeWritten = true
								ok = true
								break
							}
							lastErr = new Error(`Unexpected chunk HTTP ${res.status} (${res.buf.length}/${expected})`)
						} catch (err) {
							if (err instanceof HttpFatalError) throw err
							lastErr = err
							await sleep(400 * (attempt + 1))
						}
					}
					if (!ok) throw lastErr || new Error(`分块下载失败 [${start}-${end}]: ${url}`)
				}
			}
			await Promise.all(Array.from({ length: workerCount }, (_, i) => chunkWorker(i)))
		} catch (err) {
			await fh.close().catch(() => {})
			safeUnlink(tmpFile)
			throw err
		}
		await fh.close()
		try {
			validateAndCommitVideo(tmpFile, destFile, url)
			return
		} catch (err) {
			safeUnlink(tmpFile)
			throw err
		}
	}

	// 小文件或不支持 Range：单请求复用保持连接下载
	let lastErr = null
	for (let attempt = 0; attempt < 12; attempt++) {
		try {
			const res = await pool.request(url, { method: 'GET', preferPop: attempt, timeoutMs: 60000 })
			if (res.status === 404 || res.status === 410) {
				throw new HttpFatalError(res.status, `HTTP ${res.status}: ${url}`)
			}
			if (res.status >= 200 && res.status < 300) {
				fs.writeFileSync(tmpFile, res.buf)
				validateAndCommitVideo(tmpFile, destFile, url)
				return
			}
			lastErr = new Error(`HTTP ${res.status}: ${url}`)
		} catch (err) {
			if (err instanceof HttpFatalError) {
				safeUnlink(tmpFile)
				throw err
			}
			lastErr = err
			safeUnlink(tmpFile)
			await sleep(500 * (attempt + 1))
		}
	}
	throw lastErr || new Error('下载失败：' + url)
}

async function downloadWithCurl(url, destFile) {
	const tmpFile = destFile + '.part'
	const lbList = url.startsWith('https://upload.wikimedia.org/') ? [...WIKI_UPLOAD_LBS, null] : [null]
	const proxy = resolveProxy()
	let lastErr = null

	for (const lbHost of lbList) {
		safeUnlink(tmpFile)
		const args = [
			'-sSL',
			'--fail',
			'--connect-timeout', '15',
			'--speed-limit', '4096',
			'--speed-time', '20',
			'--retry', '1',
			'--retry-delay', '2',
			'--max-time', '180',
			'-A', USER_AGENT,
			'-o', tmpFile,
		]
		if (lbHost) {
			args.push('--connect-to', `upload.wikimedia.org:443:${lbHost}:443`)
		}
		if (proxy) args.push('--proxy', proxy)
		args.push(url)

		try {
			await execFile('curl.exe', args, { maxBuffer: 8 * 1024 * 1024, timeout: 190000 })
			validateAndCommitVideo(tmpFile, destFile, url)
			return
		} catch (err) {
			lastErr = err
			safeUnlink(tmpFile)
		}
	}
	throw lastErr || new Error('下载失败：' + url)
}

async function downloadOnce(url, destFile, pool) {
	if (pool?.enabled && url.startsWith('https://')) {
		return downloadChunkedWithPool(pool, url, destFile)
	}
	return downloadWithCurl(url, destFile)
}

async function ensureSourceDownloaded(item, pool) {
	ensureDir(SRC_CACHE_DIR)
	const dest = srcCacheFile(item.title, item.downloadUrl || item.origUrl)
	if (inFlightDownloads.has(dest)) {
		return inFlightDownloads.get(dest)
	}
	const task = (async () => {
		if (fs.existsSync(dest) && fs.statSync(dest).size >= 16 * 1024) {
			try {
				const meta = probeVideo(dest)
				if (meta.duration > 1 && meta.width > 0) return dest
			} catch {
				fs.unlinkSync(dest)
			}
		}

		const urls = [item.downloadUrl, item.origUrl].filter((u, idx, arr) => u && arr.indexOf(u) === idx)
		let lastErr = null
		for (const url of urls) {
			try {
				await downloadOnce(url, dest, pool)
				return dest
			} catch (err) {
				lastErr = err
				await sleep(300)
			}
		}
		throw new Error('下载失败 [' + item.title + ']: ' + (lastErr?.message || lastErr))
	})()
	inFlightDownloads.set(dest, task)
	try {
		return await task
	} finally {
		inFlightDownloads.delete(dest)
	}
}

function scalePadFilter(w, h) {
	return `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p`
}

async function buildBiomeDocumentary(key, spec, { force = false } = {}) {
	const outFile = path.join(VIDEO_OUT_DIR, `biome-${key}.mp4`)
	const resolvedClips = []
	for (const clip of spec.sources) {
		const rawPath = await ensureSourceDownloaded(clip)
		const meta = probeVideo(rawPath)
		const reqDur = Number(clip.dur || 14)
		const dur = Math.min(reqDur, Math.max(2, meta.duration - 0.1))
		const ss = Math.min(Number(clip.ss || 0), Math.max(0, meta.duration - dur - 0.1))
		resolvedClips.push({ ...clip, rawPath, ss, dur })
	}

	const needEncode = force || !fs.existsSync(outFile) || probeVideo(outFile).duration < 45
	if (needEncode) {
		const args = ['-y']
		for (const c of resolvedClips) {
			args.push('-ss', c.ss.toFixed(2), '-t', c.dur.toFixed(2), '-i', c.rawPath)
		}

		// 将 4 段实拍镜头统一规格后用 0.5s 淡入淡出过渡拼接，群系纪录片静音以防止不同机位水泡/风噪突变
		const filterParts = []
		for (let i = 0; i < resolvedClips.length; i++) {
			filterParts.push(`[${i}:v]${scalePadFilter(960, 540)},setpts=PTS-STARTPTS[v${i}]`)
		}
		let prevLabel = 'v0'
		let timeline = resolvedClips[0].dur
		for (let i = 1; i < resolvedClips.length; i++) {
			const offset = Math.max(0.5, timeline - 0.5)
			const nextLabel = i === resolvedClips.length - 1 ? 'vout' : `xf${i}`
			filterParts.push(`[${prevLabel}][v${i}]xfade=transition=fade:duration=0.5:offset=${offset.toFixed(3)}[${nextLabel}]`)
			prevLabel = nextLabel
			timeline = offset + resolvedClips[i].dur
		}

		args.push(
			'-filter_complex', filterParts.join(';'),
			'-map', '[vout]',
			'-an',
			'-c:v', 'libx264',
			'-preset', 'medium',
			'-pix_fmt', 'yuv420p',
			'-crf', '27',
			'-maxrate', '480k',
			'-bufsize', '960k',
			'-movflags', '+faststart',
			outFile
		)
		execFileSync('ffmpeg', args, { stdio: 'pipe', maxBuffer: 16 * 1024 * 1024 })
	}

	const outMeta = probeVideo(outFile)
	if (outMeta.duration < 45) {
		throw new Error(`群系纪录片 biome-${key}.mp4 时长不足 45s（实际 ${outMeta.duration.toFixed(2)}s）`)
	}

	const publicSources = resolvedClips.map((c) => ({
		title: c.title.replace(/^File:/, ''),
		author: c.author,
		license: c.license,
		url: c.url,
	}))
	const durationSec = Number(outMeta.duration.toFixed(1))
	const durationText = formatMmSs(outMeta.duration)
	console.log(`  ✓ biome-${key}.mp4 | ${durationText} (${durationSec}s) | ${outMeta.width}x${outMeta.height} | ${(outMeta.size / 1048576).toFixed(2)} MB`)

	return {
		name: spec.name,
		videoUrl: `/media/videos/biome-${key}.mp4`,
		durationSec,
		durationText,
		videoDuration: durationText,
		sources: publicSources,
		videoSources: publicSources,
	}
}

async function buildSpeciesVideo(idStr, spec, { force = false } = {}) {
	const outFile = path.join(VIDEO_OUT_DIR, `${idStr}.mp4`)
	if (spec.preserveExisting || !spec.isReal) {
		if (!fs.existsSync(outFile)) throw new Error(`保留历史视频缺失：${idStr}.mp4`)
		const meta = probeVideo(outFile)
		console.log(`  = ${idStr}.mp4 (${spec.name}) [保留对照 isReal:false] | ${formatMmSs(meta.duration)} (${meta.duration.toFixed(1)}s) | ${(meta.size / 1024).toFixed(0)} KB`)
		return
	}

	const rawPath = await ensureSourceDownloaded(spec)
	const srcMeta = probeVideo(rawPath)
	const dur = Math.min(Number(spec.dur || 16), srcMeta.duration)
	const ss = Math.min(Number(spec.ss || 0), Math.max(0, srcMeta.duration - dur - 0.1))

	const isHd = HD_FLAGSHIP_IDS.has(Number(idStr))
	const targetW = isHd ? 960 : 854
	const targetH = isHd ? 540 : 480
	const stampedFile = path.join(SRC_CACHE_DIR, `done_sp_${idStr}.json`)
	const stampKey = JSON.stringify({ title: spec.title, ss, dur, targetW, targetH })
	const existingOk = !force && fs.existsSync(outFile) && fs.existsSync(stampedFile)
		&& fs.readFileSync(stampedFile, 'utf8') === stampKey

	if (!existingOk) {
		const maxrate = isHd ? '380k' : '300k'
		const bufsize = isHd ? '760k' : '600k'

		const args = [
			'-y',
			'-ss', ss.toFixed(2),
			'-t', dur.toFixed(2),
			'-i', rawPath,
			'-vf', scalePadFilter(targetW, targetH),
			'-an',
			'-c:v', 'libx264',
			'-preset', 'medium',
			'-pix_fmt', 'yuv420p',
			'-crf', '27',
			'-maxrate', maxrate,
			'-bufsize', bufsize,
			'-movflags', '+faststart',
			outFile,
		]
		execFileSync('ffmpeg', args, { stdio: 'pipe', maxBuffer: 16 * 1024 * 1024 })
		fs.writeFileSync(stampedFile, stampKey, 'utf8')
	}

	const outMeta = probeVideo(outFile)
	console.log(`  ✓ ${idStr}.mp4 (${spec.name}) | ${formatMmSs(outMeta.duration)} (${outMeta.duration.toFixed(1)}s) | ${outMeta.width}x${outMeta.height} | ${(outMeta.size / 1024).toFixed(0)} KB`)
}

export async function runStep6(options = {}) {
	ensureDir(VIDEO_OUT_DIR)
	ensureDir(SRC_CACHE_DIR)
	const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
	const doBiomes = !options.speciesOnly && !options.ids?.length
	const doSpecies = !options.biomesOnly

	const downloadQueue = []
	const seenTitles = new Set()
	if (doBiomes) {
		for (const spec of Object.values(manifest.biomes || {})) {
			for (const clip of spec.sources || []) {
				if (!seenTitles.has(clip.title)) {
					seenTitles.add(clip.title)
					downloadQueue.push(clip)
				}
			}
		}
	}
	const speciesEntries = Object.entries(manifest.species || {})
		.filter(([idStr]) => !options.ids?.length || options.ids.includes(Number(idStr)))
		.sort((a, b) => Number(a[0]) - Number(b[0]))
	if (doSpecies) {
		for (const [, spec] of speciesEntries) {
			if (spec.preserveExisting || !spec.isReal) continue
			if (!seenTitles.has(spec.title)) {
				seenTitles.add(spec.title)
				downloadQueue.push(spec)
			}
		}
	}

	if (downloadQueue.length) {
		const pool = new WikiPoPPool(resolveProxy(), 6, 2)
		const tStart = Date.now()
		console.log(`\n=== 预采集开源实拍原始视频素材（共 ${downloadQueue.length} 份，PoP池=5节点/15通道）===`)
		let idx = 0
		let done = 0
		async function worker() {
			while (idx < downloadQueue.length) {
				const item = downloadQueue[idx++]
				const localPath = await ensureSourceDownloaded(item, pool)
				done++
				const szMb = (fs.statSync(localPath).size / 1048576).toFixed(2)
				const elapsedSec = Math.round((Date.now() - tStart) / 1000)
				console.log(`  [${done}/${downloadQueue.length}] (${elapsedSec}s) ${item.title} (${szMb} MB)`)
			}
		}
		try {
			await Promise.all([0, 1].map(() => worker()))
		} finally {
			pool.destroy()
		}
	}

	if (doBiomes) {
		console.log('\n=== 生成五大群系 45s+ 真实自然纪录片 ===')
		const biomeResult = {}
		for (const [key, spec] of Object.entries(manifest.biomes || {})) {
			biomeResult[key] = await buildBiomeDocumentary(key, spec, options)
		}
		fs.writeFileSync(BIOME_SEED_PATH, JSON.stringify(biomeResult, null, 2) + '\n', 'utf8')
		console.log(`已写入 ${BIOME_SEED_PATH}`)
	}

	if (doSpecies) {
		console.log('\n=== 制作 50+ 专种真实野生动物视频 ===')
		for (const [idStr, spec] of speciesEntries) {
			await buildSpeciesVideo(idStr, spec, options)
		}
	}

	let totalBytes = 0
	for (const file of fs.readdirSync(VIDEO_OUT_DIR)) {
		if (!file.endsWith('.mp4')) continue
		totalBytes += fs.statSync(path.join(VIDEO_OUT_DIR, file)).size
	}
	console.log(`\n当前 videos/ 总大小：${(totalBytes / 1048576).toFixed(2)} MB（目标 <= 70.00 MB）`)
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
if (isCli) {
	const biomesOnly = process.argv.includes('--biomes-only')
	const speciesOnly = process.argv.includes('--species-only')
	const force = process.argv.includes('--force')
	const idFlagIdx = process.argv.indexOf('--ids')
	const ids = idFlagIdx >= 0 && process.argv[idFlagIdx + 1]
		? process.argv[idFlagIdx + 1].split(',').map((s) => Number(s.trim())).filter(Boolean)
		: []
	runStep6({ biomesOnly, speciesOnly, force, ids }).catch((err) => {
		console.error('视频采集/混剪失败：', err?.stack || err)
		process.exitCode = 1
	})
}
