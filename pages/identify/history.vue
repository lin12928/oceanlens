<template>
	<view class="history-container">
		<view class="header">
			<view class="header-title">识别历史记录</view>
			<view class="header-clear" v-if="historyList.length" @click="clearAll">清空</view>
		</view>

		<view v-if="historyList.length === 0" class="empty-state">
			<text class="empty-icon">📭</text>
			<text class="empty-text">暂无历史记录，去拍一张吧！</text>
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
				<view class="delete-btn" @click="deleteRecord(item.id)">删除</view>
			</view>
		</view>

		<view class="student-id">学号：{{ studentId }}</view>
	</view>
</template>

<script>
	import { APP_INFO } from '@/config/app.js'

	export default {
		data() {
			return {
				studentId: APP_INFO.studentId,
				historyList: []
			}
		},
		onShow() {
			this.historyList = this.normalizeHistory(uni.getStorageSync('recognize_history'))
		},
		methods: {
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
				if (changed) this.persist(list)
				return list
			},

			persist(list) {
				try {
					uni.setStorageSync('recognize_history', list)
				} catch (err) {
					console.warn('历史数据写入失败', err)
				}
			},

			// 图片源回退链：缩略图 -> 原图 base64 -> 非 blob 的本地路径
			getImageSrc(item) {
				if (!item) return ''
				if (item.thumb) return item.thumb
				if (item.base64Data) return item.base64Data
				const src = item.imagePath || ''
				return src.indexOf('blob:') === 0 ? '' : src
			},

			// 图片加载失败时清掉失效源并回写，避免下次进入继续裂图
			onImageError(item) {
				if (!item) return
				if (item.thumb) item.thumb = ''
				else if (item.base64Data) item.base64Data = ''
				else item.imagePath = ''
				this.persist(this.historyList)
			},

			previewImage(item) {
				const urls = this.historyList.map(x => this.getImageSrc(x)).filter(Boolean)
				if (urls.length === 0) {
					uni.showToast({ title: '图片已失效，无法预览', icon: 'none' })
					return
				}
				uni.previewImage({ current: this.getImageSrc(item) || urls[0], urls: urls })
			},

			deleteRecord(id) {
				uni.showModal({
					title: '提示',
					content: '确定要删除这条记录吗？',
					success: (res) => {
						if (!res.confirm) return
						this.historyList = this.historyList.filter(item => item.id !== id)
						this.persist(this.historyList)
						uni.showToast({ title: '已删除', icon: 'success' })
					}
				})
			},

			clearAll() {
				uni.showModal({
					title: '清空历史',
					content: '将删除全部识别历史（不影响账号与收藏），确定继续吗？',
					confirmText: '清空',
					success: (res) => {
						if (!res.confirm) return
						this.historyList = []
						this.persist([])
						uni.showToast({ title: '已清空', icon: 'success' })
					}
				})
			},

			goIdentify() {
				uni.navigateTo({ url: '/pages/identify/identify' })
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

	.header-clear {
		padding: 8rpx 24rpx;
		font-size: 24rpx;
		color: #E86A5E;
		border: 2rpx solid rgba(232, 106, 94, 0.4);
		border-radius: 30rpx;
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
