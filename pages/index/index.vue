<template>
	<view class="content">
		<!-- 深海博物长卷头图：弧形渐变 + 悬浮毛玻璃搜索 -->
		<view class="hero">
			<view class="hero-sky"></view>
			<view class="hero-wave wave-1"></view>
			<view class="hero-wave wave-2"></view>
			<view class="hero-wave wave-3"></view>

			<view class="hero-body">
				<view class="hero-eyebrow">观海识物 · OBSERVE THE SEA</view>
				<view class="hero-title">观海识物</view>
				<view class="hero-sub">从海岸潮间带、滨海飞羽到蔚蓝深海 · 收录 {{ totalSpecies || 150 }} 种权威图鉴</view>

				<view class="hero-search">
					<image class="hero-search-icon" src="/static/icons/search.svg" mode="aspectFit"></image>
					<input class="hero-search-input" type="text" placeholder="搜物种 / 学名，如：藤壶、中华白海豚"
						placeholder-class="hero-search-ph" v-model="searchText" confirm-type="search" @confirm="handleSearch" />
					<view class="hero-search-btn" @click="handleSearch">搜索</view>
				</view>
			</view>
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

		<!-- 四生境探索 -->
		<view class="section-head">
			<text class="section-title">四生境探索</text>
			<text class="section-sub">从潮间带到深海，四种完全不同的生存现场</text>
		</view>
		<view class="zone-grid">
			<view class="zone-card" v-for="(item, index) in zones" :key="item.key" :class="'zone-tone-' + index"
				@click="goZone(item)">
				<image v-if="visualsReady" class="zone-bg" :src="zoneImage(item)" mode="aspectFill"
					@error="onZoneImageError(item)"></image>
				<view class="zone-shade"></view>
				<view class="zone-badge">{{ item.badge }}</view>
				<view class="zone-name">{{ item.name }}</view>
				<view class="zone-sub">{{ item.sub }}</view>
				<view class="zone-arrow">探索 →</view>
			</view>
		</view>

		<!-- 本期推荐轮播：带 query 的入口点击后会解析成筛选条件 -->
		<swiper v-if="bannerList.length" class="banner-swiper" indicator-dots autoplay circular :interval="4500"
			indicator-color="rgba(255,255,255,0.45)" indicator-active-color="#FFFFFF">
			<swiper-item v-for="item in bannerList" :key="item.id" @click="onBannerClick(item)">
				<view class="banner-item" :style="{ background: item.bg || 'linear-gradient(135deg,#0C4A60 0%,#0E8C9E 100%)' }">
					<image v-if="item.image && visualsReady" class="banner-img" :src="item.image" mode="aspectFill"
						@error="onBannerImageError(item)"></image>
					<view class="banner-mask"></view>
					<view class="banner-text">
						<view class="banner-title">{{ item.title }}</view>
						<view class="banner-subtitle">{{ item.subtitle }}</view>
					</view>
					<view class="banner-cta" v-if="item.link">进入 →</view>
				</view>
			</swiper-item>
		</swiper>

		<!-- 今日物种：杂志封面大卡 + 语音播报 -->
		<view class="daily-card" v-if="daily" @click="goToDetail(daily)">
			<view class="daily-cover">
				<image class="daily-img" :src="daily.thumb || daily.image" mode="aspectFill" @error="onDailyImgError"></image>
				<view class="daily-cover-mask"></view>
				<view class="daily-cover-text">
					<view class="daily-label">今日物种 · SPECIES OF THE DAY</view>
					<view class="daily-name">{{ daily.name }}</view>
					<view class="daily-latin">{{ daily.latinName }}</view>
				</view>
				<view class="daily-badge">
					<IucnBadge :code="daily.iucn && daily.iucn.code" :label="daily.iucn && daily.iucn.label" size="sm"></IucnBadge>
				</view>
			</view>
			<view class="daily-body">
				<view class="daily-meta">
					<text class="daily-zone" v-if="daily.habitatZone">{{ daily.habitatZone.name }}</text>
					<text class="daily-dot">·</text>
					<text class="daily-fact">{{ dailyFact }}</text>
				</view>
				<view class="daily-actions">
					<TtsButton :tts-id="'daily-' + daily.id" :text="dailyTtsText" label="听今日物种" compact></TtsButton>
					<text class="daily-more">查看词条 →</text>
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

		<!-- 海洋科普微专栏 -->
		<view class="section-head">
			<text class="section-title">海洋科普微专栏</text>
			<text class="section-sub">潮间带、珊瑚礁、候鸟与鲸落</text>
		</view>
		<view class="article-list">
			<view class="article-card" v-for="item in articles" :key="item.id" @click="goArticle(item)">
				<image class="article-cover" :src="item.cover" mode="aspectFill" @error="onArticleCoverError(item)"></image>
				<view class="article-body">
					<view class="article-meta">
						<text class="article-tag">{{ item.category }}</text>
						<text class="article-time">{{ item.minutes }} 分钟</text>
					</view>
					<view class="article-title">{{ item.title }}</view>
					<view class="article-summary">{{ item.summary }}</view>
				</view>
			</view>
		</view>

		<view class="section-head">
			<text class="section-title">热门海洋生物</text>
			<text class="section-sub">共{{ totalSpecies }}种 · 本地{{ localTotal }}种</text>
		</view>

		<!-- 首屏加载：骨架屏 -->
		<SkeletonList v-if="loading" :count="4" variant="card"></SkeletonList>
		<EmptyState v-else-if="!hotList.length" title="暂无热门物种" description="下拉刷新或稍后再试"
			action-text="重新加载" @action="loadHome"></EmptyState>
		<view v-else>
			<SpeciesCard v-for="item in hotList" :key="item.id" :item="item" @select="goToDetail"></SpeciesCard>
		</view>

		<!-- 品牌底栏（原开发人员/学号区块已移除） -->
		<view class="brand-footer">
			<view class="brand-line"></view>
			<view class="brand-title">观海识物</view>
			<view class="brand-sub">潮间带至深海 AI 生态图鉴</view>
			<view class="brand-tip">数据用于课程演示 · 生物信息以野外观察为准</view>
		</view>

		<PrivacyPopup />
	</view>
</template>

<script>
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { useSearchStore } from '@/stores/search.js'
	import { fetchHomeData, fetchArticles, HABITAT_ZONES } from '@/api/species.js'
	import { stop } from '@/utils/tts.js'

	/**
	 * 是否已经接入百炼生成的轮播图与四生境实景插画（/static/banners、/static/zones）。
	 * 资源还没落盘时置 false：页面用渐变底色渲染，不发起图片请求，也就不会刷出成片 404。
	 * WP9d 把图片放进 static 之后改成 true 即可，不需要动其他代码。
	 */
	const NEW_VISUALS_READY = false

	export default {
		setup() {
			return { searchStore: useSearchStore() }
		},
		data() {
			return {
				zones: HABITAT_ZONES,
				bannerList: [],
				visualsReady: NEW_VISUALS_READY,
				daily: null,
				hotList: [],
				articles: [],
				localPreview: [],
				totalSpecies: 0,
				localTotal: 0,
				loading: true,
				searchText: '',
				dailyBroken: false
			}
		},
		computed: {
			/** 有冷知识就展示冷知识，没有就退回一句简介，卡片不留空 */
			dailyFact() {
				const daily = this.daily
				if (!daily) return ''
				if (Array.isArray(daily.funFacts) && daily.funFacts.length) return daily.funFacts[0]
				return daily.summary || daily.desc || ''
			},
			/** 朗读文本：名称 + 简介 + 冷知识，够听又不冗长 */
			dailyTtsText() {
				const daily = this.daily
				if (!daily) return ''
				const parts = [daily.name]
				if (daily.groupName) parts.push('，' + daily.groupName + '物种')
				if (daily.summary) parts.push('。' + daily.summary)
				if (this.dailyFact && this.dailyFact !== daily.summary) parts.push('。' + this.dailyFact)
				return parts.join('')
			}
		},
		onLoad() {
			this.loadHome()
			this.loadArticles()
		},
		onHide() {
			// 切到百科/我的时停止「今日物种」朗读
			stop()
		},
		methods: {
			/** 首页数据一把取回：每日一物种、热门、福建沿海、总数 */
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
					this.hotList = []
					uni.showToast({ title: '首页数据加载失败', icon: 'none' })
				} finally {
					this.loading = false
				}
			},
			/** 专栏精选：取前 4 篇，入口只在首页露出标题与摘要 */
			async loadArticles() {
				try {
					const list = await fetchArticles()
					this.articles = Array.isArray(list) ? list.slice(0, 4) : []
				} catch (e) {
					this.articles = []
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
			onArticleCoverError(item) {
				if (item && item.cover !== '/static/species/placeholder-1.png') {
					item.cover = '/static/species/placeholder-1.png'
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
			/** 生境实景图路径；资源未就绪时返回空串，模板会走渐变 */
			zoneImage(item) {
				if (!this.visualsReady || !item || !item.key) return ''
				return '/static/zones/zone-' + item.key + '.jpg'
			},
			onZoneImageError(item) {
				// 单张图缺失就退回渐变底色，不影响点击
				if (item) item.__bgBroken = true
			},
			onBannerImageError(item) {
				if (item) item.image = ''
			},
			/**
			 * 轮播点击。
			 * 后端下发的 link 可能是 '/pages/list/list?local=1' 这种带参数的 tab 页地址，
			 * 而 switchTab 不能带 query，直接 go 会把筛选条件丢掉——这里先解析成 searchStore 的筛选条件。
			 */
			onBannerClick(item) {
				const link = String((item && item.link) || '').trim()
				if (!link) return
				const queryIndex = link.indexOf('?')
				if (queryIndex >= 0) {
					const path = link.slice(0, queryIndex)
					if (path === ROUTES.LIST) {
						const query = link.slice(queryIndex + 1)
						const filter = {}
						query.split('&').forEach((pair) => {
							if (!pair) return
							const kv = pair.split('=')
							const key = decodeURIComponent(kv[0] || '')
							const value = decodeURIComponent(kv.slice(1).join('=') || '')
							if (key === 'local') filter.local = value === '1' || value === 'true'
							else if (key === 'zone') filter.zone = value
							else if (key === 'group') filter.group = value
							else if (key === 'iucn') filter.iucn = value
							else if (key === 'keyword') filter.keyword = value
						})
						this.searchStore.setPendingFilter(filter)
						go(ROUTES.LIST)
						return
					}
				}
				go(link)
			},
			/** 四生境：整组筛选条件交给百科页 */
			goZone(item) {
				if (!item || !item.key) return
				this.searchStore.setPendingFilter({ zone: item.key })
				go(ROUTES.LIST)
			},
			/** 福建沿海专题 */
			goLocalTopic() {
				this.searchStore.setPendingFilter({ local: true })
				go(ROUTES.LIST)
			},
			goArticle(item) {
				if (!item || !item.id) return
				go(ROUTES.ARTICLE + '?id=' + encodeURIComponent(item.id))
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
		/* 深海博物长卷专用色 */
		--cxk-abyss: #071E2E;
		--cxk-deep: #0C4A60;
		--cxk-tide: #0E8C9E;
	}
</style>

<style scoped>
	.content {
		padding: 0 0 40rpx;
		background-color: #EEF4F6;
		min-height: 100vh;
	}

	/* ==================== 深海博物长卷头图 ==================== */
	.hero {
		position: relative;
		overflow: hidden;
		border-radius: 0 0 48rpx 48rpx;
		background: linear-gradient(168deg, #071E2E 0%, #0C4A60 52%, #0E8C9E 100%);
		padding-bottom: 40rpx;
	}

	/* 水下光柱：两条极淡的斜向亮带，做出深海纵深感 */
	.hero-sky {
		position: absolute;
		top: -120rpx;
		left: 40rpx;
		width: 220rpx;
		height: 520rpx;
		background: linear-gradient(180deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0) 100%);
		transform: rotate(18deg);
		filter: blur(6rpx);
	}

	/* 三道弧形水波，模拟长卷下缘 */
	.hero-wave {
		position: absolute;
		left: -20%;
		width: 140%;
		border-radius: 50%;
		background: rgba(255, 255, 255, 0.05);
	}

	.wave-1 {
		bottom: -150rpx;
		height: 260rpx;
	}

	.wave-2 {
		bottom: -190rpx;
		height: 300rpx;
		background: rgba(255, 255, 255, 0.06);
	}

	.wave-3 {
		bottom: -230rpx;
		height: 340rpx;
		background: rgba(255, 255, 255, 0.04);
	}

	.hero-body {
		position: relative;
		z-index: 2;
		padding: calc(var(--status-bar-height, 0px) + 40rpx) 36rpx 0;
	}

	.hero-eyebrow {
		font-size: 20rpx;
		letter-spacing: 4rpx;
		color: rgba(255, 255, 255, 0.62);
	}

	.hero-title {
		margin-top: 14rpx;
		font-size: 72rpx;
		font-weight: 700;
		letter-spacing: 8rpx;
		color: #FFFFFF;
		text-shadow: 0 6rpx 24rpx rgba(0, 0, 0, 0.28);
	}

	.hero-sub {
		margin-top: 14rpx;
		font-size: 24rpx;
		line-height: 1.6;
		color: rgba(255, 255, 255, 0.82);
	}

	/* 悬浮毛玻璃搜索栏 */
	.hero-search {
		margin-top: 34rpx;
		display: flex;
		align-items: center;
		height: 88rpx;
		padding: 0 12rpx 0 26rpx;
		border-radius: 999rpx;
		background-color: rgba(255, 255, 255, 0.18);
		border: 1rpx solid rgba(255, 255, 255, 0.28);
		backdrop-filter: blur(18rpx);
		box-shadow: 0 10rpx 30rpx rgba(0, 0, 0, 0.18);
	}

	.hero-search-icon {
		width: 32rpx;
		height: 32rpx;
		margin-right: 12rpx;
		border-radius: 50%;
		background-color: rgba(255, 255, 255, 0.9);
		padding: 6rpx;
		box-sizing: border-box;
	}

	.hero-search-input {
		flex: 1;
		height: 88rpx;
		font-size: 26rpx;
		color: #FFFFFF;
	}

	.hero-search-ph {
		color: rgba(255, 255, 255, 0.6);
	}

	.hero-search-btn {
		height: 64rpx;
		line-height: 64rpx;
		padding: 0 30rpx;
		border-radius: 999rpx;
		background-color: #FFFFFF;
		color: #0C4A60;
		font-size: 24rpx;
		font-weight: 700;
	}

	/* ==================== 功能入口 ==================== */
	.menu-grid {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 16rpx;
		margin: -28rpx 24rpx 0;
		position: relative;
		z-index: 3;
	}

	.menu-item {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 24rpx 8rpx 20rpx;
		background-color: #FFFFFF;
		border-radius: 20rpx;
		box-shadow: 0 8rpx 22rpx rgba(7, 30, 46, 0.08);
	}

	.menu-item:active {
		background-color: #F4F9FB;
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

	/* ==================== 区块标题 ==================== */
	.section-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		padding: 40rpx 30rpx 18rpx;
	}

	.section-title {
		font-size: 34rpx;
		font-weight: 700;
		color: #071E2E;
		letter-spacing: 1rpx;
	}

	.section-sub {
		font-size: 21rpx;
		color: #829AB1;
	}

	/* ==================== 四生境 2×2 ==================== */
	.zone-grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 18rpx;
		padding: 0 24rpx;
	}

	.zone-card {
		position: relative;
		padding: 26rpx 22rpx 22rpx;
		border-radius: 22rpx;
		color: #FFFFFF;
		overflow: hidden;
		box-shadow: 0 10rpx 24rpx rgba(7, 30, 46, 0.16);
	}

	.zone-tone-0 {
		background: linear-gradient(150deg, #B45309 0%, #F79009 100%);
	}

	.zone-tone-1 {
		background: linear-gradient(150deg, #0C4A60 0%, #2E90FA 130%);
	}

	.zone-tone-2 {
		background: linear-gradient(150deg, #0E8C9E 0%, #12B76A 130%);
	}

	.zone-tone-3 {
		background: linear-gradient(150deg, #071E2E 0%, #0C4A60 100%);
	}

	.zone-card:active {
		opacity: 0.9;
	}

	.zone-badge {
		display: inline-block;
		padding: 4rpx 14rpx;
		font-size: 18rpx;
		border-radius: 999rpx;
		background-color: rgba(255, 255, 255, 0.22);
	}

	.zone-name {
		margin-top: 16rpx;
		font-size: 30rpx;
		font-weight: 700;
	}

	.zone-sub {
		margin-top: 8rpx;
		font-size: 20rpx;
		line-height: 1.5;
		color: rgba(255, 255, 255, 0.82);
	}

	.zone-arrow {
		margin-top: 16rpx;
		font-size: 21rpx;
		color: rgba(255, 255, 255, 0.92);
	}

	/* ==================== 今日物种 ==================== */
	.daily-card {
		margin: 40rpx 24rpx 0;
		border-radius: 24rpx;
		overflow: hidden;
		background-color: #FFFFFF;
		box-shadow: 0 14rpx 34rpx rgba(7, 30, 46, 0.12);
	}

	.daily-cover {
		position: relative;
		height: 340rpx;
	}

	.daily-img {
		width: 100%;
		height: 340rpx;
	}

	.daily-cover-mask {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 220rpx;
		background: linear-gradient(180deg, rgba(7, 30, 46, 0) 0%, rgba(7, 30, 46, 0.86) 100%);
	}

	.daily-cover-text {
		position: absolute;
		left: 26rpx;
		bottom: 24rpx;
		right: 26rpx;
	}

	.daily-label {
		font-size: 18rpx;
		letter-spacing: 2rpx;
		color: rgba(255, 255, 255, 0.72);
	}

	.daily-name {
		margin-top: 6rpx;
		font-size: 46rpx;
		font-weight: 700;
		color: #FFFFFF;
	}

	.daily-latin {
		margin-top: 2rpx;
		font-size: 22rpx;
		font-style: italic;
		color: rgba(255, 255, 255, 0.78);
	}

	.daily-badge {
		position: absolute;
		right: 24rpx;
		top: 24rpx;
	}

	.daily-body {
		padding: 24rpx 26rpx 26rpx;
	}

	.daily-meta {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 10rpx;
	}

	.daily-zone {
		font-size: 20rpx;
		padding: 4rpx 14rpx;
		border-radius: 999rpx;
		color: #0E8C9E;
		background-color: #E6F4F6;
	}

	.daily-dot {
		color: #C6D2DB;
	}

	.daily-fact {
		flex: 1;
		min-width: 60%;
		font-size: 24rpx;
		line-height: 1.6;
		color: #486581;
	}

	.daily-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 20rpx;
		padding-top: 18rpx;
		border-top: 1rpx solid #EEF2F6;
	}

	.daily-more {
		font-size: 22rpx;
		color: #0E8C9E;
		font-weight: 600;
	}

	/* ==================== 福建沿海专题 ==================== */
	.local-card {
		display: flex;
		align-items: center;
		margin: 32rpx 24rpx 0;
		padding: 26rpx;
		border-radius: 22rpx;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		box-shadow: 0 12rpx 28rpx rgba(14, 140, 158, 0.26);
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

	/* ==================== 科普专栏 ==================== */
	.article-list {
		display: flex;
		flex-direction: column;
		gap: 18rpx;
		padding: 0 24rpx;
	}

	.article-card {
		display: flex;
		padding: 18rpx;
		border-radius: 20rpx;
		background-color: #FFFFFF;
		box-shadow: 0 6rpx 18rpx rgba(7, 30, 46, 0.06);
	}

	.article-card:active {
		background-color: #F7FAFC;
	}

	.article-cover {
		width: 190rpx;
		height: 150rpx;
		border-radius: 14rpx;
		background-color: #EEF4F6;
		flex-shrink: 0;
	}

	.article-body {
		flex: 1;
		min-width: 0;
		margin-left: 18rpx;
		display: flex;
		flex-direction: column;
		justify-content: center;
	}

	.article-meta {
		display: flex;
		align-items: center;
		gap: 12rpx;
	}

	.article-tag {
		font-size: 19rpx;
		padding: 3rpx 12rpx;
		border-radius: 999rpx;
		color: #0E8C9E;
		background-color: #E6F4F6;
	}

	.article-time {
		font-size: 19rpx;
		color: #829AB1;
	}

	.article-title {
		margin-top: 10rpx;
		font-size: 27rpx;
		font-weight: 700;
		line-height: 1.4;
		color: #102A43;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		overflow: hidden;
	}

	.article-summary {
		margin-top: 8rpx;
		font-size: 21rpx;
		line-height: 1.5;
		color: #829AB1;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		overflow: hidden;
	}

	/* ==================== 品牌底栏 ==================== */
	.brand-footer {
		margin: 48rpx 24rpx 0;
		padding: 34rpx 24rpx 10rpx;
		text-align: center;
	}

	.brand-line {
		width: 56rpx;
		height: 4rpx;
		border-radius: 2rpx;
		margin: 0 auto 20rpx;
		background: linear-gradient(90deg, #0E8C9E 0%, #071E2E 100%);
	}

	.brand-title {
		font-size: 30rpx;
		font-weight: 700;
		letter-spacing: 6rpx;
		color: #0C4A60;
	}

	.brand-sub {
		margin-top: 8rpx;
		font-size: 21rpx;
		color: #829AB1;
	}

	.brand-tip {
		margin-top: 16rpx;
		font-size: 19rpx;
		color: #B0C0CE;
	}
	/* 本期推荐轮播 */
	.banner-swiper {
		margin: 0 24rpx;
		height: 240rpx;
		border-radius: 22rpx;
		overflow: hidden;
		box-shadow: 0 12rpx 28rpx rgba(7, 30, 46, 0.16);
	}

	.banner-item {
		position: relative;
		width: 100%;
		height: 240rpx;
		display: flex;
		align-items: flex-end;
	}

	.banner-img {
		position: absolute;
		left: 0;
		top: 0;
		width: 100%;
		height: 100%;
	}

	.banner-mask {
		position: absolute;
		left: 0;
		right: 0;
		top: 0;
		bottom: 0;
		background: linear-gradient(120deg, rgba(7, 30, 46, 0.68) 0%, rgba(7, 30, 46, 0.12) 100%);
	}

	.banner-text {
		position: relative;
		z-index: 2;
		padding: 26rpx 28rpx;
	}

	.banner-title {
		font-size: 34rpx;
		font-weight: 700;
		color: #FFFFFF;
		text-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.35);
	}

	.banner-subtitle {
		margin-top: 8rpx;
		font-size: 22rpx;
		color: rgba(255, 255, 255, 0.86);
	}

	.banner-cta {
		position: absolute;
		right: 24rpx;
		bottom: 26rpx;
		z-index: 2;
		padding: 8rpx 20rpx;
		border-radius: 999rpx;
		background-color: rgba(255, 255, 255, 0.22);
		border: 1rpx solid rgba(255, 255, 255, 0.4);
		color: #FFFFFF;
		font-size: 20rpx;
	}

	.zone-bg {
		position: absolute;
		left: 0;
		top: 0;
		width: 100%;
		height: 100%;
	}

	.zone-shade {
		position: absolute;
		left: 0;
		right: 0;
		top: 0;
		bottom: 0;
		background: linear-gradient(160deg, rgba(7, 30, 46, 0.52) 0%, rgba(7, 30, 46, 0.1) 100%);
	}
</style>
