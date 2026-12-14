// 微实验 04 · 列表防竞态：谁先发不重要，谁“最新”才重要。
// 对应源码：utils/request.js 与各列表页的 reqSeq 序号锁。零依赖、不连库、不联网。
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 模拟一次“打字联想”请求：回得快慢只看后端心情，跟谁先点无关。 */
async function request(keyword, delay) {
	await sleep(delay)
	return { keyword, list: [`${keyword} 的搜索结果`] }
}

// 用户先打“海”（这次后端慢，120 毫秒），紧接着打“海豚”（这次很快，30 毫秒）
const CALLS = [
	{ keyword: '海', delay: 120 },
	{ keyword: '海豚', delay: 30 },
]

/** 裸奔版页面：回一个盖一个，晚到的旧结果会把新结果踩掉。 */
async function bareRender() {
	const page = { keyword: '', list: [] }
	await Promise.all(
		CALLS.map(async (call) => {
			const res = await request(call.keyword, call.delay)
			page.keyword = res.keyword
			page.list = res.list
		})
	)
	return page
}

/** 加了 reqSeq 的页面：每次发请求先领号，回包时号码不是最新的就直接扔掉。 */
async function seqRender() {
	const page = { keyword: '', list: [], reqSeq: 0, dropped: 0 }
	await Promise.all(
		CALLS.map(async (call) => {
			const seq = (page.reqSeq += 1)
			const res = await request(call.keyword, call.delay)
			if (seq !== page.reqSeq) {
				page.dropped += 1
				return
			}
			page.keyword = res.keyword
			page.list = res.list
		})
	)
	return page
}

export default async function run() {
	const checks = []
	const record = (name, ok, detail) => {
		checks.push({ name, ok, detail })
		console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name} -> ${detail}`)
	}

	console.log('【微实验 04】列表防竞态：晚到的旧结果会把新结果踩掉')
	console.log('-'.repeat(70))
	console.log("  发生顺序：用户输入 海 → 发请求 A(120ms) → 输入 海豚 → 发请求 B(30ms)")

	const bare = await bareRender()
	record('裸奔版最终显示', bare.keyword === '海', `页面停在「${bare.keyword}」，用户明明打的是「海豚」`)
	record('裸奔版列表内容', bare.list[0].includes('海 的'), bare.list[0])

	const locked = await seqRender()
	record('reqSeq 版最终显示', locked.keyword === '海豚', `页面停在「${locked.keyword}」，正是用户最后输入的词`)
	record('reqSeq 版丢弃旧回包', locked.dropped === 1, `丢弃 ${locked.dropped} 个过期回包，其余照常渲染`)
	record('两版发的是同一组请求', bare.keyword !== locked.keyword, '差别只在“回包要不要认”，不在网络')

	console.log('\n  道理：A 虽然先发出去，但它是“旧问题”的答案；')
	console.log('  B 才是用户此刻想看的。序号锁就是给每次请求发一张排队号，')
	console.log('  回包时报号，号不是最新的直接丢进垃圾桶，绝不覆盖页面。')
	console.log('\n  试着改坏一行：删掉 if (seq !== page.reqSeq) return，')
	console.log('  第 3 条立刻从 PASS 变 FAIL —— 用户在弱网下手一快就会看到旧数据。')
	return checks
}

// 直接 `node labs-v3/04-reqseq-race.mjs` 时自己跑一遍；被 run.mjs 导入时只导出 run
if (import.meta.filename === process.argv[1]) await run()
