/**
 * 断点续跑用的文件缓存。
 * 每步结果写 cache/<step>/<id>.json，存在就跳过，删掉 cache/ 即可从头复跑。
 */
import fs from 'node:fs'
import path from 'node:path'
import { CACHE_DIR, ensureDir } from './env.mjs'

export function cacheFile(step, id, ext = 'json') {
	return path.join(ensureDir(path.join(CACHE_DIR, step)), String(id) + '.' + ext)
}

export function readCache(step, id) {
	const file = cacheFile(step, id)
	if (!fs.existsSync(file)) return null
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'))
	} catch (error) {
		return null
	}
}

export function writeCache(step, id, value) {
	const file = cacheFile(step, id)
	ensureDir(path.dirname(file))
	fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8')
	return value
}

/** 只有成功结果才值得缓存：带 error 的对象下次要重跑 */
export function readOk(step, id) {
	const value = readCache(step, id)
	return value && !value.error ? value : null
}
