<template>
	<view class="content">
		<!-- 轮播图：数据经 api/species.js 异步取，加载中先占位 -->
		<swiper v-if="bannerList.length" class="banner-swiper" indicator-dots autoplay circular
			indicator-active-color="#ffffff">
			<swiper-item v-for="item in bannerList" :key="item.id" @click="handleBanner(item)">
				<view class="banner-item" :style="{ background: item.bg }">
					<view class="banner-title">{{ item.title }}</view>
					<view class="banner-subtitle">{{ item.subtitle }}</view>
				</view>
			</swiper-item>
		</swiper>
		<view v-else class="banner-swiper banner-placeholder">
			<text class="placeholder-text">{{ loading ? '轮播加载中…' : '暂无推荐内容' }}</text>
		</view>

		<!-- 搜索框 -->
		<view class="search-box">
			<image class="search-icon" src="/static/icons/search.svg" mode="aspectFit"></image>
			<input class="search-input" type="text" placeholder="搜索物种名称，如：海豚" v-model="searchText"
				confirm-type="search" @confirm="handleSearch" />
			<view class="search-btn" @click="handleSearch">搜索</view>
		</view>

		<!-- 四个核心功能入口：一次点击可达 -->
		<view class="menu-grid">
			<view class="menu-item" @click="goToRecognize">
				<view class="menu-icon-wrap">
					<image class="menu-icon" src="/static/icons/camera.svg" mode="aspectFit"></image>
				</view>
				<text class="menu-text">拍照识别</text>
			</view>
			<view class="menu-item" @click="goToList">
				<view class="menu-icon-wrap">
					<image class="menu-icon" src="/static/icons/book.svg" mode="aspectFit"></image>
				</view>
				<text class="menu-text">物种百科</text>
			</view>
			<view class="menu-item" @click="goToChat">
				<view class="menu-icon-wrap">
					<image class="menu-icon" src="/static/icons/chat.svg" mode="aspectFit"></image>
				</view>
				<text class="menu-text">AI问答</text>
			</view>
			<view class="menu-item" @click="goToHistory">
				<view class="menu-icon-wrap">
					<image class="menu-icon" src="/static/icons/history.svg" mode="aspectFit"></image>
				</view>
				<text class="menu-text">历史收藏</text>
			</view>
		</view>

		<!-- 每日一物种 -->
		<view class="daily-card" v-if="daily" @click="goToDetail(daily)">
			<view class="daily-head">
				<image class="daily-icon" src="/static/icons/sparkle.svg" mode="aspectFit"></image>
				<text class="daily-title">每日一物种</text>
				<IucnBadge :code="daily.iucn && daily.iucn.code" :label="daily.iucn && daily.iucn.label" size="sm"></IucnBadge>
			</view>
			<view class="daily-body">
				<image class="daily-img" :src="daily.thumb || daily.image" mode="aspectFill" @error="onDailyImgError"></image>
				<view class="daily-info">
					<view class="daily-name">{{ daily.name }}</view>
					<view class="daily-latin">{{ daily.latinName }}</view>
					<view class="daily-fact">{{ dailyFact }}</view>
				</view>
			</view>
		</view>

		<!-- 福建沿海特色专题 -->
		<view class="local-card" @click="goLocalTopic">
			<view class="local-left">
				<view class="local-title">
					<image class="local-icon" src="/static/icons/compass.svg" mode="aspectFit"></image>
					<text>福建沿海特色专题</text>
				</view>
				<view class="local-desc">泉州 · 闽南海域代表物种</view>
				<view class="local-count">已收录 {{ localTotal }} 种本地物种，点击查看全部 →</view>
			</view>
			<view class="local-preview">
				<image class="local-thumb" v-for="(item, index) in localPreview" :key="item.id" :src="item.thumb || item.image"
					mode="aspectFill" :style="{ zIndex: 10 - index }" @error="onPreviewError(index)"></image>
			</view>
		</view>

		<view class="card-list-header">
			<view>热门海洋生物</view>
			<view class="header-sub">共{{ totalSpecies }}种 · 本地{{ localTotal }}种</view>
		</view>

		<!-- 首屏加载：骨架屏 -->
		<SkeletonList v-if="loading" :count="4" variant="card"></SkeletonList>
		<EmptyState v-else-if="!hotList.length" title="暂无热门物种" description="下拉刷新或稍后再试"
			action-text="重新加载" @action="loadHome"></EmptyState>
		<view v-else>
			<SpeciesCard v-for="item in hotList" :key="item.id" :item="item" @select="goToDetail"></SpeciesCard>
		</view>

		<!-- 开发人员信息 -->
		<view class="about">
			<view class="about-title">开发人员</view>
			<view class="about-text">姓名：{{ author }}</view>
			<view class="about-text">学号：{{ studentId }}</view>
		</view>
		<PrivacyPopup />
	</view>
</template>

<script>
	import { APP_INFO } from '@/config/app.js'
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { useSearchStore } from '@/stores/search.js'
	import { fetchHomeData } from '@/api/species.js'

	export default {
		setup() {
			return { searchStore: useSearchStore() }
		},
		data() {
			return {
				bannerList: [],
				daily: null,
				hotList: [],
				localPreview: [],
				totalSpecies: 0,
				localTotal: 0,
				loading: true,
				searchText: '',
				dailyBroken: false,
				author: APP_INFO.author,
				studentId: APP_INFO.studentId
			}
		},
		computed: {
			/** 有冷知识就展示冷知识，没有就退回一句简介，卡片不留空 */
			dailyFact() {
				const daily = this.daily
				if (!daily) return ''
				if (Array.isArray(daily.funFacts) && daily.funFacts.length) return daily.funFacts[0]
				return daily.summary || daily.desc || ''
			}
		},
		onLoad() {
			this.loadHome()
		},
		methods: {
			/** 首页数据一把取回：轮播、每日一物种、热门、福建沿海、总数 */
			async loadHome() {
				this.loading = true
				try {
					const home = await fetchHomeData()
					this.bannerList = Array.isArray(home.banners) ? home.banners : []
					this.daily = home.dailySpecies || null
					this.hotList = Array.isArray(home.hotSpecies) ? home.hotSpecies : []
					this.localPreview = Array.isArray(home.localSpecies) ? home.localSpecies.slice(0, 3) : []
					this.totalSpecies = home.totalSpecies || 0
					this.localTotal = home.localTotal || 0
					this.dailyBroken = false
				} catch (e) {
					// 接口层已经做过本地兜底，能走到这里说明两者都失败，仍要留下重试入口
					this.bannerList = []
					this.hotList = []
					uni.showToast({ title: '首页数据加载失败', icon: 'none' })
				} finally {
					this.loading = false
				}
			},
			onDailyImgError() {
				if (!this.dailyBroken && this.daily) {
					this.dailyBroken = true
					this.daily = Object.assign({}, this.daily, { thumb: '/static/species/placeholder-1.png' })
				}
			},
			onPreviewError(index) {
				if (this.localPreview[index]) {
					this.localPreview.splice(index, 1, Object.assign({}, this.localPreview[index], {
						thumb: '/static/species/placeholder-1.png'
					}))
				}
			},
			handleSearch() {
				const keyword = this.searchText.trim()
				if (!keyword) {
					uni.showToast({ title: '请输入搜索内容', icon: 'none' })
					return
				}
				// switchTab 带不了 query，关键词先交给 search store，百科页 onShow 取走
				this.searchStore.setPending(keyword)
				go(ROUTES.LIST)
			},
			handleBanner(item) {
				if (!item || !item.link) return
				go(item.link)
			},
			/** 福建沿海专题：整组筛选条件交给百科页 */
			goLocalTopic() {
				this.searchStore.setPendingFilter({ local: true })
				go(ROUTES.LIST)
			},
			goToDetail(item) {
				if (!item || !item.id) return
				go(ROUTES.DETAIL + '?id=' + item.id)
			},
			goToChat() {
				go(ROUTES.CHAT)
			},
			goToList() {
				go(ROUTES.LIST)
			},
			goToHistory() {
				go(ROUTES.HISTORY)
			},
			goToRecognize() {
				go(ROUTES.IDENTIFY)
			}
		}
	}
</script>

<!-- 全局设计令牌：非 scoped，全站共用一份 CSS 变量 -->
<style>
	:root {
		--cxk-primary: #0E8C9E;
		--cxk-primary-dark: #1A4B5C;
		--cxk-primary-light: #E6F4F6;
		--cxk-accent: #F2695A;
		--cxk-success: #12B76A;
		--cxk-warning: #F79009;
		--cxk-danger: #D92D20;
		--cxk-info: #2E90FA;
		--cxk-text: #102A43;
		--cxk-text-sub: #486581;
		--cxk-text-weak: #829AB1;
		--cxk-bg: #F4F7F9;
		--cxk-card: #FFFFFF;
		--cxk-border: #E4E7EB;
		--cxk-radius-sm: 12rpx;
		--cxk-radius-md: 20rpx;
		--cxk-radius-lg: 28rpx;
		--cxk-shadow-sm: 0 4rpx 14rpx rgba(16, 42, 67, 0.05);
		--cxk-shadow-md: 0 10rpx 28rpx rgba(14, 140, 158, 0.10);
	}
</style>

<style scoped>
	.content {
		padding: 20rpx;
		padding-bottom: 50rpx;
		background-color: #F4F7F9;
		min-height: 100vh;
	}

	.banner-swiper {
		width: 100%;
		height: 240rpx;
		border-radius: 20rpx;
		overflow: hidden;
		box-shadow: 0 10rpx 28rpx rgba(14, 140, 158, 0.10);
	}

	.banner-item {
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		width: 100%;
		height: 100%;
		color: #FFFFFF;
	}

	.banner-title {
		font-size: 38rpx;
		font-weight: 700;
		margin-bottom: 10rpx;
	}

	.banner-subtitle {
		font-size: 26rpx;
		opacity: 0.92;
	}

	.banner-placeholder {
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: #E6F4F6;
	}

	.placeholder-text {
		font-size: 24rpx;
		color: #829AB1;
	}

	/* 搜索框 */
	.search-box {
		display: flex;
		align-items: center;
		margin-top: 20rpx;
		padding: 0 20rpx;
		height: 82rpx;
		background-color: #FFFFFF;
		border-radius: 999rpx;
		box-shadow: 0 4rpx 14rpx rgba(16, 42, 67, 0.05);
	}

	.search-icon {
		width: 34rpx;
		height: 34rpx;
		margin-right: 12rpx;
	}

	.search-input {
		flex: 1;
		height: 82rpx;
		font-size: 28rpx;
		color: #102A43;
	}

	.search-btn {
		font-size: 26rpx;
		font-weight: 600;
		color: #0E8C9E;
		padding-left: 16rpx;
	}

	/* 功能入口 */
	.menu-grid {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 16rpx;
		margin-top: 24rpx;
	}

	.menu-item {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 24rpx 8rpx;
		background-color: #FFFFFF;
		border-radius: 20rpx;
		box-shadow: 0 4rpx 14rpx rgba(16, 42, 67, 0.05);
	}

	.menu-item:active {
		background-color: #F7FAFC;
	}

	.menu-icon-wrap {
		width: 72rpx;
		height: 72rpx;
		border-radius: 50%;
		background-color: #E6F4F6;
		display: flex;
		align-items: center;
		justify-content: center;
		margin-bottom: 12rpx;
	}

	.menu-icon {
		width: 40rpx;
		height: 40rpx;
	}

	.menu-text {
		font-size: 22rpx;
		color: #486581;
	}

	/* 每日一物种 */
	.daily-card {
		margin-top: 24rpx;
		padding: 24rpx;
		background-color: #FFFFFF;
		border-radius: 20rpx;
		box-shadow: 0 10rpx 28rpx rgba(14, 140, 158, 0.10);
	}

	.daily-head {
		display: flex;
		align-items: center;
		gap: 10rpx;
		margin-bottom: 18rpx;
	}

	.daily-icon {
		width: 32rpx;
		height: 32rpx;
	}

	.daily-title {
		flex: 1;
		font-size: 28rpx;
		font-weight: 700;
		color: #1A4B5C;
	}

	.daily-body {
		display: flex;
	}

	.daily-img {
		width: 190rpx;
		height: 150rpx;
		border-radius: 16rpx;
		background-color: #EEF4F6;
		flex-shrink: 0;
	}

	.daily-info {
		flex: 1;
		min-width: 0;
		margin-left: 20rpx;
	}

	.daily-name {
		font-size: 32rpx;
		font-weight: 700;
		color: #102A43;
	}

	.daily-latin {
		margin-top: 4rpx;
		font-size: 22rpx;
		font-style: italic;
		color: #829AB1;
	}

	.daily-fact {
		margin-top: 10rpx;
		font-size: 24rpx;
		line-height: 1.5;
		color: #486581;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		overflow: hidden;
	}

	/* 福建沿海专题 */
	.local-card {
		display: flex;
		align-items: center;
		margin-top: 24rpx;
		padding: 24rpx;
		border-radius: 20rpx;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		box-shadow: 0 10rpx 28rpx rgba(14, 140, 158, 0.22);
	}

	.local-left {
		flex: 1;
		min-width: 0;
	}

	.local-title {
		display: flex;
		align-items: center;
		gap: 12rpx;
		font-size: 30rpx;
		font-weight: 700;
		color: #FFFFFF;
	}

	/* 深色渐变上用浅色圆底承托线性图标，避免同色看不清 */
	.local-icon {
		width: 44rpx;
		height: 44rpx;
		padding: 6rpx;
		box-sizing: border-box;
		border-radius: 50%;
		background-color: rgba(255, 255, 255, 0.94);
	}

	.local-desc {
		margin-top: 8rpx;
		font-size: 22rpx;
		color: rgba(255, 255, 255, 0.82);
	}

	.local-count {
		margin-top: 12rpx;
		font-size: 22rpx;
		color: #CFF3F7;
	}

	.local-preview {
		display: flex;
		flex-shrink: 0;
	}

	.local-thumb {
		width: 88rpx;
		height: 88rpx;
		border-radius: 50%;
		border: 3rpx solid rgba(255, 255, 255, 0.85);
		background-color: #E6F4F6;
		margin-left: -26rpx;
	}

	/* 热门列表 */
	.card-list-header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		padding: 30rpx 6rpx 16rpx;
		font-size: 30rpx;
		font-weight: 700;
		color: #102A43;
	}

	.header-sub {
		font-size: 22rpx;
		font-weight: 400;
		color: #829AB1;
	}

	.about {
		margin-top: 30rpx;
		padding: 24rpx;
		background-color: #FFFFFF;
		border-radius: 20rpx;
	}

	.about-title {
		font-size: 26rpx;
		font-weight: 700;
		color: #102A43;
		margin-bottom: 10rpx;
	}

	.about-text {
		font-size: 24rpx;
		color: #486581;
		line-height: 1.8;
	}
</style>
