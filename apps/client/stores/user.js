import { defineStore } from 'pinia'
import { AUTH_MODE } from '@/config/app.js'
import * as auth from '@/api/auth.js'
import { KEYS, read, readJSON, write, writeJSON, remove } from '@/utils/storage.js'
import { syncFavorites, dropLocalFavorites } from '@/utils/favorites.js'
import { syncHistory, dropLocalHistory } from '@/utils/recognitions.js'
import { logWarn } from '@/utils/logger.js'

/**
 * 全局唯一 user 状态容器（Pinia）。
 *
 * 课件要求：token / userInfo / isLogin 只放在这里，不重复存第三份；
 * Storage 只负责持久化，页面通过 Pinia 自动获得响应式更新。
 */
export const useUserStore = defineStore('user', {
	state: () => ({
		token: '',
		userInfo: null,
		ready: false
	}),
	getters: {
		isLogin: (state) => !!state.token,
		displayName: (state) => (state.userInfo && state.userInfo.nickname) || '海洋探索者'
	},
	actions: {
		setSession(session) {
			this.token = session.token
			this.userInfo = session.user
			write(KEYS.TOKEN, session.token)
			writeJSON(KEYS.USER, session.user)
		},

		clearSession() {
			this.token = ''
			this.userInfo = null
			remove(KEYS.TOKEN)
			remove(KEYS.USER)
		},

		/**
		 * App 启动恢复会话：先用本地缓存点亮界面，再让后端校验一次。
		 * 校验失败（1004）清会话；网络错误保留缓存，避免离线直接变游客。
		 */
		async restore() {
			if (this.ready) return this.userInfo

			const token = read(KEYS.TOKEN, '')
			const cached = readJSON(KEYS.USER, null)
			if (token && cached) {
				this.token = token
				this.userInfo = cached
			}
			this.ready = true
			if (!token) return null

			try {
				const result = await auth.me()
				this.userInfo = result.user
				writeJSON(KEYS.USER, result.user)
				this.syncUserFavorites()
				this.syncUserHistory()
				return this.userInfo
			} catch (e) {
				if (e && e.code === 1004) this.clearSession()
				return this.userInfo
			}
		},

		async login(username, password) {
			const session = await auth.login(username, password)
			this.setSession(session)
			// 后台把服务端收藏 / 历史并回本地，不阻塞登录跳转
			this.syncUserFavorites()
			this.syncUserHistory()
			return session.user
		},

		/**
		 * 注册（WP13d 接入内测邀请码）。
		 * 在这里兜底 trim + 大写归一化 inviteCode，避免调用方漏传或格式不规范。
		 */
		async register(payload) {
			const body = Object.assign({}, payload || {})
			if (body.inviteCode !== undefined) {
				body.inviteCode = String(body.inviteCode || '').trim().toUpperCase()
			}
			return auth.register(body)
		},

		/**
		 * 退出登录。
		 * http 模式：业务数据在服务端，本地只是缓存，连缓存和同步标记一起清掉，
		 *          避免换账号登录后看到上一个人的数据；
		 * local 模式：Storage 本身就是数据库，只清登录态，不动收藏与识别历史。
		 */
		async logout() {
			const uid = this.userInfo && this.userInfo.id ? this.userInfo.id : ''
			try {
				await auth.logout()
			} catch (e) {
				// 退出接口失败也要清本地，否则用户卡在"已登录"
				logWarn('[user] 退出接口失败', e)
			}
			if (AUTH_MODE === 'http' && uid) {
				dropLocalFavorites(uid)
				dropLocalHistory(uid)
				remove(KEYS.HISTORY_SYNCED(uid))
			}
			this.clearSession()
		},

		updateUser(user) {
			this.userInfo = user
			writeJSON(KEYS.USER, user)
		},

		async updateProfile(patch) {
			const result = await auth.updateProfile(patch)
			this.updateUser(result.user)
			return result.user
		},

		async changePassword(oldPassword, newPassword) {
			const result = await auth.changePassword(oldPassword, newPassword)
			// 改密后旧 token 已失效（http 端 token_version++），本地也强制重新登录
			this.clearSession()
			return result
		},

		/** 仅 http 模式有实际请求；local 模式会直接返回 */
		async syncUserFavorites() {
			if (!this.userInfo || !this.userInfo.id) return
			try {
				await syncFavorites(this.userInfo.id)
			} catch (e) {
				logWarn('[user] 收藏同步失败', e)
			}
		},

		/** 把本地旧识别历史一次性迁移到服务端（http 模式） */
		async syncUserHistory() {
			if (!this.userInfo || !this.userInfo.id) return
			try {
				await syncHistory(this.userInfo.id)
			} catch (e) {
				logWarn('[user] 识别历史同步失败', e)
			}
		}
	}
})

export default useUserStore
