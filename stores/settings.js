import { defineStore } from 'pinia'
import { KEYS, readJSON, writeJSON } from '@/utils/storage.js'

export const FONT_SIZES = [
	{ id: 'md', label: '标准 (100%)', scale: 1.0 },
	{ id: 'lg', label: '舒适大字 (默认)', scale: 1.12 },
	{ id: 'xl', label: '关怀特大 (125%)', scale: 1.25 }
]

export const THEME_TEXTURES = [
	{ id: 'caustics', label: '🌊 深海流光', desc: '流光焦散光斑与波动暗纹' },
	{ id: 'pearl', label: '🐚 珍珠浅海', desc: '柔和珍珠浅调生态肌理' },
	{ id: 'abyss', label: '🌌 静谧深渊', desc: '静谧深邃海沟深渊暗夜' }
]

const DEFAULT_SETTINGS = {
	fontSize: 'lg', // 默认舒适大字 (112%)
	themeTexture: 'caustics' // 默认深海流光
}

export const useSettingsStore = defineStore('settings', {
	state: () => ({
		fontSize: DEFAULT_SETTINGS.fontSize,
		themeTexture: DEFAULT_SETTINGS.themeTexture,
		loaded: false
	}),
	getters: {
		currentFontScale: (state) => {
			const item = FONT_SIZES.find((f) => f.id === state.fontSize)
			return item ? item.scale : 1.12
		},
		fontSizeLabel: (state) => {
			const item = FONT_SIZES.find((f) => f.id === state.fontSize)
			return item ? item.label : '舒适大字'
		},
		themeTextureLabel: (state) => {
			const item = THEME_TEXTURES.find((t) => t.id === state.themeTexture)
			return item ? item.label : '深海流光'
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
				if (saved.fontSize && ['md', 'lg', 'xl'].includes(saved.fontSize)) {
					this.fontSize = saved.fontSize
				}
				if (saved.themeTexture && ['caustics', 'pearl', 'abyss'].includes(saved.themeTexture)) {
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
			if (!['md', 'lg', 'xl'].includes(level)) return
			this.fontSize = level
			this.save()
			this.applyToDom()
		},
		setThemeTexture(texture) {
			if (!['caustics', 'pearl', 'abyss'].includes(texture)) return
			this.themeTexture = texture
			this.save()
			this.applyToDom()
		},
		applyToDom() {
			// #ifdef H5
			if (typeof document !== 'undefined' && document.documentElement) {
				document.documentElement.dataset.fontSize = this.fontSize
				document.documentElement.dataset.texture = this.themeTexture
				const scaleVal = this.fontSize === 'xl' ? '1.25' : (this.fontSize === 'md' ? '1.0' : '1.12')
				document.documentElement.style.setProperty('--cxk-font-scale', scaleVal)
			}
			// #endif

			// #ifdef APP-PLUS
			try {
				const pages = (typeof plus !== 'undefined' && plus.webview && plus.webview.all) ? plus.webview.all() : []
				const script = `
					if (typeof document !== 'undefined' && document.documentElement) {
						document.documentElement.dataset.fontSize = '${this.fontSize}';
						document.documentElement.dataset.texture = '${this.themeTexture}';
					}
				`
				pages.forEach((p) => {
					try {
						p.evalJS(script)
					} catch (e) {}
				})
			} catch (e) {}
			// #endif
		}
	}
})
