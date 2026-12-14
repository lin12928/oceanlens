// labs-v3 统一运行器 · 零依赖、不连库、不联网，只用 Node 标准库。
// 用法：
//   node labs-v3/run.mjs --all     全跑 5 个实验（验收就认这条命令）
//   node labs-v3/run.mjs --list    只看清单与每个实验讲什么
//   node labs-v3/run.mjs 01 04     只跑指定编号
//   node labs-v3/run.mjs --help    看帮助
const LABS = [
	{ id: '01', file: '01-haversine.mjs', name: 'Haversine 地理围栏', topic: '经纬度传反了，50 米变成上万公里' },
	{ id: '02', file: '02-magic-bytes.mjs', name: '魔数上传四道关', topic: '改成 .jpg 的文本文件必须被 415 拦下' },
	{ id: '03', file: '03-csv-bom-injection.mjs', name: 'CSV BOM 与防注入', topic: 'Excel 中文乱码与 =1+1 公式注入' },
	{ id: '04', file: '04-reqseq-race.mjs', name: '列表防竞态 reqSeq', topic: '慢的旧请求回包不能覆盖快的新结果' },
	{ id: '05', file: '05-prompt-budget.mjs', name: 'Prompt 预算裁剪', topic: '先成对砍历史，再截资料，绝不砍提问' },
]

const args = process.argv.slice(2)
const wantsHelp = args.includes('--help') || args.includes('-h')
const wantsList = args.includes('--list') || args.includes('-l')
const wantsAll = args.includes('--all')
const pickedIds = args.filter((item) => /^\d{2}$/.test(item))

/** 表格对齐用：汉字占两列宽，直接 padEnd 会让中文表头和内容错位。 */
const displayWidth = (text) =>
	[...String(text)].reduce((sum, char) => sum + (/[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]/.test(char) ? 2 : 1), 0)
const padTo = (text, columns) => `${text}${' '.repeat(Math.max(columns - displayWidth(text), 0))}`

function printHelp() {
	console.log('\n用法：')
	console.log('  node labs-v3/run.mjs --all     全跑 5 个实验')
	console.log('  node labs-v3/run.mjs --list    只看清单')
	console.log('  node labs-v3/run.mjs 01 04     只跑指定编号\n')
}

function printList() {
	console.log('\n编号  实验名                      本次演示的坑')
	console.log('-'.repeat(72))
	for (const lab of LABS) console.log(`  ${lab.id}  ${padTo(lab.name, 26)}${lab.topic}`)
	console.log('')
}

const unknown = args.filter((item) => !/^\d{2}$/.test(item) && !['--all', '--list', '-l', '--help', '-h'].includes(item))
if (unknown.length > 0) console.log(`  [警告] 忽略了不认识的参数：${unknown.join(' ')}`)
if (wantsHelp) {
	printHelp()
	process.exit(0)
}
if (wantsList) {
	printList()
	process.exit(0)
}

const picked = pickedIds.length > 0 ? LABS.filter((lab) => pickedIds.includes(lab.id)) : LABS
if (picked.length === 0) {
	console.log(`  [错误] 没有匹配的实验编号：${pickedIds.join(' ')}`)
	printList()
	process.exit(1)
}

console.log('='.repeat(72))
console.log('  观海识物 v3.0 · 原理微实验套件  labs-v3/')
console.log(`  Node ${process.version} · 零依赖 · 不连库 · 不联网`)
console.log(`  本次运行：${wantsAll || pickedIds.length === 0 ? '全部 5 个实验' : pickedIds.join('、')}`)
console.log('='.repeat(72))

const results = []
for (const lab of picked) {
	console.log('')
	const startedAt = Date.now()
	try {
		const module = await import(new URL(`./${lab.file}`, import.meta.url))
		const checks = await module.default()
		const failed = checks.filter((check) => !check.ok)
		results.push({ lab, total: checks.length, failed: failed.length, ms: Date.now() - startedAt })
	} catch (error) {
		console.log(`  [FAIL] 实验 ${lab.id} 运行崩溃：${(error && error.message) || error}`)
		results.push({ lab, total: 0, failed: 1, ms: Date.now() - startedAt, crashed: true })
	}
}

console.log('')
console.log('='.repeat(72))
console.log('  汇总')
console.log('='.repeat(72))
console.log('  编号  实验名                      断言    失败    耗时      结果')
console.log('  ' + '-'.repeat(66))
for (const item of results) {
	const state = item.failed === 0 ? 'PASS' : 'FAIL'
	console.log(`  ${item.lab.id}  ${padTo(item.lab.name, 26)}${padTo(item.total, 8)}${padTo(item.failed, 8)}${padTo(`${item.ms}ms`, 10)}${state}`)
}

const totalChecks = results.reduce((sum, item) => sum + item.total, 0)
const totalFailed = results.reduce((sum, item) => sum + item.failed, 0)
const passedLabs = results.filter((item) => item.failed === 0).length
console.log('')
console.log(`  实验 ${passedLabs}/${results.length} 通过 · 断言 ${totalChecks - totalFailed}/${totalChecks} 通过`)
console.log(`  EXIT=${totalFailed === 0 ? 0 : 1}`)
console.log('='.repeat(72))
console.log('')

process.exitCode = totalFailed === 0 ? 0 : 1
