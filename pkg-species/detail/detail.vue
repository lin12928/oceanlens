<template>
	<view class="detail-content">
		<!-- 自定义导航：路由已配置 navigationStyle: custom，避免与系统导航叠加 -->
		<view class="custom-nav" :class="{ 'is-immersive': scrolled }" :style="{ paddingTop: statusBarHeight + 'px' }">
			<view class="nav-bar">
				<view class="nav-side" @click="goBack">
					<text class="nav-back">‹</text>
				</view>
				<view class="nav-title" :class="{ visible: scrolled }">{{ detail ? detail.name : '' }}</view>
				<view class="nav-side"></view>
			</view>
		</view>
		<view class="nav-spacer" :style="{ height: (statusBarHeight + 44) + 'px' }"></view>

		<!-- 全局朗读控制条：吸在导航栏下方，长页面滚到哪里都能暂停/重听/停止 -->
		<TtsFloatBar :top="statusBarHeight + 56"></TtsFloatBar>

		<!-- 加载态：详情骨架屏 -->
		<SkeletonList v-if="!detail && loading" :count="1" variant="detail"></SkeletonList>

		<EmptyState v-else-if="!detail" title="没找到这个物种" description="词条可能已被移除，换个物种看看"
			action-text="返回百科列表" @action="goBack"></EmptyState>

		<template v-else>
			<!-- 1. 双模沉浸式剧场：生态视频 / 高清图集 -->
			<view class="theater">
				<view class="theater-stage">
					<!-- 视频模式 -->
					<video v-if="hasVideo && mediaMode === 'video'" class="hero-video" :src="detail.videoUrl"
						:poster="detail.bigImage || detail.image" controls autoplay loop :muted="videoMuted" show-mute-btn
						object-fit="cover" @play="onVideoPlay" @error="onVideoError"></video>

					<!-- 视频模式左下角轻巧原声开关（避开右上角切换胶囊与原生控件） -->
					<view v-if="hasVideo && mediaMode === 'video'" class="video-audio" @click="toggleVideoMuted">
						<text class="video-audio-text">{{ videoMuted ? '🔇 开启原声' : '🔊 原声' }}</text>
					</view>

					<!-- 图集模式 -->
					<swiper v-else class="gallery-swiper" :current="currentImage" circular @change="onSwiperChange">
						<swiper-item v-for="(img, index) in galleryImages" :key="index">
							<image class="hero-img" :class="{ 'ken-burns': index === currentImage }" :src="img.url" mode="aspectFill"
								@error="onGalleryError(index)" @click="previewGallery(index)"></image>
						</swiper-item>
					</swiper>

					<!-- 图集模式：左下角只留一枚不挡点击的缩放提示（真机 7.jpg：中央播放按钮挡物种身体） -->
					<view v-if="mediaMode !== 'video'" class="zoom-hint">
						<text class="zoom-hint-text">🔍 轻触全屏缩放 · {{ currentImage + 1 }}/{{ galleryImages.length }}</text>
					</view>

					<!-- 毛玻璃切换胶囊：只有存在专属短片时才露出「生态视频」 -->
					<view class="mode-capsule" v-if="hasVideo">
						<view class="mode-pill" :class="{ active: mediaMode === 'video' }" @click="switchMode('video')">
							🎬 生态实拍{{ detail.videoDuration ? ' (' + detail.videoDuration + ')' : '' }}
						</view>
						<view class="mode-pill" :class="{ active: mediaMode === 'gallery' }" @click="switchMode('gallery')">
							🖼️ 高清图集 ({{ galleryImages.length }})
						</view>
					</view>

					<view class="gallery-dots" v-if="mediaMode !== 'video' && galleryImages.length > 1">
						<view class="dot" v-for="(img, index) in galleryImages" :key="index"
							:class="{ active: index === currentImage }"></view>
					</view>
				</view>

				<!-- 开源实拍署名：与图片署名同样严谨（Wikimedia Commons / CC 许可） -->
				<view class="video-credit" v-if="hasVideo && (detail.videoAuthor || detail.videoLicense)">
					<text class="video-credit-text">📽️ 实拍影像：{{ detail.videoAuthor || 'Wikimedia Commons' }} · {{ detail.videoLicense || 'CC 开放许可' }}</text>
				</view>

				<!-- 缩略图：2~4 张等分铺满整行（真机 7.jpg 的右侧黑底空洞），>=5 张退回横向胶片 -->
				<view v-if="mediaMode !== 'video' && galleryImages.length >= 2 && galleryImages.length <= 4"
					class="film-grid">
					<view class="film-card" v-for="(img, index) in galleryImages" :key="'g' + index"
						:class="{ active: index === currentImage }" @click="currentImage = index">
						<image class="film-card-img" :src="img.url" mode="aspectFill"></image>
						<view class="film-card-meta">
							<text class="film-card-index">图 {{ pad(index + 1) }}</text>
							<text class="film-card-credit">{{ img.license || '课程演示素材' }}</text>
						</view>
					</view>
				</view>

				<scroll-view v-else-if="mediaMode !== 'video' && galleryImages.length > 4" class="film-strip" scroll-x
					enable-flex :show-scrollbar="false">
					<view class="film-item" v-for="(img, index) in galleryImages" :key="'s' + index"
						:class="{ active: index === currentImage }" @click="currentImage = index">
						<image class="film-thumb" :src="img.url" mode="aspectFill"></image>
						<text class="film-thumb-index">{{ pad(index + 1) }}</text>
					</view>
				</scroll-view>
			</view>

			<!-- 2. 暗色流光物种铭牌 -->
			<view class="nameplate">
				<view class="nameplate-glow"></view>
				<view class="nameplate-main">
					<view class="nameplate-title-row">
						<text class="species-name">{{ detail.name }}</text>
						<text class="local-badge" v-if="detail.local">闽海特色</text>
					</view>

					<view class="alias-row" v-if="aliases.length">
						<text class="alias-pill" v-for="item in aliases" :key="item">{{ item }}</text>
					</view>

					<view class="latin-row" v-if="detail.latinName || detail.enName">
						<text class="latin" v-if="detail.latinName">{{ detail.latinName }}</text>
						<text class="en-name" v-if="detail.enName">{{ detail.enName }}</text>
					</view>

					<view class="nameplate-meta">
						<view class="zone-tag" v-if="detail.habitatZone" @click="goZone">
							<text>{{ detail.habitatZone.name }}</text>
							<text class="zone-tag-badge">{{ detail.habitatZone.badge || detail.habitatZone.desc }}</text>
						</view>
						<IucnBadge :code="detail.iucn && detail.iucn.code" :label="detail.iucn && detail.iucn.label"
							size="md"></IucnBadge>
					</view>

					<view class="tts-row">
						<TtsButton :tts-id="'detail-' + detail.id" :text="ttsSummaryText" label="语音讲解" :title="detail.name"></TtsButton>
						<text class="tts-tip">离开本页会自动停止播报</text>
					</view>
				</view>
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

			<!-- 4. 核心体征巨字焦点带（首屏黄金位置） -->
			<view class="kpi-board" v-if="kpiItems.length">
				<view class="kpi-grid">
					<view class="kpi-cell" v-for="item in kpiItems" :key="item.label">
						<text class="kpi-icon">{{ item.icon }}</text>
						<text class="kpi-value">{{ item.value }}</text>
						<text class="kpi-label">{{ item.label }}</text>
					</view>
				</view>
				<view class="kpi-quick" v-if="quickFacts.length">
					<view class="quick-item" v-for="item in quickFacts" :key="item.label">
						<text class="quick-icon">{{ item.icon }}</text>
						<text class="quick-label">{{ item.label }}</text>
						<text class="quick-value">{{ item.value }}</text>
					</view>
				</view>
			</view>

			<!-- 5. 博物志一句话高光导读 -->
			<view class="spotlight" v-if="detail.summary">
				<text class="spotlight-quote">❝</text>
				<view class="spotlight-text">
					<text v-for="(part, index) in summaryParts" :key="'s' + index" :class="'hl-' + part.type">{{ part.text }}</text>
				</view>
			</view>

			<!-- 6. 3 秒野外辨认焦点卡（从长文区提权到首屏） -->
			<view class="section focus-section" v-if="identifyTips.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>3 秒野外辨认</text>
					<text class="focus-hint">看这几处就够了</text>
				</view>
				<view class="tip-compare">
					<view class="tip-card" v-for="(tip, index) in identifyTips" :key="index">
						<view class="tip-head">
							<text class="tip-badge">辨认点 {{ pad(index + 1) }}</text>
							<text class="tip-tag">{{ index === 0 ? '最容易注意到' : '进一步确认' }}</text>
						</view>
						<text class="tip-text">{{ tip }}</text>
					</view>
				</view>
			</view>

			<!-- 7. 野外观察与接触安全提示 -->
			<view class="safety-banner" v-if="safety" :style="{ backgroundColor: safety.bg, borderColor: safety.color }">
				<view class="safety-head">
					<view class="safety-mark" :style="{ backgroundColor: safety.color }">
						<text class="safety-mark-text">!</text>
					</view>
					<text class="safety-label" :style="{ color: safety.color }">{{ safety.label }}</text>
				</view>
				<view class="safety-tip">{{ safety.tip }}</view>
			</view>

			<!-- 5. IUCN 红色名录 7 级游标尺 -->
			<view class="section" v-if="iucnScale.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>IUCN 红色名录等级</text>
				</view>
				<view class="iucn-ruler">
					<view class="iucn-track">
						<view class="iucn-stop" v-for="(item, index) in iucnScale" :key="item.code"
							:class="{ current: index === iucnIndex, passed: iucnIndex >= 0 && index < iucnIndex }">
							<view class="iucn-dot" :style="{ backgroundColor: item.color }"></view>
							<text class="iucn-code">{{ item.code }}</text>
							<text class="iucn-name">{{ item.label }}</text>
						</view>
					</view>
					<view class="iucn-cursor" v-if="iucnIndex >= 0" :style="{ left: iucnCursorLeft }">
						<view class="iucn-cursor-tri"></view>
					</view>
				</view>
				<view class="iucn-note" v-if="iucnIndex >= 0" :style="{ color: currentIucn.color }">
					{{ detail.name }}目前评估为「{{ detail.iucn.code }} · {{ detail.iucn.label }}」：{{ currentIucn.desc }}
				</view>
				<view class="iucn-note" v-else>
					该物种尚未被 IUCN 评估（DD 数据缺乏 / NE 未评估），暂无等级游标。
				</view>
			</view>

			<!-- 6. 核心属性网格 -->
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

			<!-- 7. 海洋垂直水深剖面标尺 -->
			<view class="section" v-if="depthMeters > 0">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>在海洋中的垂直位置</text>
				</view>
				<view class="depth-chart">
					<view class="depth-scale">
						<view class="depth-zone" v-for="band in depthBands" :key="band.label"
							:style="{ height: band.height + '%', background: band.bg }">
							<text class="depth-zone-label">{{ band.label }}</text>
							<text class="depth-zone-meter">{{ band.meter }}</text>
						</view>
					</view>
					<view class="depth-cursor" :style="{ top: depthPercent + '%' }">
						<view class="depth-cursor-line"></view>
						<view class="depth-cursor-tag">
							<text class="depth-cursor-value">{{ depthLabel }}</text>
						</view>
					</view>
				</view>
				<view class="depth-desc">{{ depthText }}</view>
			</view>

			<!-- 8. 科学分类阶元横向树 -->
			<view class="section" v-if="taxonomyChain.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>科学分类</text>
					<text class="gbif-badge" v-if="detail.taxonomy && detail.taxonomy.gbifKey">GBIF 认证 · {{ detail.taxonomy.gbifKey }}</text>
				</view>
				<scroll-view class="taxonomy-scroll" scroll-x enable-flex :show-scrollbar="false">
					<view class="taxonomy-chain">
						<template v-for="(node, index) in taxonomyChain" :key="node.label">
							<view class="taxon-node">
								<text class="taxon-rank">{{ node.rank }}</text>
								<text class="taxon-name">{{ node.value }}</text>
							</view>
							<text class="taxon-arrow" v-if="index < taxonomyChain.length - 1">›</text>
						</template>
					</view>
				</scroll-view>
			</view>


			<!-- 10. 详细介绍等文字段 -->
			<view class="section" v-if="introText || detail.descriptionNodes">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>物种介绍</text>
				</view>
				<view class="paragraph" v-if="introText">
					<text v-for="(part, index) in introParts" :key="'i' + index" :class="'hl-' + part.type">{{ part.text }}</text>
				</view>
				<rich-text v-else :nodes="detail.descriptionNodes"></rich-text>
			</view>

			<view class="section" v-if="detail.morphology">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>形态特征</text>
				</view>
				<view class="paragraph">
					<text v-for="(part, index) in morphologyParts" :key="'m' + index" :class="'hl-' + part.type">{{ part.text }}</text>
				</view>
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
				<view class="paragraph">
					<text v-for="(part, index) in conservationParts" :key="'c' + index" :class="'hl-' + part.type">{{ part.text }}</text>
				</view>
			</view>

			<!-- 11. 深海流光趣味冷知识 -->
			<view class="section facts-section" v-if="funFacts.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>趣味冷知识</text>
				</view>
				<view class="fact-card" v-for="(fact, index) in funFacts" :key="index">
					<text class="fact-badge">💡 NO.{{ index + 1 }}</text>
					<text class="fact-text">{{ fact }}</text>
				</view>
			</view>

			<!-- 12. 相似物种画廊 -->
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

			<!-- 13. 资料来源与 CC 版权署名 -->
			<view class="section source-section" v-if="imageCredits.length || sourceList.length">
				<view class="section-title">
					<text class="section-bar"></text>
					<text>资料来源与图片许可</text>
				</view>
				<view class="credit-item" v-for="(item, index) in imageCredits" :key="'c' + index">
					<text class="credit-badge">CC</text>
					<text class="credit-text">{{ item.author }} · {{ item.license }}</text>
				</view>
				<view class="credit-item" v-for="(item, index) in sourceList" :key="'s' + index">
					<text class="credit-text">资料：{{ item.title }}</text>
				</view>
			</view>

			<view class="page-sign">内容用于课程演示 · 生物信息以野外观察为准</view>
		</template>

		<!-- 物种科普名片分享弹层 -->
		<view class="share-mask" v-if="shareVisible" @click="closeShare">
			<view class="share-sheet" @click.stop>
				<view class="share-head">
					<text class="share-title">物种科普名片</text>
					<text class="share-close" @click="closeShare">✕</text>
				</view>

				<!-- 名片预览 -->
				<view class="card-preview">
					<image class="card-cover" :src="detail.bigImage || detail.image" mode="aspectFill"
						@error="onCardCoverError"></image>
					<view class="card-mask"></view>
					<view class="card-top">
						<view class="card-brand">观海识物</view>
						<IucnBadge :code="detail.iucn && detail.iucn.code" :label="detail.iucn && detail.iucn.label"
							size="sm"></IucnBadge>
					</view>
					<view class="card-info">
						<text class="card-name">{{ detail.name }}</text>
						<text class="card-latin">{{ detail.latinName }}</text>
						<view class="card-pills">
							<text class="card-pill" v-if="detail.habitatZone">{{ detail.habitatZone.name }}</text>
							<text class="card-pill" v-if="cardLength">体长 {{ cardLength }}</text>
							<text class="card-pill" v-if="cardDepth">水深 {{ cardDepth }}</text>
						</view>
					</view>
				</view>

				<view class="card-fact" v-if="shareFact">
					<text class="fact-mark">💡</text>
					<text class="fact-line">{{ shareFact }}</text>
				</view>

				<!-- 专属直达链接预览栏 -->
				<view class="share-link-box" @click="copyShareLinkOnly">
					<view class="share-link-head">
						<text class="share-link-tag">🔗 专属分享链接</text>
						<text class="share-link-copy-hint">点此复制 URL</text>
					</view>
					<text class="share-link-url" selectable>{{ shareUrl }}</text>
				</view>

				<view class="card-sign">观海识物 · 潮间带至深海 AI 生态图鉴</view>

				<view class="share-actions">
					<view class="share-btn ghost" @click="copyShareCard">
						<text>📋 复制完整名片</text>
					</view>
					<view class="share-btn primary" @click="shareWithLink">
						<text>🔗 生成分享链接</text>
					</view>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
	import { fetchSpeciesDetail } from '@/api/species.js'
	import { APP_INFO } from '@/config/app.js'
	import { SERVER_ORIGIN } from '@/config/env.js'
	import { ROUTES } from '@/config/routes.js'
	import { go, back } from '@/utils/router.js'
	import { useUserStore } from '@/stores/user.js'
	import { useSearchStore } from '@/stores/search.js'
	import { requireLogin } from '@/utils/auth-guard.js'
	import { isFavorite, toggleFavorite } from '@/utils/favorites.js'
	import { toast } from '@/utils/toast.js'
	import { stop } from '@/utils/tts.js'


	/**
	 * 把一段正文拆成「普通 / 数字 / 保护 / 警示」四类片段。
	 *
	 * 做法是纯字符串切分，最后用 <text :class> 渲染，不拼 innerHTML——
	 * 正文来自后端，任何 HTML 拼接都是 XSS 风险。
	 */
	const HIGHLIGHT_RULES = [
		{ type: 'warn', pattern: /(剧毒|严禁触碰|严禁采集|严禁|切勿|禁止|就医|刺细胞|致命|不可食用)/g },
		{ type: 'protect', pattern: /(国家一级|国家二级|国家三级|极危|濒危|易危|近危|附录[一二三]|红皮书|保护动物)/g },
		{ type: 'num', pattern: /(\d+(?:\.\d+)?\s*(?:–|-|~|至)?\s*\d*(?:\.\d+)?\s*(?:毫米|厘米|米|千米|公里|公斤|千克|克|吨|年|小时|分钟|天|%|％|℃|余种|种|尾|头))/g }
	]

	function highlightKeyPhrases(text) {
		const source = String(text || '')
		if (!source) return []
		// 先在一张字符表里标记每个位置属于哪一类，再按类连续切段，避免正则互相打断
		const kinds = new Array(source.length).fill('')
		HIGHLIGHT_RULES.forEach((rule) => {
			rule.pattern.lastIndex = 0
			let match = rule.pattern.exec(source)
			while (match) {
				const start = match.index
				const end = start + match[0].length
				for (let i = start; i < end; i++) {
					if (!kinds[i]) kinds[i] = rule.type
				}
				if (match.index === rule.pattern.lastIndex) rule.pattern.lastIndex++
				match = rule.pattern.exec(source)
			}
		})
		const parts = []
		let buffer = ''
		let current = ''
		for (let i = 0; i < source.length; i++) {
			const kind = kinds[i] || 'normal'
			if (kind !== current) {
				if (buffer) parts.push({ text: buffer, type: current || 'normal' })
				buffer = ''
				current = kind
			}
			buffer += source[i]
		}
		if (buffer) parts.push({ text: buffer, type: current || 'normal' })
		return parts
	}

	/** IUCN 七个等级（从轻到重），用于横向游标尺 */
	const IUCN_SCALE = [
		{ code: 'LC', label: '无危', color: '#12B76A', desc: '种群稳定，暂无灭绝风险' },
		{ code: 'NT', label: '近危', color: '#669F2A', desc: '接近受威胁标准，需持续监测' },
		{ code: 'VU', label: '易危', color: '#F79009', desc: '野外种群面临较高的灭绝风险' },
		{ code: 'EN', label: '濒危', color: '#F04438', desc: '面临很高的灭绝风险，需优先保护' },
		{ code: 'CR', label: '极危', color: '#D92D20', desc: '面临极高的灭绝风险，随时可能野外灭绝' },
		{ code: 'EW', label: '野外灭绝', color: '#7A271A', desc: '仅存人工饲养个体' },
		{ code: 'EX', label: '灭绝', color: '#101828', desc: '最后一个个体已经死亡' }
	]

	/** 水深标尺的分层：0 / 50 / 200 / 1000 / 2000 米 */
	const DEPTH_BANDS = [
		{ label: '潮间带', meter: '0m', from: 0, to: 50, height: 22, bg: 'linear-gradient(180deg,#A7E8F0 0%,#6FD3E3 100%)' },
		{ label: '浅海礁区', meter: '50m', from: 50, to: 200, height: 22, bg: 'linear-gradient(180deg,#6FD3E3 0%,#2E90FA 100%)' },
		{ label: '透光层下限', meter: '200m', from: 200, to: 1000, height: 26, bg: 'linear-gradient(180deg,#2E90FA 0%,#1A4B5C 100%)' },
		{ label: '中层带', meter: '1000m', from: 1000, to: 2000, height: 18, bg: 'linear-gradient(180deg,#1A4B5C 0%,#0C2233 100%)' },
		{ label: '深海', meter: '2000m+', from: 2000, to: 2000, height: 12, bg: 'linear-gradient(180deg,#0C2233 0%,#050B14 100%)' }
	]

	export default {
		setup() {
			return { userStore: useUserStore(), searchStore: useSearchStore() }
		},
		data() {
			return {
				statusBarHeight: uni.getSystemInfoSync().statusBarHeight || 0,
				detail: null,
				loading: true,
				brokenIndex: -1,
				currentImage: 0,
				favorited: false,
				// 双模剧场：默认图集；有视频时用户可以切过去，视频报错自动退回
				mediaMode: 'gallery',
				videoFailed: false,
				// 自动播放先静音（移动端策略），用户点一下开原声
				videoMuted: true,
				shareVisible: false,
				scrolled: false,
				iucnScale: IUCN_SCALE,
				depthBands: DEPTH_BANDS
			}
		},
		computed: {
			/** 有没有这个物种自己的短片：有才露出视频能力，没有就纯图集 */
			hasVideo() {
				return Boolean(this.detail && this.detail.videoUrl && !this.videoFailed)
			},
			/** 首屏四宫格硬指标：过滤空值与"资料暂缺" */
			kpiItems() {
				const stats = (this.detail && this.detail.stats) || {}
				const legacy = (this.detail && this.detail.legacyStats) || {}
				const pick = (value, legacyKey) => {
					if (value && String(value).trim() && String(value).trim() !== '资料暂缺') return String(value).trim()
					const fallback = legacyKey && legacy[legacyKey] ? String(legacy[legacyKey]).trim() : ''
					return fallback === '资料暂缺' ? '' : fallback
				}
				const items = [
					{ icon: '📏', label: '体长规格', value: pick(stats.length, '体长') },
					{ icon: '⚖️', label: '体重范围', value: pick(stats.weight, '体重') },
					{ icon: '🌊', label: '栖息深度', value: pick(stats.depth, '深度') },
					{ icon: '⏳', label: '自然寿命', value: pick(stats.lifespan, '寿命') }
				]
				return items.filter((item) => item.value)
			},
			/** 分布与食性速览条 */
			quickFacts() {
				const stats = (this.detail && this.detail.stats) || {}
				const legacy = (this.detail && this.detail.legacyStats) || {}
				const pick = (value, legacyKey) => {
					if (value && String(value).trim() && String(value).trim() !== '资料暂缺') return String(value).trim()
					const fallback = legacyKey && legacy[legacyKey] ? String(legacy[legacyKey]).trim() : ''
					return fallback === '资料暂缺' ? '' : fallback
				}
				const items = [
					{ icon: '🧭', label: '分布海域', value: pick(stats.habitat || stats.distribution, '分布') },
					{ icon: '🍽️', label: '食性特征', value: pick(stats.diet, '食性') }
				]
				return items.filter((item) => item.value)
			},
			/** 名片里的体长/水深亮点 */
			cardLength() {
				const stats = (this.detail && this.detail.stats) || {}
				return (stats.length && String(stats.length).trim()) || ''
			},
			cardDepth() {
				const stats = (this.detail && this.detail.stats) || {}
				return (stats.depth && String(stats.depth).trim()) || ''
			},
			/** 名片与分享文案里的一条精选冷知识 */
			shareFact() {
				const detail = this.detail
				if (!detail) return ''
				if (Array.isArray(detail.funFacts) && detail.funFacts.length) return detail.funFacts[0]
				return ''
			},
			/** 专属无 # 号直达分享链接（H5 线上同源优先，App 与本地开发回退公网线上地址） */
			shareUrl() {
				const id = (this.detail && this.detail.id) || 1
				let base = ''
				// #ifdef H5
				if (typeof location !== 'undefined' && location.origin && !/localhost|127\.0\.0\.1/i.test(location.origin)) {
					base = location.origin
				}
				// #endif
				if (!base) {
					const rawOrigin = String(SERVER_ORIGIN || '')
					base = (!rawOrigin || /localhost|127\.0\.0\.1/i.test(rawOrigin))
						? 'http://220.160.32.132:3000'
						: rawOrigin
				}
				return base.replace(/\/+$/, '') + '/pkg-species/detail/detail?id=' + encodeURIComponent(id)
			},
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
				// 同一张图可能以不同文件名重复下发，按文件名兜底去重，绝不展示两张一样的缩略图
				const seen = {}
				const unique = list.filter((item) => {
					const clean = String(item.url || '').split('?')[0].split('#')[0]
					const index = clean.lastIndexOf('/')
					const key = (index >= 0 ? clean.slice(index + 1) : clean).toLowerCase()
					if (!key) return true
					if (seen[key]) return false
					seen[key] = true
					return true
				})
				list.length = 0
				unique.forEach((item) => list.push(item))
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
			/** IUCN 游标位置；DD / NE 不在 7 级里，返回 -1 表示不画游标 */
			iucnIndex() {
				const code = this.detail && this.detail.iucn ? String(this.detail.iucn.code).toUpperCase() : ''
				return IUCN_SCALE.findIndex((item) => item.code === code)
			},
			currentIucn() {
				return this.iucnIndex >= 0 ? IUCN_SCALE[this.iucnIndex] : { color: '#829AB1', desc: '' }
			},
			iucnCursorLeft() {
				if (this.iucnIndex < 0) return '0%'
				// 7 个站点均分，游标落在当前站点的中心
				return (this.iucnIndex / (IUCN_SCALE.length - 1)) * 100 + '%'
			},
			/** 从 stats.depth 里抽取最深米数，用于水深尺 */
			depthMeters() {
				const stats = (this.detail && this.detail.stats) || {}
				const text = String(stats.depth || '')
				const numbers = (text.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((n) => n > 0)
				if (!numbers.length) return 0
				return Math.max.apply(null, numbers)
			},
			depthText() {
				return ((this.detail && this.detail.stats) || {}).depth || ''
			},
			depthLabel() {
				return '约 ' + this.depthMeters + ' 米'
			},
			/** 把米数映射到 0–100 的纵向百分比（分段线性，避免深海把浅海压成一条线） */
			depthPercent() {
				const meters = this.depthMeters
				if (!meters) return 0
				const stops = [0, 50, 200, 1000, 2000]
				const tops = [0, 22, 44, 70, 88]
				if (meters <= stops[0]) return tops[0]
				for (let i = 1; i < stops.length; i++) {
					if (meters <= stops[i]) {
						const ratio = (meters - stops[i - 1]) / (stops[i] - stops[i - 1])
						return tops[i - 1] + ratio * (tops[i] - tops[i - 1])
					}
				}
				return 92
			},
			/** 分类阶元链：界 › 门 › 纲 › 目 › 科 */
			taxonomyChain() {
				const t = (this.detail && this.detail.taxonomy) || {}
				const kingdom = this.isPlant() ? '植物界' : '动物界'
				const chain = [{ rank: '界', value: kingdom }]
				if (t.phylum) chain.push({ rank: '门', value: t.phylum })
				if (t.class) chain.push({ rank: '纲', value: t.class })
				if (t.order) chain.push({ rank: '目', value: t.order })
				if (t.family) chain.push({ rank: '科', value: t.family })
				return chain
			},
			introText() {
				return (this.detail && this.detail.intro) || ''
			},
			/** 介绍/形态/保护现状的着色片段：数字亮青、保护等级琥珀、危险词朱红 */
			introParts() {
				return highlightKeyPhrases(this.introText)
			},
			morphologyParts() {
				return highlightKeyPhrases((this.detail && this.detail.morphology) || '')
			},
			conservationParts() {
				return highlightKeyPhrases((this.detail && this.detail.conservation) || '')
			},
			summaryParts() {
				return highlightKeyPhrases((this.detail && this.detail.summary) || '')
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
		onHide() {
			// 切走页面立即停播，避免语音讲解在后台继续响
			stop()
		},
		onUnload() {
			stop()
		},
		methods: {
			pad(n) {
				return n < 10 ? '0' + n : String(n)
			},
			/** 苔藓/藻类等归植物界，其余按动物界展示 */
			isPlant() {
				const group = (this.detail && this.detail.group) || ''
				return group === 'other' && (this.detail && /藻|菜|草/.test(this.detail.name))
			},
			async loadDetail(id) {
				this.loading = true
				try {
					this.detail = await fetchSpeciesDetail(id)
					this.currentImage = 0
					this.videoFailed = false
					// 有专属短片才默认进视频模式，否则安静地展示图集
					this.mediaMode = this.detail && this.detail.videoUrl ? 'video' : 'gallery'
					this.syncFavorite()
				} catch (e) {
					this.detail = null
					uni.showToast({ title: '加载失败', icon: 'none' })
				} finally {
					this.loading = false
				}
			},
			/** 切换「生态视频 / 高清图集」；视频不可用时给出提示并留在图集 */
			switchMode(mode) {
				if (mode === 'video') {
					if (!this.hasVideo) {
						uni.showToast({ title: '该物种暂无专属短片', icon: 'none' })
						return
					}
					stop()
				}
				this.mediaMode = mode
			},
			onCardCoverError() {
				// 名片封面失败时退回占位图，不影响分享
				if (this.detail) this.detail = Object.assign({}, this.detail, { bigImage: '/static/species/placeholder-1.png' })
			},
			/** 视频开播：自动停掉正在朗读的语音，避免两路声音打架 */
			onVideoPlay() {
				stop()
			},
			/** 原声开关：开声音时先停语音讲解，两条音轨绝不同时响 */
			toggleVideoMuted() {
				this.videoMuted = !this.videoMuted
				if (!this.videoMuted) stop()
			},
			/** 视频缺失或解码失败：平滑切回图集，不黑屏 */
			onVideoError() {
				if (this.videoFailed) return
				this.videoFailed = true
				this.mediaMode = 'gallery'
				uni.showToast({ title: '该物种视频暂不可用，已切回图集', icon: 'none' })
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
			/** 打开物种科普名片弹层（不再直接调 uni.shareWithSystem，避免 HTML5+ share 模块报错） */
			shareSpecies() {
				if (!this.detail) return
				stop()
				this.shareVisible = true
			},
			closeShare() {
				this.shareVisible = false
			},
			/** 名片正文：排版整齐，粘贴到微信/QQ 也能直接看 */
			buildShareText() {
				const detail = this.detail
				if (!detail) return ''
				const lines = []
				lines.push('【观海识物 · 物种科普名片】')
				lines.push(detail.name + (detail.latinName ? '（' + detail.latinName + '）' : ''))
				if (detail.groupName) lines.push('分类：' + detail.groupName)
				if (detail.habitatZone) lines.push('生境：' + detail.habitatZone.name)
				if (detail.iucn && detail.iucn.code) lines.push('保护等级：' + detail.iucn.code + ' · ' + detail.iucn.label)
				const stats = detail.stats || {}
				if (stats.length) lines.push('体长：' + stats.length)
				if (stats.weight) lines.push('体重：' + stats.weight)
				if (stats.depth) lines.push('栖息深度：' + stats.depth)
				if (stats.lifespan) lines.push('寿命：' + stats.lifespan)
				if (this.shareFact) lines.push('冷知识：' + this.shareFact)
				if (detail.summary) lines.push('简介：' + detail.summary)
				lines.push('🔗 图鉴直达：' + this.shareUrl)
				lines.push('—— 观海识物 · 潮间带至深海 AI 生态图鉴')
				return lines.join('\n')
			},
			/** 精简版分享邀请链接文案（与左键长名片明确区分） */
			buildShareLinkInvite() {
				const detail = this.detail
				if (!detail) return this.shareUrl
				const badge = detail.iucn && detail.iucn.code ? ' [' + detail.iucn.code + '·' + detail.iucn.label + ']' : ''
				return '🌊 我在「观海识物」发现了【' + detail.name + (detail.latinName ? ' ' + detail.latinName : '') + '】' + badge + '，点击直达高清图鉴与生态影像 👉 ' + this.shareUrl
			},
			/** 点击链接预览框：仅复制纯 URL */
			copyShareLinkOnly() {
				uni.setClipboardData({
					data: this.shareUrl,
					success: () => toast('已复制图鉴直达链接：' + this.shareUrl),
					fail: () => toast('复制失败，可长按链接手动复制')
				})
			},
			/** 按钮一（左）：复制完整多行科普名片 */
			copyShareCard() {
				uni.setClipboardData({
					data: this.buildShareText(),
					success: () => toast('已复制完整物种科普名片！'),
					fail: () => toast('复制失败，可长按名片文字手动选择')
				})
			},
			/**
			 * 按钮二（右）：生成专属分享链接并唤起分享（H5 HTTP 下直接生成短邀请链接入剪贴板，App 下同步调起系统分享）。
			 */
			shareWithLink() {
				const invite = this.buildShareLinkInvite()
				// #ifdef APP-PLUS
				uni.setClipboardData({
					data: invite,
					complete: () => {
						const ok = this.shareByAndroidIntent(invite)
						if (!ok) toast('已生成专属分享链接并复制，快去发送给好友吧！')
					}
				})
				// #endif
				// #ifdef H5
				this.shareLinkInBrowser(invite)
				// #endif
				// #ifndef APP-PLUS || H5
				uni.setClipboardData({
					data: invite,
					success: () => toast('已生成专属分享链接并复制，快去发送给好友吧！')
				})
				// #endif
			},
			// #ifdef APP-PLUS
			/** Android 系统分享面板；返回 false 表示没成功，由调用方回退 */
			shareByAndroidIntent(text) {
				try {
					if (typeof plus === 'undefined' || !plus.android) return false
					const main = plus.android.runtimeMainActivity()
					const Intent = plus.android.importClass('android.content.Intent')
					const intent = new Intent()
					intent.setAction(Intent.ACTION_SEND)
					intent.setType('text/plain')
					intent.putExtra(Intent.EXTRA_TEXT, text)
					const chooser = Intent.createChooser(intent, '分享观海识物图鉴链接')
					main.startActivity(chooser)
					return true
				} catch (e) {
					return false
				}
			},
			// #endif
			// #ifdef H5
			/** 浏览器：先把精简分享链接写入剪贴板，若支持 Web Share API 再调起系统面板 */
			shareLinkInBrowser(invite) {
				const url = this.shareUrl
				const name = (this.detail && this.detail.name) || '观海识物'
				if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
					navigator.share({ title: '观海识物 · ' + name, text: invite, url: url }).catch(() => {})
					return
				}
				uni.setClipboardData({
					data: invite,
					success: () => toast('已生成专属分享链接并复制，快去粘贴发送吧！'),
					fail: () => toast('复制失败，请点击上方链接栏长按复制')
				})
			},
			// #endif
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
		/* 手机浏览器底部工具栏会盖住最后一张卡片，这里留出安全垫 */
		padding-bottom: calc(96rpx + env(safe-area-inset-bottom));
	}

	/* 自定义导航 */
	.custom-nav {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 99;
		/* 与剧场同色系的深海毛玻璃，避免灰蓝硬块与下方割裂（真机 7.jpg） */
		background-color: rgba(7, 30, 46, 0.92);
		backdrop-filter: blur(14px);
		border-bottom: 1rpx solid rgba(111, 211, 227, 0.16);
		transition: background-color 0.2s ease;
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
		color: #FFFFFF;
		line-height: 1;
	}

	.nav-title {
		flex: 1;
		text-align: center;
		font-size: 30rpx;
		font-weight: 600;
		color: #FFFFFF;
		/* 未滚动时头部有大图，标题先弱化；滚过大图再渐显 */
		opacity: 0;
		transition: opacity 0.2s ease;
	}

	.nav-title.visible {
		opacity: 1;
	}

	/* ==================== 双模剧场 ==================== */
	.theater {
		background-color: #071E2E;
	}

	.theater-stage {
		position: relative;
		width: 100%;
		height: 520rpx;
		background-color: #071E2E;
		overflow: hidden;
	}

	.hero-video,
	.gallery-swiper,
	.hero-img {
		width: 100%;
		height: 520rpx;
	}

	/* 纪录片式微缩放：让静态大图也有呼吸感 */
	.hero-img.ken-burns {
		animation: kenBurns 12s ease-in-out infinite alternate;
	}

	@keyframes kenBurns {
		from {
			transform: scale(1);
		}

		to {
			transform: scale(1.06);
		}
	}

	.mode-capsule {
		position: absolute;
		right: 24rpx;
		top: 24rpx;
		display: flex;
		padding: 6rpx;
		border-radius: 999rpx;
		background-color: rgba(7, 30, 46, 0.42);
		border: 1rpx solid rgba(255, 255, 255, 0.28);
		backdrop-filter: blur(20rpx);
	}

	.mode-pill {
		padding: 10rpx 22rpx;
		font-size: 21rpx;
		color: rgba(255, 255, 255, 0.82);
		border-radius: 999rpx;
	}

	.mode-pill.active {
		background-color: rgba(255, 255, 255, 0.92);
		color: #0C4A60;
		font-weight: 600;
	}



	.gallery-dots {
		position: absolute;
		bottom: 24rpx;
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
		background-color: rgba(255, 255, 255, 0.5);
	}

	.dot.active {
		width: 28rpx;
		border-radius: 6rpx;
		background-color: #FFFFFF;
	}

	.film-strip {
		display: flex;
		flex-direction: row;
		white-space: nowrap;
		padding: 16rpx 24rpx;
		background-color: #071E2E;
	}

	.film-thumb {
		width: 120rpx;
		height: 84rpx;
		border-radius: 10rpx;
		margin-right: 14rpx;
		flex-shrink: 0;
		border: 2rpx solid rgba(255, 255, 255, 0.18);
		background-color: #0C2233;
	}

	.film-thumb.active {
		border-color: #6FD3E3;
		box-shadow: 0 0 18rpx rgba(111, 211, 227, 0.65);
	}

	/* ==================== 暗色流光铭牌 ==================== */
	.nameplate {
		position: relative;
		margin-top: -28rpx;
		padding: 30rpx 26rpx 26rpx;
		border-radius: 28rpx 28rpx 0 0;
		background: linear-gradient(160deg, #0A2438 0%, #0C4A60 62%, #0E8C9E 100%);
		overflow: hidden;
	}

	.nameplate-glow {
		position: absolute;
		top: -120rpx;
		right: -80rpx;
		width: 320rpx;
		height: 320rpx;
		border-radius: 50%;
		background: radial-gradient(circle, rgba(111, 211, 227, 0.45) 0%, rgba(111, 211, 227, 0) 70%);
	}

	.nameplate-main {
		position: relative;
		z-index: 2;
	}

	.nameplate-title-row {
		display: flex;
		align-items: center;
		gap: 14rpx;
	}

	.species-name {
		font-size: 52rpx;
		font-weight: 700;
		letter-spacing: 2rpx;
		color: #FFFFFF;
		text-shadow: 0 6rpx 24rpx rgba(0, 0, 0, 0.35);
	}

	.local-badge {
		padding: 4rpx 14rpx;
		border-radius: 999rpx;
		font-size: 18rpx;
		font-weight: 600;
		color: #3B2500;
		background: linear-gradient(135deg, #FFE7A3 0%, #F5C451 100%);
		box-shadow: 0 4rpx 14rpx rgba(245, 196, 81, 0.4);
	}

	.alias-row {
		display: flex;
		flex-wrap: wrap;
		gap: 10rpx;
		margin-top: 14rpx;
	}

	.alias-pill {
		padding: 4rpx 16rpx;
		font-size: 20rpx;
		color: rgba(255, 255, 255, 0.86);
		background-color: rgba(255, 255, 255, 0.16);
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
		font-size: 28rpx;
		font-style: italic;
		font-family: 'Times New Roman', 'Songti SC', serif;
		color: #CFF3F7;
	}

	.en-name {
		font-size: 21rpx;
		color: rgba(255, 255, 255, 0.66);
	}

	.nameplate-meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 12rpx;
		margin-top: 18rpx;
	}

	.zone-tag {
		display: inline-flex;
		align-items: center;
		gap: 8rpx;
		padding: 6rpx 16rpx;
		border-radius: 999rpx;
		background-color: rgba(255, 255, 255, 0.16);
		color: #FFFFFF;
		font-size: 21rpx;
	}

	.zone-tag-badge {
		font-size: 18rpx;
		color: rgba(255, 255, 255, 0.7);
	}

	.tts-row {
		display: flex;
		align-items: center;
		gap: 14rpx;
		margin-top: 22rpx;
	}

	.tts-tip {
		font-size: 18rpx;
		color: rgba(255, 255, 255, 0.5);
	}

	/* 操作栏 */
	.action-bar {
		display: flex;
		align-items: center;
		background-color: #FFFFFF;
		padding: 20rpx 24rpx;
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

	/* 安全横幅 */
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

	/* 通用区块 */
	.section {
		margin: 28rpx 22rpx 0;
		padding: 26rpx;
		border-radius: 22rpx;
		background: linear-gradient(165deg, rgba(255, 255, 255, 0.96) 0%, rgba(236, 248, 251, 0.95) 58%, rgba(222, 242, 248, 0.92) 100%);
		border: 1px solid rgba(14, 140, 158, 0.16);
		box-shadow: 0 12rpx 30rpx rgba(7, 42, 64, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.92);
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

	.gbif-badge {
		margin-left: auto;
		font-size: 18rpx;
		font-weight: 500;
		color: #0E8C9E;
		background-color: #E6F4F6;
		padding: 4rpx 12rpx;
		border-radius: 999rpx;
	}

	/* IUCN 游标尺 */
	.iucn-ruler {
		position: relative;
		padding: 10rpx 0 34rpx;
	}

	.iucn-track {
		display: flex;
		justify-content: space-between;
	}

	.iucn-stop {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6rpx;
		opacity: 0.42;
	}

	.iucn-stop.current,
	.iucn-stop.passed {
		opacity: 1;
	}

	.iucn-dot {
		width: 16rpx;
		height: 16rpx;
		border-radius: 50%;
	}

	.iucn-stop.current .iucn-dot {
		width: 26rpx;
		height: 26rpx;
		box-shadow: 0 0 18rpx rgba(14, 140, 158, 0.7);
	}

	.iucn-code {
		font-size: 20rpx;
		font-weight: 700;
		color: #102A43;
	}

	.iucn-name {
		font-size: 18rpx;
		color: #829AB1;
	}

	.iucn-cursor {
		position: absolute;
		bottom: 0;
		transform: translateX(-50%);
	}

	.iucn-cursor-tri {
		width: 0;
		height: 0;
		border-left: 12rpx solid transparent;
		border-right: 12rpx solid transparent;
		border-bottom: 16rpx solid #0E8C9E;
	}

	.iucn-note {
		margin-top: 10rpx;
		font-size: 22rpx;
		line-height: 1.6;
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

	/* 水深剖面 */
	.depth-chart {
		position: relative;
		display: flex;
		height: 340rpx;
		border-radius: 16rpx;
		overflow: hidden;
	}

	.depth-scale {
		flex: 1;
		display: flex;
		flex-direction: column;
	}

	.depth-zone {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 16rpx;
	}

	.depth-zone-label {
		font-size: 20rpx;
		color: #FFFFFF;
		opacity: 0.92;
	}

	.depth-zone-meter {
		font-size: 18rpx;
		color: rgba(255, 255, 255, 0.8);
	}

	.depth-cursor {
		position: absolute;
		left: 0;
		right: 0;
		display: flex;
		align-items: center;
		transform: translateY(-50%);
	}

	.depth-cursor-line {
		flex: 1;
		height: 2rpx;
		background: linear-gradient(90deg, rgba(255, 255, 255, 0.1) 0%, #F2695A 100%);
	}

	.depth-cursor-tag {
		padding: 4rpx 14rpx;
		border-radius: 999rpx;
		background-color: #F2695A;
		box-shadow: 0 0 18rpx rgba(242, 105, 90, 0.6);
	}

	.depth-cursor-value {
		font-size: 18rpx;
		font-weight: 600;
		color: #FFFFFF;
	}

	.depth-desc {
		margin-top: 14rpx;
		font-size: 22rpx;
		line-height: 1.6;
		color: #486581;
	}

	/* 分类阶元链 */
	.taxonomy-scroll {
		display: flex;
		flex-direction: row;
		white-space: nowrap;
	}

	.taxonomy-chain {
		display: inline-flex;
		align-items: center;
		gap: 8rpx;
	}

	.taxon-node {
		display: inline-flex;
		flex-direction: column;
		padding: 10rpx 18rpx;
		border-radius: 14rpx;
		background-color: #F4F7F9;
	}

	.taxon-rank {
		font-size: 17rpx;
		color: #829AB1;
	}

	.taxon-name {
		font-size: 24rpx;
		font-weight: 600;
		color: #102A43;
	}

	.taxon-arrow {
		font-size: 26rpx;
		color: #B0C0CE;
	}

	/* 辨认特征对比卡 */
	.tip-compare {
		display: grid;
		grid-template-columns: 1fr;
		gap: 14rpx;
	}

	.tip-card {
		padding: 18rpx;
		border-radius: 16rpx;
		background: linear-gradient(135deg, #FFF8EC 0%, #FFFDF8 100%);
		border: 1rpx solid #FAE2B8;
	}

	.tip-head {
		display: flex;
		align-items: center;
		gap: 10rpx;
		margin-bottom: 8rpx;
	}

	.tip-index {
		font-size: 26rpx;
		font-weight: 700;
		font-style: italic;
		color: #F79009;
	}

	.tip-tag {
		font-size: 18rpx;
		color: #B54708;
		background-color: #FFEFC7;
		padding: 3rpx 12rpx;
		border-radius: 999rpx;
	}

	.tip-text {
		font-size: 24rpx;
		line-height: 1.7;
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

	/* 冷知识流光卡 */
	.facts-section {
		background: linear-gradient(160deg, #0A2438 0%, #0C4A60 100%);
	}

	.facts-section .section-title {
		color: #FFFFFF;
	}

	.facts-section .section-bar {
		background: linear-gradient(180deg, #6FD3E3 0%, #0E8C9E 100%);
	}

	.fact-card {
		display: flex;
		align-items: flex-start;
		padding: 16rpx;
		margin-bottom: 12rpx;
		border-radius: 14rpx;
		background-color: rgba(255, 255, 255, 0.08);
		border-left: 4rpx solid #6FD3E3;
	}

	.fact-card:last-child {
		margin-bottom: 0;
	}

	.fact-index {
		font-size: 30rpx;
		font-weight: 700;
		font-style: italic;
		color: #6FD3E3;
		margin-right: 14rpx;
		line-height: 1;
	}

	.fact-text {
		flex: 1;
		font-size: 23rpx;
		line-height: 1.7;
		color: rgba(255, 255, 255, 0.88);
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
	.credit-item {
		display: flex;
		align-items: center;
		gap: 10rpx;
		margin-bottom: 8rpx;
	}

	.credit-badge {
		font-size: 16rpx;
		font-weight: 700;
		color: #0E8C9E;
		background-color: #E6F4F6;
		padding: 2rpx 10rpx;
		border-radius: 6rpx;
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
	/* ================= 核心体征巨字焦点带 ================= */
	.kpi-board {
		margin: 22rpx 22rpx 0;
		padding: 24rpx 22rpx 20rpx;
		border-radius: 22rpx;
		background: linear-gradient(165deg, rgba(255, 255, 255, 0.97) 0%, rgba(228, 246, 251, 0.95) 100%);
		border: 1px solid rgba(14, 140, 158, 0.18);
		box-shadow: 0 14rpx 32rpx rgba(7, 42, 64, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.94);
	}

	.kpi-grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 14rpx;
	}

	.kpi-cell {
		display: flex;
		flex-direction: column;
		gap: 4rpx;
		padding: 18rpx 16rpx;
		border-radius: 16rpx;
		background: rgba(255, 255, 255, 0.72);
		border: 1rpx solid rgba(14, 140, 158, 0.12);
	}

	.kpi-icon {
		font-size: 26rpx;
	}

	.kpi-value {
		font-size: 34rpx;
		font-weight: 700;
		line-height: 1.3;
		color: #086778;
		word-break: break-all;
	}

	.kpi-label {
		font-size: 20rpx;
		color: #7C93A5;
	}

	.kpi-quick {
		display: flex;
		flex-wrap: wrap;
		gap: 20rpx;
		margin-top: 16rpx;
		padding-top: 16rpx;
		border-top: 1rpx dashed rgba(14, 140, 158, 0.24);
	}

	.quick-item {
		display: flex;
		align-items: baseline;
		gap: 6rpx;
		min-width: 0;
	}

	.quick-icon {
		font-size: 22rpx;
	}

	.quick-label {
		font-size: 20rpx;
		color: #7C93A5;
		flex-shrink: 0;
	}

	.quick-value {
		font-size: 22rpx;
		font-weight: 600;
		color: #17505E;
	}

	/* ================= 一句话高光导读 ================= */
	.spotlight {
		position: relative;
		margin: 22rpx 22rpx 0;
		padding: 26rpx 26rpx 26rpx 34rpx;
		border-radius: 20rpx;
		overflow: hidden;
		background: linear-gradient(150deg, rgba(226, 246, 251, 0.96) 0%, rgba(243, 252, 254, 0.96) 100%);
		border: 1rpx solid rgba(14, 140, 158, 0.14);
		box-shadow: 0 10rpx 26rpx rgba(7, 42, 64, 0.06);
	}

	/* 左侧青蓝渐变竖条 */
	.spotlight::before {
		content: '';
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		width: 6rpx;
		background: linear-gradient(180deg, #0E8C9E 0%, #6FD3E3 100%);
	}

	.spotlight-quote {
		font-size: 44rpx;
		line-height: 1;
		color: rgba(14, 140, 158, 0.32);
	}

	.spotlight-text {
		display: block;
		margin-top: 6rpx;
		font-size: 30rpx;
		font-weight: 600;
		line-height: 1.72;
		color: #0B3D48;
	}

	/* ================= 3 秒辨认焦点卡 ================= */
	.focus-section .focus-hint {
		margin-left: auto;
		font-size: 20rpx;
		font-weight: 500;
		color: #0E8C9E;
		background-color: rgba(14, 140, 158, 0.1);
		padding: 4rpx 14rpx;
		border-radius: 999rpx;
	}

	.tip-badge {
		font-size: 21rpx;
		font-weight: 700;
		color: #FFFFFF;
		padding: 5rpx 16rpx;
		border-radius: 999rpx;
		background: linear-gradient(135deg, #0E8C9E 0%, #17606E 100%);
		box-shadow: 0 6rpx 14rpx rgba(14, 140, 158, 0.28);
	}

	/* 冷知识徽章 */
	.fact-badge {
		font-size: 20rpx;
		font-weight: 700;
		color: #08202F;
		background-color: rgba(111, 211, 227, 0.92);
		padding: 4rpx 14rpx;
		border-radius: 999rpx;
		margin-right: 14rpx;
		flex-shrink: 0;
	}

	/* ================= 科普名片分享弹层 ================= */
	.share-mask {
		position: fixed;
		left: 0;
		right: 0;
		top: 0;
		bottom: 0;
		z-index: 999;
		display: flex;
		align-items: flex-end;
		background-color: rgba(3, 14, 22, 0.62);
	}

	.share-sheet {
		width: 100%;
		padding: 24rpx 26rpx 34rpx;
		border-radius: 28rpx 28rpx 0 0;
		background: linear-gradient(170deg, #F7FCFD 0%, #E5F5F9 100%);
	}

	.share-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 18rpx;
	}

	.share-title {
		font-size: 30rpx;
		font-weight: 700;
		color: #0A2438;
	}

	.share-close {
		font-size: 28rpx;
		color: #7C93A5;
		padding: 0 8rpx;
	}

	.card-preview {
		position: relative;
		height: 320rpx;
		border-radius: 20rpx;
		overflow: hidden;
		background-color: #0C4A60;
	}

	.card-cover {
		width: 100%;
		height: 320rpx;
	}

	.card-mask {
		position: absolute;
		left: 0;
		right: 0;
		top: 0;
		bottom: 0;
		background: linear-gradient(180deg, rgba(7, 30, 46, 0.15) 0%, rgba(7, 30, 46, 0.88) 100%);
	}

	.card-top {
		position: absolute;
		left: 20rpx;
		right: 20rpx;
		top: 18rpx;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.card-brand {
		font-size: 20rpx;
		letter-spacing: 3rpx;
		color: rgba(255, 255, 255, 0.92);
		background-color: rgba(7, 30, 46, 0.4);
		padding: 4rpx 14rpx;
		border-radius: 999rpx;
	}

	.card-info {
		position: absolute;
		left: 22rpx;
		right: 22rpx;
		bottom: 20rpx;
		display: flex;
		flex-direction: column;
		gap: 4rpx;
	}

	.card-name {
		font-size: 40rpx;
		font-weight: 700;
		color: #FFFFFF;
	}

	.card-latin {
		font-size: 21rpx;
		font-style: italic;
		color: rgba(255, 255, 255, 0.8);
	}

	.card-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 10rpx;
		margin-top: 6rpx;
	}

	.card-pill {
		font-size: 18rpx;
		color: #EAF9FC;
		background-color: rgba(255, 255, 255, 0.18);
		padding: 3rpx 12rpx;
		border-radius: 999rpx;
	}

	.card-fact {
		display: flex;
		gap: 10rpx;
		margin-top: 16rpx;
		padding: 16rpx 18rpx;
		border-radius: 16rpx;
		background-color: rgba(255, 255, 255, 0.78);
		border: 1rpx solid rgba(14, 140, 158, 0.14);
	}

	.fact-mark {
		font-size: 22rpx;
	}

	.fact-line {
		flex: 1;
		font-size: 22rpx;
		line-height: 1.6;
		color: #3E6B78;
	}

	.card-sign {
		margin-top: 14rpx;
		text-align: center;
		font-size: 19rpx;
		color: #8FA6B6;
	}

	.share-actions {
		display: flex;
		gap: 16rpx;
		margin-top: 22rpx;
	}

	.share-btn {
		flex: 1;
		height: 86rpx;
		border-radius: 999rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 24rpx;
		font-weight: 600;
	}

	.share-btn.ghost {
		color: #0E8C9E;
		background-color: rgba(255, 255, 255, 0.9);
		border: 1rpx solid rgba(14, 140, 158, 0.28);
	}

	.share-btn.primary {
		color: #FFFFFF;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		box-shadow: 0 10rpx 24rpx rgba(14, 140, 158, 0.3);
	}
	/* 图集左下角缩放提示：pointer-events: none 保证不挡点击 */
	.zoom-hint {
		position: absolute;
		left: 20rpx;
		bottom: 20rpx;
		padding: 6rpx 16rpx;
		border-radius: 999rpx;
		background-color: rgba(7, 30, 46, 0.45);
		border: 1rpx solid rgba(255, 255, 255, 0.22);
		pointer-events: none;
	}

	.zoom-hint-text {
		font-size: 19rpx;
		color: rgba(255, 255, 255, 0.92);
	}

	/* 2~4 张：等分铺满整行，右侧不留黑底空洞 */
	.film-grid {
		display: flex;
		gap: 14rpx;
		padding: 14rpx 20rpx 18rpx;
		background-color: #071E2E;
	}

	.film-card {
		flex: 1;
		min-width: 0;
		border-radius: 12rpx;
		overflow: hidden;
		border: 2rpx solid rgba(255, 255, 255, 0.14);
		background-color: rgba(12, 34, 51, 0.9);
	}

	.film-card.active {
		border-color: #6FD3E3;
		box-shadow: 0 0 16rpx rgba(111, 211, 227, 0.5);
	}

	.film-card-img {
		width: 100%;
		height: 92rpx;
		display: block;
	}

	.film-card-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6rpx;
		padding: 6rpx 10rpx 8rpx;
	}

	.film-card-index {
		font-size: 17rpx;
		color: #CFF3F7;
	}

	.film-card-credit {
		font-size: 15rpx;
		color: rgba(255, 255, 255, 0.5);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* >=5 张时的横向胶片条 */
	.film-item {
		position: relative;
		display: inline-block;
		margin-right: 12rpx;
		border-radius: 10rpx;
		overflow: hidden;
		border: 2rpx solid rgba(255, 255, 255, 0.14);
	}

	.film-item.active {
		border-color: #6FD3E3;
	}

	.film-thumb-index {
		position: absolute;
		right: 6rpx;
		bottom: 4rpx;
		font-size: 15rpx;
		color: #FFFFFF;
		background-color: rgba(7, 30, 46, 0.6);
		padding: 0 6rpx;
		border-radius: 6rpx;
	}

	/* ================= 关键短语着色（颜色即优先级） ================= */
	.hl-num {
		color: #087E8B;
		font-weight: 700;
	}

	.hl-protect {
		color: #D95D1E;
		font-weight: 700;
	}

	.hl-warn {
		color: #D92D20;
		font-weight: 700;
	}

	/* 分享弹层专属直达链接栏 */
	.share-link-box {
		margin-top: 16rpx;
		padding: 16rpx 20rpx;
		border-radius: 16rpx;
		background: linear-gradient(135deg, #EBF7FA 0%, #DFF1F6 100%);
		border: 1rpx solid rgba(14, 140, 158, 0.24);
	}

	.share-link-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 6rpx;
	}

	.share-link-tag {
		font-size: 22rpx;
		font-weight: 700;
		color: #087E8B;
	}

	.share-link-copy-hint {
		font-size: 20rpx;
		color: #0E8C9E;
		background-color: rgba(255, 255, 255, 0.78);
		padding: 2rpx 12rpx;
		border-radius: 999rpx;
	}

	.share-link-url {
		display: block;
		font-size: 21rpx;
		color: #14304A;
		word-break: break-all;
		line-height: 1.45;
	}
	.video-audio {
		position: absolute;
		left: 20rpx;
		bottom: 20rpx;
		padding: 8rpx 18rpx;
		border-radius: 999rpx;
		background-color: rgba(7, 30, 46, 0.55);
		border: 1rpx solid rgba(111, 211, 227, 0.5);
	}

	.video-audio-text {
		font-size: 20rpx;
		font-weight: 600;
		color: #FFFFFF;
	}

	.video-credit {
		padding: 10rpx 24rpx 12rpx;
		background-color: #071E2E;
	}

	.video-credit-text {
		font-size: 18rpx;
		color: rgba(200, 236, 243, 0.6);
	}
</style>
