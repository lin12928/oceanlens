import { AUTH_PAGE } from '@/config/app.js'
import { useUserStore } from '@/store/user.js'

/**
 * 需要登录的操作统一走这里。
 * 未登录时跳登录页，并把当前页地址塞进 redirect，登录成功后可以回来。
 */
export function requireLogin(redirect) {
	const userStore = useUserStore()
	if (userStore.isLogin) return true
	const query = redirect ? '?redirect=' + encodeURIComponent(redirect) : ''
	uni.navigateTo({ url: AUTH_PAGE + query })
	return false
}
