import App from './App'

// #ifndef VUE3
import Vue from 'vue'
import './uni.promisify.adaptor'
Vue.config.productionTip = false
App.mpType = 'app'
const app = new Vue({
	...App
})
app.$mount()
// #endif

// #ifdef VUE3
import {
	createSSRApp
} from 'vue'
import {
	createPinia
} from 'pinia'
import { useSettingsStore } from '@/stores/settings.js'

/**
 * 全局页面生命周期 Mixin：让「字号 + 海洋纹理」跟着页面走。
 *
 * 背景：Android App 端每打开一个分包页面（物种详情 / 群系 / 百科 / 聊天）都会
 * 新建一个独立的 plus.webview，它是一份全新的 document，不会继承上一个页面的
 * 内联 CSS 变量。所以在每个页面 onShow / onReady 时由根实例统一广播一次当前
 * 设置，新页面挂载完成瞬间就能拿到正确的字号与纹理，彻底修好「App 里只有首页能调字号」。
 */
function applyAppearance() {
	try {
		useSettingsStore().applyToDom()
	} catch (e) {}
}

export function createApp() {
	const app = createSSRApp(App)
	// 官方状态容器：全局只有一个 user store，页面自动跟着刷新
	app.use(createPinia())

	app.mixin({
		onShow() {
			applyAppearance()
		},
		onReady() {
			applyAppearance()
		}
	})

	return {
		app
	}
}
// #endif
