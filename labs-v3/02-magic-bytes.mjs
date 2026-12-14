// 微实验 02 · 魔数上传四道关：只把后缀改成 .jpg，骗不过文件头。
// 对应源码：server/lib/upload.js（WP18b 新增）。零依赖、不连库、不联网、不写磁盘。
import crypto from 'node:crypto'

const MAX_BYTES = 5 * 1024 * 1024 // 对应 server/.env 的 UPLOAD_MAX_MB=5
const ALLOW = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp' }

/** 读文件头几个字节判断真实格式：这就是“魔数”，改后缀改不掉它。 */
function sniff(buffer) {
	const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
	if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG)) return 'png'
	if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg'
	if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp'
	return ''
}

/** 四道关严格按顺序：空内容 400 → 扩展名 415 → 体积 413 → 魔数 415。 */
function inspect({ name, buffer }) {
	const ext = String(name).slice(String(name).lastIndexOf('.')).toLowerCase()
	if (!buffer || buffer.length === 0) return { status: 400, message: '文件内容为空' }
	if (!ALLOW[ext]) return { status: 415, message: `不接受扩展名 ${ext}` }
	if (buffer.length > MAX_BYTES) return { status: 413, message: `超过 ${MAX_BYTES / 1024 / 1024} MB 上限` }
	const magic = sniff(buffer)
	if (!magic || magic !== ALLOW[ext]) return { status: 415, message: `文件头是${magic || '未知格式'}，与后缀 ${ext} 不符` }
	return { status: 200, message: '四道关全过' }
}

/** 用 Map 假装是上传目录：413 那一关必须发生在写入之前，这里能直接看出来。 */
const disk = new Map()
function save(buffer, ext) {
	const filename = crypto.randomUUID().replace(/-/g, '') + ext
	disk.set(filename, buffer.length)
	return { url: `/uploads/202612/${filename}`, filename, size: buffer.length }
}

// 三份样本：真 PNG、真 JPEG、一段被改名成 .jpg 的纯文本
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(512, 0x01)])
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(512, 0x02)])
const FAKE = Buffer.from('我其实是一段文本，只是被改名成了 .jpg', 'utf8')

export default async function run() {
	const checks = []
	const run1 = (name, buffer, expect) => {
		const verdict = inspect({ name, buffer })
		const written = verdict.status === 200 ? save(buffer, name.slice(name.lastIndexOf('.'))) : null
		const ok = verdict.status === expect
		checks.push({ name: `${name} → ${expect}`, ok, detail: `实际 HTTP ${verdict.status}` })
		console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${String(name).padEnd(12)} 期望 ${expect} · 实际 ${verdict.status} · ${verdict.message}`)
		return written
	}

	console.log('【微实验 02】魔数上传四道关：改后缀骗不过文件头')
	console.log('-'.repeat(70))

	const saved = run1('真截图.png', PNG, 200)
	run1('真照片.jpg', JPG, 200)
	run1('空白.png', Buffer.alloc(0), 400)
	run1('木马.exe', PNG, 415)

	const before = disk.size
	run1('超大.png', Buffer.concat([PNG, Buffer.alloc(MAX_BYTES, 0x03)]), 413)
	const stayedClean = disk.size === before
	checks.push({ name: '413 不落盘', ok: stayedClean, detail: `磁盘文件数保持 ${disk.size}` })
	console.log(`  [${stayedClean ? 'PASS' : 'FAIL'}] 413 不落盘    体积超限时磁盘文件数保持 ${disk.size}，一个字节都没写`)

	run1('假图.jpg', FAKE, 415)

	const named = saved && /^[0-9a-f]{32}\.png$/.test(saved.filename)
	checks.push({ name: 'UUID 重命名', ok: Boolean(named), detail: saved ? saved.url : '无' })
	console.log(`  [${named ? 'PASS' : 'FAIL'}] UUID 重命名  落盘名 ${named ? saved.filename : '（未生成）'}，原名与视频/脚本后缀全被丢掉`)

	console.log('\n  试着改坏一行：把 sniff() 的魔数比较删掉，只信后缀，')
	console.log('  “假图.jpg” 就会被当成合法图片放行（HTTP 200），上面那条断言立刻变 FAIL；')
	console.log('  那就是一个能把任意脚本、任意文件传进服务器的洞。')
	return checks
}

// 直接 `node labs-v3/02-magic-bytes.mjs` 时自己跑一遍；被 run.mjs 导入时只导出 run
if (import.meta.filename === process.argv[1]) await run()
