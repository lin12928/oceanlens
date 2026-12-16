/**
 * 时间显示。
 * 历史、收藏列表共用一套规则：今天用相对时间，昨天和更早用绝对时间，
 * 避免每个页面各写一份格式化逻辑。
 */

function pad(value) {
	return value < 10 ? '0' + value : '' + value
}

/** 兼容时间戳、Date、以及旧数据里 toLocaleString() 出来的字符串 */
function toDate(value) {
	if (value === undefined || value === null || value === '') return null
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value

	const raw = String(value)
	if (/^\d+$/.test(raw)) {
		const fromStamp = new Date(Number(raw))
		return Number.isNaN(fromStamp.getTime()) ? null : fromStamp
	}

	const parsed = new Date(raw)
	return Number.isNaN(parsed.getTime()) ? null : parsed
}

function startOfDay(date) {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/**
 * 今天：刚刚 / N 分钟前 / N 小时前；
 * 昨天：昨天 HH:mm；
 * 更早（或时间异常）：YYYY-MM-DD HH:mm。
 */
export function formatRelative(value, now = Date.now()) {
	const date = toDate(value)
	if (!date) return ''

	const current = new Date(now)
	const nowStamp = current.getTime()
	const stamp = date.getTime()
	const dayStart = startOfDay(current)

	if (stamp >= dayStart) {
		const diff = nowStamp - stamp
		if (diff < 60 * 1000) return '刚刚'
		const minutes = Math.floor(diff / (60 * 1000))
		if (minutes < 60) return minutes + ' 分钟前'
		return Math.max(1, Math.floor(diff / (60 * 60 * 1000))) + ' 小时前'
	}

	if (stamp >= dayStart - 24 * 60 * 60 * 1000) {
		return '昨天 ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
	}

	return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
		' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}
