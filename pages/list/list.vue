<template>
	<view class="content">
		<view class="top-bar">
			<view class="search-box">
				<input class="search-input" type="text" placeholder="搜索物种名称，如：海豚" v-model="searchText"
					confirm-type="search" @confirm="handleSearch" />
				<view class="search-btn" @click="handleSearch">搜索</view>
			</view>
			<view class="chat-entry" @click="goToChat">
				<text class="chat-entry-icon">💬</text>
				<text class="chat-entry-text">AI问答</text>
			</view>
			<view class="toggle-btn" @click="toggleView">
				<text v-if="!isListView">📄</text>
				<text v-else>🔲</text>
			</view>
		</view>

		<view class="card-list-header">
			<view>物种列表</view>
			<view>共{{ total }}种</view>
		</view>

		<view class="card-list" :class="isListView ? 'list-view' : 'grid-view'">
			<view class="card" :class="!isListView ? 'card-style-' + (index % 3) : ''" v-for="(item, index) in list"
				:key="item.id" @click="goToDetail(item)">

				<!-- 网格模式 -->
				<template v-if="!isListView">
					<view class="hot-tag" v-if="item.isHot">热点</view>
					<image class="grid-img" :src="item.image" mode="aspectFill"></image>
					<view class="card-name">{{ item.name }}</view>
					<view class="card-desc">{{ item.category }}</view>
				</template>

				<!-- 列表模式 -->
				<template v-else>
					<view class="list-left">
						<image class="list-img" :src="item.image" mode="aspectFill"></image>
					</view>
					<view class="list-right">
						<view class="list-title-row">
							<text class="card-name">{{ item.name }}</text>
							<text class="hot-tag" v-if="item.isHot">热点</text>
							<text class="category-tag">{{ item.category }}</text>
						</view>
						<view class="card-desc">{{ item.desc }}</view>
					</view>
				</template>
			</view>
		</view>

		<view class="load-more" v-if="isLoading">加载中...</view>
		<view class="empty" v-else-if="!list.length">没有找到「{{ keyword }}」相关物种</view>
		<view class="load-more" v-else-if="!hasMore">没有更多了~</view>
	</view>
</template>

<script>
	import { fetchSpeciesList } from '@/api/species.js'
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { useSearchStore } from '@/stores/search.js'

	export default {
		setup() {
			return { searchStore: useSearchStore() }
		},
		data() {
			return {
				list: [],
				total: 0,
				searchText: '',
				keyword: '',
				page: 1,
				pageSize: 10,
				isLoading: false,
				hasMore: true,
				isListView: false,
				// 首次进入才自动加载，从别的 tab 切回来不重复请求
				loaded: false
			}
		},
		onLoad(options) {
			const query = options || {}
			if (query.keyword) {
				try {
					this.keyword = decodeURIComponent(query.keyword)
				} catch (e) {
					this.keyword = query.keyword
				}
				this.searchText = this.keyword
			}
		},
		onShow() {
			// 首页搜索走的是 switchTab，带不了 query，关键词从 search store 取
			const pending = this.searchStore.consume()
			if (pending) {
				this.keyword = pending
				this.searchText = pending
				this.loaded = true
				this.reload()
				return
			}
			if (!this.loaded) {
				this.loaded = true
				this.loadMoreData()
			}
		},
		async onPullDownRefresh() {
			try {
				await this.reload()
			} finally {
				uni.stopPullDownRefresh()
			}
		},
		onReachBottom() {
			if (!this.hasMore || this.isLoading) return
			this.loadMoreData()
		},
		methods: {
			goToChat() {
				go(ROUTES.CHAT)
			},
			toggleView() {
				this.isListView = !this.isListView
			},
			goToDetail(item) {
				go(ROUTES.DETAIL + '?id=' + item.id)
			},
			async reload() {
				this.page = 1
				this.list = []
				this.hasMore = true
				await this.loadMoreData()
			},
			handleSearch() {
				this.keyword = this.searchText.trim()
				this.reload()
			},
			async loadMoreData() {
				if (this.isLoading) return
				this.isLoading = true
				try {
					const res = await fetchSpeciesList(this.page, this.pageSize, this.keyword)
					this.list = [...this.list, ...res.data]
					this.total = res.total
					this.hasMore = res.hasMore
					if (this.hasMore) this.page++
				} catch (error) {
					console.error('请求失败', error)
					uni.showToast({ title: '加载失败，请下拉重试', icon: 'none' })
				} finally {
					this.isLoading = false
				}
			}
		}
	}
</script>

<style scoped>
	.content {
		padding: 20rpx;
		padding-bottom: 50rpx;
	}

	.top-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 15rpx;
		margin-bottom: 20rpx;
	}

	.search-box {
		flex: 1;
		display: flex;
		align-items: center;
		background-color: #f5f5f5;
		border-radius: 40rpx;
		padding: 10rpx 20rpx;
	}

	.search-input {
		flex: 1;
		height: 60rpx;
		font-size: 28rpx;
	}

	.search-btn {
		color: #007aff;
		font-size: 28rpx;
		padding: 0 10rpx;
	}

	/* AI 问答入口按钮 */
	.chat-entry {
		display: flex;
		align-items: center;
		height: 70rpx;
		padding: 0 20rpx;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		border-radius: 35rpx;
		box-shadow: 0 4rpx 12rpx rgba(14, 140, 158, 0.25);
	}

	.chat-entry-icon {
		font-size: 26rpx;
		margin-right: 6rpx;
	}

	.chat-entry-text {
		font-size: 24rpx;
		font-weight: bold;
		color: #ffffff;
	}

	.toggle-btn {
		width: 70rpx;
		height: 70rpx;
		background-color: #eef2f7;
		border-radius: 50%;
		display: flex;
		justify-content: center;
		align-items: center;
		font-size: 34rpx;
	}

	.card-list-header {
		display: flex;
		justify-content: space-between;
		padding: 20rpx 10rpx;
		font-size: 32rpx;
	}

	/* ==================== 网格布局 ==================== */
	.grid-view {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 20rpx;
	}

	.grid-view .card {
		box-sizing: border-box;
		border-radius: 10rpx;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 25rpx 5rpx;
		min-height: 240rpx;
		position: relative;
	}

	.grid-view .emoji {
		font-size: 60rpx;
		margin: 10rpx 0;
	}

	.grid-view .card-name {
		font-size: 26rpx;
		font-weight: bold;
		text-align: center;
	}

	/* ==================== 列表布局 ==================== */
	.list-view {
		display: flex;
		flex-direction: column;
		gap: 20rpx;
	}

	.list-view .card {
		display: flex;
		flex-direction: row;
		align-items: center;
		padding: 25rpx;
		border-radius: 16rpx;
		position: relative;
		background-color: #ffffff;
		box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.05); /* 让列表有卡片感 */
	}

	.list-view .list-left {
		margin-right: 25rpx;
	}

	.list-view .emoji {
		font-size: 80rpx;
	}

	.list-view .list-right {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
	}

	.list-title-row {
		display: flex;
		align-items: center;
		margin-bottom: 10rpx;
	}

	.list-view .card-name {
		font-size: 32rpx;
		font-weight: bold;
		margin-right: 15rpx;
	}

	.category-tag {
		font-size: 20rpx;
		color: #3b82f6;
		background-color: #dbeafe;
		padding: 2rpx 12rpx;
		border-radius: 10rpx;
	}

	.list-view .card-desc {
		font-size: 24rpx;
		color: #666;
		line-height: 1.4;
	}

	/* ==================== 通用样式 ==================== */
	.hot-tag {
		position: absolute;
		top: 6rpx;
		left: 6rpx;
		font-size: 20rpx;
		color: red;
	}

	.list-view .hot-tag {
		position: static;
		margin-right: 15rpx;
		font-size: 20rpx;
		background-color: #ffeded;
		padding: 2rpx 10rpx;
		border-radius: 6rpx;
	}

	.card-style-0 { background-color: #f0f8ff; border: 1rpx solid #b3d8ff; }
	.card-style-1 { background-color: #fff0f6; border: 1rpx solid #ffb3c6; }
	.card-style-2 { background-color: #f6ffed; border: 1rpx solid #b7eb8f; }

	.load-more {
		text-align: center;
		font-size: 24rpx;
		color: #999;
		padding: 20rpx 0;
	}

	.empty {
		padding: 100rpx 0;
		text-align: center;
		font-size: 26rpx;
		color: #999;
	}
		.grid-img {
			width: 100rpx;
			height: 100rpx;
			border-radius: 50%; /* 圆形图片，美观 */
			margin: 10rpx 0;
		}
		.list-img {
			width: 120rpx;
			height: 120rpx;
			border-radius: 16rpx;
		}
</style>
