<template>
	<view class="detail-content" v-if="detail">
		<!-- 自定义导航：路由已配置 navigationStyle: custom，避免与系统导航叠加 -->
		<view class="custom-nav" :style="{ paddingTop: statusBarHeight + 'px' }">
			<view class="nav-bar">
				<view class="nav-side" @click="goBack">
					<text class="nav-back">‹</text>
				</view>
				<view class="nav-title">{{ detail.name }}</view>
				<view class="nav-side"></view>
			</view>
		</view>
		<view class="nav-spacer" :style="{ height: (statusBarHeight + 44) + 'px' }"></view>

		<!-- 头部卡片：大图 + 名称 + 分类 + 热门 -->
		<view class="header-card">
			<view class="hot-badge" v-if="detail.isHot">🔥 热门</view>
			<view class="icon-wrap">
				<image class="big-img" :src="detail.bigImage" mode="aspectFill" @click="previewBig"></image>
			</view>
			<view class="name-wrap">
				<text class="species-name">{{ detail.name }}</text>
				<text class="species-cat">{{ detail.category }}</text>
			</view>
		</view>

		<!-- 属性卡：遍历 stats 对象 -->
		<view class="stats-card" v-if="detail.stats && Object.keys(detail.stats).length > 0">
			<view class="stat-item" v-for="(val, key) in detail.stats" :key="key">
				<view class="stat-value">{{ val }}</view>
				<view class="stat-label">{{ key }}</view>
			</view>
		</view>

		<!-- 详细介绍 -->
		<view class="rich-content">
			<view class="section-title">📖 物种介绍</view>
			<rich-text :nodes="detail.descriptionNodes"></rich-text>
		</view>

		<!-- 展示图 -->
		<view class="gallery-section">
			<view class="section-title">🌊 海洋生物展示图</view>
			<swiper class="gallery-swiper" indicator-dots autoplay circular indicator-active-color="#1A4B5C">
				<swiper-item v-for="(img, index) in galleryList" :key="index">
					<image class="gallery-img" :src="img" mode="aspectFill" @error="onGalleryError(index)"
						@click="previewGallery(index)"></image>
				</swiper-item>
			</swiper>
		</view>

		<!-- 底部操作 -->
		<view class="bottom-actions">
			<view class="action-btn favorite" :class="{ active: favorited }" @click="toggleFavorite">
				<text>{{ favorited ? '♥ 已收藏' : '♡ 收藏' }}</text>
			</view>
			<view class="action-btn share" @click="shareSpecies">
				<text>➤ 分享</text>
			</view>
		</view>

		<view class="page-sign">学号 {{ studentId }} · 数据仅用于课程演示</view>
	</view>
</template>

<script>
	import { fetchSpeciesDetail } from '@/api/species.js'
	import { APP_INFO } from '@/config/app.js'
	import { ROUTES } from '@/config/routes.js'
	import { useUserStore } from '@/stores/user.js'
	import { requireLogin } from '@/utils/auth-guard.js'
	import { back } from '@/utils/router.js'
	import { isFavorite, toggleFavorite } from '@/utils/favorites.js'
	import { toast } from '@/utils/toast.js'

	export default {
		setup() {
			return { userStore: useUserStore() }
		},
		data() {
			return {
				statusBarHeight: uni.getSystemInfoSync().statusBarHeight || 0,
				studentId: APP_INFO.studentId,
				detail: null,
				galleryList: [],
				favorited: false
			}
		},
		onLoad(options) {
			const id = options.id || 1
			this.loadDetail(id)
		},
		onShow() {
			// 从登录页返回后，收藏状态可能已经可以显示了
			if (this.detail) this.syncFavorite()
		},
		methods: {
			async loadDetail(id) {
				uni.showLoading({ title: '加载中...' })
				try {
					this.detail = await fetchSpeciesDetail(id)
					this.galleryList = this.buildGallery(this.detail)
					this.syncFavorite()
				} catch (e) {
					uni.showToast({ title: '加载失败', icon: 'none' })
				} finally {
					uni.hideLoading()
				}
			},
			buildGallery(detail) {
				const placeholder = '/static/species/placeholder-1.png'
				const list = (detail && Array.isArray(detail.images) ? detail.images : [])
					.slice(0, 3)
					.filter((src) => src && src.indexOf('gallery-3.png') < 0)
				while (list.length < 3) list.push(placeholder)
				return list
			},
			onGalleryError(index) {
				if (this.galleryList[index] !== '/static/species/placeholder-1.png') {
					this.galleryList.splice(index, 1, '/static/species/placeholder-1.png')
				}
			},
			syncFavorite() {
				if (!this.detail) return
				const user = this.userStore.userInfo
				const uid = user ? user.id : ''
				this.favorited = isFavorite(uid, this.detail.id)
			},
			toggleFavorite() {
				if (!requireLogin(ROUTES.DETAIL + '?id=' + (this.detail ? this.detail.id : 1))) return
				const result = toggleFavorite(this.userStore.userInfo.id, this.detail.id)
				this.favorited = result
				toast(result ? '已加入收藏' : '已取消收藏')
			},
			shareSpecies() {
				const text = this.detail.name + '（' + this.detail.category + '）— ' + APP_INFO.name
				// #ifdef APP-PLUS
				this.shareWithSystem(text)
				// #endif
				// #ifdef H5
				this.shareInBrowser(text)
				// #endif
				// #ifndef APP-PLUS || H5
				this.copyShareText(text)
				// #endif
			},
			// #ifdef APP-PLUS
			/** App：调系统分享面板，失败退回复制（N2） */
			shareWithSystem(text) {
				uni.shareWithSystem({
					type: 'text',
					summary: text,
					success: () => {},
					fail: () => this.copyShareText(text)
				})
			},
			// #endif
			// #ifdef H5
			/** H5：浏览器支持 navigator.share 就用系统分享，否则复制 */
			shareInBrowser(text) {
				if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
					navigator.share({ title: APP_INFO.name, text: text }).catch(() => this.copyShareText(text))
					return
				}
				this.copyShareText(text)
			},
			// #endif
			/** 所有端的兜底：复制分享文案（setClipboardData 自带已复制提示） */
			copyShareText(text) {
				uni.setClipboardData({ data: text })
			},
			/** 大图全屏预览 */
			previewBig() {
				if (!this.detail || !this.detail.bigImage) return
				uni.previewImage({ current: this.detail.bigImage, urls: [this.detail.bigImage] })
			},
			/** 展示图全屏预览：多图可左右切换，从点击的那张开始 */
			previewGallery(index) {
				const urls = this.galleryList.filter(Boolean)
				if (urls.length === 0) return
				uni.previewImage({ current: this.galleryList[index] || urls[0], urls: urls })
			},
			goBack() {
				back(ROUTES.LIST)
			}
		}
	}
</script>

<style scoped>
	.detail-content {
		min-height: 100vh;
		background-color: #F4F7F9;
		padding-bottom: 60rpx;
	}

	/* 固定导航 + 占位，避免遮挡内容 */
	.custom-nav {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 100;
		background-color: #1A4B5C;
	}

	.nav-bar {
		display: flex;
		align-items: center;
		height: 44px;
		padding: 0 20rpx;
	}

	.nav-side {
		display: flex;
		align-items: center;
		width: 60px;
	}

	.nav-back {
		font-size: 40rpx;
		color: #FFFFFF;
	}

	.nav-title {
		flex: 1;
		text-align: center;
		font-size: 32rpx;
		font-weight: bold;
		color: #FFFFFF;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.nav-spacer {
		width: 100%;
	}

	/* 头部卡片 */
	.header-card {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 40rpx 0 60rpx;
		background-color: #1A4B5C;
		border-bottom-left-radius: 40rpx;
		border-bottom-right-radius: 40rpx;
	}

	.hot-badge {
		position: absolute;
		top: 20rpx;
		right: 30rpx;
		padding: 6rpx 16rpx;
		font-size: 22rpx;
		color: #FFFFFF;
		background-color: #F2695A;
		border-radius: 20rpx;
	}

	.icon-wrap {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 200rpx;
		height: 200rpx;
		margin-bottom: 20rpx;
		overflow: hidden;
		background-color: rgba(255, 255, 255, 0.1);
		border-radius: 50%;
	}

	.big-img {
		width: 100%;
		height: 100%;
	}

	.species-name {
		display: block;
		text-align: center;
		font-size: 44rpx;
		font-weight: bold;
		color: #FFFFFF;
	}

	.species-cat {
		display: inline-block;
		padding: 4rpx 16rpx;
		margin-top: 10rpx;
		font-size: 24rpx;
		color: #8BC5D6;
		background: rgba(255, 255, 255, 0.1);
		border-radius: 12rpx;
	}

	/* 属性卡 */
	.stats-card {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 20rpx;
		margin: -30rpx 20rpx 0;
		padding: 30rpx;
		background-color: #FFFFFF;
		border-radius: 20rpx;
		box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.06);
		position: relative;
		z-index: 10;
	}

	.stat-item {
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	/* 5 个属性：第 4 个（分布）跨两列，第二行正好填满 */
	.stat-item:nth-child(4) {
		grid-column: span 2;
	}

	.stat-value {
		font-size: 28rpx;
		font-weight: bold;
		color: #1A4B5C;
		text-align: center;
	}

	.stat-label {
		margin-top: 8rpx;
		font-size: 22rpx;
		color: #999999;
	}

	/* 富文本 */
	.rich-content {
		margin: 30rpx 20rpx;
		padding: 30rpx;
		background-color: #FFFFFF;
		border-radius: 20rpx;
		box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.03);
	}

	.section-title {
		margin-bottom: 20rpx;
		padding-left: 16rpx;
		font-size: 34rpx;
		font-weight: bold;
		color: #14304A;
		border-left: 8rpx solid #1A4B5C;
	}

	/* 展示图 */
	.gallery-section {
		margin: 30rpx 20rpx;
		padding: 30rpx;
		background-color: #FFFFFF;
		border-radius: 20rpx;
		box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.03);
	}

	.gallery-swiper {
		width: 100%;
		height: 350rpx;
		margin-top: 20rpx;
		overflow: hidden;
		border-radius: 16rpx;
	}

	.gallery-img {
		width: 100%;
		height: 100%;
	}

	/* 底部操作 */
	.bottom-actions {
		display: flex;
		margin: 40rpx 20rpx 0;
		gap: 20rpx;
	}

	.action-btn {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 88rpx;
		font-size: 30rpx;
		font-weight: bold;
		border-radius: 44rpx;
	}

	.favorite {
		color: #1A4B5C;
		background-color: #E8F0F2;
	}

	.favorite.active {
		color: #FFFFFF;
		background-color: #F2695A;
	}

	.share {
		color: #FFFFFF;
		background-color: #1A4B5C;
	}

	.page-sign {
		margin-top: 24rpx;
		text-align: center;
		font-size: 22rpx;
		color: #A7B7BF;
	}
</style>
