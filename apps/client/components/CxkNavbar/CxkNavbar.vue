<template>
	<view class="cxk-nav" :class="['theme-' + theme, { transparent: transparent, 'is-sticky': !transparent }]" :style="{ paddingTop: safeTopStyle }">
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
	import { back } from '@/utils/router.js'

	function detectStatusBarHeight() {
		let h = 0
		try {
			const info = uni.getSystemInfoSync()
			if (info && Number(info.statusBarHeight) > 0) h = Number(info.statusBarHeight)
		} catch (e) {}
		// #ifdef APP-PLUS
		try {
			if (typeof plus !== 'undefined' && plus.navigator && typeof plus.navigator.getStatusbarHeight === 'function') {
				const ph = Number(plus.navigator.getStatusbarHeight())
				if (ph > h) h = ph
			}
		} catch (e) {}
		// #endif
		return h
	}

	export default {
		name: 'CxkNavbar',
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
				statusBarHeight: detectStatusBarHeight()
			}
		},
		computed: {
			safeTopStyle() {
				if (this.statusBarHeight > 0) return this.statusBarHeight + 'px'
				return 'var(--status-bar-height, 0px)'
			}
		},
		methods: {
			handleBack() {
				back()
			}
		}
	}
</script>

<style scoped>
	.cxk-nav {
		position: relative;
		z-index: 60;
		background-color: var(--cxk-nav-bg, #f3f9fc);
		border-bottom: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
	}

	/* 非透明导航栏吸顶固定，确保 Android 下滑浏览时内容永不冲撞系统状态栏时间与电量图标 */
	.cxk-nav.is-sticky {
		position: sticky;
		top: 0;
	}

	.cxk-nav.transparent {
		background-color: transparent;
		border-bottom-color: transparent;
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
		font-family: var(--cxk-font-display);
		font-size: 34rpx;
		font-weight: 600;
		letter-spacing: 1rpx;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	/*
	 * theme-dark 表示"浅色导航底上的深色文字"。
	 * 这里吃 --cxk-nav-text / --cxk-accent-soft，abyss 暗夜主题下会自动变成
	 * 荧光青白字 + 深色胶囊，不用给每个页面单独写暗色补丁。
	 */
	.theme-dark .nav-back {
		color: var(--cxk-nav-text, #0f2942);
		background-color: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
	}

	.theme-dark .nav-title {
		color: var(--cxk-nav-text, #0f2942);
	}

	/* theme-light 用于压在深色大图头图上的导航，必须固定白字，不能跟主题走 */
	.theme-light .nav-back {
		color: #FFFFFF;
		background-color: rgba(255, 255, 255, 0.18);
	}

	.theme-light .nav-title {
		color: #FFFFFF;
	}
</style>
