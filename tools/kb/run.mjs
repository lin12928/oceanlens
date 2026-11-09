/**
 * 知识库流水线总入口。
 *
 *   node tools/kb/run.mjs                 # 全流程，跳过已有缓存
 *   node tools/kb/run.mjs --ids 1,2,3     # 只跑指定物种（试跑用）
 *   node tools/kb/run.mjs --force         # 忽略缓存重跑
 *   node tools/kb/run.mjs --steps 3b,4,5  # 只跑指定步骤
 *
 * 每一步的结果都在 tools/kb/cache/，删掉 cache/ 即可从头复跑。
 */
import { readSpeciesCsv } from './lib/data.mjs'
import { runStep1 } from './steps/1-gbif.mjs'
import { runStep2 } from './steps/2-sources.mjs'
import { runStep2b } from './steps/2b-numeric.mjs'
import { runStep2c } from './steps/2c-media-alt.mjs'
import { runStep2b } from './steps/2b-numeric.mjs'
import { runStep3 } from './steps/3-llm.mjs'
import { runStep3b } from './steps/3b-stats.mjs'
import { runStep4 } from './steps/4-media.mjs'
import { writeSeed } from './steps/5-build.mjs'
import { validate, writeReport } from './validate.mjs'

function argValue(name, fallback = '') {
	const index = process.argv.indexOf('--' + name)
	if (index < 0) return fallback
	const next = process.argv[index + 1]
	return next && !next.startsWith('--') ? next : 'true'
}

const ids = argValue('ids')
	.split(',')
	.map((item) => Number(item.trim()))
	.filter(Boolean)
const force = process.argv.includes('--force')
// 3b（按 id 回填指标的实验步骤）默认不跑：它会用旧 mock 数据按 id 覆盖，串物种风险见 report.md
const stepsArg = argValue('steps', '1,2,2b,2c,3,4,5,validate')
const steps = new Set(stepsArg.split(',').map((item) => item.trim()))

async function main() {
	const all = readSpeciesCsv()
	const target = ids.length ? all.filter((item) => ids.includes(item.id)) : all
	console.log('目标物种：' + target.length + ' 种；步骤：' + Array.from(steps).join(' → ') + (force ? '（忽略缓存）' : ''))

	if (steps.has('1')) {
		console.log('\n=== 步骤 1：GBIF 核对 ===')
		const { failed } = await runStep1(target, { force })
		if (failed.length) console.log('步骤 1 有 ' + failed.length + ' 条未通过，后续步骤会跳过它们')
	}
	if (steps.has('2')) {
		console.log('\n=== 步骤 2：抓资料 ===')
		const { failed } = await runStep2(target, { force })
		if (failed.length) console.log('步骤 2 有 ' + failed.length + ' 条失败')
	}
	if (steps.has('2b')) {
		console.log('\n=== 步骤 2b：Wikidata/文本数量声明 ===')
		await runStep2b(target, { force })
	}

	if (steps.has('2c')) {
		console.log('\n=== 步骤 2c：Commons 缺图时从 GBIF occurrence 找备用图 ===')
		await runStep2c(target, { force: false })
	}
	if (steps.has('3')) {
		console.log('\n=== 步骤 3：大模型改写 ===')
		const { failed } = await runStep3(target, { force })
		if (failed.length) console.log('步骤 3 有 ' + failed.length + ' 条失败')
	}
	if (steps.has('3b')) {
		console.log('\n=== 步骤 3b：大模型补齐指标 ===')
		await runStep3b(target, { force })
	}
	if (steps.has('4')) {
		console.log('\n=== 步骤 4：配图 ===')
		await runStep4(target, { force })
	}
	if (steps.has('5')) {
		console.log('\n=== 步骤 5：拼装产物 ===')
		writeSeed(all)
	}
	if (steps.has('validate')) {
		console.log('\n=== 校验 ===')
		const result = validate(undefined, { partial: process.argv.includes('--partial') })
		const file = writeReport(result)
		console.log('错误 ' + result.errors.length + '，警告 ' + result.warnings.length + '，自动修正 ' + result.fixes.length)
		console.log('报告：' + file)
		if (result.errors.length) {
			for (const text of result.errors.slice(0, 20)) console.log('   ✗ ' + text)
			if (!process.argv.includes('--partial')) process.exitCode = 1
		}
	}
}

main().catch((error) => {
	console.error('流水线异常：' + (error && error.stack ? error.stack : error))
	process.exitCode = 1
})