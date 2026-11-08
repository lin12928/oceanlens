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
			<text class="placeholder-text">{{ loadingBanners ? '轮播加载中…' : '暂无推荐内容' }}</text>
		</view>

		<!-- 搜索框 -->
		<view class="search-box">
			<input class="search-input" type="text" placeholder="搜索物种名称，如：海豚" v-model="searchText"
				confirm-type="search" @confirm="handleSearch" />
			<view class="search-btn" @click="handleSearch">搜索</view>
		</view>

		<!-- 四个功能入口（对齐课件：拍照识别 / 物种百科 / AI问答 / 个人中心） -->
		<view class="menu-grid">
			<view class="menu-item" @click="goToRecognize">
				<view class="menu-icon">📷</view>
				<text class="menu-text">拍照识别</text>
			</view>
			<view class="menu-item" @click="goToList">
				<view class="menu-icon">📚</view>
				<text class="menu-text">物种百科</text>
			</view>
			<view class="menu-item" @click="goToChat">
				<view class="menu-icon">💬</view>
				<text class="menu-text">AI问答</text>
			</view>
			<view class="menu-item" @click="goToProfile">
				<view class="menu-icon">👤</view>
				<text class="menu-text">个人中心</text>
			</view>
		</view>

		<view class="card-list-header">
			<view>热门物种</view>
			<view>共{{ list.length }}种</view>
		</view>

		<!-- 卡片列表 -->
		<view class="card-loading" v-if="loadingHot">
			<text class="placeholder-text">热门物种加载中…</text>
		</view>
		<view class="card-empty" v-else-if="!list.length">
			<text class="placeholder-text">暂无热门物种</text>
			<view class="retry-btn" @click="loadHome">重新加载</view>
		</view>
		<view class="card-list" v-else>
			<view class="card" :class="'card-style-' + (index % 3)" v-for="(item, index) in list" :key="item.id"
				@click="goToDetail(item)">
				<view class="hot-tag" v-if="item.isHot">热点</view>
				<view class="emoji">{{ item.icon }}</view>
				<view class="card-name">{{ item.name }}</view>
				<view class="card-desc">{{ item.category }}</view>
			</view>
		</view>

		<!-- 开发人员信息 -->
		<view class="about">
			<view class="about-title">开发人员</view>
			<view class="about-text">姓名：{{ author }}</view>
			<view class="about-text">学号：{{ studentId }}</view>
		</view>
	</view>
</template>

<script>
	import { APP_INFO } from '@/config/app.js'
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { useSearchStore } from '@/stores/search.js'
	import { fetchBanners, fetchHotSpecies } from '@/api/species.js'

	export default {
		setup() {
			return { searchStore: useSearchStore() }
		},
		data() {
			return {
				bannerList: [],
				list: [],
				loadingBanners: true,
				loadingHot: true,
				searchText: '',
				author: APP_INFO.author,
				studentId: APP_INFO.studentId
			}
		},
		onLoad() {
			this.loadHome()
		},
		methods: {
			/** 轮播与热门都走接口函数，页面不直接 import mock（F1-1） */
			async loadHome() {
				this.loadingBanners = true
				this.loadingHot = true
				try {
					const [banners, species] = await Promise.all([fetchBanners(), fetchHotSpecies(6)])
					this.bannerList = Array.isArray(banners) ? banners : []
					this.list = Array.isArray(species) ? species : []
				} catch (e) {
					// 接口失败也要留下重试入口，不能白屏（N4）
					this.bannerList = []
					this.list = []
					uni.showToast({ title: '首页数据加载失败', icon: 'none' })
				} finally {
					this.loadingBanners = false
					this.loadingHot = false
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
			goToDetail(item) {
				go(ROUTES.DETAIL + '?id=' + item.id)
			},
			goToChat() {
				go(ROUTES.CHAT)
			},
			goToList() {
				go(ROUTES.LIST)
			},
			goToRecognize() {
				go(ROUTES.IDENTIFY)
			},
			goToProfile() {
				go(ROUTES.PROFILE)
			}
		}
	}
</script>

<style scoped>
	.content {
		padding: 20rpx;
		padding-bottom: 50rpx;
	}

	.banner-swiper {
		width: 100%;
		height: 220rpx;
		border-radius: 12rpx;
		overflow: hidden;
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
		font-weight: bold;
		margin-bottom: 10rpx;
	}

	.banner-subtitle {
		font-size: 26rpx;
		opacity: 0.9;
	}

	/* 首屏数据未到位时的占位，避免布局跳动 */
	.banner-placeholder,
	.card-loading,
	.card-empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		background-color: #EEF4F6;
	}

	.banner-placeholder {
		width: 100%;
		height: 220rpx;
		border-radius: 12rpx;
	}

	.card-loading {
		padding: 80rpx 0;
		border-radius: 16rpx;
	}

	.card-empty {
		padding: 60rpx 0;
		border-radius: 16rpx;
	}

	.placeholder-text {
		font-size: 26rpx;
		color: #8EA3AC;
	}

	.retry-btn {
		margin-top: 24rpx;
		padding: 14rpx 40rpx;
		font-size: 26rpx;
		color: #FFFFFF;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		border-radius: 40rpx;
	}

	.search-box {
		display: flex;
		align-items: center;
		margin: 20rpx 0;
		padding: 10rpx 20rpx;
		background-color: #F5F5F5;
		border-radius: 40rpx;
	}

	.search-input {
		flex: 1;
		height: 60rpx;
		font-size: 28rpx;
	}

	.search-btn {
		padding: 0 10rpx;
		font-size: 28rpx;
		color: #0E8C9E;
	}

	.menu-grid {
		display: flex;
		justify-content: space-around;
		margin: 30rpx 0;
		padding: 0 4rpx;
	}

	.menu-item {
		display: flex;
		flex-direction: column;
		align-items: center;
		width: 25%;
	}

	.menu-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100rpx;
		height: 100rpx;
		margin-bottom: 10rpx;
		font-size: 50rpx;
		background-color: #EEF2F7;
		border-radius: 30rpx;
	}

	.menu-text {
		font-size: 26rpx;
		color: #333333;
	}

	.card-list-header {
		display: flex;
		justify-content: space-between;
		padding: 20rpx 10rpx;
		font-size: 32rpx;
	}

	.card-list {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 20rpx;
	}

	.card {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 20rpx 0;
		border-radius: 10rpx;
		position: relative;
	}

	.card-style-0 {
		background-color: #F0F8FF;
		border: 1rpx solid #B3D8FF;
	}

	.card-style-1 {
		background-color: #FFF0F6;
		border: 1rpx solid #FFB3C6;
	}

	.card-style-2 {
		background-color: #F6FFED;
		border: 1rpx solid #B7EB8F;
	}

	.hot-tag {
		position: absolute;
		top: 4rpx;
		left: 8rpx;
		font-size: 22rpx;
		color: #FF4D4F;
	}

	.emoji {
		margin: 10rpx 0;
		font-size: 60rpx;
	}

	.card-name {
		font-size: 26rpx;
	}

	.card-desc {
		margin-top: 6rpx;
		font-size: 22rpx;
		color: #888888;
	}

	.about {
		margin-top: 60rpx;
		padding: 30rpx;
		border: 1rpx solid #DDDDDD;
		border-radius: 12rpx;
	}

	.about-title {
		margin-bottom: 20rpx;
		font-size: 36rpx;
		font-weight: bold;
	}

	.about-text {
		margin: 10rpx 0;
		font-size: 30rpx;
	}
</style>
