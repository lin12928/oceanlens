/**
 * 防抖：连续调用只在停下来 wait 毫秒后执行一次。
 * 返回的函数带 cancel()，页面 onHide / onUnload 里必须调用，
 * 否则页面销毁后计时器还在，回来时会多搜一次。
 */
export function debounce(fn, wait = 300) {
	if (typeof fn !== 'function') {
		throw new TypeError('debounce 需要传入函数')
	}
	const delay = Number(wait) >= 0 ? Number(wait) : 300

	let timer = null
	let lastArgs = []

	function run() {
		timer = null
		fn.apply(null, lastArgs)
	}

	function debounced() {
		lastArgs = Array.prototype.slice.call(arguments)
		if (timer !== null) clearTimeout(timer)
		timer = setTimeout(run, delay)
	}

	/** 取消还没触发的那次调用 */
	debounced.cancel = function () {
		if (timer !== null) clearTimeout(timer)
		timer = null
		lastArgs = []
	}

	/** 是否还有一次等待中的调用 */
	debounced.pending = function () {
		return timer !== null
	}

	return debounced
}
