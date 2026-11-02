<template>
	<view class="detail-content" v-if="detail">
		<!-- 1. 自定义导航栏 (解决返回失效BUG) -->
		<view class="custom-nav">
			<view class="back-btn" @click="goBack">
				<text>←</text>
			</view>
			<view class="nav-title">{{ detail.name }}</view>
			<view class="nav-placeholder"></view>
		</view>

		<!-- 2. 头部卡片 (图1的头部区: icon + 名称 + 分类 + 热门) -->
				<view class="header-card">
					<view class="hot-badge" v-if="detail.isHot">🔥 热门</view>
					<view class="icon-wrap">
						<!-- 替换为真实大图 -->
						<image class="big-img" :src="detail.bigImage" mode="aspectFill"></image>
					</view>
					<view class="name-wrap">
						<text class="species-name">{{ detail.name }}</text>
						<text class="species-cat">{{ detail.category }}</text>
					</view>
				</view>

		<!-- 3. 属性卡 (图1的属性区: v-for遍历 stats 对象) -->
		<view class="stats-card" v-if="Object.keys(detail.stats).length > 0">
			<!-- 遍历 detail.stats 对象，key 是属性名(体长/体重等)，val 是属性值(2-4米等) -->
			<view class="stat-item" v-for="(val, key) in detail.stats" :key="key">
				<view class="stat-value">{{ val }}</view>
				<view class="stat-label">{{ key }}</view>
			</view>
		</view>

		<!-- 4. 详细介绍区 (图3的富文本内容) -->
		<view class="rich-content">
			<view class="section-title">📖 物种介绍</view>
			<!-- 使用 rich-text 渲染节点数组，老师 data.js 里已经写好了 descriptionNodes -->
			<rich-text :nodes="detail.descriptionNodes"></rich-text>
		</view>
				<!-- 新增：海洋生物展示图版块 -->
				<view class="gallery-section">
					<view class="section-title">🌊 海洋生物展示图</view>
					<!-- 使用 swiper 实现轮播效果，体验更好 -->
					<!-- 数据源改为 detail.images（mock 已提供），缺图时自动回退占位图 -->
					<swiper class="gallery-swiper" indicator-dots autoplay circular indicator-active-color="#1A4B5C">
						<swiper-item v-for="(img, index) in galleryList" :key="index">
							<image class="gallery-img" :src="img" mode="aspectFill" @error="onGalleryError(index)"></image>
						</swiper-item>
					</swiper>
				</view>
				<view>学号：2502580009</view>

		<!-- 5. 底部操作栏 (图3底部的收藏和分享) -->
		<view class="bottom-actions">
			<view class="action-btn favorite">
				<text>♡ 收藏</text>
			</view>
			<view class="action-btn share">
				<text>➤ 分享</text>
			</view>
		</view>
	</view>
</template>

<script>
	// 引入模拟 API
	import { fetchSpeciesDetail } from '@/api/species.js'

	export default {
		data() {
			return {
				detail: null, // 存放 API 返回的详情数据
				galleryList: [] // 展示图（缺图时用占位图补齐）
			}
		},
		onLoad(options) {
			// 获取列表页传过来的 id，如果没有则默认查看 id=1
			const id = options.id || 1
			this.loadDetail(id)
		},
		methods: {
			// 调用 API 获取详情
			async loadDetail(id) {
				uni.showLoading({ title: '加载中...' })
				try {
					this.detail = await fetchSpeciesDetail(id)
					this.galleryList = this.buildGallery(this.detail);
				} catch (e) {
					uni.showToast({ title: '加载失败', icon: 'none' })
				} finally {
					uni.hideLoading()
				}
			},
			// 展示图列表：优先用接口给的 images，缺失/加载失败时回退到占位图
			buildGallery(detail) {
				const fallback = '/static/species/1-gallery.png';
				const placeholder = '/static/species/placeholder-1.png';
				// gallery-3.png 未随工程提供，直接替换掉，避免裂图
				const list = (detail && Array.isArray(detail.images) ? detail.images : [])
					.slice(0, 3)
					.map(src => (src.indexOf('gallery-3.png') >= 0 ? placeholder : src));
				while (list.length < 3) list.push(placeholder);
				return list.length ? list : [fallback, placeholder];
			},

			onGalleryError(index) {
				// splice 在 Vue2/Vue3 都是响应式的
				if (this.galleryList[index] !== '/static/species/placeholder-1.png') {
					this.galleryList.splice(index, 1, '/static/species/placeholder-1.png');
				}
			},

			// 修复返回失效
			goBack() {
				const pages = getCurrentPages()
				if (pages.length > 1) {
					uni.navigateBack({ delta: 1 })
				} else {
					// 如果直接通过链接进入详情，没有上一页，则重定向回列表页
					uni.redirectTo({ url: '/pages/list/list' })
				}
			}
		}
	}
</script>

<style scoped>
	.detail-content {
		min-height: 100vh;
		background-color: #f4f7f9; /* 浅灰蓝背景，区分卡片 */
		padding-bottom: 60rpx;
	}

	/* 自定义顶部导航栏 */
	.custom-nav {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 88rpx;
		background-color: #1A4B5C; /* 配合图1的深青色 */
		padding: 0 20rpx;
		position: sticky;
		top: 0;
		z-index: 100;
	}
	.back-btn { width: 60rpx; height: 60rpx; color: #fff; font-size: 36rpx; display: flex; align-items: center; }
	.nav-title { font-size: 32rpx; font-weight: bold; color: #fff; }
	.nav-placeholder { width: 60rpx; }

	/* 头部卡片 (图1) */
	.header-card {
		background-color: #1A4B5C;
		padding: 40rpx 0 60rpx;
		display: flex;
		flex-direction: column;
		align-items: center;
		position: relative;
		border-bottom-left-radius: 40rpx;
		border-bottom-right-radius: 40rpx;
	}
	.hot-badge {
		position: absolute;
		top: 20rpx;
		right: 30rpx;
		background-color: #F2695A; /* 图1的红色标签 */
		color: white;
		font-size: 22rpx;
		padding: 6rpx 16rpx;
		border-radius: 20rpx;
	}
	.icon-wrap {
			width: 200rpx;
			height: 200rpx;
			background-color: rgba(255, 255, 255, 0.1);
			border-radius: 50%;
			display: flex;
			justify-content: center;
			align-items: center;
			margin-bottom: 20rpx;
			overflow: hidden;
		}
		.big-img {
			width: 100%;
			height: 100%;
		}
	.species-name { font-size: 44rpx; font-weight: bold; color: #fff; display: block; text-align: center; }
	.species-cat {
		font-size: 24rpx;
		color: #8BC5D6;
		background: rgba(255, 255, 255, 0.1);
		padding: 4rpx 16rpx;
		border-radius: 12rpx;
		margin-top: 10rpx;
		display: inline-block;
	}

	/* 属性卡 (图1的属性区) */
	.stats-card {
		display: grid;
		grid-template-columns: repeat(3, 1fr); /* 3列网格 */
		gap: 20rpx;
		margin: -30rpx 20rpx 0; /* 向上重叠头部卡片 */
		background-color: #fff;
		border-radius: 20rpx;
		padding: 30rpx;
		box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.06);
		position: relative;
		z-index: 10;
	}
	.stat-item { display: flex; flex-direction: column; align-items: center; }
	.stat-value { font-size: 28rpx; font-weight: bold; color: #1A4B5C; text-align: center; }
	.stat-label { font-size: 22rpx; color: #999; margin-top: 8rpx; }

	/* 富文本内容区 (图3) */
	.rich-content {
		margin: 30rpx 20rpx;
		padding: 30rpx;
		background-color: #fff;
		border-radius: 20rpx;
		box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.03);
	}
	.section-title {
		font-size: 34rpx;
		font-weight: bold;
		color: #14304A;
		margin-bottom: 20rpx;
		border-left: 8rpx solid #1A4B5C; /* 左侧青色装饰线，区别于老师模板 */
		padding-left: 16rpx;
	}
		/* 新增版块样式 */
		.gallery-section {
			margin: 30rpx 20rpx;
			padding: 30rpx;
			background-color: #fff;
			border-radius: 20rpx;
			box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.03);
		}
		.gallery-swiper {
			width: 100%;
			height: 350rpx; /* 根据占位图比例调整高度 */
			border-radius: 16rpx;
			overflow: hidden;
			margin-top: 20rpx;
		}
		.gallery-img {
			width: 100%;
			height: 100%;
		}

	/* 底部操作栏 (图3底部) */
	.bottom-actions {
		display: flex;
		margin: 40rpx 20rpx 0;
		gap: 20rpx;
	}
	.action-btn {
		flex: 1;
		height: 88rpx;
		border-radius: 44rpx;
		display: flex;
		justify-content: center;
		align-items: center;
		font-size: 30rpx;
		font-weight: bold;
	}
	.favorite { background-color: #E8F0F2; color: #1A4B5C; }
	.share { background-color: #1A4B5C; color: #fff; }
</style>
