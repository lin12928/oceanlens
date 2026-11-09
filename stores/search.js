import { defineStore } from 'pinia'

/**
 * 首页 → 物种百科 tab 的参数中转。
 *
 * switchTab 不能带 query，所以跳转前先把参数写进 store，list 页 onShow 时取走：
 *   - pendingKeyword / setPending / consume：老的纯关键词链路，保持不变；
 *   - pendingFilter / setPendingFilter / consumeFilter：整组筛选条件
 *     （关键词、类群、福建沿海、保护等级、生境），
 *     首页的"福建沿海专题""四生境探索"和类群入口用它把筛选状态带过去。
 */
const EMPTY_FILTER = { keyword: '', group: '', local: false, iucn: '', zone: '' }

/** 只保留有值的字段，避免把 undefined 带进页面判断 */
function normalizeFilter(filter) {
	const source = filter || {}
	const next = {
		keyword: String(source.keyword || '').trim(),
		group: String(source.group || '').trim(),
		local: source.local === true,
		iucn: String(source.iucn || '').trim().toUpperCase(),
		zone: String(source.zone || '').trim()
	}
	return next
}

export const useSearchStore = defineStore('search', {
	state: () => ({
		pendingKeyword: '',
		pendingFilter: Object.assign({}, EMPTY_FILTER)
	}),
	actions: {
		setPending(keyword) {
			this.pendingKeyword = String(keyword || '').trim()
		},

		/** 返回并清空，保证同一关键词只被消费一次 */
		consume() {
			const keyword = this.pendingKeyword
			this.pendingKeyword = ''
			return keyword
		},

		setPendingFilter(filter) {
			const next = normalizeFilter(filter)
			this.pendingFilter = next
			// 关键词同时写一份到老字段，兼容只读 pendingKeyword 的调用方
			if (next.keyword) this.pendingKeyword = next.keyword
		},

		/** 取走并清空整组筛选条件；没有待处理条件时返回 null，页面据此决定要不要重载 */
		consumeFilter() {
			const filter = this.pendingFilter
			const hasValue = filter && (filter.keyword || filter.group || filter.local || filter.iucn || filter.zone)
			this.pendingFilter = Object.assign({}, EMPTY_FILTER)
			if (filter && filter.keyword) this.pendingKeyword = ''
			return hasValue ? Object.assign({}, filter) : null
		}
	}
})

export default useSearchStore
