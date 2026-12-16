<template>
	<view class="spots-page">
		<CxkNavbar title="海岸生态观察点">
			<template #right>
				<view class="nav-mine-btn" @click="goMine">足迹</view>
			</template>
		</CxkNavbar>

		<view class="hero-wrap">
			<view class="hero-card">
				<view class="hero-badge">
					<text class="hero-dot"></text>
					<text class="hero-badge-text">福建 / 泉州海岸生态导览 · GPS 地理围栏</text>
				</view>
				<view class="hero-title">探索滨海湿地与潮间带观察点</view>
				<view class="hero-desc">出发前查潮汐安全提示与实地生态讲解，到达观察点围栏内即可完成 GPS 打卡留念</view>
			</view>
		</view>

		<view class="filter-dock">
			<view class="search-row">
				<view class="search-box">
					<image class="search-icon" src="/static/icons/search.svg" mode="aspectFit"></image>
					<input
						class="search-input"
						type="text"
						v-model="searchText"
						placeholder="搜索观察点名称、区域或生态关键词"
						confirm-type="search"
						@input="onSearchInput"
						@confirm="handleSearchConfirm"
					/>
					<text class="search-clear" v-if="searchText" @click="clearSearch">✕</text>
				</view>
			</view>

			<scroll-view class="chip-scroll" scroll-x enable-flex :show-scrollbar="false">
				<view class="chip-row">
					<view class="filter-chip" :class="{ active: !activeCategory && !onlyRecommend }" @click="selectCategory('')">
						全部观察点
					</view>
					<view class="filter-chip" :class="{ active: onlyRecommend }" @click="toggleRecommend">
						⭐ 精选推荐
					</view>
					<view
						class="filter-chip"
						v-for="cat in categories"
						:key="cat"
						:class="{ active: activeCategory === cat }"
						@click="selectCategory(cat)"
					>
						{{ cat }}
					</view>
				</view>
			</scroll-view>

			<scroll-view class="chip-scroll sub" scroll-x enable-flex :show-scrollbar="false">
				<view class="chip-row">
					<view class="district-chip" :class="{ active: !activeDistrict }" @click="selectDistrict('')">
						全部区域
					</view>
					<view
						class="district-chip"
						v-for="dist in districts"
						:key="dist"
						:class="{ active: activeDistrict === dist }"
						@click="selectDistrict(dist)"
					>
						📍 {{ dist }}
					</view>
				</view>
			</scroll-view>

			<view class="result-bar">
				<text class="result-text">{{ resultSummary }}</text>
				<text class="reset-btn" v-if="hasFilter" @click="resetFilters">重置筛选</text>
			</view>
		</view>

		<view class="list-wrap">
			<SkeletonList v-if="loading && !list.length" :count="4" variant="card"></SkeletonList>

			<EmptyState
				v-else-if="errorText && !list.length"
				title="观察点加载失败"
				:description="errorText"
				action-text="重新加载"
				@action="() => retryLoad()"
			></EmptyState>

			<view v-else-if="list.length" class="spot-list">
				<view class="spot-card" v-for="item in list" :key="item.id" @click="goDetail(item.id)">
					<view class="spot-cover-wrap">
						<image
							lazy-load
							class="spot-cover"
							:src="item.image"
							mode="aspectFill"
							@error="onImageError(item)"
						></image>
						<view class="spot-cover-mask"></view>
						<text class="spot-cat-tag">{{ item.category || '海岸生态' }}</text>
						<text class="spot-rec-tag" v-if="item.isRecommend">⭐ 推荐</text>
					</view>

					<view class="spot-body">
						<view class="spot-title-row">
							<text class="spot-name">{{ item.name }}</text>
							<text class="spot-district" v-if="item.district">{{ item.district }}</text>
						</view>

						<view class="spot-summary" v-if="item.summary">{{ item.summary }}</view>

						<view class="spot-meta-row">
							<text class="spot-meta-item" v-if="item.openTime">🕒 {{ item.openTime }}</text>
							<text class="spot-meta-item" v-if="item.lat && item.lng">
								🧭 {{ formatCoord(item.lat) }}, {{ formatCoord(item.lng) }}
							</text>
						</view>

						<view class="spot-tide-tip" v-if="item.tideTip">
							<text class="tide-label">🌊 潮汐提示：</text>
							<text class="tide-text">{{ item.tideTip }}</text>
						</view>

						<view class="spot-foot">
							<text class="spot-addr">{{ item.address || '点击查看生态讲解词与实地导航' }}</text>
							<text class="spot-cta">去打卡 ›</text>
						</view>
					</view>
				</view>

				<view class="load-more" v-if="loading">正在加载更多观察点…</view>
				<view class="load-more is-error" v-else-if="loadMoreError" @click="() => loadMore()">
					加载更多失败，点击重试
				</view>
				<view class="load-more" v-else-if="!hasMore">已展示全部 {{ total }} 个海岸观察点</view>
			</view>

			<EmptyState
				v-else
				title="暂无符合条件的海岸观察点"
				:description="emptyDesc"
				:action-text="hasFilter ? '清空筛选条件' : '刷新试试'"
				@action="() => handleEmptyAction()"
			></EmptyState>
		</view>
	</view>
</template>

<script>
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { debounce } from '@/utils/debounce.js'
	import { logWarn } from '@/utils/logger.js'
	import { useSettingsStore } from '@/stores/settings.js'
	import { fetchSpots, SPOT_CATEGORIES, SPOT_DISTRICTS } from '@/api/spots.js'

	const FALLBACK_IMAGE = '/static/zones/zone-intertidal.jpg'

	export default {
		name: 'CoastalSpotsPage',
		setup() {
			return {
				settingsStore: useSettingsStore()
			}
		},
		data() {
			return {
				categories: SPOT_CATEGORIES,
				districts: SPOT_DISTRICTS,
				list: [],
				page: 1,
				pageSize: 10,
				total: 0,
				hasMore: true,
				loading: false,
				errorText: '',
				loadMoreError: false,
				searchText: '',
				keyword: '',
				activeCategory: '',
				activeDistrict: '',
				onlyRecommend: false
			}
		},
		computed: {
			hasFilter() {
				return !!(this.keyword || this.activeCategory || this.activeDistrict || this.onlyRecommend)
			},
			resultSummary() {
				const parts = []
				if (this.keyword) parts.push('「' + this.keyword + '」')
				if (this.onlyRecommend) parts.push('精选推荐')
				if (this.activeCategory) parts.push(this.activeCategory)
				if (this.activeDistrict) parts.push(this.activeDistrict)
				const prefix = parts.length ? parts.join(' · ') : '全部海岸观察点'
				return prefix + '，共 ' + this.total + ' 处'
			},
			emptyDesc() {
				return this.hasFilter ? '试试更换区域、分类或清空关键词再看' : '管理员上架海岸观察点后会在此展示'
			}
		},
		onLoad() {
			this._reqSeq = 0
			this._debouncedSearch = debounce((val) => {
				this.applyKeywordSearch(val)
			}, 300)
			this.loadSpots(true)
		},
		onShow() {
			this.settingsStore.applyToDom()
		},
		onHide() {
			if (this._debouncedSearch) this._debouncedSearch.cancel()
		},
		onUnload() {
			if (this._debouncedSearch) this._debouncedSearch.cancel()
		},
		onPullDownRefresh() {
			this.loadSpots(true).finally(() => {
				uni.stopPullDownRefresh()
			})
		},
		onReachBottom() {
			this.loadMore()
		},
		methods: {
			formatCoord(val) {
				const n = Number(val)
				return Number.isFinite(n) ? n.toFixed(4) : '--'
			},
			goMine() {
				go(ROUTES.CHECKIN_MINE)
			},
			goDetail(id) {
				if (!id) return
				go(ROUTES.SPOT_DETAIL + '?id=' + encodeURIComponent(id))
			},
			onImageError(item) {
				if (!item || item.image === FALLBACK_IMAGE) return
				item.image = FALLBACK_IMAGE
			},
			onSearchInput(e) {
				const val = e && e.detail ? e.detail.value : this.searchText
				this.searchText = val
				if (this._debouncedSearch) this._debouncedSearch(val)
			},
			handleSearchConfirm() {
				if (this._debouncedSearch) this._debouncedSearch.cancel()
				this.applyKeywordSearch(this.searchText)
			},
			clearSearch() {
				if (this._debouncedSearch) this._debouncedSearch.cancel()
				this.searchText = ''
				if (!this.keyword) return
				this.keyword = ''
				this.page = 1
				this.loadSpots(true)
			},
			applyKeywordSearch(raw) {
				const next = String(raw || '').trim()
				if (next === this.keyword) return
				this.keyword = next
				this.page = 1
				this.loadSpots(true)
			},
			selectCategory(cat) {
				if (cat === '' && !this.activeCategory && !this.onlyRecommend) return
				if (cat === '') {
					this.activeCategory = ''
					this.onlyRecommend = false
				} else {
					this.activeCategory = this.activeCategory === cat ? '' : cat
				}
				this.page = 1
				this.loadSpots(true)
			},
			toggleRecommend() {
				this.onlyRecommend = !this.onlyRecommend
				this.page = 1
				this.loadSpots(true)
			},
			selectDistrict(dist) {
				const next = dist === this.activeDistrict ? '' : dist
				if (next === this.activeDistrict && dist === '') return
				this.activeDistrict = dist === '' ? '' : next
				this.page = 1
				this.loadSpots(true)
			},
			resetFilters() {
				if (this._debouncedSearch) this._debouncedSearch.cancel()
				this.searchText = ''
				this.keyword = ''
				this.activeCategory = ''
				this.activeDistrict = ''
				this.onlyRecommend = false
				this.page = 1
				this.loadSpots(true)
			},
			handleEmptyAction() {
				if (this.hasFilter) {
					this.resetFilters()
					return
				}
				this.retryLoad()
			},
			retryLoad() {
				this.page = 1
				this.loadSpots(true)
			},
			loadMore() {
				if (this.loading || !this.hasMore) return
				this.page += 1
				this.loadSpots(false)
			},
			async loadSpots(reset = true) {
				if (reset) {
					this.page = 1
				}
				const targetPage = this.page
				const seq = ++this._reqSeq
				this.loading = true
				this.loadMoreError = false
				if (reset) {
					this.errorText = ''
				}

				try {
					const res = await fetchSpots({
						page: targetPage,
						pageSize: this.pageSize,
						keyword: this.keyword,
						category: this.activeCategory,
						district: this.activeDistrict,
						recommend: this.onlyRecommend ? 1 : ''
					})
					if (seq !== this._reqSeq) return
					this.list = reset ? res.list : this.list.concat(res.list)
					this.total = res.total
					this.hasMore = res.hasMore
					this.errorText = ''
				} catch (err) {
					if (seq !== this._reqSeq) return
					logWarn('[spots] 加载观察点列表失败', err)
					const msg = (err && err.message) || '网络或服务异常，请稍后重试'
					if (reset && !this.list.length) {
						this.errorText = msg
					} else if (!reset) {
						this.page = Math.max(1, targetPage - 1)
						this.loadMoreError = true
					} else {
						this.errorText = msg
					}
				} finally {
					if (seq === this._reqSeq) {
						this.loading = false
					}
				}
			}
		}
	}
</script>

<style scoped>
	.spots-page {
		min-height: 100vh;
		background: transparent;
		background-color: transparent;
		padding-bottom: calc(env(safe-area-inset-bottom) + 48rpx);
	}

	.nav-mine-btn {
		padding: 8rpx 18rpx;
		font-size: 22rpx;
		font-weight: 600;
		color: var(--cxk-accent, #0e7490);
		background-color: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
		border: 1rpx solid var(--cxk-chip-border, rgba(14, 116, 144, 0.16));
		border-radius: 999rpx;
		white-space: nowrap;
	}

	.hero-wrap {
		padding: 20rpx 28rpx 0;
	}

	.hero-card {
		padding: 28rpx 26rpx;
		background: var(--cxk-hero-card, linear-gradient(155deg, rgba(13, 59, 102, 0.96) 0%, rgba(14, 116, 144, 0.93) 100%));
		border: 1rpx solid var(--cxk-surface-border, rgba(56, 189, 248, 0.22));
		border-radius: 26rpx;
		box-shadow: var(--cxk-surface-shadow, 0 10rpx 28rpx rgba(13, 59, 102, 0.08));
	}

	.hero-badge {
		display: inline-flex;
		align-items: center;
		padding: 6rpx 16rpx;
		background: rgba(255, 255, 255, 0.12);
		border: 1rpx solid rgba(165, 240, 245, 0.3);
		border-radius: 999rpx;
		margin-bottom: 12rpx;
	}

	.hero-dot {
		width: 10rpx;
		height: 10rpx;
		border-radius: 50%;
		background-color: #38bdf8;
		margin-right: 10rpx;
	}

	.hero-badge-text {
		font-size: 20rpx;
		color: #d9f6fb;
		font-weight: 600;
	}

	.hero-title {
		font-size: 34rpx;
		font-weight: 800;
		color: #ffffff;
		line-height: 1.35;
	}

	.hero-desc {
		margin-top: 8rpx;
		font-size: 22rpx;
		color: #c2eaf2;
		line-height: 1.5;
	}

	.filter-dock {
		margin: 20rpx 28rpx 0;
		padding: 20rpx 22rpx;
		background: var(--cxk-surface, rgba(255, 255, 255, 0.94));
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 24rpx;
		box-shadow: var(--cxk-surface-shadow, 0 10rpx 28rpx rgba(13, 59, 102, 0.06));
	}

	.search-row {
		margin-bottom: 16rpx;
	}

	.search-box {
		display: flex;
		align-items: center;
		height: 74rpx;
		padding: 0 22rpx;
		background-color: var(--cxk-input-bg, #f4f9fc);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.14));
		border-radius: 999rpx;
	}

	.search-icon {
		width: 30rpx;
		height: 30rpx;
		margin-right: 14rpx;
		flex-shrink: 0;
		opacity: 0.72;
	}

	.search-input {
		flex: 1;
		font-size: 25rpx;
		color: var(--cxk-text-main, #0f2942);
	}

	.search-clear {
		padding: 8rpx 10rpx;
		font-size: 24rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.chip-scroll {
		width: 100%;
		white-space: nowrap;
	}

	.chip-scroll.sub {
		margin-top: 12rpx;
	}

	.chip-row {
		display: inline-flex;
		gap: 12rpx;
		padding-bottom: 4rpx;
	}

	.filter-chip,
	.district-chip {
		display: inline-flex;
		align-items: center;
		padding: 10rpx 20rpx;
		font-size: 22rpx;
		font-weight: 500;
		color: var(--cxk-chip-text, #0f2942);
		background-color: var(--cxk-chip-bg, rgba(255, 255, 255, 0.9));
		border: 1rpx solid var(--cxk-chip-border, rgba(14, 116, 144, 0.16));
		border-radius: 999rpx;
		flex-shrink: 0;
	}

	.district-chip {
		padding: 8rpx 18rpx;
		font-size: 21rpx;
	}

	.filter-chip.active,
	.district-chip.active {
		color: var(--cxk-chip-active-text, #ffffff);
		font-weight: 700;
		background: var(--cxk-chip-active-bg, linear-gradient(135deg, #0e7490 0%, #0284c7 100%));
		border-color: transparent;
	}

	.result-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 14rpx;
		padding-top: 12rpx;
		border-top: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.10));
	}

	.result-text {
		font-size: 21rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.reset-btn {
		font-size: 21rpx;
		font-weight: 600;
		color: var(--cxk-accent, #0e7490);
		padding: 4rpx 12rpx;
		border-radius: 8rpx;
		background-color: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
	}

	.list-wrap {
		padding: 20rpx 28rpx 0;
	}

	.spot-list {
		display: flex;
		flex-direction: column;
		gap: 22rpx;
	}

	.spot-card {
		background: var(--cxk-surface, rgba(255, 255, 255, 0.94));
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 26rpx;
		overflow: hidden;
		box-shadow: var(--cxk-surface-shadow, 0 10rpx 28rpx rgba(13, 59, 102, 0.06));
		transition: transform 0.15s ease;
	}

	.spot-card:active {
		transform: scale(0.99);
	}

	.spot-cover-wrap {
		position: relative;
		width: 100%;
		height: 300rpx;
		background-color: var(--cxk-skeleton-bg, #e2eef4);
	}

	.spot-cover {
		width: 100%;
		height: 100%;
		display: block;
	}

	.spot-cover-mask {
		position: absolute;
		inset: 0;
		background: linear-gradient(180deg, rgba(7, 30, 46, 0.12) 0%, rgba(7, 30, 46, 0.04) 55%, rgba(7, 30, 46, 0.56) 100%);
		pointer-events: none;
	}

	.spot-cat-tag {
		position: absolute;
		top: 18rpx;
		left: 18rpx;
		padding: 6rpx 16rpx;
		font-size: 20rpx;
		font-weight: 700;
		color: #ffffff;
		background: rgba(14, 116, 144, 0.88);
		border-radius: 999rpx;
	}

	.spot-rec-tag {
		position: absolute;
		top: 18rpx;
		right: 18rpx;
		padding: 6rpx 16rpx;
		font-size: 20rpx;
		font-weight: 700;
		color: #ffffff;
		background: rgba(217, 119, 6, 0.90);
		border-radius: 999rpx;
	}

	.spot-body {
		padding: 22rpx 24rpx 24rpx;
	}

	.spot-title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12rpx;
	}

	.spot-name {
		flex: 1;
		min-width: 0;
		font-family: var(--cxk-font-display);
		font-size: 32rpx;
		font-weight: 700;
		letter-spacing: 0.5rpx;
		color: var(--cxk-text-main, #0f2942);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.spot-district {
		flex-shrink: 0;
		padding: 4rpx 14rpx;
		font-size: 20rpx;
		font-weight: 600;
		color: var(--cxk-accent, #0e7490);
		background-color: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
		border-radius: 999rpx;
	}

	.spot-summary {
		margin-top: 10rpx;
		font-size: 24rpx;
		line-height: 1.58;
		color: var(--cxk-text-sub, #3b5978);
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		overflow: hidden;
		text-overflow: ellipsis;
		word-break: break-all;
	}

	.spot-meta-row {
		display: flex;
		flex-wrap: wrap;
		gap: 16rpx;
		margin-top: 14rpx;
	}

	.spot-meta-item {
		font-size: 21rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.spot-tide-tip {
		margin-top: 14rpx;
		padding: 12rpx 16rpx;
		background-color: var(--cxk-surface-sub, #f0f8fb);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 14rpx;
		font-size: 21rpx;
		line-height: 1.45;
	}

	.tide-label {
		color: var(--cxk-accent, #0e7490);
		font-weight: 700;
	}

	.tide-text {
		color: var(--cxk-text-sub, #3b5978);
	}

	.spot-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14rpx;
		margin-top: 16rpx;
		padding-top: 14rpx;
		border-top: 1rpx dashed var(--cxk-surface-border, rgba(14, 116, 144, 0.14));
	}

	.spot-addr {
		flex: 1;
		min-width: 0;
		font-size: 21rpx;
		color: var(--cxk-text-muted, #647d96);
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.spot-cta {
		flex-shrink: 0;
		font-size: 23rpx;
		font-weight: 700;
		color: var(--cxk-accent, #0e7490);
	}

	.load-more {
		padding: 24rpx 0 12rpx;
		text-align: center;
		font-size: 23rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.load-more.is-error {
		color: var(--cxk-accent, #0e7490);
		font-weight: 600;
	}
</style>
