<template>
	<view class="history-container">
		<view class="header">
			<view class="header-title">识别历史记录</view>
			<view class="header-right">
				<text class="sync-badge" :class="'sync-' + syncState">{{ syncText }}</text>
				<view class="header-clear" v-if="historyList.length" @click="clearAll">清空</view>
			</view>
		</view>

		<view v-if="loading" class="loading-state">
			<text class="loading-text">正在同步云端记录…</text>
		</view>

		<view v-else-if="historyList.length === 0" class="empty-state">
			<text class="empty-icon">📭</text>
			<text class="empty-text">{{ emptyText }}</text>
			<view class="empty-btn" @click="goIdentify">去拍照识别</view>
		</view>

		<view v-else class="history-list">
			<view class="history-item" v-for="item in historyList" :key="item.id">
				<image v-if="getImageSrc(item)" class="history-img" :src="getImageSrc(item)" mode="aspectFill"
					@click="previewImage(item)" @error="onImageError(item)"></image>
				<view v-else class="history-img history-img--empty">
					<text class="empty-thumb">🖼️</text>
				</view>
				<view class="history-info">
					<view class="history-time">📅 {{ item.time }}</view>
					<view class="history-result" v-if="item.resultName">
						✅ 识别结果：{{ item.resultName }}
						<text v-if="item.resultScore">（{{ item.resultScore }}%）</text>
					</view>
					<view class="history-status" v-else-if="!getImageSrc(item)">❌ 图片已失效</view>
					<view class="history-status pending" v-else>💾 未记录识别结果</view>
				</view>
				<view class="delete-btn" @click="deleteRecord(item)">删除</view>
			</view>
		</view>

		<view class="student-id">学号：{{ studentId }}</view>
	</view>
</template>

<script>
	import { AUTH_MODE } from '@/config/app.js'
	import { APP_INFO } from '@/config/app.js'
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { useUserStore } from '@/stores/user.js'
	import {
		readLocalHistory,
		writeLocalHistory,
		fetchServerHistory,
		removeHistoryItem,
		clearHistory
	} from '@/utils/recognitions.js'
	import { toast } from '@/utils/toast.js'

	export default {
		setup() {
			return { userStore: useUserStore() }
		},
		data() {
			return {
				studentId: APP_INFO.studentId,
				historyList: [],
				loading: false,
				syncState: 'local', // local | cloud | fallback | guest
				serverMode: false
			}
		},
		computed: {
			syncText() {
				const map = {
					local: '仅本机',
					cloud: '云端同步',
					fallback: '云端不可用',
					guest: '未登录 · 仅本机'
				}
				return map[this.syncState] || '仅本机'
			},
			emptyText() {
				if (AUTH_MODE === 'http' && !this.userStore.isLogin) {
					return '暂无本机记录，登录后可同步云端历史'
				}
				return '暂无历史记录，去拍一张吧！'
			}
		},
		onShow() {
			this.loadHistory()
		},
		methods: {
			async loadHistory() {
				const httpMode = AUTH_MODE === 'http'
				const loggedIn = this.userStore.isLogin

				if (httpMode && loggedIn) {
					this.loading = true
					try {
						const list = await fetchServerHistory(20)
						this.historyList = list
						this.syncState = 'cloud'
						this.serverMode = true
					} catch (e) {
						console.warn('[history] 云端加载失败，回退本机:', e)
						this.historyList = this.normalizeHistory(readLocalHistory())
						this.syncState = 'fallback'
						this.serverMode = false
					} finally {
						this.loading = false
					}
					return
				}

				this.historyList = this.normalizeHistory(readLocalHistory())
				this.serverMode = false
				this.syncState = httpMode ? 'guest' : 'local'
			},

			// 存量迁移：抹掉历史遗留的 blob: 死链（这类地址刷新后必然失效）
			normalizeHistory(raw) {
				if (!Array.isArray(raw)) return []
				let changed = false
				const list = raw.map(item => {
					const src = (item && item.imagePath) || ''
					if (src.indexOf('blob:') === 0) {
						changed = true
						return Object.assign({}, item, { imagePath: '' })
					}
					return item
				})
				if (changed) writeLocalHistory(list)
				return list
			},

			// 图片源回退链：缩略图 -> 原图 base64 -> 非 blob 的本地路径
			getImageSrc(item) {
				if (!item) return ''
				if (item.thumb) return item.thumb
				if (item.base64Data) return item.base64Data
				const src = item.imagePath || ''
				return src.indexOf('blob:') === 0 ? '' : src
			},

			// 图片加载失败时清掉失效源；本机记录回写，云端记录只改内存
			onImageError(item) {
				if (!item) return
				if (item.thumb) item.thumb = ''
				else if (item.base64Data) item.base64Data = ''
				else item.imagePath = ''
				if (!item.serverId) writeLocalHistory(this.historyList)
			},

			previewImage(item) {
				const urls = this.historyList.map(x => this.getImageSrc(x)).filter(Boolean)
				if (urls.length === 0) {
					uni.showToast({ title: '图片已失效，无法预览', icon: 'none' })
					return
				}
				uni.previewImage({ current: this.getImageSrc(item) || urls[0], urls: urls })
			},

			deleteRecord(item) {
				uni.showModal({
					title: '提示',
					content: '确定要删除这条记录吗？',
					success: async (res) => {
						if (!res.confirm) return
						try {
							await removeHistoryItem(item)
							await this.loadHistory()
							toast('已删除', 'success')
						} catch (e) {
							toast((e && e.message) || '删除失败')
						}
					}
				})
			},

			clearAll() {
				uni.showModal({
					title: '清空历史',
					content: this.serverMode ? '将清空云端与本机全部识别历史，确定继续吗？' : '将删除本机全部识别历史，确定继续吗？',
					confirmText: '清空',
					success: async (res) => {
						if (!res.confirm) return
						try {
							await clearHistory(this.serverMode)
							await this.loadHistory()
							toast('已清空', 'success')
						} catch (e) {
							toast((e && e.message) || '清空失败')
						}
					}
				})
			},

			goIdentify() {
				go(ROUTES.IDENTIFY)
			}
		}
	}
</script>

<style scoped>
	.history-container {
		min-height: 100vh;
		padding: 30rpx;
		background-color: #F4F7F9;
	}

	.header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 30rpx;
	}

	.header-title {
		font-size: 36rpx;
		font-weight: bold;
		color: #1A4B5C;
	}

	.header-right {
		display: flex;
		align-items: center;
	}

	.sync-badge {
		margin-right: 16rpx;
		padding: 6rpx 14rpx;
		font-size: 20rpx;
		border-radius: 20rpx;
		color: #5B7280;
		background-color: #E8F0F2;
	}

	.sync-cloud {
		color: #0E8C9E;
		background-color: #E6F5F7;
	}

	.sync-fallback {
		color: #B26A00;
		background-color: #FFF3E0;
	}

	.sync-guest {
		color: #8EA3AC;
		background-color: #F1F5F7;
	}

	.header-clear {
		padding: 8rpx 24rpx;
		font-size: 24rpx;
		color: #E86A5E;
		border: 2rpx solid rgba(232, 106, 94, 0.4);
		border-radius: 30rpx;
	}

	.loading-state {
		display: flex;
		justify-content: center;
		padding: 160rpx 0;
	}

	.loading-text {
		font-size: 26rpx;
		color: #8EA3AC;
	}

	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		margin-top: 160rpx;
		color: #999999;
	}

	.empty-icon {
		margin-bottom: 20rpx;
		font-size: 100rpx;
	}

	.empty-text {
		font-size: 28rpx;
	}

	.empty-btn {
		margin-top: 36rpx;
		padding: 18rpx 44rpx;
		font-size: 26rpx;
		color: #FFFFFF;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		border-radius: 40rpx;
	}

	.history-list {
		display: flex;
		flex-direction: column;
		gap: 20rpx;
	}

	.history-item {
		display: flex;
		align-items: center;
		padding: 20rpx;
		background-color: #FFFFFF;
		border-radius: 16rpx;
		box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.03);
	}

	.history-img {
		width: 120rpx;
		height: 120rpx;
		margin-right: 20rpx;
		border-radius: 12rpx;
	}

	.history-img--empty {
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: #EEF2F7;
	}

	.empty-thumb {
		font-size: 44rpx;
		opacity: 0.6;
	}

	.history-info {
		flex: 1;
		min-width: 0;
	}

	.history-time {
		margin-bottom: 8rpx;
		font-size: 26rpx;
		color: #333333;
	}

	.history-result {
		font-size: 22rpx;
		line-height: 1.5;
		color: #1A7F37;
	}

	.history-status {
		font-size: 22rpx;
		color: #28A745;
	}

	.history-status.pending {
		color: #C79200;
	}

	.delete-btn {
		flex-shrink: 0;
		padding: 10rpx 20rpx;
		font-size: 24rpx;
		color: #FF4D4F;
		border: 1rpx solid #FF4D4F;
		border-radius: 30rpx;
	}

	.student-id {
		margin-top: 60rpx;
		padding-bottom: 40rpx;
		text-align: center;
		font-size: 28rpx;
		font-weight: bold;
		color: #1A4B5C;
	}
</style>
