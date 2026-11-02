<template>
	<view class="profile-page">
		<view class="hero">
			<view class="hero-nav" :style="{ paddingTop: statusBarHeight + 'px' }">
				<view class="nav-side" @click="goBack">
					<text class="nav-back">‹</text>
				</view>
				<view class="nav-title">个人中心</view>
				<view class="nav-side"></view>
			</view>

			<view class="identity" :class="{ editable: isLoggedIn }" @click="goEdit">
				<view class="avatar" :style="isLoggedIn ? { background: avatarInfo.bg } : {}">
					<image v-if="isLoggedIn && avatarInfo.image" class="avatar-img" :src="avatarInfo.image"
						mode="aspectFill"></image>
					<text v-else class="avatar-emoji">{{ isLoggedIn ? avatarInfo.emoji : '👤' }}</text>
				</view>
				<view class="identity-main">
					<view class="identity-name">{{ isLoggedIn ? displayName : '未登录' }}</view>
					<view class="identity-sub">
						{{ isLoggedIn ? '学号 ' + displayStudentId + ' · 第 ' + joinDays + ' 天' : '登录后同步识别记录与收藏' }}
					</view>
					<view class="edit-hint" v-if="isLoggedIn">编辑资料 ›</view>
				</view>
			</view>

			<view class="guest-actions" v-if="!isLoggedIn">
				<view class="guest-btn ghost" @click="goLogin">登 录</view>
				<view class="guest-btn primary" @click="goRegister">注 册</view>
			</view>
		</view>

		<view class="body">
			<view class="stats-card">
				<view class="stat">
					<text class="stat-num">{{ recognizeCount }}</text>
					<text class="stat-label">识别记录</text>
				</view>
				<view class="stat-line"></view>
				<view class="stat">
					<text class="stat-num">{{ favoriteCount }}</text>
					<text class="stat-label">收藏物种</text>
				</view>
				<view class="stat-line"></view>
				<view class="stat">
					<text class="stat-num">{{ joinDaysText }}</text>
					<text class="stat-label">使用天数</text>
				</view>
			</view>

			<view class="menu-card">
				<view class="menu-row" @click="goHistory">
					<view class="menu-icon icon-time">🕒</view>
					<text class="menu-label">我的识别记录</text>
					<text class="menu-value" v-if="recognizeCount">{{ recognizeCount }} 条</text>
					<text class="menu-arrow">›</text>
				</view>

				<view class="menu-row" @click="goFavorites">
					<view class="menu-icon icon-star">⭐</view>
					<text class="menu-label">我的收藏</text>
					<text class="menu-value" v-if="isLoggedIn && favoriteCount">{{ favoriteCount }} 个</text>
					<text class="lock" v-if="!isLoggedIn">🔒</text>
					<text class="menu-arrow" v-else>›</text>
				</view>

				<view class="menu-row" @click="goChat">
					<view class="menu-icon icon-chat">💬</view>
					<text class="menu-label">AI 问答</text>
					<text class="menu-arrow">›</text>
				</view>

				<view class="menu-row" @click="openAccount">
					<view class="menu-icon icon-shield">🔐</view>
					<text class="menu-label">账号信息</text>
					<text class="lock" v-if="!isLoggedIn">🔒</text>
					<text class="menu-arrow" v-else>›</text>
				</view>

				<view class="menu-row" @click="handleClearCache">
					<view class="menu-icon icon-broom">🧹</view>
					<text class="menu-label">清除缓存</text>
					<text class="menu-arrow">›</text>
				</view>

				<view class="menu-row" @click="openAbout">
					<view class="menu-icon icon-info">ℹ️</view>
					<text class="menu-label">关于我们</text>
					<text class="menu-arrow">›</text>
				</view>
			</view>

			<view class="note-card">
				<text class="note-icon">💡</text>
				<text class="note-text">{{ authMode === 'http' ? '账号与收藏已同步到本地后端，换浏览器登录可恢复' : '账号与识别记录只保存在本机，换设备需要重新登录' }}</text>
			</view>

			<view class="logout-btn" v-if="isLoggedIn" @click="handleLogout">退出登录</view>

			<view class="page-foot">学号 {{ studentId }} · v{{ version }}</view>
		</view>
	</view>
</template>

<script>
	import { APP_INFO, AUTH_MODE, HOME_PAGE, PROFILE_PAGE } from '@/config/app.js'
	import { useUserStore } from '@/store/user.js'
	import { KEYS, remove } from '@/utils/storage.js'
	import { countFavorites } from '@/utils/favorites.js'
	import { fetchStats } from '@/api/user.js'
	import { resolveAvatar } from '@/utils/avatar.js'
	import { requireLogin } from '@/utils/auth-guard.js'
	import { toast } from '@/utils/toast.js'

	export default {
		setup() {
			return { userStore: useUserStore() }
		},
		data() {
			return {
				statusBarHeight: uni.getSystemInfoSync().statusBarHeight || 0,
				studentId: APP_INFO.studentId,
				version: APP_INFO.version,
				authMode: AUTH_MODE,
				recognizeCount: 0,
				favoriteCount: 0,
				serverJoinDays: 0
			}
		},
		computed: {
			isLoggedIn() {
				return this.userStore.isLogin
			},
			displayName() {
				return this.userStore.displayName
			},
			displayStudentId() {
				const user = this.userStore.userInfo
				if (user && (user.studentId || user.username)) {
					return user.studentId || user.username
				}
				return APP_INFO.studentId
			},
			joinDays() {
				if (this.serverJoinDays) return this.serverJoinDays
				const createdAt = this.userStore.userInfo && this.userStore.userInfo.createdAt
				if (!createdAt) return 1
				return Math.max(1, Math.ceil((Date.now() - createdAt) / 86400000))
			},
			joinDaysText() {
				return this.isLoggedIn ? this.joinDays + ' 天' : '—'
			},
			avatarInfo() {
				const user = this.userStore.userInfo
				return resolveAvatar(user ? user.avatar : '')
			}
		},
		onShow() {
			this.refreshStats()
		},
		methods: {
			async refreshStats() {
				const history = uni.getStorageSync(KEYS.HISTORY)
				this.recognizeCount = Array.isArray(history) ? history.length : 0
				const user = this.userStore.userInfo
				this.favoriteCount = this.isLoggedIn && user ? countFavorites(user.id) : 0
				this.serverJoinDays = 0

				if (AUTH_MODE === 'http' && this.isLoggedIn) {
					try {
						const stats = await fetchStats()
						this.favoriteCount = Number(stats.favoriteCount) || 0
						this.recognizeCount = Number(stats.recognizeCount) || 0
						this.serverJoinDays = Number(stats.joinDays) || 0
					} catch (e) {
						// 后端不可用就保留本地统计，页面不崩
						console.warn('[profile] 读取服务端统计失败:', e)
					}
				}
			},
			goBack() {
				const pages = getCurrentPages()
				if (pages.length > 1) {
					uni.navigateBack({ delta: 1 })
					return
				}
				uni.reLaunch({ url: HOME_PAGE })
			},
			goLogin() {
				uni.navigateTo({
					url: '/pages/login/login?redirect=' + encodeURIComponent(PROFILE_PAGE)
				})
			},
			goRegister() {
				uni.navigateTo({ url: '/pages/register/register' })
			},
			goHistory() {
				uni.navigateTo({ url: '/pages/identify/history' })
			},
			goFavorites() {
				if (!requireLogin('/pages/profile/favorites')) return
				uni.navigateTo({ url: '/pages/profile/favorites' })
			},
			goChat() {
				uni.navigateTo({ url: '/pages/chat/chat' })
			},
			goEdit() {
				if (!this.isLoggedIn) {
					requireLogin(PROFILE_PAGE)
					return
				}
				uni.navigateTo({ url: '/pages/profile/edit' })
			},
			openAccount() {
				if (!requireLogin(PROFILE_PAGE)) return
				uni.navigateTo({ url: '/pages/profile/security' })
			},
			handleClearCache() {
				uni.showModal({
					title: '清除缓存',
					content: '将清除百度识别令牌等临时缓存。\n登录状态、识别历史、收藏都不会受影响。',
					confirmText: '清除',
					success: (res) => {
						if (!res.confirm) return
						remove(KEYS.BAIDU_TOKEN)
						remove(KEYS.BAIDU_TOKEN_TIME)
						toast('缓存已清除')
					}
				})
			},
			openAbout() {
				const dataNote = AUTH_MODE === 'http' ? '账号与收藏保存在本地后端服务' : '数据仅保存在本机'
				uni.showModal({
					title: APP_INFO.name,
					content: '版本：v' + APP_INFO.version + '\n作者：' + APP_INFO.author + '\n学号：' + APP_INFO.studentId + '\n\n本作品为移动应用开发课程作业，' + dataNote + '。',
					showCancel: false,
					confirmText: '知道了'
				})
			},
			handleLogout() {
				uni.showModal({
					title: '退出登录',
					content: '退出后本机仍保留识别历史与收藏，下次登录可继续使用。',
					confirmText: '退出',
					success: async (res) => {
						if (!res.confirm) return
						await this.userStore.logout()
						this.refreshStats()
						toast('已退出登录')
					}
				})
			},
			formatDate(timestamp) {
				const date = new Date(timestamp)
				const pad = (n) => (n < 10 ? '0' + n : '' + n)
				return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
			}
		}
	}
</script>

<style scoped>
	.profile-page {
		min-height: 100vh;
		background-color: #F4F7F9;
	}

	.hero {
		position: relative;
		padding: 0 32rpx 110rpx;
		background: linear-gradient(160deg, #0E8C9E 0%, #1A4B5C 72%);
		border-bottom-left-radius: 40rpx;
		border-bottom-right-radius: 40rpx;
	}

	.hero-nav {
		display: flex;
		align-items: center;
		height: 88rpx;
	}

	.nav-side {
		display: flex;
		align-items: center;
		width: 72rpx;
		min-height: 56rpx;
	}

	.nav-back {
		font-size: 52rpx;
		line-height: 1;
		color: #FFFFFF;
	}

	.nav-title {
		flex: 1;
		text-align: center;
		font-size: 34rpx;
		font-weight: 600;
		color: #FFFFFF;
	}

	.identity {
		display: flex;
		align-items: center;
		padding: 24rpx 8rpx 0;
	}

	.avatar {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 112rpx;
		height: 112rpx;
		border-radius: 50%;
		background-color: rgba(255, 255, 255, 0.16);
		border: 3rpx solid rgba(255, 255, 255, 0.45);
	}

	.avatar-emoji {
		font-size: 54rpx;
		line-height: 1;
	}

	.avatar-img {
		width: 100%;
		height: 100%;
	}

	.identity.editable {
		opacity: 1;
	}

	.edit-hint {
		margin-top: 8rpx;
		font-size: 20rpx;
		color: #A3DFEA;
	}

	.identity-main {
		flex: 1;
		min-width: 0;
		margin-left: 24rpx;
	}

	.identity-name {
		font-size: 38rpx;
		font-weight: 700;
		color: #FFFFFF;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.identity-sub {
		margin-top: 8rpx;
		font-size: 23rpx;
		color: #A3DFEA;
	}

	.guest-actions {
		display: flex;
		margin-top: 28rpx;
	}

	.guest-btn {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 76rpx;
		font-size: 28rpx;
		font-weight: 600;
		border-radius: 38rpx;
	}

	.guest-btn.ghost {
		margin-right: 20rpx;
		color: #FFFFFF;
		background-color: rgba(255, 255, 255, 0.16);
		border: 2rpx solid rgba(255, 255, 255, 0.35);
	}

	.guest-btn.primary {
		color: #0E8C9E;
		background-color: #FFFFFF;
	}

	.body {
		padding: 0 32rpx 60rpx;
	}

	.stats-card {
		position: relative;
		z-index: 2;
		display: flex;
		align-items: center;
		margin-top: -64rpx;
		padding: 34rpx 0;
		background-color: #FFFFFF;
		border-radius: 28rpx;
		box-shadow: 0 12rpx 32rpx rgba(20, 48, 74, 0.10);
	}

	.stat {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.stat-num {
		font-size: 40rpx;
		font-weight: 700;
		color: #14304A;
	}

	.stat-label {
		margin-top: 6rpx;
		font-size: 22rpx;
		color: #8EA3AC;
	}

	.stat-line {
		width: 2rpx;
		height: 56rpx;
		background-color: #E6EEF1;
	}

	.menu-card {
		margin-top: 24rpx;
		padding: 0 28rpx;
		background-color: #FFFFFF;
		border-radius: 28rpx;
		box-shadow: 0 8rpx 24rpx rgba(20, 48, 74, 0.05);
	}

	.menu-row {
		display: flex;
		align-items: center;
		height: 112rpx;
		border-bottom: 2rpx solid #F1F5F7;
	}

	.menu-row:last-child {
		border-bottom: none;
	}

	.menu-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 56rpx;
		height: 56rpx;
		font-size: 28rpx;
		border-radius: 16rpx;
	}

	.icon-time {
		background-color: #EAF6F8;
	}

	.icon-star {
		background-color: #FFF6E6;
	}

	.icon-chat {
		background-color: #EDF3FF;
	}

	.icon-shield {
		background-color: #F1EEFF;
	}

	.icon-broom {
		background-color: #EFF7EF;
	}

	.icon-info {
		background-color: #F3F5F7;
	}

	.menu-label {
		flex: 1;
		margin-left: 20rpx;
		font-size: 28rpx;
		color: #14304A;
	}

	.menu-value {
		font-size: 22rpx;
		color: #8EA3AC;
		margin-right: 8rpx;
	}

	.menu-arrow {
		font-size: 34rpx;
		color: #C3D1D7;
	}

	.lock {
		font-size: 24rpx;
		opacity: 0.6;
	}

	.note-card {
		display: flex;
		align-items: center;
		margin-top: 24rpx;
		padding: 22rpx 26rpx;
		background-color: #EAF4F6;
		border-radius: 20rpx;
	}

	.note-icon {
		font-size: 26rpx;
		margin-right: 12rpx;
	}

	.note-text {
		flex: 1;
		font-size: 22rpx;
		line-height: 1.6;
		color: #5B7280;
	}

	.logout-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 92rpx;
		margin-top: 28rpx;
		font-size: 28rpx;
		font-weight: 600;
		color: #E86A5E;
		background-color: #FFFFFF;
		border-radius: 24rpx;
		box-shadow: 0 8rpx 24rpx rgba(20, 48, 74, 0.05);
	}

	.page-foot {
		margin-top: 32rpx;
		text-align: center;
		font-size: 22rpx;
		color: #A7B7BF;
	}
</style>
