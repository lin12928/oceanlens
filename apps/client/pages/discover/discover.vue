<template>
	<view class="discover-page">
		<!-- 未登录内测算力保护提示条 -->
		<view class="auth-protect-banner" v-if="!isLoggedIn" @click="goToLogin">
			<text class="protect-text">🔒 内测算力保护已开启 · 登录后解锁「AI 拍照识物」与「实时流式问答」</text>
			<text class="protect-link">去登录 ›</text>
		</view>

		<!-- 1. 顶部巨幕：AI 多通道生物识别舱 -->
		<view class="hero-section">
			<view class="viewfinder-card">
				<view class="corner tl"></view>
				<view class="corner tr"></view>
				<view class="corner bl"></view>
				<view class="corner br"></view>

				<view class="hero-badge">
					<text class="badge-dot"></text>
					<text class="badge-text">AI 仿生双通道感知引擎已就绪</text>
				</view>

				<view class="hero-title">智能识别 · 探索蓝色疆域</view>
				<view class="hero-desc">融合高精度多通道图像识别与海洋生态知识库大模型</view>

				<!-- 核心操作双主舱 -->
				<view class="action-grid">
					<view class="action-card identify-card" @click="handleGoIdentify">
						<view class="card-icon">📸</view>
						<view class="card-info">
							<view class="card-title">拍照 / 选图识物</view>
							<view class="card-sub">秒级锁定科属分类与图鉴</view>
						</view>
						<text class="card-arrow">›</text>
					</view>

					<view class="action-card chat-card" @click="handleGoChat">
						<view class="card-icon">💬</view>
						<view class="card-info">
							<view class="card-title">AI 生态助手</view>
							<view class="card-sub">深度对话与科普互动问答</view>
						</view>
						<text class="card-arrow">›</text>
					</view>
				</view>

				<!-- 四大识别能力徽章 -->
				<view class="capability-row">
					<view class="cap-item" v-for="(cap, idx) in capabilities" :key="idx">
						<text class="cap-emoji">{{ cap.emoji }}</text>
						<text class="cap-label">{{ cap.name }}</text>
					</view>
				</view>
			</view>
		</view>

		<view class="content-body">
			<!-- 1.5 福建海岸生态观察与 GPS 实地打卡入口 -->
			<view class="section-card checkin-entry-card" @click="goCoastalSpots">
				<view class="section-header">
					<view class="section-title-wrap">
						<text class="section-icon">📍</text>
						<text class="section-title">福建海岸生态观察与 GPS 打卡</text>
					</view>
					<text class="section-tag">实地地理围栏</text>
				</view>
				<view class="section-subtitle">浏览泉州洛阳桥、石狮红树林等海岸观察点，查看赶海潮汐提示并完成实时 GPS 打卡 ›</view>
			</view>

			<!-- 2. 五大群系实拍纪录长片展映（45~70s 沉浸纪录长片） -->
			<view class="section-card docu-section" v-if="biomes.length">
				<view class="section-header">
					<view class="section-title-wrap">
						<text class="section-icon">🎬</text>
						<text class="section-title">五大群系实拍纪录长片展映</text>
					</view>
					<text class="section-tag">45~70s 全景短片</text>
				</view>
				<view class="section-subtitle">横滑点播海疆五大生态实拍长片，点击卡片进入群系专题馆与食物链图谱</view>

				<scroll-view scroll-x class="docu-scroll" :show-scrollbar="false">
					<view class="docu-track">
						<view class="docu-card" v-for="item in biomes" :key="item.key" @click="goBiome(item.key)">
							<view class="docu-cover-wrap">
								<image lazy-load class="docu-cover" :src="item.coverImage" mode="aspectFill" @error="onBiomeImgError(item)"></image>
								<view class="docu-mask"></view>
								<text class="docu-badge">{{ item.badge || '实拍长片' }}</text>
								<view class="docu-play">
									<text class="docu-play-icon">▶</text>
								</view>
								<text class="docu-duration">⏱ {{ item.durationText || '00:50+' }}</text>
							</view>
							<view class="docu-body">
								<view class="docu-name">{{ item.name }}</view>
								<view class="docu-meta">
									<text class="docu-depth" v-if="item.depthLabel">{{ item.depthLabel }}</text>
									<text class="docu-count">🐠 {{ item.speciesCount }} 种</text>
								</view>
							</view>
						</view>
					</view>
				</scroll-view>
			</view>

			<!-- 3. 赶海与海边高危生物避坑速查 -->
			<view class="section-card danger-section">
				<view class="section-header">
					<view class="section-title-wrap">
						<text class="section-icon">🛡️</text>
						<text class="section-title">赶海避坑 · 高危生物速查</text>
					</view>
					<text class="section-tag">接触安全预警</text>
				</view>
				<view class="section-subtitle">礁石滩涂探索必读，辨别剧毒与锐刺生物，文明赶海不踩坑</view>

				<!-- 危险类别切换 -->
				<view class="pill-tabs">
					<view class="pill-tab" :class="{ 'is-active': activeDangerTab === 'toxic' }" @click="activeDangerTab = 'toxic'">
						☠️ 剧毒严禁触碰
					</view>
					<view class="pill-tab" :class="{ 'is-active': activeDangerTab === 'sharp' }" @click="activeDangerTab = 'sharp'">
						⚠️ 锐壳夹刺防伤
					</view>
				</view>

				<!-- 高危生物卡片列表 -->
				<view class="danger-list">
					<view class="danger-item" v-for="item in currentDangerList" :key="item.id" @click="goSpecies(item.id)">
						<view class="danger-item-head">
							<view class="danger-name-row">
								<text class="danger-name">{{ item.name }}</text>
								<text class="danger-latin">{{ item.latin }}</text>
							</view>
							<text class="danger-badge" :class="item.levelClass">{{ item.level }}</text>
						</view>
						<view class="danger-rule">
							<text class="rule-label">防范口诀：</text>
							<text class="rule-text">{{ item.rule }}</text>
						</view>
						<view class="danger-aid">
							<text class="aid-label">急救处置：</text>
							<text class="aid-text">{{ item.aid }}</text>
						</view>
						<view class="danger-foot">
							<text class="foot-hint">点击查看 300 种百科详细特征 ›</text>
						</view>
					</view>
				</view>
			</view>

			<!-- 4. 海洋科普深度专栏（精选 6 篇，支持切换浏览 12 篇扩展专栏） -->
			<view class="section-card article-section" v-if="articles.length">
				<view class="section-header">
					<view class="section-title-wrap">
						<text class="section-icon">📖</text>
						<text class="section-title">海洋科普深度专栏</text>
					</view>
					<text class="section-tag">共 {{ articles.length }} 篇专题</text>
				</view>
				<view class="section-subtitle">围绕潮间带安全、闽海本土渔村、深海鲸落与红树林保护的原创图文专栏（支持语音伴读）</view>

				<view class="article-list">
					<view class="article-item" v-for="art in visibleArticles" :key="art.id" @click="goArticle(art.id)">
						<view class="article-thumb-wrap">
							<image lazy-load class="article-thumb" :src="art.cover" mode="aspectFill" @error="onArticleImgError(art)"></image>
							<text class="article-cat">{{ art.category || '海洋科普' }}</text>
						</view>
						<view class="article-info">
							<view class="article-title">{{ art.title }}</view>
							<view class="article-summary">{{ art.summary }}</view>
							<view class="article-meta">
								<text class="article-time">🕒 约 {{ art.minutes || 5 }} 分钟</text>
								<text class="article-more">阅读全文 ›</text>
							</view>
						</view>
					</view>
				</view>

				<view class="article-controls" v-if="hasMoreArticles">
					<view class="article-switch-btn" @click="toggleArticleBatch">
						🔄 换一批（{{ articlePage === 0 ? '第 1–6 篇' : '第 7–' + articles.length + ' 篇' }}）
					</view>
					<view class="article-switch-btn is-primary" @click="toggleArticleShowAll">
						{{ articleShowAll ? '收起为精选 6 篇' : '展开全部 ' + articles.length + ' 篇专栏' }}
					</view>
				</view>
			</view>

			<!-- 5. 海洋有声科普电台 -->
			<view class="section-card radio-section">
				<view class="section-header">
					<view class="section-title-wrap">
						<text class="section-icon">🎙️</text>
						<text class="section-title">海洋有声电台 · 听见深蓝</text>
					</view>
					<text class="section-tag">自然语音讲解</text>
				</view>
				<view class="section-subtitle">一分钟微科普，随时聆听来自海岸潮间带与深洋的生命物语</view>

				<view class="radio-list">
					<view class="radio-item" v-for="(track, idx) in radioTracks" :key="idx">
						<view class="radio-main">
							<view class="radio-title">{{ track.title }}</view>
							<view class="radio-summary">{{ track.summary }}</view>
						</view>
						<view class="radio-action">
							<TtsButton compact :tts-id="'radio-track-' + idx" :text="track.text" label="听解说"></TtsButton>
						</view>
					</view>
				</view>
			</view>

			<!-- 4. 一键向 AI 提问灵感墙 -->
			<view class="section-card prompt-section">
				<view class="section-header">
					<view class="section-title-wrap">
						<text class="section-icon">💡</text>
						<text class="section-title">探索灵感墙 · 一键问 AI</text>
					</view>
					<text class="section-tag">点击直问</text>
				</view>
				<view class="section-subtitle">基于知识库 RAG 增强，直击常见海洋冷知识与生态解密</view>

				<view class="prompt-grid">
					<view class="prompt-chip" v-for="(q, idx) in promptQuestions" :key="idx" @click="askAI(q)">
						<text class="prompt-icon">💭</text>
						<text class="prompt-text">{{ q }}</text>
					</view>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { stop as stopTts } from '@/utils/tts.js'
	import { useUserStore } from '@/stores/user.js'
	import { useSettingsStore } from '@/stores/settings.js'
	import { fetchBiomes, fetchArticles } from '@/api/species.js'

	export default {
		name: 'DiscoverPage',
		setup() {
			return {
				userStore: useUserStore(),
				settingsStore: useSettingsStore()
			}
		},
		data() {
			return {
				activeDangerTab: 'toxic',
				biomes: [],
				articles: [],
				articlePage: 0,
				articleShowAll: false,
				capabilities: [
					{ emoji: '🐟', name: '海鱼与鲸豚' },
					{ emoji: '🦀', name: '潮间带节肢' },
					{ emoji: '🪸', name: '珊瑚刺胞类' },
					{ emoji: '🪶', name: '滨海湿地鸟' }
				],
				dangerSpecies: {
					toxic: [
						{
							id: 6,
							name: '刺胞水母类（如僧帽水母/霞水母）',
							latin: 'Scyphozoa',
							level: '极危剧毒',
							levelClass: 'is-severe',
							rule: '漂浮透明若气囊，触手极长切莫摸；死触碰亦放毒素。',
							aid: '严禁淡水冲洗，立即用镊子去触手，大量海水或食醋浸洗并尽快送医。'
						},
						{
							id: 11,
							name: '红鳍东方鲀（河鲀）',
							latin: 'Takifugu rubripes',
							level: '剧毒严禁食用',
							levelClass: 'is-severe',
							rule: '鼓气刺球甚可爱，内脏卵巢含剧毒；非专业人员严禁烹食。',
							aid: '河鲀毒素耐高温，误食可致神经麻痹呼吸衰竭，须立即催吐并紧急呼叫 120。'
						},
						{
							id: 19,
							name: '海蛇类（如青环海蛇/扁尾海蛇）',
							latin: 'Hydrophiinae',
							level: '神经强毒',
							levelClass: 'is-severe',
							rule: '尾部侧扁如浆片，性情温和亦具毒牙；礁石隙中勿乱掏。',
							aid: '如不慎被咬，立即绑扎近心端减缓毒液扩散，保持平静并火速送医注射抗毒血清。'
						},
						{
							id: 3,
							name: '赤魟与毒鲐类',
							latin: 'Dasyatidae',
							level: '尾刺剧毒',
							levelClass: 'is-warning',
							rule: '扁平潜沙伏浅底，尾部带锯齿毒棘；赶海涉水拖脚走。',
							aid: '被刺后立即拔刺排毒，使用 45°C 热水持续浸泡患处以破坏蛋白毒素。'
						}
					],
					sharp: [
						{
							id: 13,
							name: '紫海胆 / 刺冠海胆',
							latin: 'Anthocidaris crassispina',
							level: '刺伤化脓',
							levelClass: 'is-warning',
							rule: '浑身漆黑长锐刺，隐于礁隙与潮池；涉水赶海穿厚靴。',
							aid: '长刺脆易断于肉中，切勿暴力挤压，用消毒细针挑除碎刺并碘伏消毒。'
						},
						{
							id: 10,
							name: '藤壶密集群落',
							latin: 'Balanomorpha',
							level: '划伤割裂',
							levelClass: 'is-caution',
							rule: '白石附着如火山口，钙质壳缘锋如刀；攀爬礁石戴厚套。',
							aid: '藤壶边缘常附着海洋细菌，划伤后务必彻底清创消炎，谨防海洋弧菌感染。'
						},
						{
							id: 15,
							name: '野生中国鲎 / 斑尾鲎',
							latin: 'Tachypleus tridentatus',
							level: '国家保护 / 尾剑锐利',
							levelClass: 'is-caution',
							rule: '形似铁盔拖长剑，国家二级保护动物；严禁捕杀与私自食用。',
							aid: '圆尾鲎含河鲀毒素严禁食用；赶海偶遇应就地放归大海，避免抓握尾剑划伤。'
						}
					]
				},
				radioTracks: [
					{
						title: '为什么中华白海豚成年后是粉色的？',
						summary: '神奇的体温调节血管网造就了独特的粉红身躯。',
						text: '中华白海豚出生时是深灰色，青年期变为灰白杂色，成年后皮肤变为独特的粉白色。这抹迷人的粉色并非色素，而是皮下毛细血管为了在亚热带温暖海水中散热而极度充血发育的结果。'
					},
					{
						title: '小小的藤壶如何把自己“焊”在鲸鱼背上？',
						summary: '海洋生物界最强天然胶水的秘密机制。',
						text: '藤壶分泌的藤壶胶是自然界最强效的水下粘合剂之一，耐酸碱、抗极寒酷热。它通过头部特化的触角腺分泌胶质，牢牢将自己锚定在潮间带礁石或巨鲸的表皮上，伴随终生。'
					},
					{
						title: '深海百年的鲸落，如何孕育庞大的深渊生态？',
						summary: '一鲸落，万物生。深海生命荒漠中的璀璨绿洲。',
						text: '当鲸鱼在远洋中自然老去沉入千米深海，庞大的躯体会依次经历移动清道夫阶段、伺机者阶段、化能自养阶段和礁石阶段，为数以百计的深海特有生物提供长达百年的养分滋养。'
					},
					{
						title: '黑脸琵鹭的大勺子嘴是如何在滩涂捕鱼的？',
						summary: '湿地鸟类精准感知水波震动的神奇触觉。',
						text: '黑脸琵鹭长着标志性的琵琶形扁平长嘴，嘴尖密布高度敏感的触觉神经末梢。在潮间带浅水漫步时，它们将嘴半张微探入水，左右扫动，一旦碰触虾蟹小鱼便能在毫秒间闭合捕获。'
					}
				],
				promptQuestions: [
					'藤壶为什么粘在礁石上不会掉？',
					'寄居蟹为什么要一直换壳？',
					'海葵和珊瑚是亲戚吗？',
					'如何分辨海蛇和海鳗？',
					'被海蜇水母蛰伤后第一步该做什么？',
					'为什么深海生物长得都很奇特？'
				]
			}
		},
		computed: {
			isLoggedIn() {
				return !!(this.userStore && this.userStore.isLogin)
			},
			currentDangerList() {
				return this.dangerSpecies[this.activeDangerTab] || []
			},
			hasMoreArticles() {
				return this.articles.length > 6
			},
			visibleArticles() {
				if (!this.articles.length) return []
				if (this.articleShowAll) return this.articles
				const start = this.articlePage * 6
				return this.articles.slice(start, start + 6)
			}
		},
		onLoad() {
			this.loadDiscoverFeeds()
		},
		onShow() {
			this.settingsStore.applyToDom()
			if (!this.biomes.length || !this.articles.length) {
				this.loadDiscoverFeeds()
			}
		},
		onHide() {
			stopTts()
		},
		onUnload() {
			stopTts()
		},
		methods: {
			async loadDiscoverFeeds() {
				const [biomeRes, articleRes] = await Promise.allSettled([
					fetchBiomes(),
					fetchArticles()
				])
				if (biomeRes.status === 'fulfilled' && Array.isArray(biomeRes.value)) {
					this.biomes = biomeRes.value
				}
				if (articleRes.status === 'fulfilled' && Array.isArray(articleRes.value)) {
					this.articles = articleRes.value
					if (this.articles.length <= 6) {
						this.articlePage = 0
					}
				}
			},
			goToLogin() {
				go(ROUTES.LOGIN + '?redirect=' + encodeURIComponent(ROUTES.DISCOVER))
			},
			handleGoIdentify() {
				go(ROUTES.IDENTIFY)
			},
			handleGoChat() {
				go(ROUTES.CHAT)
			},
			goCoastalSpots() {
				go(ROUTES.SPOTS)
			},
			goBiome(key) {
				if (!key) return
				go(ROUTES.BIOME + '?key=' + encodeURIComponent(key))
			},
			goArticle(id) {
				if (!id) return
				go(ROUTES.ARTICLE + '?id=' + encodeURIComponent(id))
			},
			toggleArticleBatch() {
				this.articleShowAll = false
				this.articlePage = this.articlePage === 0 ? 1 : 0
			},
			toggleArticleShowAll() {
				this.articleShowAll = !this.articleShowAll
			},
			onBiomeImgError(item) {
				if (!item || item.coverImage === '/static/zones/zone-intertidal.jpg') return
				item.coverImage = '/static/zones/zone-intertidal.jpg'
			},
			onArticleImgError(art) {
				if (!art || art.cover === '/static/banners/banner-1.jpg') return
				art.cover = '/static/banners/banner-1.jpg'
			},
			goSpecies(id) {
				if (!id) return
				go(ROUTES.DETAIL + '?id=' + id)
			},
			askAI(question) {
				if (!question) return
				const target = ROUTES.CHAT + '?ask=' + encodeURIComponent(question)
				if (!this.isLoggedIn) {
					uni.showToast({ title: '请先登录后向 AI 提问', icon: 'none' })
					go(ROUTES.LOGIN + '?redirect=' + encodeURIComponent(target))
					return
				}
				go(target)
			}
		}
	}
</script>

<style scoped>
	.discover-page {
		min-height: 100vh;
		background: transparent;
		background-color: transparent;
		padding-bottom: calc(env(safe-area-inset-bottom) + 60rpx);
		box-sizing: border-box;
	}

	.auth-protect-banner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16rpx;
		margin: 20rpx 28rpx 0;
		padding: 18rpx 24rpx;
		background: var(--cxk-hero-bg, linear-gradient(135deg, #0b4f6c 0%, #0e7490 55%, #1496b7 100%));
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 18rpx;
		box-shadow: 0 8rpx 22rpx rgba(14, 140, 158, 0.24);
	}

	.protect-text {
		flex: 1;
		min-width: 0;
		font-size: 22rpx;
		line-height: 1.45;
		color: #E8FAFC;
		font-weight: 500;
	}

	.protect-link {
		flex-shrink: 0;
		padding: 6rpx 16rpx;
		font-size: 22rpx;
		font-weight: 700;
		color: var(--cxk-accent, #0e7490);
		background-color: var(--cxk-surface-elevated, #ffffff);
		border-radius: 999rpx;
	}

	/* 1. 顶部巨幕取景舱 */
	.hero-section {
		padding: 24rpx 28rpx 0;
	}

	.viewfinder-card {
		position: relative;
		padding: 36rpx 28rpx 30rpx;
		background: linear-gradient(145deg, rgba(14, 140, 158, 0.22) 0%, rgba(7, 30, 46, 0.95) 100%);
		border: 1rpx solid rgba(14, 140, 158, 0.35);
		border-radius: 28rpx;
		box-shadow: 0 16rpx 48rpx rgba(0, 0, 0, 0.45);
		overflow: hidden;
	}

	/* 取景框四角 */
	.corner {
		position: absolute;
		width: 20rpx;
		height: 20rpx;
		border-color: #2AD1D8;
		border-style: solid;
		pointer-events: none;
	}
	.corner.tl { top: 12rpx; left: 12rpx; border-width: 4rpx 0 0 4rpx; }
	.corner.tr { top: 12rpx; right: 12rpx; border-width: 4rpx 4rpx 0 0; }
	.corner.bl { bottom: 12rpx; left: 12rpx; border-width: 0 0 4rpx 4rpx; }
	.corner.br { bottom: 12rpx; right: 12rpx; border-width: 0 4rpx 4rpx 0; }

	.hero-badge {
		display: inline-flex;
		align-items: center;
		padding: 6rpx 18rpx;
		background-color: rgba(14, 140, 158, 0.25);
		border: 1rpx solid rgba(42, 209, 216, 0.4);
		border-radius: 999rpx;
		margin-bottom: 16rpx;
	}

	.badge-dot {
		width: 12rpx;
		height: 12rpx;
		background-color: #2AD1D8;
		border-radius: 50%;
		margin-right: 12rpx;
		box-shadow: 0 0 10rpx #2AD1D8;
	}

	.badge-text {
		font-size: 20rpx;
		color: #A5F0F5;
		font-weight: 600;
		letter-spacing: 1rpx;
	}

	.hero-title {
		font-size: 38rpx;
		font-weight: 800;
		color: #FFFFFF;
		letter-spacing: 1rpx;
		line-height: 1.3;
	}

	.hero-desc {
		margin-top: 8rpx;
		font-size: 22rpx;
		color: #89B3C2;
		line-height: 1.5;
	}

	/* 核心操作主卡片 */
	.action-grid {
		display: flex;
		flex-direction: column;
		gap: 16rpx;
		margin-top: 28rpx;
	}

	.action-card {
		display: flex;
		align-items: center;
		padding: 22rpx 24rpx;
		border-radius: 20rpx;
		transition: all 0.2s ease;
	}

	.action-card:active {
		transform: scale(0.98);
	}

	.identify-card {
		background: linear-gradient(135deg, #0E8C9E 0%, #156277 100%);
		border: 1rpx solid rgba(163, 223, 234, 0.4);
		box-shadow: 0 10rpx 28rpx rgba(14, 140, 158, 0.35);
	}

	.chat-card {
		background: linear-gradient(135deg, #1C4D63 0%, #0F3142 100%);
		border: 1rpx solid rgba(142, 197, 214, 0.25);
		box-shadow: 0 8rpx 20rpx rgba(7, 30, 46, 0.4);
	}

	.card-icon {
		font-size: 42rpx;
		margin-right: 18rpx;
	}

	.card-info {
		flex: 1;
		min-width: 0;
	}

	.card-title {
		font-size: 29rpx;
		font-weight: 700;
		color: #FFFFFF;
	}

	.card-sub {
		margin-top: 4rpx;
		font-size: 21rpx;
		color: #C0EBF2;
	}

	.card-arrow {
		font-size: 34rpx;
		color: #A5F0F5;
		margin-left: 10rpx;
	}

	.capability-row {
		display: flex;
		justify-content: space-between;
		margin-top: 24rpx;
		padding-top: 20rpx;
		border-top: 1rpx dashed rgba(14, 140, 158, 0.25);
	}

	.cap-item {
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.cap-emoji {
		font-size: 32rpx;
		margin-bottom: 6rpx;
	}

	.cap-label {
		font-size: 19rpx;
		color: #89B3C2;
	}

	/* 内容主体通用容器 */
	.content-body {
		padding: 24rpx 28rpx 0;
		display: flex;
		flex-direction: column;
		gap: 24rpx;
	}

	.section-card {
		background: var(--cxk-surface, rgba(255, 255, 255, 0.94));
		border: 1px solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 28rpx;
		padding: 28rpx 24rpx;
		box-shadow: var(--cxk-surface-shadow, 0 10rpx 28rpx rgba(13, 59, 102, 0.06));
	}

	.checkin-entry-card {
		background: var(--cxk-surface-sub, #f0f8fb);
		border-color: var(--cxk-chip-border, rgba(14, 116, 144, 0.22));
		transition: transform 0.15s ease;
	}

	.checkin-entry-card:active {
		transform: scale(0.99);
	}

	.section-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.section-title-wrap {
		display: flex;
		align-items: center;
	}

	.section-icon {
		font-size: 30rpx;
		margin-right: 12rpx;
	}

	.section-title {
		font-size: 29rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
		letter-spacing: 0.5rpx;
	}

	.section-tag {
		font-size: 19rpx;
		font-weight: 600;
		color: var(--cxk-accent, #0e7490);
		background: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
		padding: 4rpx 14rpx;
		border-radius: 8rpx;
	}

	.section-subtitle {
		margin-top: 8rpx;
		font-size: 21rpx;
		color: var(--cxk-text-muted, #647d96);
		line-height: 1.4;
	}

	/* 2. 五大群系实拍纪录长片展映 */
	.docu-scroll {
		margin-top: 20rpx;
		white-space: nowrap;
		width: 100%;
	}

	.docu-track {
		display: inline-flex;
		gap: 20rpx;
		padding-bottom: 6rpx;
	}

	.docu-card {
		display: inline-flex;
		flex-direction: column;
		width: 380rpx;
		flex-shrink: 0;
		background: var(--cxk-surface-sub, #f0f8fb);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 20rpx;
		overflow: hidden;
		box-shadow: var(--cxk-surface-shadow, 0 6rpx 18rpx rgba(14, 140, 158, 0.10));
		transition: transform 0.15s ease;
	}

	.docu-card:active {
		transform: scale(0.98);
	}

	.docu-cover-wrap {
		position: relative;
		width: 380rpx;
		height: 214rpx;
		background: #0B2538;
	}

	.docu-cover {
		width: 100%;
		height: 100%;
		display: block;
	}

	.docu-mask {
		position: absolute;
		inset: 0;
		background: linear-gradient(180deg, rgba(7, 30, 46, 0.18) 0%, rgba(7, 30, 46, 0.10) 45%, rgba(7, 30, 46, 0.72) 100%);
		pointer-events: none;
	}

	.docu-badge {
		position: absolute;
		top: 12rpx;
		left: 12rpx;
		padding: 4rpx 12rpx;
		font-size: 18rpx;
		font-weight: 700;
		color: #FFFFFF;
		background: rgba(14, 140, 158, 0.85);
		border-radius: 8rpx;
	}

	.docu-play {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: 64rpx;
		height: 64rpx;
		border-radius: 50%;
		background: rgba(7, 30, 46, 0.72);
		border: 2rpx solid rgba(165, 240, 245, 0.85);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.docu-play-icon {
		font-size: 24rpx;
		color: #FFFFFF;
		margin-left: 4rpx;
	}

	.docu-duration {
		position: absolute;
		right: 12rpx;
		bottom: 12rpx;
		padding: 4rpx 12rpx;
		font-size: 18rpx;
		font-weight: 700;
		color: #E6FCFF;
		background: rgba(7, 30, 46, 0.78);
		border-radius: 8rpx;
	}

	.docu-body {
		padding: 16rpx 18rpx 18rpx;
		white-space: normal;
	}

	.docu-name {
		font-size: 25rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.docu-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8rpx;
		margin-top: 8rpx;
	}

	.docu-depth {
		font-size: 19rpx;
		color: var(--cxk-text-muted, #647d96);
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		flex: 1;
	}

	.docu-count {
		font-size: 19rpx;
		font-weight: 700;
		color: var(--cxk-accent, #0e7490);
		flex-shrink: 0;
	}

	/* 3. 赶海避坑交互区 */
	.pill-tabs {
		display: flex;
		gap: 14rpx;
		margin: 20rpx 0 16rpx;
	}

	.pill-tab {
		flex: 1;
		padding: 14rpx 0;
		font-size: 22rpx;
		font-weight: 600;
		color: var(--cxk-chip-text, #0f2942);
		background-color: var(--cxk-chip-bg, rgba(255, 255, 255, 0.9));
		border: 1rpx solid var(--cxk-chip-border, rgba(14, 116, 144, 0.16));
		border-radius: 12rpx;
		text-align: center;
		transition: all 0.2s ease;
	}

	.pill-tab.is-active {
		color: var(--cxk-chip-active-text, #ffffff);
		background: var(--cxk-chip-active-bg, linear-gradient(135deg, #0e7490 0%, #0284c7 100%));
		border-color: transparent;
		box-shadow: 0 4rpx 14rpx rgba(14, 140, 158, 0.3);
	}

	.danger-list {
		display: flex;
		flex-direction: column;
		gap: 16rpx;
	}

	.danger-item {
		padding: 20rpx;
		background: var(--cxk-surface-sub, #f0f8fb);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 16rpx;
		transition: transform 0.15s ease;
	}

	.danger-item:active {
		transform: scale(0.99);
	}

	.danger-item-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 10rpx;
	}

	.danger-name-row {
		display: flex;
		flex-direction: column;
	}

	.danger-name {
		font-size: 26rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
	}

	.danger-latin {
		font-size: 19rpx;
		font-style: italic;
		color: var(--cxk-text-muted, #647d96);
		margin-top: 2rpx;
	}

	.danger-badge {
		font-size: 19rpx;
		font-weight: 700;
		padding: 4rpx 14rpx;
		border-radius: 8rpx;
	}

	.danger-badge.is-severe {
		background-color: rgba(217, 45, 32, 0.14);
		color: #D92D20;
		border: 1rpx solid rgba(217, 45, 32, 0.35);
	}

	.danger-badge.is-warning {
		background-color: rgba(217, 119, 6, 0.14);
		color: #B45309;
		border: 1rpx solid rgba(217, 119, 6, 0.35);
	}

	.danger-badge.is-caution {
		background-color: rgba(14, 116, 144, 0.14);
		color: #0E7490;
		border: 1rpx solid rgba(14, 116, 144, 0.35);
	}

	[data-texture="abyss"] .danger-badge.is-severe {
		background-color: rgba(230, 90, 75, 0.25);
		color: #FF8577;
		border-color: rgba(230, 90, 75, 0.5);
	}

	[data-texture="abyss"] .danger-badge.is-warning {
		background-color: rgba(243, 156, 18, 0.25);
		color: #F8C471;
		border-color: rgba(243, 156, 18, 0.5);
	}

	[data-texture="abyss"] .danger-badge.is-caution {
		background-color: rgba(56, 189, 248, 0.22);
		color: #7DD3FC;
		border-color: rgba(56, 189, 248, 0.45);
	}

	.danger-rule, .danger-aid {
		font-size: 21rpx;
		line-height: 1.5;
		margin-top: 6rpx;
	}

	.rule-label, .aid-label {
		color: var(--cxk-accent, #0e7490);
		font-weight: 600;
	}

	.rule-text {
		color: var(--cxk-text-main, #0f2942);
	}

	.aid-text {
		color: var(--cxk-text-sub, #3b5978);
	}

	.danger-foot {
		margin-top: 10rpx;
		padding-top: 8rpx;
		border-top: 1rpx dashed var(--cxk-surface-border, rgba(14, 116, 144, 0.16));
		text-align: right;
	}

	.foot-hint {
		font-size: 20rpx;
		color: var(--cxk-accent, #0e7490);
		font-weight: 500;
	}

	/* 4. 海洋科普深度专栏 */
	.article-list {
		display: flex;
		flex-direction: column;
		gap: 16rpx;
		margin-top: 18rpx;
	}

	.article-item {
		display: flex;
		align-items: stretch;
		gap: 18rpx;
		padding: 16rpx;
		background: var(--cxk-surface-sub, #f0f8fb);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 18rpx;
		transition: transform 0.15s ease;
	}

	.article-item:active {
		transform: scale(0.99);
	}

	.article-thumb-wrap {
		position: relative;
		width: 196rpx;
		height: 136rpx;
		flex-shrink: 0;
		border-radius: 12rpx;
		overflow: hidden;
		background: var(--cxk-skeleton-bg, #e2eef4);
	}

	.article-thumb {
		width: 100%;
		height: 100%;
		display: block;
	}

	.article-cat {
		position: absolute;
		top: 8rpx;
		left: 8rpx;
		padding: 2rpx 10rpx;
		font-size: 17rpx;
		font-weight: 700;
		color: #FFFFFF;
		background: rgba(14, 140, 158, 0.88);
		border-radius: 6rpx;
	}

	.article-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
	}

	.article-title {
		font-family: var(--cxk-font-display);
		font-size: 26rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
		line-height: 1.38;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		word-break: break-all;
	}

	.article-summary {
		margin-top: 8rpx;
		font-size: 21rpx;
		color: var(--cxk-text-sub, #3b5978);
		line-height: 1.52;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		overflow: hidden;
		text-overflow: ellipsis;
		word-break: break-all;
	}

	.article-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 8rpx;
	}

	.article-time {
		font-size: 19rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.article-more {
		font-size: 20rpx;
		font-weight: 600;
		color: var(--cxk-accent, #0e7490);
	}

	.article-controls {
		display: flex;
		align-items: center;
		gap: 14rpx;
		margin-top: 18rpx;
	}

	.article-switch-btn {
		flex: 1;
		text-align: center;
		padding: 14rpx 12rpx;
		font-size: 21rpx;
		font-weight: 600;
		color: var(--cxk-accent, #0e7490);
		background: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
		border: 1rpx solid var(--cxk-chip-border, rgba(14, 116, 144, 0.16));
		border-radius: 14rpx;
	}

	.article-switch-btn.is-primary {
		color: var(--cxk-chip-active-text, #ffffff);
		background: var(--cxk-chip-active-bg, linear-gradient(135deg, #0e7490 0%, #0284c7 100%));
		border-color: transparent;
	}

	/* 5. 海洋有声电台 */
	.radio-list {
		display: flex;
		flex-direction: column;
		gap: 14rpx;
		margin-top: 18rpx;
	}

	.radio-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 18rpx 20rpx;
		background: var(--cxk-surface-sub, #f0f8fb);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 16rpx;
		gap: 16rpx;
	}

	.radio-main {
		flex: 1;
		min-width: 0;
	}

	.radio-title {
		font-size: 24rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.radio-summary {
		margin-top: 4rpx;
		font-size: 20rpx;
		color: var(--cxk-text-sub, #3b5978);
		line-height: 1.4;
	}

	.radio-action {
		flex-shrink: 0;
	}

	/* 4. AI 灵感墙 */
	.prompt-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 14rpx;
		margin-top: 18rpx;
	}

	.prompt-chip {
		display: inline-flex;
		align-items: center;
		padding: 12rpx 22rpx;
		background: var(--cxk-chip-bg, rgba(255, 255, 255, 0.9));
		border: 1rpx solid var(--cxk-chip-border, rgba(14, 116, 144, 0.16));
		border-radius: 999rpx;
		transition: all 0.2s ease;
	}

	.prompt-chip:active {
		background: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
		transform: scale(0.97);
	}

	.prompt-icon {
		font-size: 20rpx;
		margin-right: 8rpx;
	}

	.prompt-text {
		font-size: 21rpx;
		color: var(--cxk-chip-text, #0f2942);
		font-weight: 500;
	}

</style>
