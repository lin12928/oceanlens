// 微实验 03 · CSV 导出：BOM 救中文，单引号救公式注入。
// 对应源码：server/lib/csv.js（WP18b 新增）。零依赖、不连库、不联网。
const BOM = '\uFEFF' // UTF-8 BOM，落到文件里就是 EF BB BF 三个字节

/** 一个单元格的安全化：先给危险开头补单引号，再按 RFC 4180 转义引号与逗号。 */
function csvSafe(value) {
	let text = String(value ?? '')
	if (/^[=+\-@]/.test(text)) text = `'${text}` // Excel / WPS 会把 = + - @ 开头当公式执行
	return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const toCsv = (rows) => rows.map((row) => row.map(csvSafe).join(',')).join('\r\n')

// 一次最普通的“打卡记录导出”：昵称 / 观察点 / 距离 / 备注
const rows = [
	['昵称', '观察点', '距离(米)', '备注'],
	['观海游客', '泉州洛阳桥', 48, '海边风大，注意安全'],
	['陈宏毅', '厦门五缘湾', 61, '+86'],
	['杨万权', '石狮黄金海岸', 120, '=1+1'],
	['林圳荣', '惠安崇武古城', 76, '-2'],
	['赖星州', '平潭坛南湾', 33, '@SUM(A1:A9)'],
	['凑数,逗号"双引号"', '泉州丰泽', 90, '正常内容'],
]

export default async function run() {
	const checks = []
	const record = (name, ok, detail) => {
		checks.push({ name, ok, detail })
		console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name} -> ${detail}`)
	}

	console.log('【微实验 03】CSV 导出：BOM 救中文，单引号救公式注入')
	console.log('-'.repeat(70))

	const body = toCsv(rows)
	const plain = Buffer.from(body, 'utf8')
	const withBom = Buffer.from(BOM + body, 'utf8')
	const hex = (buf) => Buffer.from(buf.subarray(0, 3)).toString('hex').toUpperCase().replace(/(..)(?=.)/g, '$1 ')

	// 第一关：BOM。带了 BOM，Excel 才敢按 UTF-8 解码；不带就按本地 GBK 乱码。
	record('带 BOM 前 3 字节', hex(withBom) === 'EF BB BF', hex(withBom))
	record('不带 BOM 前 3 字节', hex(plain) !== 'EF BB BF', `${hex(plain)}，Excel 会按 GBK 解码成乱码`)
	console.log(`  不加 BOM 时，“昵称”两个字会被解成：${Buffer.from('昵称', 'utf8').toString('latin1')}`)

	// 第二关：公式注入。= + - @ 开头的内容在 Excel 里会被当公式算，甚至能外带数据。
	const dangerous = ['=1+1', '@SUM(A1:A9)', '-2', '+86']
	const allQuoted = dangerous.every((cell) => csvSafe(cell) === `'${cell}`)
	record('四种公式开头全部前置单引号', allQuoted, dangerous.map(csvSafe).join('  '))
	record('普通中文备注不被改动', csvSafe('海边风大，注意安全') === '海边风大，注意安全', '原样输出')

	// 第三关：RFC 4180。字段里有逗号或双引号时必须整体加双引号，内部双引号翻倍。
	const tricky = csvSafe('凑数,逗号"双引号"')
	record('逗号与双引号正确转义', tricky === '"凑数,逗号""双引号"""', tricky)

	const lines = body.split('\r\n')
	console.log('\n  导出的前 3 行（行尾是 \\r\\n，这里按换行显示）：')
	for (const line of lines.slice(0, 3)) console.log(`    ${line}`)
	console.log(`  最危险的一行：${lines.find((line) => line.includes('1+1'))}`)
	console.log('\n  试着改坏一行：把 BOM 拼上去的那句删掉，中文列在 Excel 里立刻变成乱码；')
	console.log('  把 /^[=+\\-@]/ 的判断删掉，导出文件打开就会自动执行别人写的公式。')
	return checks
}

// 直接 `node labs-v3/03-csv-bom-injection.mjs` 时自己跑一遍；被 run.mjs 导入时只导出 run
if (import.meta.filename === process.argv[1]) await run()
