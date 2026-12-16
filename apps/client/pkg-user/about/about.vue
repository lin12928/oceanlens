<template>
	<view class="about-page">
		<CxkNavbar title="关于我们" theme="dark" />

		<view class="content">
			<view class="app-brand">
				<image class="app-logo" src="/static/app-icon.png" mode="aspectFit" />
				<view class="app-name">{{ appName }}</view>
				<view class="app-version">版本 v{{ version }}</view>
				<view class="app-tagline">从潮间带礁石、滨海飞羽到蔚蓝深海</view>
			</view>

			<view class="card">
				<view class="card-head">
					<text class="head-icon">🌊</text>
					<text class="head-title">应用简介</text>
				</view>
				<view class="card-body">
					<text class="desc-text">
						“观海识物”是一款聚焦海洋生物多样性科普与智能识别的跨端应用。图鉴全面涵盖海鱼鲸豚、潮间带藤壶与寄居蟹、珊瑚海葵、滨海湿地飞鸟及福建沿海特色物种，深度融合多通道 AI 拍照识别、知识库增强问答与自然语音播报，致力于用科技连接人与海洋，助力海洋生态保护与公众自然科普。
					</text>
				</view>
			</view>

			<view class="card">
				<view class="card-head">
					<text class="head-icon">📚</text>
					<text class="head-title">数据来源与开源许可</text>
				</view>
				<view class="card-body list-body">
					<view class="data-item">
						<text class="item-badge">分类学核对</text>
						<text class="item-text">全球生物多样性信息网络（GBIF）精准核对种名与阶元</text>
					</view>
					<view class="data-item">
						<text class="item-badge">属性与保护</text>
						<text class="item-text">Wikidata（CC0）结构化保护等级与生理属性</text>
					</view>
					<view class="data-item">
						<text class="item-badge">百科知识</text>
						<text class="item-text">维基百科（Wikipedia, CC BY-SA 4.0）严谨改写</text>
					</view>
					<view class="data-item">
						<text class="item-badge">物种配图</text>
						<text class="item-text">Wikimedia Commons 开放授权摄影，详情页标明作者与许可</text>
					</view>
				</view>
			</view>

			<view class="card">
				<view class="card-head">
					<text class="head-icon">⚡</text>
					<text class="head-title">技术架构</text>
				</view>
				<view class="card-body">
					<view class="tech-row">
						<text class="tech-label">前端跨端引擎：</text>
						<text class="tech-value">uni-app (Vue 3 + Pinia + Vite)</text>
					</view>
					<view class="tech-row">
						<text class="tech-label">后端运行环境：</text>
						<text class="tech-value">Node.js 24 + 原生 node:sqlite</text>
					</view>
					<view class="tech-row">
						<text class="tech-label">数据安全性：</text>
						<text class="tech-value">scrypt 散列密码混淆 + HMAC 凭证鉴权</text>
					</view>
				</view>
			</view>

			<view class="link-card">
				<view class="link-row" @click="goTerms">
					<text class="link-label">用户服务协议</text>
					<text class="link-arrow">›</text>
				</view>
				<view class="link-divider" />
				<view class="link-row" @click="goPrivacy">
					<text class="link-label">隐私政策</text>
					<text class="link-arrow">›</text>
				</view>
			</view>

			<view class="page-foot">
				<view class="foot-sub">© 2026 观海识物项目组 · 保留所有权利</view>
			</view>
		</view>
	</view>
</template>

<script>
	import { APP_INFO } from '@/config/app.js'
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { useSettingsStore } from '@/stores/settings.js'

	export default {
		name: 'AboutPage',
		setup() {
			return { settingsStore: useSettingsStore() }
		},
		onShow() {
			this.settingsStore.applyToDom()
		},
		data() {
			return {
				appName: APP_INFO.name,
				version: APP_INFO.version,
			}
		},
		methods: {
			goTerms() {
				go(ROUTES.TERMS)
			},
			goPrivacy() {
				go(ROUTES.PRIVACY)
			}
		}
	}
</script>

<style scoped>
	.about-page {
		min-height: 100vh;
		background: transparent;
		background-color: transparent;
	}

	.content {
		padding: 30rpx 32rpx 60rpx;
	}

	.app-brand {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 24rpx 0 36rpx;
		text-align: center;
	}

	.app-logo {
		width: 140rpx;
		height: 140rpx;
		border-radius: 32rpx;
		box-shadow: 0 10rpx 28rpx rgba(14, 140, 158, 0.22);
	}

	.app-name {
		margin-top: 20rpx;
		font-size: 38rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
		letter-spacing: 1rpx;
	}

	.app-version {
		margin-top: 6rpx;
		font-size: 22rpx;
		color: var(--cxk-accent, #0e7490);
		font-weight: 600;
	}

	.app-tagline {
		margin-top: 10rpx;
		font-size: 24rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.card {
		padding: 28rpx;
		margin-bottom: 22rpx;
		background-color: var(--cxk-surface, rgba(255, 255, 255, 0.94));
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 24rpx;
		box-shadow: var(--cxk-surface-shadow, 0 4rpx 16rpx rgba(20, 48, 74, 0.04));
	}

	.card-head {
		display: flex;
		align-items: center;
		margin-bottom: 16rpx;
	}

	.head-icon {
		font-size: 30rpx;
		margin-right: 12rpx;
	}

	.head-title {
		font-size: 28rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
	}

	.desc-text {
		font-size: 25rpx;
		line-height: 1.7;
		color: var(--cxk-text-sub, #3b5978);
		text-align: justify;
	}

	.list-body {
		display: flex;
		flex-direction: column;
		gap: 14rpx;
	}

	.data-item {
		display: flex;
		align-items: flex-start;
		font-size: 24rpx;
		line-height: 1.6;
	}

	.item-badge {
		padding: 2rpx 12rpx;
		background-color: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
		color: var(--cxk-accent, #0e7490);
		border-radius: 8rpx;
		font-size: 20rpx;
		font-weight: 600;
		margin-right: 14rpx;
		white-space: nowrap;
		flex-shrink: 0;
	}

	.item-text {
		color: var(--cxk-text-sub, #3b5978);
		flex: 1;
	}

	.tech-row {
		display: flex;
		align-items: center;
		margin-bottom: 10rpx;
		font-size: 24rpx;
	}

	.tech-row:last-child {
		margin-bottom: 0;
	}

	.tech-label {
		color: var(--cxk-text-muted, #647d96);
		width: 190rpx;
		flex-shrink: 0;
	}

	.tech-value {
		color: var(--cxk-text-main, #0f2942);
		font-weight: 500;
		flex: 1;
	}

	.link-card {
		margin-top: 10rpx;
		background-color: var(--cxk-surface, rgba(255, 255, 255, 0.94));
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 24rpx;
		padding: 4rpx 28rpx;
		box-shadow: var(--cxk-surface-shadow, 0 4rpx 16rpx rgba(20, 48, 74, 0.04));
	}

	.link-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 88rpx;
	}

	.link-label {
		font-size: 28rpx;
		color: var(--cxk-text-main, #0f2942);
		font-weight: 500;
	}

	.link-arrow {
		font-size: 32rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.link-divider {
		height: 1rpx;
		background-color: var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
	}

	.page-foot {
		margin-top: 36rpx;
		text-align: center;
	}

	.foot-text {
		font-size: 22rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.foot-sub {
		margin-top: 6rpx;
		font-size: 20rpx;
		color: var(--cxk-text-muted, #647d96);
	}
</style>
