<template>
	<view class="empty-state">
		<image class="empty-icon" :src="icon" mode="aspectFit"></image>
		<view class="empty-title" v-if="title">{{ title }}</view>
		<view class="empty-desc" v-if="description">{{ description }}</view>
		<view class="empty-action" v-if="actionText" @click="handleAction">{{ actionText }}</view>
	</view>
</template>

<script>
	/**
	 * 统一空态：图标 + 标题 + 说明 + 可选操作按钮。
	 * 页面只负责传文案，样式与间距全站一致，避免每个页面各写一套。
	 */
	export default {
		name: 'EmptyState',
		props: {
			icon: { type: String, default: '/static/icons/empty-ocean.svg' },
			title: { type: String, default: '这里什么都没有' },
			description: { type: String, default: '' },
			actionText: { type: String, default: '' }
		},
		methods: {
			handleAction() {
				this.$emit('action')
			}
		}
	}
</script>

<style scoped>
	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 90rpx 40rpx;
	}

	.empty-icon {
		width: 168rpx;
		height: 168rpx;
		opacity: 0.9;
		margin-bottom: 24rpx;
	}

	.empty-title {
		font-size: 30rpx;
		font-weight: 600;
		color: var(--cxk-text-main, #0f2942);
		margin-bottom: 12rpx;
		text-align: center;
	}

	.empty-desc {
		font-size: 24rpx;
		line-height: 1.6;
		color: var(--cxk-text-muted, #647d96);
		text-align: center;
		max-width: 520rpx;
	}

	/* 主行动按钮：底色跟主题强调色，暗夜主题下同样是青蓝而不是突兀的亮色块 */
	.empty-action {
		margin-top: 32rpx;
		padding: 16rpx 44rpx;
		border-radius: 999rpx;
		background: var(--cxk-chip-active-bg, linear-gradient(135deg, #0e7490 0%, #0284c7 100%));
		color: var(--cxk-chip-active-text, #ffffff);
		font-size: 26rpx;
		font-weight: 600;
		box-shadow: 0 8rpx 22rpx rgba(14, 140, 158, 0.28);
	}

	.empty-action:active {
		opacity: 0.86;
	}
</style>
