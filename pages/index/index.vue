<template>
	<view class="content">
		<!-- 轮播图： -->
		<swiper class="banner-swiper" indicator-dots autoplay circular indicator-active-color="#ffffff">
			<swiper-item v-for="item in bannerList" :key="item.id">
				<view class="banner-item" :style="{ background: item.bg }">
					<view class="banner-title">{{ item.title }}</view>
					<view class="banner-subtitle">{{ item.subtitle }}</view>
				</view>
			</swiper-item>
		</swiper>

		<!-- 搜索框：占位符为学号 -->
		<view class="search-box">
			<input class="search-input" type="text" placeholder="2502580009" v-model="searchText" confirm-type="search"
				@confirm="handleSearch" />
			<view class="search-btn" @click="handleSearch">搜索</view>
		</view>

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
		</view>

		<view class="card-list-header">
			<view>热门物种</view>
			<view>共{{ list.length }}种</view>
		</view>

		<!-- 卡片列表 -->
		<view class="card-list">
			<view class="card" :class="'card-style-' + (index % 3)" v-for="(item, index) in list" :key="item.id">
				<view class="hot-tag" v-if="item.isHot">热点</view>
				<view class="emoji">{{ item.icon }}</view>
				<view class="card-name">{{ item.name }}</view>
				<view class="card-desc">{{ item.category }}</view>
			</view>
		</view>
		<!-- 开发人员信息 -->
		<view class="about">
			<view class="about-title">开发人员</view>
			<view class="about-text">姓名：陈宏毅</view>
			<view class="about-text">学号：2502580009</view>
		</view>

	</view>
</template>

<script>
	// 1. 引入 mock 数据
	import {
		bannerList,
		speciesList
	} from '@/mock/data.js'

	export default {
		data() {
			return {
				bannerList: bannerList, // 轮播数据
				searchText: '',
				// 首页只展示前6个热门物种，保持页面整洁
				list: speciesList.filter(item => item.isHot).slice(0, 6)
			}
		},
		methods: {
			handleSearch() {
				if (!this.searchText.trim()) {
					uni.showToast({
						title: '请输入搜索内容',
						icon: 'none'
					});
					return;
				}
				uni.showToast({
					title: '搜索：' + this.searchText,
					icon: 'none'
				});
			},
			// 第 7 周：AI 问答页面入口
			goToChat() {
				uni.navigateTo({ url: '/pages/chat/chat' });
			},
			goToList() {
				uni.navigateTo({
					url: '/pages/list/list'
				});
			},
			goToRecognize() {
				uni.navigateTo({
					url: '/pages/identify/identify'
				});
			},
		}
	}
</script>

<style scoped>
	.banner-item {
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		color: white;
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

	.card-desc {
		font-size: 22rpx;
		color: #888;
		margin-top: 6rpx;
	}

	/* 其他按钮、搜索框、卡片样式 */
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
		width: 100%;
		height: 100%;
		display: flex;
		justify-content: center;
		align-items: center;
		color: white;
		font-size: 36rpx;
	}

	.banner1 {
		background: linear-gradient(to right, #4facfe, #00f2fe);
	}

	.banner2 {
		background: linear-gradient(to right, #43e97b, #38f9d7);
	}

	.banner3 {
		background: linear-gradient(to right, #fa709a, #fee140);
	}


	.search-box {
		display: flex;
		align-items: center;
		background-color: #f5f5f5;
		border-radius: 40rpx;
		padding: 10rpx 20rpx;
		margin: 20rpx 0;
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


	.menu-grid {
		display: flex;
		justify-content: space-around;
		margin: 30rpx 0;
		padding: 0 20rpx;
	}

	.menu-item {
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.menu-icon {
		width: 100rpx;
		height: 100rpx;
		background-color: #eef2f7;
		border-radius: 30rpx;
		display: flex;
		justify-content: center;
		align-items: center;
		font-size: 50rpx;
		margin-bottom: 10rpx;
	}

	.menu-text {
		font-size: 26rpx;
		color: #333;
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
		border-radius: 10rpx;
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 20rpx 0;
		position: relative;
	}

	.card-style-0 {
		background-color: #f0f8ff;
		border: 1rpx solid #b3d8ff;
	}

	.card-style-1 {
		background-color: #fff0f6;
		border: 1rpx solid #ffb3c6;
	}

	.card-style-2 {
		background-color: #f6ffed;
		border: 1rpx solid #b7eb8f;
	}

	.hot-tag {
		position: absolute;
		top: 4rpx;
		left: 8rpx;
		font-size: 22rpx;
		color: red;
	}

	.emoji {
		font-size: 60rpx;
		margin: 10rpx 0;
	}

	.card-name {
		font-size: 26rpx;
	}

	.about {
		margin-top: 60rpx;
		padding: 30rpx;
		border: 1rpx solid #ddd;
		border-radius: 12rpx;
	}

	.about-title {
		font-size: 36rpx;
		font-weight: bold;
		margin-bottom: 20rpx;
	}

	.about-text {
		font-size: 30rpx;
		margin: 10rpx 0;
	}
</style>
