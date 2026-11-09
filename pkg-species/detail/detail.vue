<template>
	<view class="detail-content">
		<!-- 自定义导航：路由已配置 navigationStyle: custom，避免与系统导航叠加 -->
		<view class="custom-nav" :style="{ paddingTop: statusBarHeight + 'px' }">
			<view class="nav-bar">
				<view class="nav-side" @click="goBack">
					<text class="nav-back">‹</text>
				</view>
				<view class="nav-title">{{ detail ? detail.name : '' }}</view>
				<view class="nav-side"></view>
			</view>
		</view>
		<view class="nav-spacer" :style="{ height: (statusBarHeight + 44) + 'px' }"></view>

		<!-- 加载态：详情骨架屏 -->
		<SkeletonList v-if="!detail && loading" :count="1" variant="detail"></SkeletonList>

		<!-- 加载失败 -->
		<EmptyState v-else-if="!detail" title="没找到这个物种" description="词条可能已被移除，换个物种看看"
			action-text="返回百科列表" @action="goBack"></EmptyState>

		<template v-else>
			<!-- 1. 头图画廊 -->
			<view class="gallery-block">
				<swiper class="gallery-swiper" :current="currentImage" circular @change="onSwiperChange">
					<swiper-item v-for="(img, index) in galleryImages" :key="index">
						<image class="hero-img" :src="img.url" mode="aspectFill" @error="onGalleryError(index)"
							@click="previewGallery(index)"></image>
					</swiper-item>
				</swiper>
				<view class="gallery-dots" v-if="galleryImages.length > 1">
					<view class="dot" v-for="(img, index) in galleryImages" :key="index"
						:class="{ active: index === currentImage }"></view>
				</view>
				<view class="gallery-thumbs" v-if="galleryImages.length > 1">
					<image class="thumb" v-for="(img, index) in galleryImages" :key="index" :src="img.url" mode="aspectFill"
						:class="{ active: index === currentImage }" @click="currentImage = index"></image>
				</view>
			</view>

			<!-- 2. 标题与分类头卡 -->
			<view class="head-card">
				<view class="title-row">
					<text class="species-name">{{ detail.name }}</text>
					<IucnBadge :code="detail.iucn && detail.iucn.code" :label="detail.iucn && detail.iucn.label" size="md"></IucnBadge>
				</view>

				<view class="alias-row" v-if="aliases.length">
					<text class="alias-pill" v-for="item in aliases" :key="item">{{ item }}</text>
				</view>

				<view class="latin-row" v-if="detail.latinName || detail.enName">
					<text class="latin" v-if="detail.latinName">{{ detail.latinName }}</text>
					<text class="en-name" v-if="detail.enName">{{ detail.enName }}</text>
				</view>

				<view class="tag-line">
					<view class="local-tag" v-if="detail.local">
						<image class="local-tag-icon" src="/static/icons/compass.svg" mode="aspectFit"></image>
						<text>福建沿海特色物种</text>
					</view>
					<view class="zone-tag" v-if="detail.habitatZone" @click="goZone">
						<text>{{ detail.habitatZone.name }}</text>
						<text class="zone-tag-badge">{{ detail.habitatZone.badge }}</text>
					</view>
				</view>

				<view class="breadcrumb" v-if="breadcrumb">
					<text class="crumb">{{ breadcrumb }}</text>
				</view>

				<view class="tts-row">
					<TtsButton :tts-id="'detail-' + detail.id" :text="ttsSummaryText" label="语音讲解"></TtsButton>
					<text class="tts-tip">离开本页会自动停止播报</text>
				</view>
			</view>

			<view class="safety-banner" v-if="safety" :style="{ backgroundColor: safety.bg, borderColor: safety.color }">
				<view class="safety-head">
					<view class="safety-mark" :style="{ backgroundColor: safety.color }">
						<text class="safety-mark-text">!</text>
					</view>
					<text class="safety-label" :style="{ color: safety.color }">{{ safety.label }}</text>
				</view>
				<view class="safety-tip">{{ safety.tip }}</view>
			</view>

			<!-- 3. 核心操作栏 -->
			<view class="action-bar">
				<view class="action-item" @click="toggleFavorite">
					<image class="action-icon" :src="favorited ? '/static/icons/heart-fill.svg' : '/static/icons/heart.svg'"
						mode="aspectFit"></image>
					<text class="action-text" :class="{ active: favorited }">{{ favorited ? '已收藏' : '收藏' }}</text>
				</view>
				<view class="action-item ai" @click="askAi">
					<image class="action-icon" src="/static/icons/sparkle.svg" mode="aspectFit"></image>
					<text class="action-text">问问 AI</text>
				</view>
				<view class="action-item" @click="shareSpecies">
					<image class="action-icon" src="/static/icons/share.svg" mode="aspectFit"></image>
					<text class="action-text">分享</text>
				</view>
			</view>

			<!-- 4. 核心属性网格 -->
			<view class="section" v-if="statItems.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>核心档案</text>
				</view>
				<view class="stats-grid">
					<view class="stat-cell" v-for="item in statItems" :key="item.label">
						<view class="stat-value">{{ item.value }}</view>
						<view class="stat-label">{{ item.label }}</view>
					</view>
				</view>
			</view>

			<!-- 5. 野外辨认要点 -->
			<view class="section" v-if="identifyTips.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>野外辨认要点</text>
				</view>
				<view class="tip-list">
					<view class="tip-item" v-for="(tip, index) in identifyTips" :key="index">
						<text class="tip-index">{{ index + 1 }}</text>
						<text class="tip-text">{{ tip }}</text>
					</view>
				</view>
			</view>

			<!-- 6. 详细介绍等文字段 -->
			<view class="section" v-if="introText || detail.descriptionNodes">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>物种介绍</text>
				</view>
				<text class="paragraph" v-if="introText">{{ introText }}</text>
				<rich-text v-else :nodes="detail.descriptionNodes"></rich-text>
			</view>

			<view class="section" v-if="detail.morphology">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>形态特征</text>
				</view>
				<text class="paragraph">{{ detail.morphology }}</text>
			</view>

			<view class="section" v-if="habitPairs.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>生活习性</text>
				</view>
				<view class="habit-row" v-for="(pair, index) in habitPairs" :key="index">
					<text class="habit-label">{{ pair[0] }}</text>
					<text class="habit-text">{{ pair[1] }}</text>
				</view>
			</view>

			<view class="section" v-if="detail.conservation">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>保护现状</text>
				</view>
				<text class="paragraph">{{ detail.conservation }}</text>
			</view>

			<!-- 7. 趣味冷知识 -->
			<view class="section" v-if="funFacts.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>趣味冷知识</text>
				</view>
				<view class="fact-item" v-for="(fact, index) in funFacts" :key="index">
					<text class="fact-index">0{{ index + 1 }}</text>
					<text class="fact-text">{{ fact }}</text>
				</view>
			</view>

			<!-- 8. 相似物种 -->
			<view class="section" v-if="similarList.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>相似物种</text>
				</view>
				<scroll-view class="similar-scroll" scroll-x enable-flex :show-scrollbar="false">
					<view class="similar-card" v-for="item in similarList" :key="item.id" @click="goSimilar(item)">
						<image class="similar-img" :src="item.thumb || '/static/species/placeholder-1.png'" mode="aspectFill"
							@error="onSimilarError(item)"></image>
						<view class="similar-name">{{ item.name }}</view>
						<view class="similar-latin">{{ item.latinName }}</view>
					</view>
				</scroll-view>
			</view>

			<!-- 9. 资料来源与图片署名 -->
			<view class="section source-section" v-if="imageCredits.length || sourceList.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>资料来源与图片许可</text>
				</view>
				<view class="credit-item" v-for="(item, index) in imageCredits" :key="'c' + index">
					<text class="credit-text">图片：{{ item.author }} · {{ item.license }}</text>
				</view>
				<view class="credit-item" v-for="(item, index) in sourceList" :key="'s' + index">
					<text class="credit-text">资料：{{ item.title }}</text>
				</view>
			</view>

			<view class="page-sign">学号 {{ studentId }} · 数据仅用于课程演示</view>
		</template>
	</view>
</template>

<script>
	import { fetchSpeciesDetail } from '@/api/species.js'
	import { APP_INFO } from '@/config/app.js'
	import { ROUTES } from '@/config/routes.js'
	import { go, back } from '@/utils/router.js'
	import { useUserStore } from '@/stores/user.js'
	import { useSearchStore } from '@/stores/search.js'
	import { requireLogin } from '@/utils/auth-guard.js'
	import { isFavorite, toggleFavorite } from '@/utils/favorites.js'
	import { toast } from '@/utils/toast.js'

	export default {
		setup() {
			return { userStore: useUserStore(), searchStore: useSearchStore() }
		},
		data() {
			return {
				statusBarHeight: uni.getSystemInfoSync().statusBarHeight || 0,
				studentId: APP_INFO.studentId,
				detail: null,
				loading: true,
				brokenIndex: -1,
				currentImage: 0,
				favorited: false
			}
		},
		computed: {
			aliases() {
				return (this.detail && Array.isArray(this.detail.aliases) ? this.detail.aliases : []).slice(0, 4)
			},
			/** 头图画廊：优先用带作者的 mediaImages，退回归一后的 images 字符串 */
			galleryImages() {
				const detail = this.detail
				if (!detail) return []
				const list = []
				const media = Array.isArray(detail.mediaImages) ? detail.mediaImages : []
				media.forEach((item) => {
					if (item && item.large) list.push({ url: item.large, author: item.author, license: item.license })
				})
				if (!list.length) {
					(Array.isArray(detail.images) ? detail.images : []).forEach((url) => {
						if (url && String(url).indexOf('gallery-3.png') < 0) list.push({ url: url, author: '', license: '' })
					})
				}
				if (!list.length) list.push({ url: '/static/species/placeholder-1.png', author: '', license: '' })
				return list.map((item, index) => (index === this.brokenIndex ? Object.assign({}, item, {
					url: '/static/species/placeholder-1.png'
				}) : item))
			},
			safety() {
				return (this.detail && this.detail.safety) || null
			},
			/** 朗读文本：名称 + 分类 + 学名 + 简介 + 形态 + 第一条冷知识 */
			ttsSummaryText() {
				const detail = this.detail
				if (!detail) return ''
				const parts = [detail.name]
				if (detail.groupName) parts.push('，属于' + detail.groupName)
				if (detail.latinName) parts.push('，学名 ' + detail.latinName)
				if (detail.summary) parts.push('。' + detail.summary)
				if (detail.morphology) parts.push('。形态特征：' + detail.morphology)
				const fact = Array.isArray(detail.funFacts) && detail.funFacts.length ? detail.funFacts[0] : ''
				if (fact) parts.push('。冷知识：' + fact)
				return parts.join('')
			},
			breadcrumb() {
				const taxonomy = (this.detail && this.detail.taxonomy) || {}
				const parts = [taxonomy.phylum, taxonomy.class, taxonomy.order, taxonomy.family].filter(Boolean)
				return parts.join(' › ')
			},
			/** 2×3 属性网格：六个常看字段，空值不占格子 */
			statItems() {
				const stats = (this.detail && this.detail.stats) || {}
				const legacy = (this.detail && this.detail.legacyStats) || {}
				const pick = (value, legacyKey) => {
					if (value && String(value).trim()) return String(value).trim()
					return legacyKey && legacy[legacyKey] ? String(legacy[legacyKey]) : ''
				}
				const items = [
					{ label: '体长', value: pick(stats.length, '体长') },
					{ label: '体重', value: pick(stats.weight, '体重') },
					{ label: '寿命', value: pick(stats.lifespan, '寿命') },
					{ label: '栖息深度', value: pick(stats.depth, '深度') },
					{ label: '食性', value: pick(stats.diet, '食性') },
					{ label: '分布', value: pick(stats.habitat || stats.distribution, '分布') }
				]
				return items.filter((item) => item.value)
			},
			introText() {
				return (this.detail && this.detail.intro) || ''
			},
			habitPairs() {
				const habits = this.detail && Array.isArray(this.detail.habits) ? this.detail.habits : []
				return habits.filter((item) => Array.isArray(item) && item.length >= 2)
			},
			identifyTips() {
				return (this.detail && Array.isArray(this.detail.identifyTips) ? this.detail.identifyTips : []).slice(0, 4)
			},
			funFacts() {
				return (this.detail && Array.isArray(this.detail.funFacts) ? this.detail.funFacts : []).slice(0, 3)
			},
			similarList() {
				return (this.detail && Array.isArray(this.detail.similar) ? this.detail.similar : []).slice(0, 6)
			},
			/** 图片署名去重：同一作者同一许可只出现一次 */
			imageCredits() {
				const seen = {}
				const list = []
				const media = (this.detail && Array.isArray(this.detail.mediaImages)) ? this.detail.mediaImages : []
				media.forEach((item) => {
					const author = item.author || '未标注'
					const license = item.license || '未标注'
					if (author === '课程演示素材') return
					const key = author + '|' + license
					if (seen[key]) return
					seen[key] = true
					list.push({ author: author, license: license })
				})
				return list
			},
			sourceList() {
				const list = (this.detail && Array.isArray(this.detail.sources)) ? this.detail.sources : []
				return list.slice(0, 4)
			}
		},
		onLoad(options) {
			const id = (options && options.id) || 1
			this.loadDetail(id)
		},
		onShow() {
			// 从登录页返回后，收藏状态可能已经可以显示了
			if (this.detail) this.syncFavorite()
		},
		methods: {
			async loadDetail(id) {
				this.loading = true
				try {
					this.detail = await fetchSpeciesDetail(id)
					this.currentImage = 0
					this.syncFavorite()
				} catch (e) {
					this.detail = null
					uni.showToast({ title: '加载失败', icon: 'none' })
				} finally {
					this.loading = false
				}
			},
			onSwiperChange(event) {
				const index = event && event.detail ? Number(event.detail.current) : 0
				this.currentImage = Number.isNaN(index) ? 0 : index
			},
			onGalleryError(index) {
				if (this.brokenIndex !== index) this.brokenIndex = index
			},
			onSimilarError(item) {
				if (item) item.thumb = '/static/species/placeholder-1.png'
			},
			syncFavorite() {
				if (!this.detail) return
				const user = this.userStore.userInfo
				const uid = user ? user.id : ''
				this.favorited = isFavorite(uid, this.detail.id)
			},
			toggleFavorite() {
				if (!this.detail) return
				if (!requireLogin(ROUTES.DETAIL + '?id=' + this.detail.id)) return
				const result = toggleFavorite(this.userStore.userInfo.id, this.detail.id)
				this.favorited = result
				toast(result ? '已加入收藏' : '已取消收藏')
			},
			/** 详情页 → AI 对话页，把物种名带过去自动提问 */
			/** 生境标签：跳到百科页并按该生境筛选 */
			goZone() {
				if (!this.detail || !this.detail.habitatZone) return
				this.searchStore.setPendingFilter({ zone: this.detail.habitatZone.key })
				go(ROUTES.LIST)
			},
			askAi() {
				if (!this.detail) return
				go(ROUTES.CHAT + '?ask=' + encodeURIComponent(this.detail.name))
			},
			goSimilar(item) {
				if (!item || !item.id) return
				go(ROUTES.DETAIL + '?id=' + item.id)
			},
			shareSpecies() {
				if (!this.detail) return
				const name = this.detail.name
				const category = this.detail.groupName || this.detail.category || ''
				const text = name + '（' + category + '）— ' + APP_INFO.name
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
			/** 展示图全屏预览：多图可左右切换，从点击的那张开始 */
			previewGallery(index) {
				const urls = this.galleryImages.map((item) => item.url).filter(Boolean)
				if (!urls.length) return
				uni.previewImage({ current: urls[index] || urls[0], urls: urls })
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

	/* 自定义导航 */
	.custom-nav {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 99;
		background-color: rgba(255, 255, 255, 0.96);
		backdrop-filter: blur(10px);
		border-bottom: 1rpx solid #E4E7EB;
	}

	.nav-bar {
		display: flex;
		align-items: center;
		height: 44px;
	}

	.nav-side {
		width: 88rpx;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.nav-back {
		font-size: 46rpx;
		color: #102A43;
		line-height: 1;
	}

	.nav-title {
		flex: 1;
		text-align: center;
		font-size: 30rpx;
		font-weight: 600;
		color: #102A43;
	}

	/* 头图画廊 */
	.gallery-block {
		position: relative;
		background-color: #E6F4F6;
	}

	.gallery-swiper {
		width: 100%;
		height: 480rpx;
	}

	.hero-img {
		width: 100%;
		height: 480rpx;
	}

	.gallery-dots {
		position: absolute;
		bottom: 96rpx;
		left: 0;
		right: 0;
		display: flex;
		justify-content: center;
		gap: 10rpx;
	}

	.dot {
		width: 12rpx;
		height: 12rpx;
		border-radius: 50%;
		background-color: rgba(255, 255, 255, 0.55);
	}

	.dot.active {
		width: 28rpx;
		border-radius: 6rpx;
		background-color: #FFFFFF;
	}

	.gallery-thumbs {
		position: absolute;
		right: 20rpx;
		bottom: 20rpx;
		display: flex;
		gap: 12rpx;
	}

	.thumb {
		width: 84rpx;
		height: 84rpx;
		border-radius: 12rpx;
		border: 3rpx solid rgba(255, 255, 255, 0.75);
		background-color: #EEF4F6;
	}

	.thumb.active {
		border-color: #FFFFFF;
		box-shadow: 0 4rpx 14rpx rgba(16, 42, 67, 0.28);
	}

	/* 标题头卡 */
	.head-card {
		padding: 26rpx 24rpx 22rpx;
		background-color: #FFFFFF;
		border-radius: 20rpx 20rpx 0 0;
		margin-top: -24rpx;
		position: relative;
	}

	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16rpx;
	}

	.species-name {
		font-size: 44rpx;
		font-weight: 700;
		color: #102A43;
	}

	.alias-row {
		display: flex;
		flex-wrap: wrap;
		gap: 10rpx;
		margin-top: 14rpx;
	}

	.alias-pill {
		padding: 4rpx 16rpx;
		font-size: 22rpx;
		color: #486581;
		background-color: #F4F7F9;
		border-radius: 999rpx;
	}

	.latin-row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 16rpx;
		margin-top: 12rpx;
	}

	.latin {
		font-size: 26rpx;
		font-style: italic;
		color: #486581;
	}

	.en-name {
		font-size: 22rpx;
		color: #829AB1;
	}

	.local-tag {
		display: inline-flex;
		align-items: center;
		gap: 8rpx;
		margin-top: 14rpx;
		padding: 6rpx 16rpx;
		background-color: #FDECEA;
		border-radius: 999rpx;
		font-size: 22rpx;
		color: #D92D20;
	}

	.local-tag-icon {
		width: 26rpx;
		height: 26rpx;
	}

	.breadcrumb {
		margin-top: 14rpx;
		font-size: 22rpx;
		color: #829AB1;
	}

	/* 操作栏 */
	.action-bar {
		display: flex;
		align-items: center;
		background-color: #FFFFFF;
		padding: 0 24rpx 22rpx;
		gap: 16rpx;
	}

	.action-item {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8rpx;
		height: 76rpx;
		border-radius: 999rpx;
		background-color: #F4F7F9;
	}

	.action-item.ai {
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
	}

	.action-item.ai .action-text {
		color: #FFFFFF;
		font-weight: 600;
	}

	.action-item.ai .action-icon {
		background-color: rgba(255, 255, 255, 0.94);
		border-radius: 50%;
		padding: 3rpx;
		box-sizing: border-box;
	}

	.action-icon {
		width: 32rpx;
		height: 32rpx;
	}

	.action-text {
		font-size: 26rpx;
		color: #486581;
	}

	.action-text.active {
		color: #F2695A;
		font-weight: 600;
	}

	/* 通用区块 */
	.section {
		margin: 20rpx 20rpx 0;
		padding: 24rpx;
		background-color: #FFFFFF;
		border-radius: 20rpx;
		box-shadow: 0 4rpx 14rpx rgba(16, 42, 67, 0.05);
	}

	.section-title {
		display: flex;
		align-items: center;
		gap: 12rpx;
		font-size: 30rpx;
		font-weight: 700;
		color: #102A43;
		margin-bottom: 18rpx;
	}

	.section-bar {
		width: 8rpx;
		height: 30rpx;
		border-radius: 4rpx;
		background: linear-gradient(180deg, #0E8C9E 0%, #1A4B5C 100%);
	}

	/* 属性网格 */
	.stats-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 14rpx;
	}

	.stat-cell {
		padding: 18rpx 10rpx;
		background-color: #F7FAFC;
		border-radius: 16rpx;
		text-align: center;
	}

	.stat-value {
		font-size: 24rpx;
		font-weight: 600;
		color: #102A43;
		line-height: 1.35;
	}

	.stat-label {
		margin-top: 8rpx;
		font-size: 20rpx;
		color: #829AB1;
	}

	/* 辨认要点 */
	.tip-list {
		display: flex;
		flex-direction: column;
		gap: 12rpx;
	}

	.tip-item {
		display: flex;
		align-items: flex-start;
		padding: 16rpx;
		background-color: #FFF8EC;
		border-radius: 14rpx;
	}

	.tip-index {
		width: 34rpx;
		height: 34rpx;
		line-height: 34rpx;
		text-align: center;
		border-radius: 50%;
		background-color: #F79009;
		color: #FFFFFF;
		font-size: 20rpx;
		flex-shrink: 0;
		margin-right: 12rpx;
	}

	.tip-text {
		flex: 1;
		font-size: 24rpx;
		line-height: 1.6;
		color: #486581;
	}

	.paragraph {
		font-size: 26rpx;
		line-height: 1.8;
		color: #486581;
	}

	.habit-row {
		display: flex;
		align-items: flex-start;
		margin-bottom: 14rpx;
	}

	.habit-label {
		width: 96rpx;
		font-size: 24rpx;
		font-weight: 600;
		color: #0E8C9E;
		flex-shrink: 0;
	}

	.habit-text {
		flex: 1;
		font-size: 24rpx;
		line-height: 1.6;
		color: #486581;
	}

	/* 冷知识 */
	.fact-item {
		display: flex;
		align-items: flex-start;
		padding: 16rpx 0;
		border-bottom: 1rpx solid #F0F4F8;
	}

	.fact-item:last-child {
		border-bottom: none;
	}

	.fact-index {
		font-size: 32rpx;
		font-weight: 700;
		color: #CFF3F7;
		margin-right: 14rpx;
		line-height: 1;
		font-style: italic;
	}

	.fact-text {
		flex: 1;
		font-size: 24rpx;
		line-height: 1.6;
		color: #486581;
	}

	/* 相似物种 */
	.similar-scroll {
		display: flex;
		flex-direction: row;
		white-space: nowrap;
	}

	.similar-card {
		display: inline-flex;
		flex-direction: column;
		width: 190rpx;
		margin-right: 16rpx;
		flex-shrink: 0;
	}

	.similar-img {
		width: 190rpx;
		height: 150rpx;
		border-radius: 16rpx;
		background-color: #EEF4F6;
	}

	.similar-name {
		margin-top: 10rpx;
		font-size: 24rpx;
		font-weight: 600;
		color: #102A43;
	}

	.similar-latin {
		font-size: 20rpx;
		font-style: italic;
		color: #829AB1;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* 署名 */
	.source-section {
		background-color: #FFFFFF;
	}

	.credit-item {
		margin-bottom: 8rpx;
	}

	.credit-text {
		font-size: 20rpx;
		line-height: 1.6;
		color: #829AB1;
	}

	.page-sign {
		margin-top: 24rpx;
		text-align: center;
		font-size: 20rpx;
		color: #B0C0CE;
	}
	.tag-line {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 12rpx;
		margin-top: 14rpx;
	}

	.zone-tag {
		display: inline-flex;
		align-items: center;
		gap: 8rpx;
		padding: 6rpx 16rpx;
		border-radius: 999rpx;
		background-color: #E6F4F6;
		color: #0C4A60;
		font-size: 22rpx;
	}

	.zone-tag-badge {
		font-size: 18rpx;
		color: #0E8C9E;
	}

	.tts-row {
		display: flex;
		align-items: center;
		gap: 14rpx;
		margin-top: 20rpx;
	}

	.tts-tip {
		font-size: 19rpx;
		color: #A0AEC0;
	}

	.safety-banner {
		margin: 20rpx 20rpx 0;
		padding: 22rpx 24rpx;
		border-radius: 18rpx;
		border-left-width: 8rpx;
		border-left-style: solid;
	}

	.safety-head {
		display: flex;
		align-items: center;
		gap: 12rpx;
	}

	.safety-mark {
		width: 32rpx;
		height: 32rpx;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.safety-mark-text {
		color: #FFFFFF;
		font-size: 22rpx;
		font-weight: 700;
		line-height: 1;
	}

	.safety-label {
		font-size: 26rpx;
		font-weight: 700;
	}

	.safety-tip {
		margin-top: 10rpx;
		font-size: 23rpx;
		line-height: 1.7;
		color: #486581;
	}
</style>
