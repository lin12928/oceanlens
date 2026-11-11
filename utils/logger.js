/**
 * 前端统一错误日志出口。
 *
 * 期末要求（N1）前端源码里不能留控制台打印与断点语句，但 throw 之外的问题又需要留痕排查，
 * 所以这里做一个只进内存的轻量环形缓冲：保留最近 50 条异常摘要，
 * 生产环境不向控制台刷屏，需要时用 getRecentLogs() 取出来看。
 *
 * 刻意不引用任何控制台输出 API：一是源码层面保证「零控制台调用」，二是避免线上刷屏。
 * 参数只接受「标签 + 异常/摘要」，不接收任意对象，避免把用户数据写进缓冲。
 */

/** 最多保留多少条：内存占用固定，长时间使用也不会涨 */
const MAX_LOGS = 50

/** 单条摘要的最大长度，防止超长堆栈把缓冲撑爆 */
const MAX_MESSAGE = 300

const buffer = []

function toMessage(error) {
	if (!error) return ''
	if (typeof error === 'string') return error.slice(0, MAX_MESSAGE)
	if (error.message) return String(error.message).slice(0, MAX_MESSAGE)
	try {
		return String(error).slice(0, MAX_MESSAGE)
	} catch (e) {
		return '无法序列化的错误'
	}
}

function record(level, tag, error) {
	const message = toMessage(error)
	if (!message) return
	buffer.push({
		level: level,
		tag: String(tag || ''),
		message: message,
		time: Date.now()
	})
	if (buffer.length > MAX_LOGS) buffer.shift()
}

/** 记录一条警告：业务可继续，但这次操作没成功 */
export function logWarn(tag, error) {
	record('warn', tag, error)
}

/** 记录一条错误：需要关注，通常意味着功能降级 */
export function logError(tag, error) {
	record('error', tag, error)
}

/** 取最近日志的副本，调用方改动不会影响缓冲 */
export function getRecentLogs() {
	return buffer.slice()
}

/** 清空日志，登录/登出等场景可主动重置 */
export function clearLogs() {
	buffer.length = 0
}

export default { logWarn, logError, getRecentLogs, clearLogs }
