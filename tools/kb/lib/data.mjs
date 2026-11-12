/**
 * 物种清单与类群的读写，以及 IUCN 映射、GBIF 分类名中文翻译表。
 */
import fs from 'node:fs'
import path from 'node:path'
import { KB_DIR } from './env.mjs'

export const GROUPS = [
	{ key: 'cetacean', name: '鲸豚', order: 1, icon: 'icon-cetacean', emoji: '🐋', quota: 24 },
	{ key: 'pinniped', name: '鳍足类与其他哺乳', order: 2, icon: 'icon-pinniped', emoji: '🦭', quota: 16 },
	{ key: 'shark_ray', name: '鲨鳐', order: 3, icon: 'icon-shark', emoji: '🦈', quota: 28 },
	{ key: 'fish', name: '硬骨鱼', order: 4, icon: 'icon-fish', emoji: '🐟', quota: 66 },
	{ key: 'reptile', name: '海龟与海蛇', order: 5, icon: 'icon-turtle', emoji: '🐢', quota: 14 },
	{ key: 'seabird', name: '海鸟', order: 6, icon: 'icon-seabird', emoji: '🐧', quota: 24 },
	{ key: 'cephalopod', name: '头足类', order: 7, icon: 'icon-cephalopod', emoji: '🦑', quota: 16 },
	{ key: 'mollusc', name: '贝螺', order: 8, icon: 'icon-shell', emoji: '🐚', quota: 26 },
	{ key: 'crustacean', name: '甲壳类', order: 9, icon: 'icon-crustacean', emoji: '🦀', quota: 28 },
	{ key: 'cnidarian', name: '水母珊瑚海葵', order: 10, icon: 'icon-jellyfish', emoji: '🪼', quota: 24 },
	{ key: 'echinoderm', name: '棘皮动物', order: 11, icon: 'icon-starfish', emoji: '⭐', quota: 16 },
	{ key: 'other', name: '其他海洋生物', order: 12, icon: 'icon-other', emoji: '🌿', quota: 18 }
]

/** Wikidata P141 → 中文等级 */
export const IUCN = {
	EX: { code: 'EX', label: '灭绝' },
	EW: { code: 'EW', label: '野外灭绝' },
	CR: { code: 'CR', label: '极危' },
	EN: { code: 'EN', label: '濒危' },
	VU: { code: 'VU', label: '易危' },
	NT: { code: 'NT', label: '近危' },
	LC: { code: 'LC', label: '无危' },
	DD: { code: 'DD', label: '数据缺乏' },
	NE: { code: 'NE', label: '未评估' }
}

/** Wikidata 的 IUCN 项 QID → 代码 */
export const IUCN_QID = {
	Q237350: 'EX',
	Q239509: 'EW',
	Q219127: 'CR',
	Q11394: 'EN',
	Q278113: 'VU',
	Q719675: 'NT',
	Q211005: 'LC',
	Q3245245: 'DD',
	Q3245236: 'NE'
}

/** 图片许可白名单（按 Commons extmetadata LicenseShortName 比对） */
export const LICENSE_WHITELIST = [
	'CC0',
	'CC BY 2.0',
	'CC BY 2.5',
	'CC BY 3.0',
	'CC BY 4.0',
	'CC BY-SA 2.0',
	'CC BY-SA 2.5',
	'CC BY-SA 3.0',
	'CC BY-SA 4.0',
	'Public domain'
]

export function readSpeciesCsv(file = path.join(KB_DIR, 'species-list.csv')) {
	const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
	const header = lines.shift().split(',').map((item) => item.trim())
	const rows = []
	for (const line of lines) {
		if (!line.trim()) continue
		const cells = line.split(',')
		const row = {}
		header.forEach((key, index) => {
			row[key] = (cells[index] || '').trim()
		})
		row.id = Number(row.id)
		row.local = String(row.local) === '1'
		rows.push(row)
	}
	return rows
}

export function readLegacyAliases(file = path.join(KB_DIR, 'legacy-aliases.json')) {
	if (!fs.existsSync(file)) return {}
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'))
	} catch (error) {
		return {}
	}
}

export function groupOf(key) {
	return GROUPS.find((item) => item.key === key) || null
}
