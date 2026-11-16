/**
 * 校验产物并生成 tools/kb/report.md（WP13a：新增多图覆盖率、去重断言与 80MB 体积校验）。
 * 用法：node tools/kb/validate.mjs [--partial]
 * 退出码 0 = 无错误；1 = 有错误（--partial 时只统计不判错，用于试跑）。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { KB_DIR, SEED_DIR, MEDIA_DIR } from './lib/env.mjs'
import { GROUPS, IUCN, readSpeciesCsv, LICENSE_WHITELIST } from './lib/data.mjs'
import { readOk } from './lib/cache.mjs'
import { normalizeImageKey } from './steps/2c-media-alt.mjs'

const BIOME_KEYS = ['intertidal', 'coastal_air', 'reef_shallow', 'pelagic_deep', 'fujian_coast']
const LEGACY_FOUR_IMG_IDS = new Set([1, 2, 3, 6, 7, 23, 25, 26, 38, 57, 69, 77, 78, 79, 85, 101, 115, 118, 119, 120, 123, 131, 141, 151, 185, 228, 239, 263, 275])

function probeMp4(filePath) {
	const raw = execFileSync(
		'ffprobe',
		['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,pix_fmt', '-of', 'json', filePath],
		{ encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }
	)
	const info = JSON.parse(raw)
	const v = (info.streams || []).find((s) => s.codec_type === 'video') || {}
	return {
		duration: Number(info.format?.duration || 0),
		codec: v.codec_name || '',
		width: Number(v.width || 0),
		height: Number(v.height || 0),
		pixFmt: v.pix_fmt || '',
	}
}

function mmssToSec(text) {
	const m = String(text || '').match(/^(\d{2}):(\d{2})$/)
	return m ? Number(m[1]) * 60 + Number(m[2]) : -1
}

function isOpenVideoLicense(lic) {
	if (!lic) return false
	if (LICENSE_WHITELIST.includes(lic)) return true
	return /^(CC0|Public domain|CC BY(?:-SA)? \d+\.\d+)$/i.test(String(lic).trim())
}

const PARTIAL = process.argv.includes('--partial')

/** 任务书要求的"福建沿海"必含清单 */
const LOCAL_REQUIRED = [
	'中华白海豚', '东亚江豚', '中国鲎', '厦门文昌鱼', '大黄鱼', '小黄鱼', '带鱼', '黄鳍鲷', '大弹涂鱼',
	'日本鳗鲡', '三疣梭子蟹', '锯缘青蟹', '中国对虾', '福建牡蛎', '泥蚶', '缢蛏', '文蛤', '坛紫菜',
	'海带', '秋茄', '白鹭', '黑脸琵鹭', '绿海龟', '真蛸', '曼氏无针乌贼'
]

const RANGES = {
	summary: [40, 80],
	intro: [150, 300],
	morphology: [80, 200],
	conservation: [60, 150]
}

function chars(text) {
	return Array.from(String(text || '')).length
}

function load() {
	const file = path.join(SEED_DIR, 'species.json')
	if (!fs.existsSync(file)) throw new Error('缺少 server/seed/species.json，先跑步骤 5')
	return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function sha1File(filePath) {
	return crypto.createHash('sha1').update(fs.readFileSync(filePath)).digest('hex')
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

export function validate(speciesList = load(), { partial = false } = {}) {
	const errors = []
	const warnings = []
	const fixes = []
	const missingStats = {}
	const noImage = []
	const groupCount = {}
	const flagships = getFlagshipIds()

	const csv = readSpeciesCsv()
	const csvById = new Map(csv.map((item) => [item.id, item]))

	const seenId = new Set()
	const seenName = new Set()
	const referencedMedia = new Set()
	let multiImageSpecies = 0
	let totalImagePairs = 0

	for (const item of speciesList) {
		const label = '#' + item.id + ' ' + item.name
		if (seenId.has(item.id)) errors.push(label + '：id 重复')
		seenId.add(item.id)
		if (seenName.has(item.name)) errors.push(label + '：中文名重复')
		seenName.add(item.name)

		groupCount[item.group] = (groupCount[item.group] || 0) + 1

		// 必填
		for (const key of ['name', 'latinName', 'group', 'summary', 'intro', 'morphology', 'conservation']) {
			if (!item[key] || !String(item[key]).trim()) errors.push(label + '：缺字段 ' + key)
		}
		if (!item.taxonomy || !item.taxonomy.gbifKey) errors.push(label + '：缺 gbifKey')

		const imgs = Array.isArray(item.images) ? item.images : []
		if (imgs.length === 0) noImage.push(item.name)
		if (imgs.length >= 3) multiImageSpecies++
		totalImagePairs += imgs.length

		if (flagships.has(item.id) && LEGACY_FOUR_IMG_IDS.has(item.id) && imgs.length < 4) {
			errors.push(label + '：核心/视频旗舰物种图片只有 ' + imgs.length + ' 张，要求 4 张')
		} else if (flagships.has(item.id) && imgs.length < 3) {
			errors.push(label + '：新增视频物种图片只有 ' + imgs.length + ' 张，要求 ≥3 张')
		}

		// 结构
		if (!Array.isArray(item.funFacts) || item.funFacts.length !== 3) errors.push(label + '：funFacts 不是 3 条')
		if (!Array.isArray(item.identifyTips) || item.identifyTips.length !== 2) errors.push(label + '：identifyTips 不是 2 条')
		if (!Array.isArray(item.habits) || item.habits.length < 2) errors.push(label + '：habits 少于 2 组')
		if (!Array.isArray(item.similar)) errors.push(label + '：similar 不是数组')

		// 字数（"资料暂缺"不计长度错误，单独统计）
		for (const [key, [min, max]] of Object.entries(RANGES)) {
			const value = String(item[key] || '')
			if (value === '资料暂缺') continue
			const n = chars(value)
			if (n < min || n > max) warnings.push(label + '：' + key + ' 字数 ' + n + '（要求 ' + min + '–' + max + '）')
		}

		// 资料暂缺统计
		const statKeys = ['length', 'weight', 'lifespan', 'depth', 'distribution', 'habitat', 'diet']
		for (const key of statKeys) {
			const value = item.stats && item.stats[key]
			if (!value || value === '资料暂缺') missingStats[key] = (missingStats[key] || 0) + 1
		}

		// 图片许可 + 文件存在 + 同物种 URL 与 SHA-1 零重复校验
		const seenUrlKeys = new Set()
		const seenHashes = new Set()
		for (const image of imgs) {
			if (LICENSE_WHITELIST.indexOf(image.license) < 0) {
				errors.push(label + '：图片许可不在白名单 ' + image.license)
			}
			const uKey = normalizeImageKey(image.sourceUrl)
			if (uKey) {
				if (seenUrlKeys.has(uKey)) {
					errors.push(label + '：存在重复 sourceUrl 归一化图片（' + uKey + '）')
				}
				seenUrlKeys.add(uKey)
			}
			for (const file of [image.thumb, image.large]) {
				if (!file || !fs.existsSync(path.join(MEDIA_DIR, file))) {
					errors.push(label + '：图片文件缺失 ' + file)
				} else {
					referencedMedia.add(file)
				}
			}
			const largeFile = path.join(MEDIA_DIR, image.large || '')
			if (image.large && fs.existsSync(largeFile)) {
				const h = sha1File(largeFile)
				if (seenHashes.has(h)) {
					errors.push(label + '：存在重复文件哈希图片（' + image.large + '，SHA-1=' + h.slice(0, 12) + '）')
				}
				seenHashes.add(h)
			}
			if (!image.author) warnings.push(label + '：图片缺作者')
		}

		// 文本卫生
		const texts = [item.summary, item.intro, item.morphology, item.conservation]
			.concat(item.funFacts || [])
			.concat((item.identifyTips || []).map(String))
			.concat((item.habits || []).map((pair) => (Array.isArray(pair) ? pair[1] : '')))
			.join(' ')
		if (/作为\s*AI|作为一个\s*AI|AI\s*生成|语言模型/i.test(texts)) errors.push(label + '：出现"作为 AI"类字样')
		const englishRun = texts.match(/[A-Za-z][A-Za-z ,.'-]{40,}/g)
		if (englishRun) {
			const bad = englishRun.filter((run) => run.split(/\s+/).length >= 6)
			if (bad.length) warnings.push(label + '：疑似英文残句 ' + bad[0].slice(0, 40))
		}

		// IUCN 与 Wikidata 一致
		const source = readOk('sources', item.id)
		if (source && source.iucn && source.iucn.code && source.iucn.code !== item.iucn.code) {
			fixes.push(label + '：IUCN 由 ' + item.iucn.code + ' 改为 ' + source.iucn.code + '（以 Wikidata 为准）')
			item.iucn = { code: source.iucn.code, label: (IUCN[source.iucn.code] || {}).label || '' }
		}
		if (!IUCN[item.iucn.code]) errors.push(label + '：IUCN 代码非法 ' + item.iucn.code)

		// 与 CSV 一致性
		const row = csvById.get(item.id)
		if (!row) errors.push(label + '：CSV 里没有这个 id')
		else if (row.latin !== item.latinName) errors.push(label + '：学名与 CSV 不一致')

		// 专种专属视频与元数据校验
		if (item.video) {
			const expectedVideo = item.id + '.mp4'
			if (item.video !== expectedVideo) {
				errors.push(label + '：视频必须严格按物种 ID 绑定（实际：' + item.video + '，期望：' + expectedVideo + '），严禁绑定类群视频')
			}
			const videoPath = path.join(MEDIA_DIR, 'videos', item.video)
			if (!fs.existsSync(videoPath)) {
				errors.push(label + '：视频文件缺失 ' + item.video)
			}
			if (!/^\d{2}:\d{2}$/.test(String(item.videoDuration || ''))) {
				errors.push(label + '：videoDuration 格式错误（期望 MM:SS，实际：' + item.videoDuration + '）')
			}
			if (!String(item.videoAuthor || '').trim()) {
				errors.push(label + '：videoAuthor 为空')
			}
			if (!String(item.videoLicense || '').trim()) {
				errors.push(label + '：videoLicense 为空')
			}
		} else if (item.videoDuration || item.videoAuthor || item.videoLicense) {
			errors.push(label + '：无视频物种应保持 videoDuration/videoAuthor/videoLicense 为空字符串')
		}
	}

	// 类群配额
	for (const group of GROUPS) {
		const count = groupCount[group.key] || 0
		if (count !== group.quota) errors.push('类群 ' + group.key + ' 数量 ' + count + '，要求 ' + group.quota)
	}
	const unknownGroups = Object.keys(groupCount).filter((key) => !GROUPS.some((group) => group.key === key))
	if (unknownGroups.length) errors.push('未知类群：' + unknownGroups.join(','))

	// 福建沿海
	const localNames = speciesList.filter((item) => item.local).map((item) => item.name)
	if (localNames.length < 35) errors.push('local=1 只有 ' + localNames.length + ' 种，要求 ≥35')
	const missingLocal = LOCAL_REQUIRED.filter((name) => localNames.indexOf(name) < 0)
	if (missingLocal.length) errors.push('福建沿海必含清单缺少：' + missingLocal.join('、'))

	// 总量、多图覆盖与体积
	const total = speciesList.length
	if (total !== 300) errors.push('species.json 共 ' + total + ' 条，要求 300')
	if (multiImageSpecies < 220) errors.push('拥有 ≥3 张不同实拍图的物种只有 ' + multiImageSpecies + ' 种，要求 ≥220')
	if (totalImagePairs < 900 || totalImagePairs > 1200) {
		errors.push('全库有效图片对数为 ' + totalImagePairs + ' 对，要求 900–1200 对')
	}

	let mediaBytes = 0
	let mediaCount = 0
	let orphanMediaCount = 0
	if (fs.existsSync(MEDIA_DIR)) {
		for (const file of fs.readdirSync(MEDIA_DIR)) {
			const full = path.join(MEDIA_DIR, file)
			const st = fs.statSync(full)
			if (st.isFile()) {
				mediaBytes += st.size
				mediaCount++
				if (file.endsWith('.jpg') && !referencedMedia.has(file)) orphanMediaCount++
			}
		}
	}
	if (mediaBytes > 80 * 1024 * 1024) errors.push('server/seed/media 图片总大小 ' + (mediaBytes / 1048576).toFixed(2) + 'MB，超过 80MB')
	if (orphanMediaCount > 0) warnings.push('server/seed/media 存在 ' + orphanMediaCount + ' 个未被引用的孤儿图片文件')

	// 视频目录统计、专种真实率与五大群系纪录片校验
	const videoDir = path.join(MEDIA_DIR, 'videos')
	const manifestFile = path.join(KB_DIR, 'videos-manifest.json')
	const videoManifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : { species: {} }
	let videoBytes = 0
	let videoCount = 0
	let speciesVideoCount = 0
	let realSpeciesVideoCount = 0
	const speciesDurationMap = new Map(speciesList.filter((s) => s.video).map((s) => [s.id, s]))

	for (const group of GROUPS) {
		const fallbackFile = path.join(videoDir, group.key + '.mp4')
		if (!fs.existsSync(fallbackFile)) {
			errors.push('缺少原有类群兜底视频：' + group.key + '.mp4')
		}
	}

	if (fs.existsSync(videoDir)) {
		for (const file of fs.readdirSync(videoDir)) {
			if (!file.endsWith('.mp4')) continue
			const full = path.join(videoDir, file)
			const st = fs.statSync(full)
			if (st.isFile()) {
				videoBytes += st.size
				videoCount++
				if (/^\d+\.mp4$/.test(file)) {
					speciesVideoCount++
					const sid = Number(file.replace('.mp4', ''))
					const m = (videoManifest.species || {})[String(sid)]
					const isReal = m ? Boolean(m.isReal) : false
					if (isReal) realSpeciesVideoCount++
					try {
						const p = probeMp4(full)
						if (p.codec !== 'h264' || p.pixFmt !== 'yuv420p') {
							errors.push(file + ' 编码非 H.264/yuv420p：' + p.codec + '/' + p.pixFmt)
						}
						if (isReal && p.duration < 8.5) {
							errors.push(file + ' 真实野生视频过短：' + p.duration.toFixed(1) + 's')
						}
						const seedRow = speciesDurationMap.get(sid)
						if (seedRow) {
							const seedSec = mmssToSec(seedRow.videoDuration)
							if (seedSec < 0 || Math.abs(p.duration - seedSec) > 1.5) {
								errors.push(file + ' ffprobe 时长(' + p.duration.toFixed(1) + 's) 与 species.json videoDuration(' + seedRow.videoDuration + ') 不一致')
							}
							if (isReal && !isOpenVideoLicense(seedRow.videoLicense)) {
								errors.push(file + ' 真实视频许可证不在白名单内：' + seedRow.videoLicense)
							}
						}
					} catch (err) {
						errors.push(file + ' ffprobe 探测失败：' + (err?.message || err))
					}
				}
			}
		}
	}
	if (videoBytes > 70 * 1024 * 1024) errors.push('server/seed/media/videos 总大小 ' + (videoBytes / 1048576).toFixed(1) + 'MB，超过 70MB')
	if (speciesVideoCount < 50) errors.push('专种专属视频只有 ' + speciesVideoCount + ' 个，要求 ≥50')
	const realRatio = speciesVideoCount ? (realSpeciesVideoCount / speciesVideoCount) : 0
	if (realRatio < 0.85) errors.push('真实自然视频占比只有 ' + (realRatio * 100).toFixed(1) + '%，要求 ≥85%')

	const biomeSeedFile = path.join(SEED_DIR, 'biome-videos.json')
	if (!fs.existsSync(biomeSeedFile)) {
		errors.push('缺失群系纪录片元数据：server/seed/biome-videos.json')
	} else {
		const biomeData = JSON.parse(fs.readFileSync(biomeSeedFile, 'utf8'))
		for (const key of BIOME_KEYS) {
			const b = biomeData[key]
			if (!b) {
				errors.push('biome-videos.json 缺少群系：' + key)
				continue
			}
			const mp4Name = 'biome-' + key + '.mp4'
			const mp4Path = path.join(videoDir, mp4Name)
			if (!fs.existsSync(mp4Path)) {
				errors.push('群系纪录片文件缺失：' + mp4Name)
				continue
			}
			const p = probeMp4(mp4Path)
			if (p.duration < 45.0) {
				errors.push(mp4Name + ' 实测时长 ' + p.duration.toFixed(2) + 's，要求 ≥45.0s')
			}
			if (p.width !== 960 || p.height !== 540 || p.codec !== 'h264' || p.pixFmt !== 'yuv420p') {
				errors.push(mp4Name + ' 规格不合规：' + p.width + 'x' + p.height + ' ' + p.codec + '/' + p.pixFmt)
			}
			if (Math.abs(p.duration - Number(b.durationSec || 0)) > 1.0) {
				errors.push(mp4Name + ' durationSec(' + b.durationSec + ') 与 ffprobe(' + p.duration.toFixed(1) + ') 不一致')
			}
			const srcs = Array.isArray(b.sources) ? b.sources : []
			if (!srcs.length) errors.push('biome-videos.json [' + key + '] sources 为空')
			for (const src of srcs) {
				if (!src.title || !src.author || !src.url || !isOpenVideoLicense(src.license)) {
					errors.push('biome-videos.json [' + key + '] 素材署名/开源协议不完整或违规：' + JSON.stringify(src))
				}
			}
		}
	}

	const statTotal = speciesList.length * 7
	const statMissing = Object.values(missingStats).reduce((sum, value) => sum + value, 0)
	const missingRatio = statTotal ? statMissing / statTotal : 0

	if (noImage.length > 15) errors.push('无图物种 ' + noImage.length + ' 种，要求 ≤15')
	if (missingRatio > 0.1) errors.push('"资料暂缺" 字段占比 ' + (missingRatio * 100).toFixed(1) + '%，要求 ≤10%')

	if (partial) {
		// 试跑模式
	}

	return {
		errors,
		warnings,
		fixes,
		groupCount,
		noImage,
		missingStats,
		missingRatio,
		mediaBytes,
		mediaCount,
		multiImageSpecies,
		totalImagePairs,
		orphanMediaCount,
		videoBytes,
		videoCount,
		speciesVideoCount,
		total,
		localCount: localNames.length,
		generatedAt: new Date().toISOString()
	}
}

export function writeReport(result) {
	const lines = []
	lines.push('# 知识库生成报告')
	lines.push('')
	lines.push('生成时间：' + result.generatedAt)
	lines.push('')
	lines.push('## 总览')
	lines.push('')
	lines.push('| 项 | 值 |')
	lines.push('| --- | --- |')
	lines.push('| 物种数 | ' + result.total + ' / 300 |')
	lines.push('| 福建沿海物种 | ' + result.localCount + '（要求 ≥35） |')
	lines.push('| 有图物种 | ' + (result.total - result.noImage.length) + ' |')
	lines.push('| ≥3 张实拍图物种 | ' + result.multiImageSpecies + '（要求 ≥220） |')
	lines.push('| 有效图片对数 | ' + result.totalImagePairs + ' 对（要求 900–1200 对） |')
	lines.push('| 无图物种 | ' + result.noImage.length + '（要求 ≤15） |')
	lines.push('| 配图文件数 | ' + result.mediaCount + '（thumbs + large，孤儿 ' + result.orphanMediaCount + '） |')
	lines.push('| media 图片总大小 | ' + (result.mediaBytes / 1048576).toFixed(2) + ' MB（要求 ≤80MB） |')
	const manifestPath = path.join(KB_DIR, 'videos-manifest.json')
	const manifestSpecies = fs.existsSync(manifestPath) ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')).species || {}) : {}
	const realCount = Object.values(manifestSpecies).filter((x) => x.isReal).length
	const totalManifest = Object.keys(manifestSpecies).length || result.speciesVideoCount || 0
	const realPct = totalManifest ? ((realCount * 100) / totalManifest).toFixed(1) : '0.0'
	const biomeFile = path.join(SEED_DIR, 'biome-videos.json')
	const biomeInfo = fs.existsSync(biomeFile) ? JSON.parse(fs.readFileSync(biomeFile, 'utf8')) : {}
	const biomeDurs = BIOME_KEYS.map((k) => `${k}:${biomeInfo[k]?.durationSec || 0}s`).join(' / ')
	lines.push('| 专种专属视频数 | ' + (result.speciesVideoCount || 0) + ' 个（要求 ≥50；真实自然视频 ' + realCount + ' 个，占比 ' + realPct + '%，要求 ≥85%） |')
	lines.push('| 五大群系纪录片 | ' + Object.keys(biomeInfo).length + ' 部（要求 5 部 ≥45s：' + biomeDurs + '） |')
	lines.push('| videos 总大小 | ' + ((result.videoBytes || 0) / 1048576).toFixed(2) + ' MB（要求 ≤70MB） |')
	lines.push('| "资料暂缺" 占比 | ' + (result.missingRatio * 100).toFixed(1) + '%（要求 ≤10%） |')
	lines.push('| 错误 | ' + result.errors.length + ' |')
	lines.push('| 警告 | ' + result.warnings.length + ' |')
	lines.push('| 自动修正 | ' + result.fixes.length + ' |')
	lines.push('')
	lines.push('## 各类群数量')
	lines.push('')
	lines.push('| 类群 | 实际 | 配额 |')
	lines.push('| --- | --- | --- |')
	for (const group of GROUPS) {
		lines.push('| ' + group.name + '（' + group.key + '） | ' + (result.groupCount[group.key] || 0) + ' | ' + group.quota + ' |')
	}
	lines.push('')
	lines.push('## 无图物种')
	lines.push('')
	lines.push(result.noImage.length ? result.noImage.map((name) => '- ' + name).join('\n') : '无')
	lines.push('')
	lines.push('## "资料暂缺" 统计（按字段）')
	lines.push('')
	const keys = ['length', 'weight', 'lifespan', 'depth', 'distribution', 'habitat', 'diet']
	lines.push('| 字段 | 缺失条数 |')
	lines.push('| --- | --- |')
	for (const key of keys) lines.push('| ' + key + ' | ' + (result.missingStats[key] || 0) + ' |')
	lines.push('')
	lines.push('## 自动修正记录')
	lines.push('')
	lines.push(result.fixes.length ? result.fixes.map((text) => '- ' + text).join('\n') : '无')
	lines.push('')
	lines.push('## 错误')
	lines.push('')
	lines.push(result.errors.length ? result.errors.map((text) => '- ' + text).join('\n') : '无')
	lines.push('')
	lines.push('## 警告')
	lines.push('')
	lines.push(result.warnings.length ? result.warnings.map((text) => '- ' + text).join('\n') : '无')
	lines.push('')

	const file = path.join(KB_DIR, 'report.md')
	fs.writeFileSync(file, lines.join('\n'), 'utf8')
	return file
}

if (process.argv[1] && process.argv[1].endsWith('validate.mjs')) {
	try {
		const result = validate(undefined, { partial: PARTIAL })
		const file = writeReport(result)
		console.log('校验完成：错误 ' + result.errors.length + '，警告 ' + result.warnings.length + '，自动修正 ' + result.fixes.length)
		console.log('报告已写入 ' + file)
		if (result.errors.length) {
			for (const text of result.errors.slice(0, 20)) console.log('   ✗ ' + text)
			process.exitCode = PARTIAL ? 0 : 1
		}
	} catch (error) {
		console.error('校验失败：' + (error && error.message ? error.message : error))
		process.exitCode = 1
	}
}
