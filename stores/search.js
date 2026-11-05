import { defineStore } from 'pinia'

/**
 * 首页搜索 → 物种百科 tab 的关键词中转。
 * switchTab 不能带 query，所以首页先写这里，list 页 onShow 时取走。
 */
export const useSearchStore = defineStore('search', {
	state: () => ({
		pendingKeyword: ''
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
		}
	}
})

export default useSearchStore
