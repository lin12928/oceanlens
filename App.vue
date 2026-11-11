<script>
	import { useUserStore } from '@/stores/user.js'
	import { logWarn, logError } from '@/utils/logger.js'

	export default {
		onLaunch: function() {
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
		onShow: function() {},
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
	}

	view,
	text,
	input {
		box-sizing: border-box;
	}
</style>
