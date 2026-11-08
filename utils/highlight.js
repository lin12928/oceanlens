/**
 * 搜索关键词高亮。
 *
 * rich-text 的 nodes 走的是 HTML 字符串，不经过 Vue 模板转义，
 * 所以先把原文按关键词切段、每段单独做 HTML 转义，再给命中段包 <span>，
 * 这样既不会注入，也不会出现"关键词里带 < > & 时把标签拼坏"的问题。
 */
const HL_STYLE = 'color:#F2695A;font-weight:600;'

/** 转义 HTML 特殊字符，只用于拼 rich-text 的 HTML 片段 */
export function escapeHtml(text) {
	return String(text === undefined || text === null ? '' : text)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;')
}

/** 转义正则元字符，用户输入 `.*` `(` `[` `\` 时只当普通字符 */
export function escapeRegExp(text) {
	return String(text === undefined || text === null ? '' : text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 返回可直接喂给 <rich-text :nodes="..."> 的 HTML 字符串。
 * keyword 为空时等同于 escapeHtml。
 */
export function highlight(text, keyword) {
	const raw = String(text === undefined || text === null ? '' : text)
	const key = String(keyword === undefined || keyword === null ? '' : keyword).trim()
	if (!key) return escapeHtml(raw)

	// split 带捕获组时，奇数下标就是命中片段
	const parts = raw.split(new RegExp('(' + escapeRegExp(key) + ')', 'gi'))
	return parts
		.map((part, index) => {
			const safe = escapeHtml(part)
			return index % 2 === 1 && part ? '<span style="' + HL_STYLE + '">' + safe + '</span>' : safe
		})
		.join('')
}
