import { defineStore } from 'pinia'
import {
  changePassword as changePasswordApi,
  fetchMe as fetchMeApi,
  login as loginApi,
  logout as logoutApi
} from '../api'
import { ADMIN_KEY, TOKEN_KEY } from '../utils/request'

function readAdmin() {
  try {
    const raw = localStorage.getItem(ADMIN_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function persistAdmin(admin) {
  if (admin) {
    localStorage.setItem(ADMIN_KEY, JSON.stringify(admin))
  } else {
    localStorage.removeItem(ADMIN_KEY)
  }
}

export const useAuthStore = defineStore('auth', {
  state: () => ({
    token: localStorage.getItem(TOKEN_KEY) || '',
    admin: readAdmin(),
    initialized: false
  }),
  getters: {
    displayName: (state) => state.admin?.name || state.admin?.username || '系统管理员'
  },
  actions: {
    async login(payload) {
      const data = await loginApi(payload)
      this.token = data.token
      this.admin = data.admin || null
      this.initialized = true
      localStorage.setItem(TOKEN_KEY, data.token)
      persistAdmin(this.admin)
      return data
    },

    async fetchMe() {
      const data = await fetchMeApi()
      const admin = data?.admin || data
      this.admin = admin
      persistAdmin(admin)
      this.initialized = true
      return admin
    },

    clearAuth() {
      this.token = ''
      this.admin = null
      this.initialized = false
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem(ADMIN_KEY)
    },

    async logout() {
      try {
        if (this.token) await logoutApi()
      } catch {
        // 断网或服务端失败时仍确保本地会话清理完成
      } finally {
        this.clearAuth()
      }
    },

    async changePassword(payload) {
      await changePasswordApi(payload)
      this.clearAuth()
    }
  }
})
