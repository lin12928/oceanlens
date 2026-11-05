/**
 * 步骤 4：配图下载与处理。
 * 下载用 Commons 的 Special:FilePath?width=1400（比原图小得多），
 * 再交给 resize.py 生成缩略图（短边 240px，≤30KB）与大图（长边 960px，≤160KB）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { CACHE_DIR, KB_DIR, MEDIA_DIR, SEED_DIR, USER_AGENT, ensureDir } from '../lib/env.mjs'
import { readOk, writeCache } from '../lib/cache.mjs'
import { sleep } from '../lib/net.mjs'

const ORIG_DIR = path.join(CACHE_DIR, 'media', 'orig')
const DOWNLOAD_WIDTH = 1400

async function downloadTo(url, dest) {
	let last = null
	for (let attempt = 0; attempt <= 3; attempt++) {
		try {
			const response = await fetch(url, {
				headers: { 'User-Agent': USER_AGENT },
				signal: AbortSignal.timeout(60000)
			})
			if (response.status === 429 || response.status >= 500) {
				last = new Error('HTTP ' + response.status)
				await sleep(3000 * Math.pow(2, attempt))
				continue
			}
			if (!response.ok) throw new Error('HTTP ' + response.status)
			const buffer = Buffer.from(await response.arrayBuffer())
			ensureDir(path.dirname(dest))
			fs.writeFileSync(dest, buffer)
			return buffer.length
		} catch (error) {
			last = error
			await sleep(2000 * Math.pow(2, attempt))
		}
	}
	throw last || new Error('下载失败 ' + url)
}

function safeName(text) {
	return String(text).replace(/[\\/:*?"<>|]/g, '_')
}

export async function runStep4(speciesList, { force = false } = {}) {
	ensureDir(ORIG_DIR)
	ensureDir(MEDIA_DIR)
	const jobs = []
	const planned = []

	for (const species of speciesList) {
		if (!force) {
			const cached = readOk('media', species.id)
			if (cached && cached.images && cached.images.length) {
				planned.push({ species, images: cached.images, skipped: true })
				continue
			}
		}
		const source = readOk('sources', species.id)
		if (!source || !source.images || !source.images.length) {
			planned.push({ species, images: [], skipped: false })
			continue
		}
		const images = []
		let index = 0
		for (const image of source.images.slice(0, 3)) {
			index++
			const ext = (path.extname(new URL(image.url).pathname) || '.jpg').toLowerCase()
			const base = species.id + '-' + index
			const dest = path.join(ORIG_DIR, safeName(base) + (ext === '.png' ? '.png' : '.jpg'))
			const thumb = path.join(MEDIA_DIR, base + '-thumb.jpg')
			const large = path.join(MEDIA_DIR, base + '.jpg')
			if (force || !fs.existsSync(thumb) || !fs.existsSync(large)) {
				const url = 'https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(image.file) + '?width=' + DOWNLOAD_WIDTH
				try {
					const bytes = await downloadTo(url, dest)
					console.log('  ↓ ' + base + ' ' + Math.round(bytes / 1024) + 'KB')
					jobs.push({ src: dest, thumb, large })
					await sleep(250)
				} catch (error) {
					console.log('  ✗ ' + base + ' 下载失败：' + (error && error.message))
					continue
				}
			} else {
				jobs.push({ src: dest, thumb, large })
			}
			images.push({
				thumb: base + '-thumb.jpg',
				large: base + '.jpg',
				author: image.author,
				license: image.license,
				licenseUrl: image.licenseUrl,
				sourceUrl: image.descriptionUrl,
				commonsFile: image.file
			})
		}
		planned.push({ species, images, skipped: false })
	}

	if (jobs.length) {
		const jobsFile = path.join(CACHE_DIR, 'media', 'jobs.json')
		ensureDir(path.dirname(jobsFile))
		fs.writeFileSync(jobsFile, JSON.stringify(jobs, null, 2), 'utf8')
		console.log('[步骤4] 调用 Pillow 处理 ' + jobs.length + ' 张图…')
		const stdout = execFileSync('uv', ['run', '--with', 'pillow', 'python', path.join(KB_DIR, 'resize.py'), jobsFile], {
			cwd: KB_DIR,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe']
		})
		const summary = JSON.parse(stdout.trim().split(/\r?\n/).pop())
		console.log('[步骤4] Pillow 完成：成功 ' + summary.ok + ' / ' + jobs.length + '，输出 ' + summary.files.length + ' 个文件')
		if (summary.failed.length) {
			for (const item of summary.failed) console.log('   - 处理失败：' + item.src + ' ' + item.error)
		}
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
	console.log('\n[步骤4] 配图完成：有图 ' + (results.length - noImage.length) + ' / ' + results.length + '，无图 ' + noImage.length + ' 种')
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
