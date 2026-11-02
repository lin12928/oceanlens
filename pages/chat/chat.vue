<template>
	<view class="chat-page">
		<!-- ================= 手机：整屏；电脑：居中卡片 ================= -->
		<view class="chat-shell">
			<!-- 顶部：返回 + 标题 + 模型配置入口（右上角） -->
			<view class="chat-header">
				<view class="header-side" @click="goBack"><text class="back-icon">‹</text></view>
				<view class="header-center">
					<view class="header-title">AI 问答</view>
					<view class="header-sub">{{ engineLabel }}</view>
				</view>
				<view class="header-side config-entry" @click="openConfig"><text class="config-icon">⚙</text></view>
			</view>

			<!-- 消息列表：flex:1 + 高度锁死，撑满剩余空间 -->
			<scroll-view class="message-list" scroll-y :scroll-into-view="scrollTarget" :scroll-with-animation="true">
				<view class="list-pad"></view>
				<view class="message-item" v-for="item in messageList" :key="item.id" :id="'msg-' + item.id" :class="item.type">
					<view class="avatar">{{ item.type === 'user' ? '🧑' : '🐬' }}</view>
					<view class="message-content">
						<text class="message-text" :class="{ 'is-error': item.error }" selectable user-select>{{ item.content }}</text>
						<text class="message-time">{{ item.createTime }}</text>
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

			<!-- 建议问题：只在没聊过时出现；自动换行，电脑端也不会冒出滚动条 -->
			<view v-if="showSuggest" class="suggest-bar">
				<text class="suggest-label">试试问我：</text>
				<view class="suggest-chip" v-for="(q, index) in suggestions" :key="index" @click="useSuggestion(q)">{{ q }}</view>
			</view>

			<!-- 底部输入栏：flex-shrink:0 钉底 -->
			<view class="input-bar">
				<input ref="chatInput" class="chat-input" type="text" v-model="inputText" :placeholder="placeholder"
					confirm-type="send" :maxlength="500" @confirm="handleSend" @focus="onInputFocus" @blur="onInputBlur" />
				<view class="send-btn" :class="{ 'is-disabled': !canSend, 'is-active': inputFocus }" @click="handleSend">发送</view>
			</view>

			<!-- ================= 模型配置抽屉 ================= -->
			<view class="config-mask" v-if="configVisible" @click="closeConfig"></view>
			<view class="config-panel" :class="{ 'is-open': configVisible }">
				<view class="panel-head">
					<view>
						<view class="panel-title">模型配置</view>
						<view class="panel-tip">学号 2502580009 · 配置只保存在本机浏览器</view>
					</view>
					<text class="panel-close" @click="closeConfig">✕</text>
				</view>

				<scroll-view class="panel-body" scroll-y>
					<view class="panel-inner">
						<!-- 回复引擎 -->
						<view class="field">
							<view class="field-label">回复引擎</view>
							<view class="engine-row">
								<view class="engine-card" :class="{ 'is-active': config.engine === 'echo' }" @click="switchEngine('echo')">
									<text class="engine-name">🦜 本地复读</text>
									<text class="engine-desc">不联网，你发什么就回什么</text>
								</view>
								<view class="engine-card" :class="{ 'is-active': config.engine === 'llm' }" @click="switchEngine('llm')">
									<text class="engine-name">🛰️ 在线模型</text>
									<text class="engine-desc">调用下面配置的第三方 API</text>
								</view>
							</view>
						</view>

						<!-- ============ 在线模型 ============ -->
						<view class="field">
							<view class="field-label">供应商预设</view>
							<view class="style-row">
								<view class="style-chip" v-for="p in providers" :key="p.id" :class="{ 'is-active': config.llm.providerId === p.id }" @click="selectProvider(p)">{{ p.name }}</view>
							</view>
							<view class="field-tip">{{ providerDesc }}</view>
						</view>

						<view class="field">
							<view class="field-label">接口协议</view>
							<view class="style-row">
								<view class="style-chip" v-for="p in protocols" :key="p.id" :class="{ 'is-active': config.llm.protocol === p.id }" @click="selectProtocol(p.id)">{{ p.name }}</view>
							</view>
							<view class="field-tip">{{ protocolTip }}</view>
						</view>

						<view class="field">
							<view class="field-label">接口地址</view>
							<view class="endpoint-row">
								<input class="endpoint-input" type="text" v-model="config.llm.baseUrl" :placeholder="defaultBase" @blur="onBaseUrlBlur" />
							</view>
							<view class="endpoint-row quick-row">
								<view class="mini-btn" @click="fillBase('local')">用本地转发 5178（立即可用）</view>
								<view class="mini-btn" @click="fillBase('proxy')">用 devServer 代理</view>
								<view class="mini-btn" @click="fillBase('gateway')">用官方网关</view>
							</view>
							<view class="field-tip">实际请求：{{ baseUrlInfo.requestUrl }}</view>
							<view class="warn-line" v-for="(w, i) in baseUrlInfo.warnings" :key="i">⚠️ {{ w }}</view>
						</view>

						<view class="field">
							<view class="field-label">API Key</view>
							<view class="endpoint-row">
								<input class="endpoint-input" :password="!keyVisible" type="text" v-model="config.llm.apiKey" placeholder="粘贴你的 API Key" />
								<view class="online-btn" :class="{ 'is-off': !keyVisible }" @click="keyVisible = !keyVisible">{{ keyVisible ? '隐藏' : '显示' }}</view>
							</view>
							<view class="field-tip">方式一（简单）：填在这里，只写入本机 localStorage。</view>
							<view class="field-tip">方式二（更安全，推荐）：留空 —— 把 Key 写进 {{ 'tools/.env' }} 的 OPENCODE_API_KEY，由本地转发服务在服务端注入，浏览器与代码里都不会出现 Key。</view>
						</view>

						<view class="field">
							<view class="field-label">会话 ID <text class="field-value">{{ config.llm.sessionId || '（自动生成）' }}</text></view>
							<view class="endpoint-row">
								<view class="mini-btn" @click="refreshSession">重新生成</view>
								<view class="mini-btn" @click="copySession">复制</view>
							</view>
							<view class="field-tip">放在 x-opencode-session 请求头里，网关用它做路由与缓存优化，每个会话保持稳定即可</view>
						</view>

						<view class="field">
							<view class="field-label">模型 <text class="field-value">{{ config.llm.model }}</text></view>
							<view class="style-row">
								<view class="style-chip" v-for="m in modelChips" :key="m.id" :class="{ 'is-active': config.llm.model === m.id }" @click="selectModelChip(m)">{{ m.name }}</view>
							</view>
							<view class="endpoint-row model-row">
								<input class="endpoint-input" type="text" v-model="config.llm.model" placeholder="也可以手填模型 ID" />
								<view class="online-btn" :class="{ 'is-off': !fetchingModels }" @click="fetchModels">{{ fetchingModels ? '拉取中' : '拉取列表' }}</view>
							</view>
							<view class="field-tip" v-if="liveModels.length">已从网关拉到 {{ liveModels.length }} 个模型（点上方胶囊或手填）</view>
							<view class="field-tip">当前协议下可选：OpenAI 兼容含 GLM / Kimi / DeepSeek / MiMo / LongCat；Anthropic 兼容含 Claude Haiku / MiniMax / Qwen；Responses 含 Grok / GPT Luna</view>
						</view>

						<view class="field">
							<view class="field-label">系统提示词</view>
							<input class="endpoint-input prompt-input" type="text" v-model="config.llm.systemPrompt" placeholder="给模型的角色设定" />
						</view>

						<view class="field">
							<view class="field-label">温度 <text class="field-value">{{ config.llm.temperature }}</text></view>
							<slider class="delay-slider" :value="config.llm.temperature * 10" :min="0" :max="20" :step="1" block-size="20"
								activeColor="#0E8C9E" backgroundColor="#dbe7ec" @changing="onTempChanging" @change="onTempChange" />
							<view class="param-row">
								<text class="param-label">最大回复长度</text>
								<input class="param-input" type="number" v-model="config.llm.maxTokens" />
								<text class="param-label">超时(ms)</text>
								<input class="param-input" type="number" v-model="config.llm.timeout" />
							</view>
						</view>

						<!-- 连通性 -->
						<view class="field">
							<view class="field-label">通道连通性</view>
							<view class="test-row">
								<view class="test-btn" :class="{ 'is-testing': testing }" @click="testChannel">{{ testing ? '测试中…' : '测试连接' }}</view>
								<view class="test-result" v-if="!testResult">点一下，会真的去请求一次接口</view>
							</view>
							<view class="test-line" v-if="testResult && testResult.auth" :class="testResult.auth.ok ? 'ok' : 'fail'">
								{{ testResult.auth.ok ? '✅ 地址可达 / Key 有效 · ' + testResult.auth.count + ' 个模型 · ' + testResult.auth.ms + 'ms' : '❌ 鉴权失败 · ' + testResult.auth.error }}
							</view>
							<view class="test-line" v-if="testResult && testResult.chat" :class="testResult.chat.ok ? 'ok' : 'fail'">
								{{ testResult.chat.ok ? '✅ 模型可用 · 首字 ' + testResult.chat.ms + 'ms · 回复「' + testResult.chat.reply + '」' : '❌ 模型调用失败 · ' + testResult.chat.error }}
							</view>
						</view>

						<!-- ============ 本地复读设置 ============ -->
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
	import llm from '@/api/llm.js' // 第三方大模型接入封装

	// 复读风格（本地复读模式下生效）
	const STYLES = [
		{ id: 'plain', name: '原样复读' },
		{ id: 'emoji', name: '带表情' },
		{ id: 'double', name: '复读两遍' },
		{ id: 'question', name: '反问式' }
	]

	// 默认配置：默认走「本地复读」，保证作业要求的复读效果；在线模型是可选项
	const DEFAULT_CONFIG = {
		engine: 'echo', // echo = 本地复读 | llm = 在线大模型
		echo: { style: 'plain', delay: 600 },
		llm: {
			providerId: 'opencode-go',
			protocol: 'openai',
			baseUrl: '', // 空 = 用 llm.defaultBaseUrl()
			apiKey: '',
			model: 'glm-5.3',
			sessionId: '',
			systemPrompt: '你是「海洋生物知识助手」，用简洁友好的中文回答海洋生物相关问题。',
			temperature: 0.7,
			maxTokens: 512,
			timeout: 30000
		}
	}

	// 兼容第一版配置（{ modelId, style, delay, endpoint, online }），避免升级后配置丢失
	function normalizeConfig(saved) {
		const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG))
		if (!saved || typeof saved !== 'object') return base
		if (saved.engine) base.engine = saved.engine
		if (saved.style) base.echo.style = saved.style
		if (saved.delay !== undefined) base.echo.delay = saved.delay
		if (saved.echo && typeof saved.echo === 'object') {
			if (saved.echo.style) base.echo.style = saved.echo.style
			if (saved.echo.delay !== undefined) base.echo.delay = saved.echo.delay
		}
		if (saved.llm && typeof saved.llm === 'object') {
			Object.keys(base.llm).forEach(key => {
				if (saved.llm[key] !== undefined && saved.llm[key] !== null) base.llm[key] = saved.llm[key]
			})
		}
		return base
	}

	export default {
		data() {
			return {
				placeholder: '2502580009', // 输入框提示语：本人学号
				inputText: '',
				messageList: [],
				nextId: 1,
				typing: false,
				scrollTarget: '',
				inputFocus: false,
				configVisible: false,
				config: normalizeConfig(null),

				protocols: llm.PROTOCOLS,
				providers: llm.PROVIDERS,
				goModels: llm.GO_MODELS,
				styles: STYLES,

				keyVisible: false,
				fetchingModels: false,
				liveModels: [],
				testing: false,
				testResult: null,

				suggestions: [
					'企鹅算是鸟类吗？',
					'海龟能活多少年？',
					'螃蟹为什么横着走？',
					'鲸鱼一口气能潜多深？',
					'海星断开还能长回来吗？'
				]
			}
		},
		computed: {
			// 顶栏副标题：告诉用户现在是谁在回答
			engineLabel() {
				if (this.config.engine === 'llm') {
					return '在线模型 · ' + (this.config.llm.model || '未选模型')
				}
				const style = STYLES.find(s => s.id === this.config.echo.style)
				return '本地复读 · ' + (style ? style.name : '原样复读')
			},
			typingText() {
				return this.config.engine === 'llm' ? '正在思考' : '正在复读'
			},
			canSend() {
				return !!String(this.inputText).trim() && !this.typing
			},
			showSuggest() {
				return this.messageList.filter(item => item.type === 'user').length === 0
			},
			echoPreview() {
				return this.echo(String(this.inputText).trim() || '我是一条消息')
			},
			defaultBase() {
				return llm.defaultBaseUrl()
			},
			directBase() {
				return 'https://opencode.ai/inference/go/v1'
			},
			providerDesc() {
				const p = this.providers.find(x => x.id === this.config.llm.providerId)
				return p ? p.desc : ''
			},
			// 接口地址自检：自动纠错 + 跨域/文档页等风险提示
			baseUrlInfo() {
				const protocol = this.protocols.find(p => p.id === this.config.llm.protocol)
				return llm.inspectBaseUrl(this.config.llm.baseUrl, protocol ? protocol.path : '/chat/completions')
			},
			protocolTip() {
				const p = this.protocols.find(x => x.id === this.config.llm.protocol)
				if (!p) return ''
				return p.tip + '（协议要和模型匹配，点下面的模型胶囊会自动切换）'
			},
			// 传给 api/llm.js 的最终配置
			llmConfig() {
				const c = this.config.llm
				return {
					protocol: c.protocol,
					baseUrl: this.baseUrlInfo.base,
					apiKey: String(c.apiKey || '').trim(),
					model: String(c.model || '').trim(),
					sessionId: c.sessionId,
					systemPrompt: c.systemPrompt,
					temperature: c.temperature,
					maxTokens: c.maxTokens,
					timeout: c.timeout
				}
			},
			// 当前协议下可点的模型胶囊：内置表 + 从网关拉到的
			modelChips() {
				const out = []
				const seen = {}
				const push = (m) => {
					if (m && m.id && !seen[m.id]) { seen[m.id] = true; out.push(m) }
				}
				this.goModels.filter(m => m.protocol === this.config.llm.protocol).forEach(push)
				this.liveModels.forEach(m => push({ id: m.id, name: m.id, protocol: this.config.llm.protocol }))
				return out.slice(0, 16)
			}
		},
		onLoad() {
			this.loadConfig()
			this.resetSession()
		},
		methods: {
			/* ================= 配置读写 ================= */
			loadConfig() {
				try {
					this.config = normalizeConfig(uni.getStorageSync('chat_config'))
				} catch (e) {
					console.warn('读取聊天配置失败', e)
				}
				if (!this.config.llm.sessionId) this.config.llm.sessionId = llm.newSessionId()
			},
			saveConfig() {
				try {
					uni.setStorageSync('chat_config', this.config)
				} catch (e) {
					console.warn('保存聊天配置失败', e)
				}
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
			selectProvider(provider) {
				this.config.llm.providerId = provider.id
				if (provider.id !== 'custom') this.config.llm.baseUrl = ''
				this.saveConfig()
			},
			selectProtocol(id) {
				this.config.llm.protocol = id
				this.saveConfig()
			},
			selectModelChip(model) {
				this.config.llm.model = model.id
				if (model.protocol && model.protocol !== this.config.llm.protocol) this.config.llm.protocol = model.protocol
				this.saveConfig()
			},
			// 失焦时自动纠正地址（例如把文档页地址改成真正的网关）
			onBaseUrlBlur() {
				const fixed = llm.normalizeBaseUrl(this.config.llm.baseUrl)
				if (fixed && fixed !== String(this.config.llm.baseUrl || '').trim()) {
					this.config.llm.baseUrl = fixed
					uni.showToast({ title: '地址不标准，已自动修正', icon: 'none' })
				}
				this.saveConfig()
			},
			fillBase(kind) {
				if (kind === 'local') this.config.llm.baseUrl = llm.LOCAL_PROXY_BASE
				else if (kind === 'proxy') this.config.llm.baseUrl = llm.PROXY_BASE
				else this.config.llm.baseUrl = llm.GATEWAY_BASE
				this.saveConfig()
				uni.showToast({ title: '已填入 ' + this.config.llm.baseUrl, icon: 'none' })
			},
			refreshSession() {
				this.config.llm.sessionId = llm.newSessionId()
				this.saveConfig()
				uni.showToast({ title: '已生成新的会话 ID', icon: 'none' })
			},
			copySession() {
				const id = this.config.llm.sessionId
				// #ifdef H5
				try {
					navigator.clipboard.writeText(id)
					uni.showToast({ title: '已复制', icon: 'success' })
				} catch (e) {
					uni.showToast({ title: id, icon: 'none' })
				}
				// #endif
				// #ifndef H5
				uni.setClipboardData({ data: id })
				// #endif
			},
			async fetchModels() {
				if (this.fetchingModels) return
				this.fetchingModels = true
				try {
					const list = await llm.listModels(this.llmConfig)
					this.liveModels = list
					uni.showToast({ title: '拉到 ' + list.length + ' 个模型', icon: 'none' })
				} catch (e) {
					uni.showModal({ title: '拉取模型列表失败', content: String((e && e.message) || e), showCancel: false })
				} finally {
					this.fetchingModels = false
				}
			},
			// 真·连通性测试：先 GET /models 验鉴权，再用所选模型跑一条
			async testChannel() {
				if (this.testing) return
				this.testing = true
				this.testResult = null
				try {
					this.testResult = await llm.testConnection(this.llmConfig)
				} catch (e) {
					this.testResult = { auth: { ok: false, error: String((e && e.message) || e) }, chat: null }
				} finally {
					this.testing = false
				}
			},
			onTempChanging(e) {
				this.config.llm.temperature = (e.detail.value / 10).toFixed(1)
			},
			onTempChange(e) {
				this.config.llm.temperature = (e.detail.value / 10).toFixed(1)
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
				this.config.llm.sessionId = llm.newSessionId()
				this.testResult = null
				this.liveModels = []
				this.saveConfig()
				uni.showToast({ title: '已恢复默认配置', icon: 'success' })
			},
			clearMessages() {
				this.typing = false
				this.resetSession()
				uni.showToast({ title: '会话已清空', icon: 'success' })
			},

			/* ================= 会话与回复 ================= */
			resetSession() {
				this.messageList = []
				this.nextId = 1
				this.scrollTarget = ''
				if (this.config.engine === 'llm') {
					this.pushMessage('ai', '你好！我是海洋生物知识助手 🐬 现在已经接入在线模型「' + (this.config.llm.model || '未选模型') + '」，有什么想了解的海洋生物，尽管问我吧～')
				} else {
					this.pushMessage('ai', '你好！我是海洋生物知识助手 🐬 当前是「复读模式」，你说什么我就跟着说什么，随便聊两句试试吧～')
				}
			},
			pushMessage(type, content, isError) {
				const id = this.nextId++
				this.messageList.push({ id: id, type: type, content: content, createTime: this.formatTime(new Date()), error: !!isError })
				this.scrollToBottom('msg-' + id)
				return id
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
			sleep(ms) {
				return new Promise(resolve => setTimeout(resolve, ms))
			},
			effectiveDelay() {
				const value = Number(this.config.echo.delay)
				return isNaN(value) ? 0 : Math.max(0, value)
			},
			// 本地复读：把用户说的话按所选风格送回
			echo(text) {
				const style = this.config.echo.style
				if (style === 'emoji') return text + ' 🐬'
				if (style === 'double') return text + '\n' + text
				if (style === 'question') return '你是说「' + text + '」吗？'
				return text
			},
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
			handleSend(event) {
				const text = this.readInputValue(event).trim()
				if (!text) {
					uni.showToast({ title: '先输入点内容吧', icon: 'none' })
					return
				}
				if (this.typing) return
				this.inputText = ''
				this.pushMessage('user', text)
				this.reply(text)
			},
			async reply(text) {
				this.typing = true
				this.scrollToBottom('msg-typing')
				try {
					if (this.config.engine === 'llm') {
						await this.replyOnline(text)
					} else {
						await this.sleep(this.effectiveDelay())
						this.typing = false
						this.pushMessage('ai', this.echo(text))
					}
				} finally {
					this.typing = false
				}
			},
			// 在线模型：真正发起 HTTP 请求；失败时给出原因并复读兜底
			async replyOnline(text) {
				try {
					const res = await llm.chat(this.llmConfig, this.buildHistory())
					this.typing = false
					this.pushMessage('ai', res.text)
				} catch (e) {
					this.typing = false
					this.pushMessage('ai', '⚠️ 在线模型调用失败：' + String((e && e.message) || e), true)
					this.pushMessage('ai', '先用本地复读兜底：' + this.echo(text))
				}
			},
			// 只带最近 10 条、跳过报错气泡，避免上下文过长
			buildHistory() {
				const list = []
				this.messageList.filter(m => !m.error).slice(-10).forEach(m => {
					if (m.content) list.push({ role: m.type === 'user' ? 'user' : 'assistant', content: m.content })
				})
				return list
			},
			useSuggestion(question) {
				this.inputText = question
			},
			onInputFocus() {
				this.inputFocus = true
			},
			onInputBlur() {
				this.inputFocus = false
			},
			goBack() {
				const pages = getCurrentPages()
				if (pages.length > 1) {
					uni.navigateBack({ delta: 1 })
				} else {
					uni.redirectTo({ url: '/pages/index/index' })
				}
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

	.back-icon {
		font-size: 28px;
		line-height: 1;
		color: #ffffff;
		margin-top: -4px;
	}

	.config-icon {
		font-size: 20px;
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

	.message-time {
		margin-top: 4px;
		font-size: 11px;
		color: #9aabb3;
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

	.send-btn.is-disabled {
		color: #eef6f8;
		background: #c9dae0;
		box-shadow: none;
	}

	.send-btn.is-active {
		transform: translateY(-1px);
	}

	/* ==================== 配置抽屉 ==================== */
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
		/* 用确定高度而不是 max-height：否则内部 scroll-view 高度不确定，内容会溢出抽屉底部 */
		height: 92%;
		max-height: 92%;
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

	/* 回复引擎卡片 */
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

	.endpoint-row {
		display: flex;
		align-items: center;
	}

	.model-row {
		margin-top: 8px;
	}

	.quick-row {
		margin-top: 8px;
	}

	.warn-line {
		margin-top: 6px;
		font-size: 11.5px;
		line-height: 1.6;
		color: #b26a00;
	}

	.endpoint-input {
		flex: 1;
		min-width: 0;
		height: 40px;
		padding: 0 13px;
		font-size: 13px;
		color: #14304A;
		background-color: #ffffff;
		border: 1px solid rgba(26, 75, 92, 0.12);
		border-radius: 10px;
		box-sizing: border-box;
	}

	.prompt-input {
		width: 100%;
	}

	.online-btn {
		flex-shrink: 0;
		margin-left: 10px;
		height: 40px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		font-size: 13px;
		font-weight: 600;
		color: #ffffff;
		background-color: #0E8C9E;
		border-radius: 10px;
	}

	.online-btn.is-off {
		background-color: #b0bec5;
	}

	.mini-btn {
		margin-right: 10px;
		padding: 7px 14px;
		font-size: 12.5px;
		color: #0E8C9E;
		background-color: #e6f5f7;
		border-radius: 9px;
	}

	.param-row {
		display: flex;
		align-items: center;
		margin-top: 10px;
	}

	.param-label {
		font-size: 12.5px;
		color: #607d8b;
		margin-right: 8px;
	}

	.param-input {
		width: 90px;
		height: 36px;
		padding: 0 10px;
		margin-right: 16px;
		font-size: 13px;
		color: #14304A;
		background-color: #ffffff;
		border: 1px solid rgba(26, 75, 92, 0.12);
		border-radius: 9px;
		box-sizing: border-box;
	}

	.test-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
	}

	.test-btn {
		flex-shrink: 0;
		padding: 9px 16px;
		font-size: 13px;
		font-weight: 600;
		color: #ffffff;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		border-radius: 10px;
	}

	.test-btn.is-testing {
		opacity: 0.6;
	}

	.test-result {
		flex: 1;
		min-width: 0;
		margin-left: 10px;
		font-size: 12px;
		line-height: 1.5;
		color: #90a4ae;
	}

	.test-line {
		margin-top: 8px;
		font-size: 12px;
		line-height: 1.6;
		word-break: break-all;
	}

	.test-line.ok {
		color: #1a7f37;
	}

	.test-line.fail {
		color: #b42318;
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
</style>
