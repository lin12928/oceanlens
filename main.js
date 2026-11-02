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

export function createApp() {
	const app = createSSRApp(App)
	// 官方状态容器：全局只有一个 user store，页面自动跟着刷新
	app.use(createPinia())
	return {
		app
	}
}
// #endif
