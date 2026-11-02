<template>
	<view class="cxk-nav" :class="[theme, { transparent: transparent }]" :style="{ paddingTop: statusBarHeight + 'px' }">
		<view class="nav-inner">
			<view class="nav-side" @click="handleBack">
				<text v-if="showBack" class="nav-back">‹</text>
			</view>
			<view class="nav-title">{{ title }}</view>
			<view class="nav-side nav-right">
				<slot name="right"></slot>
			</view>
		</view>
	</view>
</template>

<script>
	import { HOME_PAGE } from '@/config/app.js'

	export default {
		name: 'cxk-navbar',
		props: {
			title: {
				type: String,
				default: ''
			},
			showBack: {
				type: Boolean,
				default: true
			},
			transparent: {
				type: Boolean,
				default: false
			},
			theme: {
				type: String,
				default: 'dark'
			}
		},
		data() {
			return {
				statusBarHeight: uni.getSystemInfoSync().statusBarHeight || 0
			}
		},
		methods: {
			handleBack() {
				const pages = getCurrentPages()
				if (pages.length > 1) {
					uni.navigateBack({ delta: 1 })
					return
				}
				uni.reLaunch({ url: HOME_PAGE })
			}
		}
	}
</script>

<style scoped>
	.cxk-nav {
		position: relative;
		z-index: 20;
		background-color: #1A4B5C;
	}

	.cxk-nav.transparent {
		background-color: transparent;
	}

	.nav-inner {
		display: flex;
		align-items: center;
		height: 88rpx;
		padding: 0 24rpx;
	}

	.nav-side {
		display: flex;
		align-items: center;
		width: 80rpx;
		min-height: 60rpx;
	}

	.nav-right {
		justify-content: flex-end;
	}

	.nav-back {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 64rpx;
		height: 64rpx;
		padding-bottom: 4rpx;
		border-radius: 50%;
		font-size: 40rpx;
		line-height: 1;
		font-weight: 300;
	}

	.nav-title {
		flex: 1;
		text-align: center;
		font-size: 34rpx;
		font-weight: 600;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.theme-dark .nav-back {
		color: #14304A;
		background-color: rgba(20, 48, 74, 0.08);
	}

	.theme-dark .nav-title {
		color: #14304A;
	}

	.theme-light .nav-back {
		color: #FFFFFF;
		background-color: rgba(255, 255, 255, 0.18);
	}

	.theme-light .nav-title {
		color: #FFFFFF;
	}
</style>
