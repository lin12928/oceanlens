<template>
	<view class="article-page">
		<!-- 封面：深海渐变 + 大图 + 分类与阅读时长 -->
		<view class="article-hero" v-if="article">
			<image class="hero-img" :src="article.cover" mode="aspectFill" @error="onCoverError"></image>
			<view class="hero-mask"></view>
			<view class="hero-content">
				<view class="hero-meta">
					<text class="hero-tag">{{ article.category }}</text>
					<text class="hero-dot">·</text>
					<text class="hero-time">阅读约 {{ article.minutes }} 分钟</text>
				</view>
				<view class="hero-title">{{ article.title }}</view>
				<view class="hero-author">{{ article.author }}</view>
			</view>
		</view>

		<!-- 全局朗读控制条：长文阅读时吸顶（本页为默认导航，52px 让开原生标题栏） -->
		<TtsFloatBar :top="52"></TtsFloatBar>

		<view class="body-wrap" v-if="article">
			<!-- 导语引言框 + 听全文 -->
			<view class="lead-card">
				<view class="lead-quote">“</view>
				<view class="lead-text">{{ article.lead }}</view>
				<view class="lead-actions">
					<TtsButton :tts-id="'article-' + article.id" :text="articleTtsText" :title="article.title" label="听全文"></TtsButton>
					<text class="lead-tip">语音由设备合成，离线也能听</text>
				</view>
			</view>

			<!-- 分节正文 -->
			<view class="section-card" v-for="(section, index) in article.sections" :key="index">
				<view class="section-head">
					<text class="section-index">{{ pad(index + 1) }}</text>
					<text class="section-title">{{ section.title }}</text>
				</view>
				<view class="paragraph" v-for="(text, pi) in section.paragraphs" :key="pi">{{ text }}</view>
			</view>

			<!-- 关联物种 -->
			<view class="related-block" v-if="relatedList.length">
				<view class="related-title">本文关联物种</view>
				<view class="related-grid">
					<view class="related-card" v-for="item in relatedList" :key="item.id" @click="goSpecies(item)">
						<image class="related-img" :src="item.thumb || item.image || '/static/species/placeholder-1.png'"
							mode="aspectFill" @error="onRelatedError(item)"></image>
						<view class="related-info">
							<view class="related-name">{{ item.name }}</view>
							<view class="related-latin" v-if="item.latinName">{{ item.latinName }}</view>
						</view>
					</view>
				</view>
			</view>

			<view class="article-footer">观海识物 · 海洋科普微专栏 · 内容用于课程演示</view>
		</view>

		<EmptyState v-if="!article && loaded" title="文章走丢了" description="换个专栏再看看" action-text="返回首页"
			@action="goHome"></EmptyState>
	</view>
</template>

<script>
	import { fetchArticleDetail, fetchSpeciesByIds } from '@/api/species.js'
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { stop } from '@/utils/tts.js'

	/**
	 * 海洋科普微专栏阅读页。
	 * 排版按杂志走：封面大图 → 导语引言 → 分节正文 → 关联物种，
	 * 顶部提供「听全文」，正文用的是 utils/tts.js 的全局单例播报器。
	 */
	export default {
		data() {
			return {
				articleId: '',
				article: null,
				loaded: false,
				relatedList: []
			}
		},
		computed: {
			/** 朗读全文：标题 + 导语 + 各节标题与正文，控制在合理长度内 */
			articleTtsText() {
				const article = this.article
				if (!article) return ''
				const parts = [article.title, article.lead || '']
				;(article.sections || []).forEach((section) => {
					if (section.title) parts.push(section.title + '。')
					;(section.paragraphs || []).forEach((text) => parts.push(text))
				})
				return parts.join('。')
			}
		},
		onHide() {
			// 离开阅读页立即停播，防止「听全文」在后台继续念
			stop()
		},
		onLoad(options) {
			const id = (options && options.id) || ''
			this.articleId = String(id)
			this.loadArticle(this.articleId)
		},
		methods: {
			pad(n) {
				return n < 10 ? '0' + n : String(n)
			},
			async loadArticle(id) {
				try {
					const detail = await fetchArticleDetail(id)
					this.article = detail
					await this.loadRelated(detail && detail.related)
				} catch (e) {
					this.article = null
					uni.showToast({ title: '文章加载失败', icon: 'none' })
				} finally {
					this.loaded = true
				}
			},
			/** 关联物种：先用文章里给的 id/name 兜底列表，再尽量补全缩略图 */
			async loadRelated(related) {
				const base = (related || []).filter((item) => item && (item.id || item.name))
				this.relatedList = base.map((item) => ({
					id: item.id || null,
					name: item.name || '关联物种',
					latinName: item.latinName || '',
					thumb: item.thumb || ''
				}))
				const ids = base.map((item) => item.id).filter(Boolean)
				if (!ids.length) return
				try {
					const cards = await fetchSpeciesByIds(ids)
					if (!Array.isArray(cards) || !cards.length) return
					this.relatedList = this.relatedList.map((item) => {
						const hit = cards.find((card) => String(card.id) === String(item.id))
						if (!hit) return item
						return {
							id: item.id,
							name: hit.name || item.name,
							latinName: hit.latinName || item.latinName,
							thumb: hit.thumb || hit.image || item.thumb
						}
					})
				} catch (e) {
					// 关联卡片拿不到图不影响阅读
				}
			},
			onCoverError() {
				if (this.article && this.article.cover !== '/static/species/placeholder-1.png') {
					this.article.cover = '/static/species/placeholder-1.png'
				}
			},
			onRelatedError(item) {
				if (item) item.thumb = '/static/species/placeholder-1.png'
			},
			goSpecies(item) {
				if (!item || !item.id) {
					uni.showToast({ title: '该词条暂未收录详情', icon: 'none' })
					return
				}
				go(ROUTES.DETAIL + '?id=' + item.id)
			},
			goHome() {
				go(ROUTES.HOME)
			}
		}
	}
</script>

<style scoped>
	.article-page {
		min-height: 100vh;
		background-color: #F4F7F9;
		padding-bottom: 40rpx;
	}

	/* 封面 */
	.article-hero {
		position: relative;
		height: 420rpx;
		background: linear-gradient(160deg, #071E2E 0%, #0C4A60 100%);
		overflow: hidden;
	}

	.hero-img {
		width: 100%;
		height: 420rpx;
	}

	.hero-mask {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		top: 0;
		background: linear-gradient(180deg, rgba(7, 30, 46, 0.15) 0%, rgba(7, 30, 46, 0.88) 100%);
	}

	.hero-content {
		position: absolute;
		left: 30rpx;
		right: 30rpx;
		bottom: 30rpx;
	}

	.hero-meta {
		display: flex;
		align-items: center;
		gap: 10rpx;
	}

	.hero-tag {
		font-size: 19rpx;
		padding: 4rpx 14rpx;
		border-radius: 999rpx;
		background-color: rgba(255, 255, 255, 0.22);
		color: #FFFFFF;
	}

	.hero-dot {
		color: rgba(255, 255, 255, 0.5);
	}

	.hero-time {
		font-size: 20rpx;
		color: rgba(255, 255, 255, 0.78);
	}

	.hero-title {
		margin-top: 14rpx;
		font-size: 42rpx;
		font-weight: 700;
		line-height: 1.35;
		color: #FFFFFF;
		text-shadow: 0 4rpx 18rpx rgba(0, 0, 0, 0.3);
	}

	.hero-author {
		margin-top: 12rpx;
		font-size: 21rpx;
		color: rgba(255, 255, 255, 0.72);
	}

	.body-wrap {
		padding: 0 24rpx;
		margin-top: -28rpx;
		position: relative;
	}

	/* 导语 */
	.lead-card {
		padding: 28rpx 26rpx 22rpx;
		border-radius: 22rpx;
		background-color: #FFFFFF;
		box-shadow: 0 10rpx 28rpx rgba(7, 30, 46, 0.1);
		position: relative;
	}

	.lead-quote {
		font-size: 56rpx;
		line-height: 1;
		color: #D7E7EC;
		font-weight: 700;
	}

	.lead-text {
		margin-top: -10rpx;
		font-size: 26rpx;
		line-height: 1.8;
		color: #334E68;
	}

	.lead-actions {
		display: flex;
		align-items: center;
		gap: 14rpx;
		margin-top: 20rpx;
		padding-top: 18rpx;
		border-top: 1rpx solid #EEF2F6;
	}

	.lead-tip {
		font-size: 19rpx;
		color: #A0AEC0;
	}

	/* 分节 */
	.section-card {
		margin-top: 20rpx;
		padding: 26rpx;
		border-radius: 20rpx;
		background-color: #FFFFFF;
		box-shadow: 0 4rpx 14rpx rgba(16, 42, 67, 0.05);
	}

	.section-head {
		display: flex;
		align-items: baseline;
		gap: 12rpx;
		margin-bottom: 16rpx;
	}

	.section-index {
		font-size: 26rpx;
		font-weight: 700;
		font-style: italic;
		color: #B6E3EA;
	}

	.section-title {
		font-size: 31rpx;
		font-weight: 700;
		color: #071E2E;
	}

	.paragraph {
		font-size: 26rpx;
		line-height: 1.85;
		color: #334E68;
		margin-bottom: 14rpx;
	}

	.paragraph:last-child {
		margin-bottom: 0;
	}

	/* 关联物种 */
	.related-block {
		margin-top: 28rpx;
		padding: 24rpx;
		border-radius: 20rpx;
		background-color: #FFFFFF;
		box-shadow: 0 4rpx 14rpx rgba(16, 42, 67, 0.05);
	}

	.related-title {
		font-size: 28rpx;
		font-weight: 700;
		color: #071E2E;
		margin-bottom: 18rpx;
	}

	.related-grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 16rpx;
	}

	.related-card {
		display: flex;
		align-items: center;
		padding: 12rpx;
		border-radius: 16rpx;
		background-color: #F7FAFC;
	}

	.related-card:active {
		background-color: #EEF4F6;
	}

	.related-img {
		width: 84rpx;
		height: 84rpx;
		border-radius: 12rpx;
		background-color: #E6F4F6;
		flex-shrink: 0;
	}

	.related-info {
		flex: 1;
		min-width: 0;
		margin-left: 12rpx;
	}

	.related-name {
		font-size: 25rpx;
		font-weight: 600;
		color: #102A43;
	}

	.related-latin {
		font-size: 19rpx;
		font-style: italic;
		color: #829AB1;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.article-footer {
		margin-top: 30rpx;
		text-align: center;
		font-size: 19rpx;
		color: #B0C0CE;
	}
</style>
