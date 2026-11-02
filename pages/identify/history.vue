<template>
	<view class="history-container">
		<view class="header">识别历史记录</view>

		<view v-if="historyList.length === 0" class="empty-state">
			<text class="empty-icon">📭</text>
			<text class="empty-text">暂无历史记录，去拍一张吧！</text>
		</view>

		<view v-else class="history-list">
			<view class="history-item" v-for="item in historyList" :key="item.id">
				<image v-if="getImageSrc(item)" class="history-img" :src="getImageSrc(item)" mode="aspectFill"
					@click="previewImage(item)" @error="onImageError(item)"></image>
				<view v-else class="history-img history-img--empty"><text class="empty-thumb">🖼️</text></view>
				<view class="history-info">
					<view class="history-time">📅 {{ item.time }}</view>
					<view class="history-status" v-if="!getImageSrc(item)">❌ 图片已失效</view>
					<view class="history-status" v-else-if="item.base64Data">✅ 已编码，待识别</view>
					<view class="history-status pending" v-else>💾 仅存缩略图</view>
				</view>
				<view class="delete-btn" @click="deleteRecord(item.id)">删除</view>
			</view>
		</view>
				<!-- 底部学号信息 -->
				<view class="student-id">
					学号：2502580009
				</view>
			</view>
</template>

<script>
	export default {
		data() {
			return { historyList: [] }
		},
		onShow() {
			this.historyList = this.normalizeHistory(uni.getStorageSync('recognize_history'));
		},
		methods: {
			// 存量迁移：抹掉历史遗留的 blob: 死链（这类地址刷新后必然失效）
			normalizeHistory(raw) {
				if (!Array.isArray(raw)) return [];
				let changed = false;
				const list = raw.map(item => {
					const src = (item && item.imagePath) || '';
					if (src.indexOf('blob:') === 0) {
						changed = true;
						return Object.assign({}, item, { imagePath: '' });
					}
					return item;
				});
				if (changed) {
					try { uni.setStorageSync('recognize_history', list); } catch (err) { console.warn('历史数据迁移写入失败', err); }
				}
				return list;
			},

			// 图片源回退链：缩略图 -> 原图 base64 -> 非 blob 的本地路径
			getImageSrc(item) {
				if (!item) return '';
				if (item.thumb) return item.thumb;
				if (item.base64Data) return item.base64Data;
				const src = item.imagePath || '';
				return src.indexOf('blob:') === 0 ? '' : src;
			},

			// 图片加载失败时清掉失效源，自动降级到下一级
			onImageError(item) {
				if (!item) return;
				if (item.thumb) { item.thumb = ''; return; }
				item.base64Data = '';
				item.imagePath = '';
			},

			previewImage(item) {
				const urls = this.historyList.map(x => this.getImageSrc(x)).filter(Boolean);
				if (urls.length === 0) {
					uni.showToast({ title: '图片已失效，无法预览', icon: 'none' });
					return;
				}
				uni.previewImage({ current: this.getImageSrc(item) || urls[0], urls: urls });
			},
			deleteRecord(id) {
				uni.showModal({
					title: '提示',
					content: '确定要删除这条记录吗？',
					success: (res) => {
						if (res.confirm) {
							this.historyList = this.historyList.filter(item => item.id !== id);
							uni.setStorageSync('recognize_history', this.historyList);
							uni.showToast({ title: '已删除', icon: 'success' });
						}
					}
				});
			}
		}
	}
</script>

<style scoped>
	.history-container { padding: 30rpx; background-color: #f4f7f9; min-height: 100vh; }
	.header { font-size: 36rpx; font-weight: bold; color: #1A4B5C; margin-bottom: 30rpx; }
	.empty-state { display: flex; flex-direction: column; align-items: center; margin-top: 200rpx; color: #999; }
	.empty-icon { font-size: 100rpx; margin-bottom: 20rpx; }
	.empty-text { font-size: 28rpx; }
	.history-list { display: flex; flex-direction: column; gap: 20rpx; }
	.history-item { display: flex; background-color: #fff; padding: 20rpx; border-radius: 16rpx; align-items: center; box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.03); }
	.history-img { width: 120rpx; height: 120rpx; border-radius: 12rpx; margin-right: 20rpx; }
	.history-img--empty { display: flex; align-items: center; justify-content: center; background-color: #eef2f7; }
	.empty-thumb { font-size: 44rpx; opacity: 0.6; }
	.history-info { flex: 1; }
	.history-time { font-size: 26rpx; color: #333; margin-bottom: 8rpx; }
	.history-status { font-size: 22rpx; color: #28a745; }
	.history-status.pending { color: #ffc107; }
		.student-id {
			text-align: center;
			font-size: 28rpx;
			font-weight: bold;
			color: #1A4B5C;
			margin-top: 60rpx;
			padding-bottom: 40rpx;
		}
	.delete-btn { font-size: 24rpx; color: #ff4d4f; padding: 10rpx 20rpx; border: 1rpx solid #ff4d4f; border-radius: 30rpx; }
</style>
