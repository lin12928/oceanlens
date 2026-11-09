<template>
	<view class="chat-page">
		<!-- ================= 手机：整屏；电脑：居中卡片 ================= -->
		<view class="chat-shell">
			<!-- 顶部：返回 + 标题 + 新建会话 / 设置 -->
			<view class="chat-header">
				<view class="header-side" @click="goBack"><text class="back-icon">‹</text></view>
				<view class="header-center">
					<view class="header-title">AI 问答</view>
					<view class="header-sub">{{ engineLabel }}</view>
				</view>
				<view class="header-actions">
					<view class="header-side" title="新建会话" @click="newSession"><text class="header-icon">＋</text></view>
					<view class="header-side config-entry" title="设置" @click="openConfig"><text class="header-icon">⚙</text></view>
				</view>
			</view>

			<!-- 消息列表：flex:1 + 高度锁死，撑满剩余空间 -->
			<scroll-view class="message-list" scroll-y :scroll-into-view="scrollTarget" :scroll-with-animation="true">
				<view class="list-pad"></view>
				<view class="message-item" v-for="item in messageList" :key="item.id" :id="'msg-' + item.id" :class="item.type">
					<view class="avatar">{{ item.type === 'user' ? '🧑' : '🐬' }}</view>
					<view class="message-content">
						<text v-if="item.content" class="message-text" :class="{ 'is-error': item.error, 'is-typing': item.typing }" selectable user-select>{{ item.content }}</text>
						<text v-else-if="item.stopped" class="message-text stopped-text">已停止</text>
						<!-- 知识库引用：AI 回答里提到的词条，点卡片直接进详情 -->
						<view v-if="item.refs && item.refs.length" class="refs-block">
							<view class="refs-title">参考图鉴词条</view>
							<view class="refs-list">
								<view class="ref-card" v-for="refItem in item.refs" :key="refItem.id" @click="goSpecies(refItem)">
									<image class="ref-img" :src="refItem.thumb" mode="aspectFill" @error="onRefImgError(refItem)"></image>
									<view class="ref-info">
										<view class="ref-name">{{ refItem.name }}</view>
										<IucnBadge v-if="refItem.iucn" :code="refItem.iucn.code" :label="refItem.iucn.label" size="sm"></IucnBadge>
									</view>
								</view>
							</view>
						</view>

						<text v-if="item.type === 'ai' && item.content && !item.error && !item.welcome"
							class="ai-disclaimer">AI 生成内容，仅供参考</text>

						<view class="message-meta">
							<text v-if="item.stopped && item.content" class="stopped-tag">已停止</text>
							<text class="message-time">{{ item.createTime }}</text>
							<TtsButton v-if="item.type === 'ai' && item.content && !item.error && !item.welcome" compact
								:tts-id="'chat-' + item.id" :text="item.content" label="朗读"></TtsButton>
						</view>
						<view v-if="item.error" class="error-actions">
							<text class="error-link" @click="retry(item)">重试</text>
							<text v-if="item.fallback" class="error-link" @click="useFallback(item)">改用本地复读</text>
						</view>
					</view>
				</view>

				<!-- 等待回复的占位气泡 -->
				<view v-if="typing" id="msg-typing" class="message-item ai">
					<view class="avatar">🐬</view>
					<view class="message-content">
						<text class="message-text typing-text">{{ typingText }}<text class="dot">·</text><text class="dot">·</text><text class="dot">·</text></text>
					</view>
				</view>
				<view class="list-pad"></view>
			</scroll-view>

			<!-- 建议问题：只在没聊过时出现 -->
			<view v-if="showSuggest" class="suggest-bar">
				<text class="suggest-label">试试问我：</text>
				<view class="suggest-chip" v-for="(q, index) in suggestions" :key="index" @click="useSuggestion(q)">{{ q }}</view>
			</view>

			<!-- AI 内容免责提示：常驻输入框上方，任何引擎与后端状态下都可见 -->
			<view class="compliance-bar">
				<text class="compliance-text">AI 生成内容，仅供参考</text>
			</view>

			<!-- 底部输入栏：flex-shrink:0 钉底；adjust-position 让键盘弹出时上推 -->
			<view class="input-bar">
				<input ref="chatInput" class="chat-input" type="text" v-model="inputText" :placeholder="placeholder"
					confirm-type="send" :maxlength="500" :adjust-position="true" cursor-spacing="16"
					@confirm="handleSendOrStop" @focus="onInputFocus" @blur="onInputBlur" />
				<view class="send-btn" :class="{ 'is-stop': isGenerating, 'is-disabled': !isGenerating && !canSend }" @click="handleSendOrStop">
					{{ isGenerating ? '停止' : '发送' }}
				</view>
			</view>

			<!-- ================= 设置抽屉：只保留回复引擎 / 模型 / 复读风格 ================= -->
			<view class="config-mask" v-if="configVisible" @click="closeConfig"></view>
			<view class="config-panel" :class="{ 'is-open': configVisible }">
				<view class="panel-head">
					<view>
						<view class="panel-title">对话设置</view>
						<view class="panel-tip">配置只保存在本机，不含任何密钥</view>
					</view>
					<text class="panel-close" @click="closeConfig">✕</text>
				</view>

				<scroll-view class="panel-body" scroll-y>
					<view class="panel-inner">
						<!-- 回复引擎 -->
						<view class="field">
							<view class="field-label">回复引擎</view>
							<view class="engine-row">
								<view class="engine-card" :class="{ 'is-active': config.engine === 'llm' }" @click="switchEngine('llm')">
									<text class="engine-name">🛰️ 在线模型</text>
									<text class="engine-desc">由后端代调大模型，支持打字机与停止生成</text>
								</view>
								<view class="engine-card" :class="{ 'is-active': config.engine === 'echo' }" @click="switchEngine('echo')">
									<text class="engine-name">🦜 本地复读</text>
									<text class="engine-desc">不联网，外部接口不可用时兜底</text>
								</view>
							</view>
						</view>

						<!-- 在线模型 -->
						<view class="field" v-if="config.engine === 'llm'">
							<view class="field-label">模型 <text class="field-value">{{ config.model || '默认' }}</text></view>
							<view class="style-row" v-if="models.length">
								<view class="style-chip" v-for="m in models" :key="m" :class="{ 'is-active': config.model === m }" @click="selectModel(m)">{{ m }}</view>
							</view>
							<view class="field-tip" v-if="loadingModels">正在读取可用模型…</view>
							<view class="field-tip" v-else-if="modelError">{{ modelError }}，将使用服务器默认模型</view>
							<view class="field-tip" v-else>模型列表由服务器下发，前端不再保存接口地址与 Key</view>
						</view>

						<!-- 本地复读设置 -->
						<view class="field" v-if="config.engine === 'echo'">
							<view class="field-label">复读风格</view>
							<view class="style-row">
								<view class="style-chip" v-for="s in styles" :key="s.id" :class="{ 'is-active': config.echo.style === s.id }" @click="selectStyle(s.id)">{{ s.name }}</view>
							</view>
							<view class="field-preview">效果预览：{{ echoPreview }}</view>
						</view>

						<view class="field" v-if="config.engine === 'echo'">
							<view class="field-label">回复延迟 <text class="field-value">{{ config.echo.delay }} ms</text></view>
							<slider class="delay-slider" :value="config.echo.delay" :min="0" :max="2500" :step="50" block-size="20"
								activeColor="#0E8C9E" backgroundColor="#dbe7ec" @changing="onDelayChanging" @change="onDelayChange" />
							<view class="field-tip">调大延迟能看到「正在复读」的气泡，0ms 则瞬间回复</view>
						</view>
					</view>
				</scroll-view>

				<view class="panel-foot">
					<view class="foot-btn ghost" @click="clearMessages">清空会话</view>
					<view class="foot-btn ghost" @click="restoreDefaults">恢复默认</view>
					<view class="foot-btn primary" @click="closeConfig">完成</view>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
	import { chat as requestChat, fetchModels } from '@/api/ai.js'
	import { back, go } from '@/utils/router.js'
	import { ROUTES } from '@/config/routes.js'
	import { resolveMediaUrl } from '@/api/species.js'
	import { KEYS, read, write } from '@/utils/storage.js'

	// 复读风格（本地复读模式下生效）
	const STYLES = [
		{ id: 'plain', name: '原样复读' },
		{ id: 'emoji', name: '带表情' },
		{ id: 'double', name: '复读两遍' },
		{ id: 'question', name: '反问式' }
	]

	// 打字机节奏：每 28ms 上屏 2 个字符，长回复也能在几秒内读完
	const TYPE_INTERVAL = 28
	const TYPE_CHUNK = 2

	// 上下文：最近 10 条有效消息，总字数超过 6000 从最早的开始丢
	const HISTORY_LIMIT = 10
	const HISTORY_CHARS = 6000

	const DEFAULT_CONFIG = {
		engine: 'llm',
		model: '',
		echo: { style: 'plain', delay: 600 }
	}

	// 只保留当前版本认识的字段；旧配置里的 Key / 接口地址等会被丢弃
	function normalizeConfig(saved) {
		const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG))
		if (!saved || typeof saved !== 'object') return base
		if (saved.engine === 'llm' || saved.engine === 'echo') base.engine = saved.engine
		if (saved.model) base.model = String(saved.model)
		if (saved.echo && typeof saved.echo === 'object') {
			if (saved.echo.style) base.echo.style = saved.echo.style
			if (saved.echo.delay !== undefined) base.echo.delay = saved.echo.delay
		}
		return base
	}

	export default {
		data() {
			return {
				placeholder: '聊聊海洋生物…',
				inputText: '',
				messageList: [],
				nextId: 1,
				typing: false,
				typingId: 0,
				requesting: false,
				currentTask: null,
				typingTimer: null,
				echoTimer: null,
				scrollTarget: '',
				inputFocus: false,
				configVisible: false,
				config: normalizeConfig(null),
				models: [],
				loadingModels: false,
				modelError: '',
				styles: STYLES,
				suggestions: [
					'藤壶为什么粘在礁石上不会掉？',
					'寄居蟹为什么要一直换壳？',
					'珊瑚到底是动物还是植物？',
					'黑脸琵鹭为什么被列为濒危？',
					'中华白海豚为什么是粉红色的？'
				]
			}
		},
		computed: {
			engineLabel() {
				if (this.config.engine === 'llm') {
					return '在线模型 · ' + (this.config.model || '默认')
				}
				const style = STYLES.find((s) => s.id === this.config.echo.style)
				return '本地复读 · ' + (style ? style.name : '原样复读')
			},
			typingText() {
				return this.config.engine === 'llm' ? '正在思考' : '正在复读'
			},
			isGenerating() {
				return this.requesting || !!this.typingId || this.typing
			},
			canSend() {
				return !!String(this.inputText || '').trim()
			},
			showSuggest() {
				return this.messageList.filter((item) => item.type === 'user').length === 0
			},
			echoPreview() {
				return this.echo(String(this.inputText).trim() || '我是一条消息')
			}
		},
		onLoad(options) {
			this.loadConfig()
			this.loadModels()
			this.resetSession()

			// 详情页 / 识别页点「问问 AI」带过来的物种名：直接替用户发问
			const ask = options && options.ask ? this.safeDecode(options.ask) : ''
			if (ask) {
				this.$nextTick(() => {
					this.sendQuestion('请介绍一下「' + ask + '」的形态特征、生活习性和保护现状。')
				})
			}
		},
		onUnload() {
			this.stopGeneration()
			if (this.typingTimer) clearInterval(this.typingTimer)
			if (this.echoTimer) clearTimeout(this.echoTimer)
			this.typingTimer = null
			this.echoTimer = null
			this.saveConfig()
		},
		methods: {
			/* ================= 配置 ================= */
			loadConfig() {
				this.config = normalizeConfig(read(KEYS.CHAT_CONFIG, null))
			},
			saveConfig() {
				write(KEYS.CHAT_CONFIG, this.config)
			},
			openConfig() {
				this.configVisible = true
			},
			closeConfig() {
				this.configVisible = false
				this.saveConfig()
			},
			switchEngine(engine) {
				this.config.engine = engine
				this.saveConfig()
				uni.showToast({ title: engine === 'llm' ? '已切到在线模型' : '已切到本地复读', icon: 'none' })
			},
			selectModel(model) {
				this.config.model = model
				this.saveConfig()
			},
			selectStyle(id) {
				this.config.echo.style = id
				this.saveConfig()
			},
			onDelayChanging(e) {
				this.config.echo.delay = e.detail.value
			},
			onDelayChange(e) {
				this.config.echo.delay = e.detail.value
				this.saveConfig()
			},
			restoreDefaults() {
				this.config = normalizeConfig(null)
				this.saveConfig()
				uni.showToast({ title: '已恢复默认配置', icon: 'success' })
			},
			async loadModels() {
				if (this.loadingModels) return
				this.loadingModels = true
				this.modelError = ''
				try {
					const data = await fetchModels()
					this.models = (data && data.models) || []
					if (!this.config.model) {
						this.config.model = (data && data.default) || ''
						this.saveConfig()
					}
					// 欢迎语在模型列表回来前就渲染了，这里补一次（仅当还停在欢迎语）
					if (this.messageList.length === 1 && this.messageList[0].welcome) this.resetSession()
				} catch (e) {
					this.models = []
					this.modelError = (e && e.message) || '读取模型列表失败'
				} finally {
					this.loadingModels = false
				}
			},

			/* ================= 会话与消息 ================= */
			resetSession() {
				this.messageList = []
				this.nextId = 1
				this.scrollTarget = ''
				this.typing = false
				this.typingId = 0
				this.requesting = false
				this.currentTask = null
				const engine = this.config.engine === 'llm' ? '在线模型「' + (this.config.model || '默认') + '」' : '本地复读'
				this.pushMessage('ai', '你好！我是观海识物 AI 生态助手 🐬 从潮间带的藤壶寄居蟹到深海鲸类都能聊，当前是「' + engine + '」，想了解什么？', { welcome: true })
			},
			pushMessage(type, content, extra = {}) {
				const id = this.nextId++
				const message = Object.assign(
					{
						id: id,
						type: type,
						content: content,
						createTime: this.formatTime(new Date()),
						error: false,
						stopped: false
					},
					extra
				)
				this.messageList.push(message)
				this.scrollToBottom('msg-' + id)
				return id
			},
			removeMessage(id) {
				const index = this.messageList.findIndex((item) => item.id === id)
				if (index >= 0) this.messageList.splice(index, 1)
			},
			scrollToBottom(target) {
				this.$nextTick(() => {
					this.scrollTarget = target
				})
			},
			formatTime(date) {
				const pad = (n) => (n < 10 ? '0' + n : '' + n)
				return pad(date.getHours()) + ':' + pad(date.getMinutes())
			},
			buildHistory() {
				const list = []
				for (let i = this.messageList.length - 1; i >= 0 && list.length < HISTORY_LIMIT; i--) {
					const item = this.messageList[i]
					if (item.error || !item.content) continue
					list.unshift({
						role: item.type === 'user' ? 'user' : 'assistant',
						content: item.content
					})
				}
				let total = list.reduce((sum, item) => sum + item.content.length, 0)
				while (list.length > 1 && total > HISTORY_CHARS) {
					total -= list[0].content.length
					list.shift()
				}
				return list
			},
			sleep(ms) {
				return new Promise((resolve) => setTimeout(resolve, ms))
			},
			effectiveDelay() {
				const value = Number(this.config.echo.delay)
				return isNaN(value) ? 0 : Math.max(0, value)
			},
			echo(text) {
				const style = this.config.echo.style
				if (style === 'emoji') return text + ' 🐬'
				if (style === 'double') return text + '\n' + text
				if (style === 'question') return '你是说「' + text + '」吗？'
				return text
			},
			useSuggestion(question) {
				this.inputText = question
			},

			/* ================= 发送 / 停止 ================= */
			readInputValue(event) {
				if (event && event.detail && typeof event.detail.value === 'string') return event.detail.value
				// #ifdef H5
				const input = this.$refs.chatInput
				const el = input && (input.$el || input)
				const field = el && el.querySelector ? el.querySelector('input') : null
				if (field && typeof field.value === 'string') return field.value
				// #endif
				return this.inputText
			},
			/** 链接参数可能被编码一到两次，循环解到不能再解为止 */
			safeDecode(value) {
				let text = String(value || '')
				for (let i = 0; i < 3 && text.indexOf('%') >= 0; i++) {
					try {
						const next = decodeURIComponent(text)
						if (next === text) break
						text = next
					} catch (e) {
						break
					}
				}
				return text
			},
			/** 不经过输入框直接发问（?ask= 链路用） */
			sendQuestion(text) {
				const value = String(text || '').trim()
				if (!value) return
				this.inputText = ''
				this.pushMessage('user', value)
				this.startReply(value)
			},
			goSpecies(refItem) {
				if (!refItem || !refItem.id) return
				go(ROUTES.DETAIL + '?id=' + refItem.id)
			},
			onRefImgError(refItem) {
				if (refItem) refItem.thumb = '/static/species/placeholder-1.png'
			},
			handleSendOrStop(event) {
				if (this.isGenerating) {
					this.stopGeneration()
					return
				}
				const text = String(this.readInputValue(event) || '').trim()
				if (!text) {
					uni.showToast({ title: '先输入点内容吧', icon: 'none' })
					return
				}
				this.inputText = ''
				// #ifdef H5
				// 原生 input 的值由 v-model 异步回写，这里立刻清一次，避免连发时旧文字残留
				const nativeInput = this.$refs.chatInput
				const nativeEl = nativeInput && (nativeInput.$el || nativeInput)
				const nativeField = nativeEl && nativeEl.querySelector ? nativeEl.querySelector('input') : null
				if (nativeField) nativeField.value = ''
				// #endif
				this.pushMessage('user', text)
				this.startReply(text)
			},
			async startReply(text) {
				this.typing = true
				this.scrollToBottom('msg-typing')
				if (this.config.engine === 'echo') {
					this.startEcho(text)
					return
				}
				await this.replyOnline(text)
			},
			startEcho(text) {
				this.echoTimer = setTimeout(() => {
					this.echoTimer = null
					this.typing = false
					this.typeReply(this.echo(text), [])
				}, this.effectiveDelay())
			},
			async replyOnline(text) {
				this.requesting = true
				try {
					const data = await requestChat(this.buildHistory(), {
						model: this.config.model,
						onTask: (task) => {
							this.currentTask = task
						}
					})
					this.requesting = false
					this.typing = false
					this.currentTask = null
					this.typeReply(String((data && data.reply) || ''), this.normalizeRefs(data && data.refs))
				} catch (error) {
					this.requesting = false
					this.typing = false
					this.currentTask = null
					if (error && error.aborted) {
						this.pushMessage('ai', '', { stopped: true })
						return
					}
					this.pushError(error, text)
				}
			},
			pushError(error, text) {
				const code = Number(error && error.code)
				const reason = (error && error.message) || '请求失败'
				this.pushMessage('ai', '⚠️ ' + reason, {
					error: true,
					retryText: text,
					fallback: code === 1010 || code === 1011 || code === 1012
				})
			},
			/** 后端 refs → 卡片数据：补缩略图地址与 IUCN，缺字段的条目直接丢掉 */
			normalizeRefs(refs) {
				if (!Array.isArray(refs)) return []
				return refs
					.filter((item) => item && item.id !== undefined && item.id !== null)
					.map((item) => ({
						id: item.id,
						name: item.name || '未命名词条',
						latinName: item.latinName || '',
						thumb: resolveMediaUrl(item.thumb || item.image, item.id),
						iucn: item.iucn || (item.iucnCode ? { code: item.iucnCode, label: item.iucnLabel || '' } : null)
					}))
					.slice(0, 4)
			},
			/** 打字机：新开一个空 AI 气泡，定时把 fullText 逐段上屏 */
			typeReply(fullText, refs) {
				const text = String(fullText || '')
				const id = this.pushMessage('ai', '', { typing: true, refs: Array.isArray(refs) ? refs : [] })
				this.typingId = id
				this.scrollToBottom('msg-' + id)
				if (!text) {
					this.typingId = 0
					return
				}
				let shown = 0
				this.typingTimer = setInterval(() => {
					const item = this.messageList.find((m) => m.id === id)
					if (!item) {
						this.finishTyping()
						return
					}
					shown = Math.min(text.length, shown + TYPE_CHUNK)
					item.content = text.slice(0, shown)
					item.typing = shown < text.length
					this.scrollToBottom('msg-' + id)
					if (shown >= text.length) this.finishTyping()
				}, TYPE_INTERVAL)
			},
			finishTyping() {
				if (this.typingTimer) {
					clearInterval(this.typingTimer)
					this.typingTimer = null
				}
				const item = this.messageList.find((m) => m.id === this.typingId)
				if (item) item.typing = false
				this.typingId = 0
			},
			stopGeneration() {
				// 打字机进行中：停在已显示内容，气泡标「已停止」
				if (this.typingId) {
					if (this.typingTimer) {
						clearInterval(this.typingTimer)
						this.typingTimer = null
					}
					const item = this.messageList.find((m) => m.id === this.typingId)
					if (item) {
						item.typing = false
						item.stopped = true
					}
					this.typingId = 0
				}
				// 复读延迟中：取消计时，补一条「已停止」
				if (this.echoTimer) {
					clearTimeout(this.echoTimer)
					this.echoTimer = null
					this.typing = false
					this.pushMessage('ai', '', { stopped: true })
					return
				}
				// 请求中：abort 掉 RequestTask，由 replyOnline 的 aborted 分支补「已停止」
				if (this.requesting && this.currentTask) {
					try {
						this.currentTask.abort()
					} catch (e) {}
					this.currentTask = null
				}
			},
			retry(item) {
				const text = item.retryText || ''
				if (!text) return
				this.removeMessage(item.id)
				this.startReply(text)
			},
			useFallback(item) {
				this.config.engine = 'echo'
				this.saveConfig()
				this.removeMessage(item.id)
				this.startReply(item.retryText || '')
				uni.showToast({ title: '已改用本地复读', icon: 'none' })
			},
			newSession() {
				this.stopGeneration()
				this.resetSession()
				uni.showToast({ title: '已新建会话', icon: 'success' })
			},
			clearMessages() {
				this.stopGeneration()
				this.resetSession()
				uni.showToast({ title: '会话已清空', icon: 'success' })
			},
			onInputFocus() {
				this.inputFocus = true
				this.scrollToBottom('msg-typing')
			},
			onInputBlur() {
				this.inputFocus = false
			},
			goBack() {
				back()
			}
		}
	}
</script>

<style scoped>
	/* ==================== 骨架：手机整屏 / 电脑居中卡片 ==================== */
	.chat-page {
		display: flex;
		justify-content: center;
		min-height: 100vh;
		background: linear-gradient(160deg, #dbe9ef 0%, #eef4f7 45%, #e4edf1 100%);
	}

	.chat-shell {
		position: relative;
		display: flex;
		flex-direction: column;
		width: 100%;
		height: 100vh;
		height: 100dvh;
		background-color: #f6fafb;
		overflow: hidden;
	}

	@media (min-width: 768px) {
		.chat-page {
			padding: 28px 16px;
			box-sizing: border-box;
		}

		.chat-shell {
			width: 880px;
			max-width: 100%;
			height: calc(100vh - 56px);
			height: calc(100dvh - 56px);
			max-height: 900px;
			border-radius: 20px;
			border: 1px solid rgba(26, 75, 92, 0.1);
			box-shadow: 0 20px 60px rgba(16, 58, 74, 0.18);
		}
	}

	/* ==================== 顶部栏 ==================== */
	.chat-header {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		padding: calc(env(safe-area-inset-top) + 12px) 14px 12px;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
	}

	.header-side {
		width: 42px;
		height: 42px;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		background-color: rgba(255, 255, 255, 0.16);
	}

	.header-actions {
		display: flex;
	}

	.header-actions .header-side {
		margin-left: 8px;
	}

	.back-icon {
		font-size: 28px;
		line-height: 1;
		color: #ffffff;
		margin-top: -4px;
	}

	.header-icon {
		font-size: 18px;
		line-height: 1;
		color: #ffffff;
	}

	.header-center {
		flex: 1;
		min-width: 0;
		text-align: center;
	}

	.header-title {
		font-size: 18px;
		font-weight: 700;
		color: #ffffff;
		letter-spacing: 1px;
	}

	.header-sub {
		margin-top: 3px;
		font-size: 11.5px;
		color: #A3DFEA;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	/* ==================== 消息列表 ==================== */
	.message-list {
		flex: 1;
		height: 0;
		min-height: 0;
	}

	.list-pad {
		height: 12px;
	}

	.message-item {
		display: flex;
		align-items: flex-start;
		padding: 6px 14px;
	}

	.message-item.user {
		flex-direction: row-reverse;
	}

	.avatar {
		flex-shrink: 0;
		width: 34px;
		height: 34px;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 18px;
		border-radius: 50%;
		background-color: #ffffff;
		border: 1px solid rgba(26, 75, 92, 0.12);
		box-shadow: 0 2px 6px rgba(26, 75, 92, 0.06);
	}

	.message-content {
		display: flex;
		flex-direction: column;
		max-width: 76%;
		margin: 0 10px;
	}

	.message-item.user .message-content {
		align-items: flex-end;
	}

	.message-text {
		display: inline-block;
		padding: 10px 14px;
		font-size: 15px;
		line-height: 1.6;
		word-break: break-word;
		border-radius: 14px;
		user-select: text;
		white-space: pre-wrap;
	}

	.message-item.ai .message-text {
		color: #14304A;
		background-color: #ffffff;
		border: 1px solid rgba(26, 75, 92, 0.08);
		border-top-left-radius: 4px;
		box-shadow: 0 2px 8px rgba(26, 75, 92, 0.05);
	}

	.message-item.user .message-text {
		color: #ffffff;
		background: linear-gradient(135deg, #0E8C9E 0%, #12A4B8 100%);
		border-top-right-radius: 4px;
		box-shadow: 0 4px 12px rgba(14, 140, 158, 0.24);
	}

	.message-item.ai .message-text.is-error {
		color: #b42318;
		background-color: #fef3f2;
		border-color: #fecdca;
	}

	.stopped-text {
		color: #78909c;
		background-color: #eef4f7;
		border-style: dashed;
	}

	.message-meta {
		gap: 12rpx;
		display: flex;
		align-items: center;
		margin-top: 4px;
	}

	.stopped-tag {
		margin-right: 8px;
		padding: 1px 8px;
		font-size: 11px;
		color: #78909c;
		background-color: #e8eff2;
		border-radius: 999px;
	}

	.message-time {
		font-size: 11px;
		color: #9aabb3;
	}

	.error-actions {
		display: flex;
		margin-top: 6px;
	}

	.error-link {
		margin-right: 14px;
		font-size: 12.5px;
		font-weight: 600;
		color: #0E8C9E;
	}

	.typing-text {
		color: #7f949d;
	}

	.dot {
		opacity: 0.25;
		animation: dotFade 1.2s infinite;
	}

	.dot:nth-child(2) {
		animation-delay: 0.2s;
	}

	.dot:nth-child(3) {
		animation-delay: 0.4s;
	}

	@keyframes dotFade {
		0%, 100% { opacity: 0.2; }
		50% { opacity: 1; }
	}

	/* ==================== 建议问题 ==================== */
	.suggest-bar {
		flex-shrink: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		padding: 6px 14px 8px;
	}

	.suggest-label {
		margin-right: 8px;
		font-size: 12px;
		color: #78909c;
	}

	.suggest-chip {
		margin: 3px 8px 3px 0;
		padding: 7px 13px;
		font-size: 12.5px;
		color: #1A4B5C;
		background-color: #ffffff;
		border: 1px solid rgba(26, 75, 92, 0.14);
		border-radius: 999px;
	}

	/* ==================== 输入栏 ==================== */
	.input-bar {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		padding: 10px 14px calc(env(safe-area-inset-bottom) + 10px);
		background-color: #ffffff;
		border-top: 1px solid rgba(26, 75, 92, 0.08);
	}

	.chat-input {
		flex: 1;
		min-width: 0;
		height: 42px;
		padding: 0 16px;
		font-size: 15px;
		color: #14304A;
		background-color: #f0f6f8;
		border-radius: 21px;
		box-sizing: border-box;
	}

	.send-btn {
		flex-shrink: 0;
		margin-left: 10px;
		height: 42px;
		padding: 0 20px;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 15px;
		font-weight: 600;
		color: #ffffff;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		border-radius: 21px;
		box-shadow: 0 4px 12px rgba(14, 140, 158, 0.28);
	}

	.send-btn.is-stop {
		background: linear-gradient(135deg, #F2695A 0%, #C0392B 100%);
		box-shadow: 0 4px 12px rgba(242, 105, 90, 0.32);
	}

	.send-btn.is-disabled {
		color: #eef6f8;
		background: #c9dae0;
		box-shadow: none;
	}

	/* ==================== 设置抽屉 ==================== */
	.config-mask {
		position: absolute;
		left: 0;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 20;
		background-color: rgba(11, 38, 48, 0.42);
	}

	.config-panel {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 21;
		display: flex;
		flex-direction: column;
		height: 72%;
		max-height: 72%;
		overflow: hidden;
		background-color: #f7fbfc;
		border-radius: 18px 18px 0 0;
		box-shadow: 0 -12px 40px rgba(11, 38, 48, 0.22);
		transform: translateY(103%);
		transition: transform 0.28s ease;
	}

	.config-panel.is-open {
		transform: translateY(0);
	}

	.panel-head {
		flex-shrink: 0;
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		padding: 16px 18px 12px;
		border-bottom: 1px solid rgba(26, 75, 92, 0.08);
	}

	.panel-title {
		font-size: 17px;
		font-weight: 700;
		color: #14304A;
	}

	.panel-tip {
		margin-top: 3px;
		font-size: 11.5px;
		color: #90a4ae;
	}

	.panel-close {
		font-size: 16px;
		color: #90a4ae;
		padding: 2px 6px;
	}

	.panel-body {
		flex: 1;
		height: 0;
		min-height: 0;
		overflow: hidden;
	}

	.panel-inner {
		padding: 2px 18px 6px;
	}

	.field {
		padding: 13px 0;
		border-bottom: 1px dashed rgba(26, 75, 92, 0.12);
	}

	.field-label {
		font-size: 14px;
		font-weight: 600;
		color: #14304A;
		margin-bottom: 10px;
	}

	.field-value {
		font-size: 12.5px;
		font-weight: 600;
		color: #0E8C9E;
	}

	.field-tip {
		margin-top: 8px;
		font-size: 11.5px;
		line-height: 1.6;
		color: #90a4ae;
	}

	.field-preview {
		margin-top: 10px;
		padding: 9px 12px;
		font-size: 13px;
		color: #37506A;
		background-color: #ffffff;
		border: 1px dashed rgba(26, 75, 92, 0.16);
		border-radius: 10px;
	}

	.engine-row {
		display: flex;
	}

	.engine-card {
		flex: 1;
		display: flex;
		flex-direction: column;
		padding: 11px 12px;
		background-color: #ffffff;
		border: 1px solid rgba(26, 75, 92, 0.1);
		border-radius: 12px;
		margin-right: 8px;
	}

	.engine-card:last-child {
		margin-right: 0;
	}

	.engine-card.is-active {
		border-color: #0E8C9E;
		background-color: #f0fafb;
		box-shadow: 0 4px 12px rgba(14, 140, 158, 0.12);
	}

	.engine-name {
		font-size: 13.5px;
		font-weight: 600;
		color: #14304A;
	}

	.engine-desc {
		margin-top: 4px;
		font-size: 11px;
		line-height: 1.5;
		color: #90a4ae;
	}

	.style-row {
		display: flex;
		flex-wrap: wrap;
	}

	.style-chip {
		margin: 0 8px 8px 0;
		padding: 7px 14px;
		font-size: 12.5px;
		color: #1A4B5C;
		background-color: #ffffff;
		border: 1px solid rgba(26, 75, 92, 0.14);
		border-radius: 999px;
	}

	.style-chip.is-active {
		color: #ffffff;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		border-color: transparent;
	}

	.delay-slider {
		margin: 0 4px;
	}

	.panel-foot {
		flex-shrink: 0;
		display: flex;
		padding: 12px 18px calc(env(safe-area-inset-bottom) + 14px);
		background-color: #ffffff;
		border-top: 1px solid rgba(26, 75, 92, 0.08);
	}

	.foot-btn {
		flex: 1;
		height: 42px;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 14px;
		font-weight: 600;
		border-radius: 12px;
		margin-right: 10px;
	}

	.foot-btn:last-child {
		margin-right: 0;
	}

	.foot-btn.ghost {
		color: #1A4B5C;
		background-color: #eef4f7;
	}

	.foot-btn.primary {
		color: #ffffff;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
	}
	/* ================= 知识库引用卡片与 AI 免责提示 ================= */
	.refs-block {
		margin-top: 14rpx;
		padding: 16rpx;
		background-color: #F4F9FB;
		border: 1rpx solid #DCEDF1;
		border-radius: 14rpx;
	}

	.refs-title {
		font-size: 22rpx;
		font-weight: 600;
		color: #1A4B5C;
		margin-bottom: 12rpx;
	}

	.refs-list {
		display: flex;
		flex-direction: column;
		gap: 10rpx;
	}

	.ref-card {
		display: flex;
		align-items: center;
		padding: 10rpx;
		background-color: #FFFFFF;
		border-radius: 12rpx;
	}

	.ref-card:active {
		background-color: #F0F7F9;
	}

	.ref-img {
		width: 64rpx;
		height: 64rpx;
		border-radius: 10rpx;
		background-color: #EEF4F6;
		flex-shrink: 0;
	}

	.ref-info {
		flex: 1;
		min-width: 0;
		margin-left: 12rpx;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10rpx;
	}

	.ref-name {
		font-size: 24rpx;
		font-weight: 600;
		color: #102A43;
	}

	.ai-disclaimer {
		display: block;
		margin-top: 10rpx;
		font-size: 20rpx;
		color: #A0AEC0;
	}

	.compliance-bar {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		box-sizing: border-box;
		padding: 8rpx 24rpx 4rpx;
		background-color: #FFFFFF;
		border-top: 1rpx solid #EEF2F6;
	}

	.compliance-text {
		font-size: 20rpx;
		color: #A0AEC0;
	}
</style>