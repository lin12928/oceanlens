<script>
	import { useUserStore } from '@/stores/user.js'
	import { useSettingsStore } from '@/stores/settings.js'
	import { logWarn, logError } from '@/utils/logger.js'

	export default {
		onLaunch: function() {
			const settingsStore = useSettingsStore()
			settingsStore.load()

			const userStore = useUserStore()
			// 启动就恢复登录态：个人中心、首页入口都能立即拿到用户
			userStore.restore().catch((e) => {
				logWarn('[App] 恢复会话失败', e)
			})
			// request.js 捕获 401 后广播，这里统一清掉 Pinia 状态
			if (typeof uni.$on === 'function') {
				uni.$on('auth:expired', () => userStore.clearSession())
			}
		},
		onShow: function() {
			useSettingsStore().applyToDom()
		},
		onHide: function() {},
		onError: function(err) {
			logError('[App] 未捕获错误', err)
		}
	}
</script>

<style>
	/* 全局设计变量：新页面统一用 var(--c-xxx, 兜底值) 取值 */
	page {
		--c-primary: #0E8C9E;
		--c-deep: #1A4B5C;
		--c-ink: #14304A;
		--c-mint: #8BC5D6;
		--c-accent: #F2695A;
		--c-bg: #F4F7F9;
		--c-card: #FFFFFF;
		--c-sub: #5B7280;
		--c-muted: #9AABB3;
		--c-line: rgba(26, 75, 92, 0.10);
		--cxk-font-scale: 1.12;

		/* 默认深海流光焦散背景波纹 */
		background-color: #F4F7F9;
		background-image: radial-gradient(circle at 10% 10%, rgba(14, 140, 158, 0.08) 0%, transparent 45%), radial-gradient(circle at 90% 90%, rgba(42, 209, 216, 0.06) 0%, transparent 50%), url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='24' viewBox='0 0 80 24'%3E%3Cpath d='M0 12 Q20 4 40 12 T80 12' fill='none' stroke='%230E8C9E' stroke-opacity='0.05' stroke-width='1.5'/%3E%3C/svg%3E");
		background-attachment: fixed;
		min-height: 100vh;
	}

	view,
	text,
	input {
		box-sizing: border-box;
	}

	/* 1. 全局字号三档无畸变缩放体系（基于 CSS 变量与温和字号放大，严禁对 body / uni-tabbar / .chat-page 施加全局 zoom） */
	[data-font-size="md"] {
		--cxk-font-scale: 1.0;
	}
	[data-font-size="lg"] {
		--cxk-font-scale: 1.12;
	}
	[data-font-size="xl"] {
		--cxk-font-scale: 1.25;
	}

	/* #ifdef H5 */
	html[data-font-size="lg"]:not(:has(.chat-page)) uni-page-body {
		font-size: 106%;
	}
	html[data-font-size="xl"]:not(:has(.chat-page)) uni-page-body {
		font-size: 114%;
	}
	/* #endif */

	/* 2. 三种深海波纹光影纹理主题（双端通用） */
	/* 默认：深海流光 */
	[data-texture="caustics"] page,
	[data-texture="caustics"] uni-page-body {
		background-color: #F4F7F9;
		background-image: radial-gradient(circle at 12% 10%, rgba(14, 140, 158, 0.09) 0%, transparent 45%), radial-gradient(circle at 88% 88%, rgba(42, 209, 216, 0.07) 0%, transparent 50%), url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='24' viewBox='0 0 80 24'%3E%3Cpath d='M0 12 Q20 4 40 12 T80 12' fill='none' stroke='%230E8C9E' stroke-opacity='0.05' stroke-width='1.5'/%3E%3C/svg%3E");
	}

	/* 珍珠浅海：温润浅调 */
	[data-texture="pearl"] page,
	[data-texture="pearl"] uni-page-body {
		background-color: #FAFBFD;
		background-image: radial-gradient(circle at 20% 15%, rgba(255, 235, 220, 0.20) 0%, transparent 45%), radial-gradient(circle at 80% 85%, rgba(180, 225, 235, 0.15) 0%, transparent 50%), url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='20' viewBox='0 0 60 20'%3E%3Cpath d='M0 10 Q15 4 30 10 T60 10' fill='none' stroke='%234A8A9E' stroke-opacity='0.04' stroke-width='1'/%3E%3C/svg%3E");
	}

	/* 静谧深渊：深邃海沟黑蓝调 */
	[data-texture="abyss"] page,
	[data-texture="abyss"] uni-page-body {
		background-color: #071E2E;
		background-image: radial-gradient(circle at 20% 10%, rgba(14, 140, 158, 0.18) 0%, transparent 45%), radial-gradient(circle at 80% 90%, rgba(7, 30, 46, 0.8) 0%, transparent 55%), url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='24' viewBox='0 0 80 24'%3E%3Cpath d='M0 12 Q20 6 40 12 T80 12' fill='none' stroke='%232AD1D8' stroke-opacity='0.08' stroke-width='1.2'/%3E%3C/svg%3E");
	}

	/* #ifdef H5 */
	/* 3. 手机浏览器动态地址栏与底部横条安全区适配 */
	uni-page-body {
		min-height: 100vh;
		min-height: 100dvh;
	}

	uni-tabbar .uni-tabbar {
		padding-bottom: env(safe-area-inset-bottom);
		backdrop-filter: blur(16px);
		-webkit-backdrop-filter: blur(16px);
	}

	html, body {
		overflow-x: hidden;
		overscroll-behavior-y: none;
		-webkit-text-size-adjust: 100%;
	}

	/* 宽屏浏览器（电脑/平板横屏 min-width: 768px）精致手机视口居中壳（答辩投影利器！） */
	@media screen and (min-width: 768px) {
		html, body {
			background-color: #061826 !important;
			background-image: radial-gradient(circle at 50% 30%, rgba(14, 140, 158, 0.22) 0%, transparent 65%) !important;
		}

		#app {
			max-width: 430px;
			margin: 0 auto;
			min-height: 100vh;
			min-height: 100dvh;
			position: relative;
			box-shadow: 0 0 60px rgba(0, 0, 0, 0.45);
			overflow-x: hidden;
		}

		uni-tabbar .uni-tabbar,
		uni-page-head .uni-page-head {
			max-width: 430px;
			left: 50% !important;
			right: auto !important;
			transform: translateX(-50%);
		}
	}
	/* #endif */

	/* 4. 全局高光微弹性按钮与卡片交互美化 */
	.btn-primary,
	.foot-btn.primary,
	.submit-btn,
	.action-card {
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 8rpx 20rpx rgba(14, 140, 158, 0.22);
		transition: transform 0.15s ease, filter 0.15s ease;
	}
	.btn-primary:active,
	.foot-btn.primary:active,
	.submit-btn:active,
	.action-card:active {
		transform: scale(0.98);
	}
</style>
