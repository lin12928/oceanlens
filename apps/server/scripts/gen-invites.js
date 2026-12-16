const fs = require('node:fs')
const path = require('node:path')
const {
	generateInviteCodes,
	readInviteSeed
} = require('../services/invites')

/**
 * 批量生成内测邀请码（零依赖 CLI）。
 *
 * 用法：
 *   node server/gen-invites.js --count 20 --batch batch1
 *   node server/gen-invites.js --count 20 --batch batch2 --out D:\path\invite-codes.json
 *   node server/gen-invites.js --count 20 --batch batch1 --ops D:\path\codes.md
 */

function parseArgs(argv) {
	const args = { count: 20, batch: 'batch1', out: '', ops: '' }
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i]
		if (token === '--count') args.count = Number(argv[++i]) || 20
		else if (token === '--batch') args.batch = String(argv[++i] || 'batch1')
		else if (token === '--out') args.out = String(argv[++i] || '')
		else if (token === '--ops') args.ops = String(argv[++i] || '')
	}
	return args
}

function readExisting(file) {
	if (!file || !fs.existsSync(file)) return []
	try {
		const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
		if (!Array.isArray(raw)) return []
		return readInviteSeed(file)
	} catch (error) {
		console.error('[gen-invites] 读取已有文件失败，将覆盖写入：' + ((error && error.message) || error))
		return []
	}
}

function writeJson(file, list) {
	fs.mkdirSync(path.dirname(file), { recursive: true })
	fs.writeFileSync(file, JSON.stringify(list, null, 2) + '\n', 'utf8')
}

function writeOps(file, codes, batch) {
	fs.mkdirSync(path.dirname(file), { recursive: true })
	const lines = [
		'# 内测邀请码 · ' + batch,
		'',
		'> 本文件位于 `.plan/ops/`，不进入 Git；请勿把真实邀请码粘贴到聊天群以外的地方。',
		'> 每码 1 人，注册成功后立即失效。',
		'',
		'| 序号 | 邀请码 | 状态 |',
		'| --- | --- | --- |'
	]
	codes.forEach((item, index) => {
		const no = String(index + 1).padStart(2, '0')
		lines.push('| ' + no + ' | `' + item.code + '` | 可用（1人1码） |')
	})
	lines.push('')
	lines.push('## 扩容第 2 批')
	lines.push('')
	lines.push('```powershell')
	lines.push('cd A:\\work\\sss\\！！！\\CXK+')
	lines.push('node server/gen-invites.js --count 20 --batch batch2')
	lines.push('```')
	lines.push('')
	lines.push('生成后会写入 `server/data/invite-codes.json`；重启服务端即自动导入新码。')
	fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8')
}

function main() {
	const args = parseArgs(process.argv.slice(2))
	const outFile = args.out
		? path.resolve(args.out)
		: path.join(__dirname, 'data', 'invite-codes.json')
	const existing = readExisting(outFile)
	const existingCodes = new Set(existing.map((item) => item.code))

	const generated = []
	while (generated.length < Math.max(1, Number(args.count) || 20)) {
		const batch = generateInviteCodes(1, args.batch)
		const code = batch[0].code
		if (existingCodes.has(code)) continue
		existingCodes.add(code)
		generated.push(batch[0])
	}

	writeJson(outFile, existing.concat(generated))

	if (args.ops) {
		writeOps(path.resolve(args.ops), generated, args.batch)
	}

	console.log('[gen-invites] 新增 ' + generated.length + ' 个邀请码，写入：' + outFile)
	for (let i = 0; i < generated.length; i++) {
		console.log(String(i + 1).padStart(2, '0') + '  ' + generated[i].code)
	}
	if (args.ops) console.log('[gen-invites] 分发清单：' + path.resolve(args.ops))
}

main()
