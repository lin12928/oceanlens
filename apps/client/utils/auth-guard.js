import { ROUTES } from '@/config/routes.js'
import { go } from '@/utils/router.js'
import { useUserStore } from '@/stores/user.js'

/**
 * 需要登录的操作统一走这里。
 * 未登录时跳登录页，并把当前页地址塞进 redirect，登录成功后可以回来。
 */
export function requireLogin(redirect) {
	const userStore = useUserStore()
	if (userStore.isLogin) return true
	const query = redirect ? '?redirect=' + encodeURIComponent(redirect) : ''
	go(ROUTES.LOGIN + query)
	return false
}
