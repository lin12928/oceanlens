import { defineStore } from 'pinia'
import { KEYS, readJSON, writeJSON } from '@/utils/storage.js'

/**
 * 三档字号：系数刻意拉开差距（0.96 / 1.10 / 1.26），保证肉眼一眼能分辨。
 * scale 会写进 CSS 变量 --cxk-font-scale，全站 font-size 都乘上它。
 */
export const FONT_SIZES = [
	{ id: 'md', label: '标准', hint: '紧凑清爽', scale: 0.96 },
	{ id: 'lg', label: '舒适大字', hint: '默认 · 阅读舒适', scale: 1.1 },
	{ id: 'xl', label: '关怀特大', hint: '长辈 / 投影清晰', scale: 1.26 }
]

export const THEME_TEXTURES = [
	{ id: 'caustics', label: '🌊 深海流光', desc: '流光焦散光斑与波动暗纹' },
	{ id: 'pearl', label: '🐚 珍珠浅海', desc: '柔和珍珠浅调生态肌理' },
	{ id: 'abyss', label: '🌌 静谧深渊', desc: '静谧深邃海沟深渊暗夜' }
]

const DEFAULT_SETTINGS = {
	fontSize: 'lg', // 默认舒适大字 (110%)
	themeTexture: 'caustics' // 默认深海流光
}

const FONT_IDS = FONT_SIZES.map((f) => f.id)
const TEXTURE_IDS = THEME_TEXTURES.map((t) => t.id)

const TAB_BAR_ROUTES = [
	'pages/index/index',
	'pages/biome/biome',
	'pages/discover/discover',
	'pages/list/list',
	'pages/profile/profile'
]

const TAB_BAR_PALETTE = {
	abyss: { backgroundColor: '#071E2E', color: '#7AA5B8', selectedColor: '#38BDF8', borderStyle: 'black' },
	pearl: { backgroundColor: '#FCFBF9', color: '#7C93A0', selectedColor: '#16808F', borderStyle: 'white' },
	caustics: { backgroundColor: '#FFFFFF', color: '#9AABB3', selectedColor: '#0E8C9E', borderStyle: 'white' }
}

const NATIVE_NAV_PALETTE = {
	'pages/list/list': {
		light: { frontColor: '#000000', backgroundColor: '#F8F8F8' },
		abyss: { frontColor: '#ffffff', backgroundColor: '#071E2E' }
	},
	'pages/biome/biome': {
		light: { frontColor: '#ffffff', backgroundColor: '#071E2E' },
		abyss: { frontColor: '#ffffff', backgroundColor: '#071E2E' }
	},
	'pages/discover/discover': {
		light: { frontColor: '#ffffff', backgroundColor: '#071E2E' },
		abyss: { frontColor: '#ffffff', backgroundColor: '#071E2E' }
	},
	'pkg-species/article/article': {
		light: { frontColor: '#ffffff', backgroundColor: '#0B293B' },
		abyss: { frontColor: '#ffffff', backgroundColor: '#071E2E' }
	},
	'pkg-identify/identify/identify': {
		light: { frontColor: '#ffffff', backgroundColor: '#1A4B5C' },
		abyss: { frontColor: '#ffffff', backgroundColor: '#071E2E' }
	},
	'pkg-user/history/history': {
		light: { frontColor: '#ffffff', backgroundColor: '#1A4B5C' },
		abyss: { frontColor: '#ffffff', backgroundColor: '#071E2E' }
	}
}

/** 按当前激活路由安全同步 TabBar 与原生导航栏外观，非 TabBar/自定义导航页跳过，杜绝异步失败日志 */
function syncSystemBars(texture) {
	if (typeof uni === 'undefined') return
	try {
		const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
		const currentPage = pages && pages.length ? pages[pages.length - 1] : null
		const route = String((currentPage && currentPage.route) || '').replace(/^\/+/, '')
		if (!route) return

		if (TAB_BAR_ROUTES.includes(route) && typeof uni.setTabBarStyle === 'function') {
			const palette = TAB_BAR_PALETTE[texture] || TAB_BAR_PALETTE.caustics
			try {
				const task = uni.setTabBarStyle({
					backgroundColor: palette.backgroundColor,
					color: palette.color,
					selectedColor: palette.selectedColor,
					borderStyle: palette.borderStyle,
					fail: () => {}
				})
				Promise.resolve(task).catch(() => {})
			} catch (e) {}
		}

		const navConf = NATIVE_NAV_PALETTE[route]
		if (navConf && typeof uni.setNavigationBarColor === 'function') {
			const target = texture === 'abyss' ? navConf.abyss : navConf.light
			try {
				const task = uni.setNavigationBarColor({
					frontColor: target.frontColor,
					backgroundColor: target.backgroundColor,
					animation: { duration: 150, timingFunc: 'easeIn' },
					fail: () => {}
				})
				Promise.resolve(task).catch(() => {})
			} catch (e) {}
		}
	} catch (e) {}
}

/** 按 id 取字号系数，认不出来的回落到默认 1.10 */
export function resolveFontScale(id) {
	const item = FONT_SIZES.find((f) => f.id === id)
	return item ? item.scale : 1.1
}

export const useSettingsStore = defineStore('settings', {
	state: () => ({
		fontSize: DEFAULT_SETTINGS.fontSize,
		themeTexture: DEFAULT_SETTINGS.themeTexture,
		loaded: false
	}),
	getters: {
		currentFontScale: (state) => resolveFontScale(state.fontSize),
		currentFontScaleStr() {
			return String(this.currentFontScale)
		},
		fontSizeLabel: (state) => {
			const item = FONT_SIZES.find((f) => f.id === state.fontSize)
			return item ? item.label : '舒适大字'
		},
		themeTextureLabel: (state) => {
			const item = THEME_TEXTURES.find((t) => t.id === state.themeTexture)
			return item ? item.label : '🌊 深海流光'
		}
	},
	actions: {
		load() {
			if (this.loaded) {
				this.applyToDom()
				return
			}
			const saved = readJSON(KEYS.UI_SETTINGS, null)
			if (saved && typeof saved === 'object') {
				if (saved.fontSize && FONT_IDS.includes(saved.fontSize)) {
					this.fontSize = saved.fontSize
				}
				if (saved.themeTexture && TEXTURE_IDS.includes(saved.themeTexture)) {
					this.themeTexture = saved.themeTexture
				}
			}
			this.loaded = true
			this.applyToDom()
		},
		save() {
			writeJSON(KEYS.UI_SETTINGS, {
				fontSize: this.fontSize,
				themeTexture: this.themeTexture
			})
		},
		setFontSize(level) {
			if (!FONT_IDS.includes(level)) return
			this.fontSize = level
			this.save()
			this.applyToDom()
		},
		setThemeTexture(texture) {
			if (!TEXTURE_IDS.includes(texture)) return
			this.themeTexture = texture
			this.save()
			this.applyToDom()
		},
		syncSystemBars(texture) {
			syncSystemBars(texture || this.themeTexture)
		},
		/**
		 * 把当前字号系数与主题纹理写到 DOM，并按路由安全同步系统 TabBar / 原生顶栏。
		 * H5：根元素与 body 都写，覆盖 uni-page-body 之外的节点；
		 * APP-PLUS：每个页面都是独立 WebView，必须遍历 plus.webview.all() 逐个子页面注入，
		 *           否则点进详情 / 群系等新开页面时拿不到当前字号与主题。
		 */
		applyToDom() {
			const scaleStr = String(this.currentFontScale)
			const fontSize = this.fontSize
			const texture = this.themeTexture

			// #ifdef H5
			if (typeof document !== 'undefined' && document.documentElement) {
				const root = document.documentElement
				root.dataset.fontSize = fontSize
				root.dataset.texture = texture
				root.style.setProperty('--cxk-font-scale', scaleStr)
				if (document.body) {
					document.body.style.setProperty('--cxk-font-scale', scaleStr)
				}
			}
			// #endif

			// #ifdef APP-PLUS
			try {
				const views = (typeof plus !== 'undefined' && plus.webview && plus.webview.all) ? plus.webview.all() : []
				const script = `
					try {
						var root = document.documentElement;
						if (root) {
							root.dataset.fontSize = '${fontSize}';
							root.dataset.texture = '${texture}';
							root.style.setProperty('--cxk-font-scale', '${scaleStr}');
						}
						if (document.body) {
							document.body.style.setProperty('--cxk-font-scale', '${scaleStr}');
						}
					} catch (err) {}
				`
				views.forEach((view) => {
					try {
						view.evalJS(script)
					} catch (e) {}
				})
			} catch (e) {}
			// #endif

			syncSystemBars(texture)
		}
	}
})
