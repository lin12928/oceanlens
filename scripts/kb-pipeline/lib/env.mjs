/**
 * 知识库流水线的路径与 .env 读取。
 * 零依赖：.env 自己解析，一行一个 KEY=VALUE，# 开头是注释。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const KB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const ROOT = path.resolve(KB_DIR, '..', '..')
export const CACHE_DIR = path.join(KB_DIR, 'cache')
export const SEED_DIR = path.join(ROOT, 'server', 'seed')
export const MEDIA_DIR = path.join(SEED_DIR, 'media')

/** 任务书里的 UA 带中文，HTTP 头只能是 latin-1，Node 会直接拒绝，所以用 ASCII 版 */
export const USER_AGENT = 'cxk-ocean-kb/1.0 (course project; cxk-ocean)'

export function loadEnv(file = path.join(KB_DIR, '.env')) {
	if (!fs.existsSync(file)) {
		throw new Error('缺少 ' + file + '，先执行任务书里的 patch-env.mjs 命令')
	}
	const env = {}
	fs.readFileSync(file, 'utf8')
		.split(/\r?\n/)
		.forEach((line) => {
			const text = line.trim()
			if (!text || text.startsWith('#')) return
			const index = text.indexOf('=')
			if (index < 0) return
			env[text.slice(0, index).trim()] = text.slice(index + 1).trim()
		})
	return env
}

export function ensureDir(dir) {
	fs.mkdirSync(dir, { recursive: true })
	return dir
}
