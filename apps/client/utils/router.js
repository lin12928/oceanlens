import { ROUTES, isTabPage } from '@/config/routes.js'

/**
 * 统一页面跳转出口。
 * tabBar 页只能 switchTab 且不能带参数，其余页面才走 navigateTo / redirectTo，
 * 页面里就不用各自判断了。
 */

/** tabBar 页丢掉 ? 之后的 query，避免 switchTab 报参数错误 */
function stripQuery(url) {
	const raw = String(url || '')
	const index = raw.indexOf('?')
	return index < 0 ? raw : raw.slice(0, index)
}

/** 页面栈上限：小程序最多 10 层，到第 9 层就改用 redirectTo，避免下一次 navigateTo 静默失败 */
const MAX_STACK = 9

/** 当前页面栈深度；非页面环境（如工具函数单测）返回 0 */
function stackDepth() {
	const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
	return Array.isArray(pages) ? pages.length : 0
}

/** 普通跳转：tab 页 switchTab，其他 navigateTo；栈太深时自动改 redirectTo */
export function go(url) {
	if (isTabPage(url)) {
		uni.switchTab({ url: stripQuery(url) })
		return
	}
	// 详情页的「相似物种」可以一路点下去，栈满 9 层后 navigateTo 会直接失败且无回调
	if (stackDepth() >= MAX_STACK) {
		uni.redirectTo({ url: url })
		return
	}
	uni.navigateTo({ url: url })
}

/** 替换当前页：tab 页 switchTab，其他 redirectTo */
export function redirect(url) {
	if (isTabPage(url)) {
		uni.switchTab({ url: stripQuery(url) })
		return
	}
	uni.redirectTo({ url: url })
}

/**
 * 返回上一页；没有上一页时落到 fallback。
 * fallback 是 tab 页用 switchTab，非 tab 页用 reLaunch（此时 navigateTo 会留下空栈）。
 */
export function back(fallback = ROUTES.HOME) {
	const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
	if (pages.length > 1) {
		uni.navigateBack({ delta: 1 })
		return
	}
	if (isTabPage(fallback)) {
		uni.switchTab({ url: stripQuery(fallback) })
		return
	}
	uni.reLaunch({ url: fallback })
}
