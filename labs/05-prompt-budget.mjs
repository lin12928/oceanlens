// 微实验 05 · Prompt 预算裁剪：宁可砍旧历史、截资料，也绝不砍本轮提问。
// 对应源码：server/lib/prompt-budget.js（WP18b 新增）。零依赖、不连库、不联网。
const TRUNC_MARK = '…（已截断）'

/** 按「① 成对裁最早历史 → ② 截知识库尾部 → ③ 绝不截本轮提问」把上下文压进预算。 */
function trimPromptContext({ systemBase, knowledgeText, historyMessages, userQuestion, maxChars = 4000 }) {
	const fixed = systemBase.length + userQuestion.length + 3 // 提问与系统提示词先占死，+3 给分隔符
	let budget = maxChars - fixed

	// ① 历史必须成对保留：只留半句回答比不留更糟，所以按 [问, 答] 从最早处一对一对地丢
	const pairs = []
	for (let i = 0; i + 1 < historyMessages.length; i += 2) pairs.push([historyMessages[i], historyMessages[i + 1]])
	const pairCost = (pair) => pair[0].content.length + pair[1].content.length
	let droppedHistoryPairs = 0
	while (pairs.length > 0 && pairs.reduce((sum, pair) => sum + pairCost(pair), 0) > budget) {
		pairs.shift()
		droppedHistoryPairs += 1
	}
	const used = pairs.reduce((sum, pair) => sum + pairCost(pair), 0)

	// ② 历史定下来后剩下的预算才给知识库，装不下就截尾部并留痕
	let knowledge = knowledgeText
	let knowledgeTruncated = false
	const keep = budget - used - 2 // -2 是系统提示词与资料之间的空行
	if (knowledge.length > keep) {
		knowledgeTruncated = true
		knowledge = keep <= TRUNC_MARK.length
			? knowledge.slice(0, Math.max(keep, 0))
			: knowledge.slice(0, keep - TRUNC_MARK.length) + TRUNC_MARK
	}

	// ③ 本轮提问最后一个拼进去，一个字符都不许动
	const systemContent = knowledge ? `${systemBase}\n\n${knowledge}` : systemBase
	const messages = [{ role: 'system', content: systemContent }, ...pairs.flat(), { role: 'user', content: userQuestion }]
	const totalChars = messages.reduce((sum, message) => sum + message.content.length, 0)
	return { messages, meta: { droppedHistoryPairs, knowledgeTruncated, totalChars } }
}

// 造一份“说了很多、其实早就超预算”的上下文：8 轮历史 + 一大段知识库资料
const systemBase = '你是「观海识物」的海洋与滨海生态知识助手，只回答福建海岸生态相关问题。'
const knowledgeText = '【知识库】泉州洛阳桥位于洛阳江入海口，北宋古桥，桥墩上附着藤壶与牡蛎。'.repeat(80)
const historyMessages = []
for (let i = 1; i <= 8; i += 1) {
	historyMessages.push({ role: 'user', content: `第 ${i} 轮提问：红树林为什么能长在潮间带？${'请把潮汐、根系和盐分的关系讲清楚。'.repeat(4)}` })
	historyMessages.push({ role: 'assistant', content: `第 ${i} 轮回答：红树林有支柱根和拒盐机制。${'它用落叶和根系把泥沙稳稳固定住。'.repeat(6)}` })
}
const userQuestion = '崇武古城的礁石上长的那些白色小壳是什么生物？会不会有毒？'
const MAX_CHARS = 1200

export default async function run() {
	const checks = []
	const record = (name, ok, detail) => {
		checks.push({ name, ok, detail })
		console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name} -> ${detail}`)
	}

	console.log('【微实验 05】Prompt 预算裁剪：可以砍历史、截资料，不能砍本轮提问')
	console.log('-'.repeat(70))

	const { messages, meta } = trimPromptContext({ systemBase, knowledgeText, historyMessages, userQuestion, maxChars: MAX_CHARS })
	const last = messages[messages.length - 1]
	const historyText = messages.map((message) => message.content).join('\n')

	record('本轮提问完整保留', last.role === 'user' && last.content === userQuestion, `提问 ${userQuestion.length} 字一字未动`)
	record('总字符数不超预算', meta.totalChars <= MAX_CHARS, `${meta.totalChars} / ${MAX_CHARS} 字符`)
	record('最早的成对历史被裁掉', meta.droppedHistoryPairs > 0 && !historyText.includes('第 1 轮提问'), `成对丢弃 ${meta.droppedHistoryPairs} 轮历史`)
	record('知识库被截断并留痕', meta.knowledgeTruncated && messages[0].content.includes(TRUNC_MARK), `资料截到 ${messages[0].content.length} 字，末尾带「${TRUNC_MARK}」`)

	// 反例：最常见的偷懒写法 —— 把整段文本从头切一刀，切掉的正好是本轮提问
	const whole = [systemBase, knowledgeText, ...historyMessages.map((message) => message.content), userQuestion].join('\n')
	const naiveText = whole.slice(0, MAX_CHARS)
	record('偷懒的截头法把提问切没了', !naiveText.includes(userQuestion), `整段 slice(0, ${MAX_CHARS}) 后，提问一个字都没剩下`)

	console.log(`\n  正式版最后一条消息：${last.role} · ${last.content.slice(0, 24)}…`)
	console.log('  试着改坏一行：把 “- used” 删掉，资料就会把预算吃光，第 2 条立刻变 FAIL。')
	return checks
}

// 直接 `node labs-v3/05-prompt-budget.mjs` 时自己跑一遍；被 run.mjs 导入时只导出 run
if (import.meta.filename === process.argv[1]) await run()
