(function () {
	'use strict'

	const STORAGE_TOKEN_KEY = 'oceanlens_admin_token'
	const STORAGE_USER_KEY = 'oceanlens_admin_user'

	const state = {
		token: '',
		adminUser: 'admin',
		feedbackFilter: 'all',
		opsPanel: 'users',
		loading: false,
		expandedFeedbackId: null,
		aiLogKind: '',
		aiLogStatus: '',
		aiLogPage: 1,
		aiLogHasMore: false,
		aiAutoRefresh: false,
		aiAutoTimer: null
	}

	const dom = {
		toastContainer: document.getElementById('toast-container'),
		loginView: document.getElementById('login-view'),
		dashboardView: document.getElementById('dashboard-view'),
		loginForm: document.getElementById('login-form'),
		loginUsername: document.getElementById('login-username'),
		loginPassword: document.getElementById('login-password'),
		togglePasswordBtn: document.getElementById('toggle-password-btn'),
		eyeIconOpen: document.getElementById('eye-icon-open'),
		eyeIconClosed: document.getElementById('eye-icon-closed'),
		loginError: document.getElementById('login-error'),
		loginSubmitBtn: document.getElementById('login-submit-btn'),
		loginSubmitText: document.getElementById('login-submit-text'),
		adminIdentity: document.getElementById('admin-identity'),
		refreshAllBtn: document.getElementById('refresh-all-btn'),
		refreshIcon: document.getElementById('refresh-icon'),
		logoutBtn: document.getElementById('logout-btn'),
		kpiUserCount: document.getElementById('kpi-user-count'),
		kpiRecognitionCount: document.getElementById('kpi-recognition-count'),
		kpiFavoriteCount: document.getElementById('kpi-favorite-count'),
		kpiPendingCount: document.getElementById('kpi-pending-count'),
		kpiPendingBadge: document.getElementById('kpi-pending-badge'),
		kpiTotalFeedback: document.getElementById('kpi-total-feedback'),
		kpiInviteProgress: document.getElementById('kpi-invite-progress'),
		kpiInviteBar: document.getElementById('kpi-invite-bar'),
		feedbackFilterTabs: document.getElementById('feedback-filter-tabs'),
		feedbackList: document.getElementById('feedback-list'),
		topSpeciesList: document.getElementById('top-species-list'),
		opsSubTabs: document.getElementById('ops-sub-tabs'),
		usersPanel: document.getElementById('users-panel'),
		invitesPanel: document.getElementById('invites-panel'),
		usersTbody: document.getElementById('users-tbody'),
		invitesTbody: document.getElementById('invites-tbody'),
		aiAutoRefreshBtn: document.getElementById('ai-auto-refresh-btn'),
		aiKpiTotal: document.getElementById('ai-kpi-total'),
		aiKpiSuccessBadge: document.getElementById('ai-kpi-success-badge'),
		aiKpi24hSub: document.getElementById('ai-kpi-24h-sub'),
		aiKpiAvgLatency: document.getElementById('ai-kpi-avg-latency'),
		aiKpiTtftBadge: document.getElementById('ai-kpi-ttft-badge'),
		aiKpiUsageSub: document.getElementById('ai-kpi-usage-sub'),
		aiRuntimeLlmModel: document.getElementById('ai-runtime-llm-model'),
		aiRuntimeCircuitBadge: document.getElementById('ai-runtime-circuit-badge'),
		aiRuntimeLlmSub: document.getElementById('ai-runtime-llm-sub'),
		aiRuntimeWsUptime: document.getElementById('ai-runtime-ws-uptime'),
		aiRuntimeVersionBadge: document.getElementById('ai-runtime-version-badge'),
		aiRuntimeCacheSub: document.getElementById('ai-runtime-cache-sub'),
		aiModelStatsList: document.getElementById('ai-model-stats-list'),
		aiKindStatsList: document.getElementById('ai-kind-stats-list'),
		aiProviderChips: document.getElementById('ai-provider-chips'),
		aiLogKindTabs: document.getElementById('ai-log-kind-tabs'),
		aiLogStatusSelect: document.getElementById('ai-log-status-select'),
		aiLogsTbody: document.getElementById('ai-logs-tbody'),
		aiLogsSummaryText: document.getElementById('ai-logs-summary-text'),
		aiLogsPrevBtn: document.getElementById('ai-logs-prev-btn'),
		aiLogsPageText: document.getElementById('ai-logs-page-text'),
		aiLogsNextBtn: document.getElementById('ai-logs-next-btn')
	}

	const AI_KIND_MAP = {
		chat_ws: { label: 'WS 问答', className: 'badge-kind-chat_ws' },
		chat_http: { label: 'HTTP 问答', className: 'badge-kind-chat_http' },
		identify: { label: 'AI 识图', className: 'badge-kind-identify' },
		tts: { label: '语音 TTS', className: 'badge-kind-tts' },
		provider_test: { label: '连通测试', className: 'badge-kind-provider_test' }
	}

	const AI_STATUS_MAP = {
		ok: { label: '正常', className: 'badge-ai-ok' },
		fallback_ok: { label: '热备容灾', className: 'badge-ai-fallback_ok' },
		cache_hit: { label: '缓存命中', className: 'badge-ai-cache_hit' },
		aborted: { label: '已中断', className: 'badge-ai-aborted' },
		error: { label: '异常', className: 'badge-ai-error' }
	}

	const PROVIDER_LABEL_MAP = {
		primary: '主网关',
		fallback: '热备网关',
		'primary+fallback': '主备均异常',
		custom: '自定义 BYOK',
		baidu: '百度识图',
		bailian_vl: '百炼 VL 视觉',
		'baidu+vl': '百度 + VL 融合',
		youdao: '有道语音',
		'baidu-fanyi': '百度翻译语音',
		cache: '内存缓存'
	}

	const FEEDBACK_TYPE_MAP = {
		bug: { label: 'Bug 反馈', className: 'badge-type-bug' },
		suggestion: { label: '功能建议', className: 'badge-type-suggestion' },
		data: { label: '数据纠错', className: 'badge-type-data' },
		other: { label: '其他', className: 'badge-type-other' }
	}

	const FEEDBACK_STATUS_MAP = {
		pending: { label: '待处理', className: 'badge-status-pending' },
		replied: { label: '已回复', className: 'badge-status-replied' },
		resolved: { label: '已解决', className: 'badge-status-resolved' }
	}

	function createEl(tag, className, text) {
		const el = document.createElement(tag)
		if (className) el.className = className
		if (text !== undefined && text !== null) el.textContent = String(text)
		return el
	}

	function clearNode(node) {
		while (node.firstChild) {
			node.removeChild(node.firstChild)
		}
	}

	function showToast(message, type) {
		const toast = createEl('div', 'toast ' + (type === 'error' ? 'toast-error' : 'toast-success'), message)
		dom.toastContainer.appendChild(toast)
		window.setTimeout(function () {
			if (toast.parentNode) {
				toast.parentNode.removeChild(toast)
			}
		}, 3200)
	}

	function formatTime(value) {
		if (!value) return '--'
		const num = Number(value)
		const date = Number.isFinite(num) && num > 0
			? new Date(num < 1e12 ? num * 1000 : num)
			: new Date(value)
		if (Number.isNaN(date.getTime())) return String(value)
		const y = date.getFullYear()
		const m = String(date.getMonth() + 1).padStart(2, '0')
		const d = String(date.getDate()).padStart(2, '0')
		const hh = String(date.getHours()).padStart(2, '0')
		const mm = String(date.getMinutes()).padStart(2, '0')
		return `${y}-${m}-${d} ${hh}:${mm}`
	}

	function toNumber(value, fallback) {
		const n = Number(value)
		return Number.isFinite(n) ? n : (fallback || 0)
	}

	function unwrapArray(payload, keys) {
		if (Array.isArray(payload)) return payload
		if (!payload || typeof payload !== 'object') return []
		for (let i = 0; i < keys.length; i += 1) {
			if (Array.isArray(payload[keys[i]])) return payload[keys[i]]
		}
		return []
	}

	function setSession(token, username) {
		state.token = token || ''
		state.adminUser = username || 'admin'
		try {
			if (state.token) {
				window.sessionStorage.setItem(STORAGE_TOKEN_KEY, state.token)
				window.sessionStorage.setItem(STORAGE_USER_KEY, state.adminUser)
			} else {
				window.sessionStorage.removeItem(STORAGE_TOKEN_KEY)
				window.sessionStorage.removeItem(STORAGE_USER_KEY)
			}
		} catch (_) {
			// sessionStorage 不可用时仅维持内存态
		}
	}

	function restoreSession() {
		try {
			const token = window.sessionStorage.getItem(STORAGE_TOKEN_KEY) || ''
			const user = window.sessionStorage.getItem(STORAGE_USER_KEY) || 'admin'
			state.token = token
			state.adminUser = user
		} catch (_) {
			state.token = ''
		}
	}

	function showLoginView(message) {
		stopAutoRefresh()
		dom.dashboardView.classList.add('hidden')
		dom.loginView.classList.remove('hidden')
		if (message) {
			dom.loginError.textContent = message
			dom.loginError.classList.remove('hidden')
		} else {
			dom.loginError.textContent = ''
			dom.loginError.classList.add('hidden')
		}
	}

	function showDashboardView() {
		dom.loginView.classList.add('hidden')
		dom.dashboardView.classList.remove('hidden')
		dom.adminIdentity.textContent = state.adminUser || 'admin'
	}

	function handleAuthExpired() {
		setSession('', '')
		showLoginView('会话已过期或权限不足，请重新登录管理员账号')
	}

	async function apiRequest(path, options) {
		const opts = options || {}
		const headers = Object.assign({ 'Accept': 'application/json' }, opts.headers || {})
		if (opts.body !== undefined) {
			headers['Content-Type'] = 'application/json'
		}
		if (opts.auth !== false) {
			if (!state.token) {
				const err = new Error('未登录')
				err.status = 401
				throw err
			}
			headers['Authorization'] = 'Bearer ' + state.token
		}

		const controller = typeof window.AbortController === 'function' ? new window.AbortController() : null
		const timeoutMs = toNumber(opts.timeoutMs, 15000) || 15000
		const timeoutId = controller
			? window.setTimeout(function () { controller.abort() }, timeoutMs)
			: null

		let response
		let payload = null
		try {
			response = await window.fetch(path, {
				method: opts.method || 'GET',
				headers: headers,
				body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
				signal: controller ? controller.signal : undefined
			})

			const contentType = response.headers.get('content-type') || ''
			if (contentType.indexOf('application/json') !== -1) {
				try {
					payload = await response.json()
				} catch (_) {
					payload = null
				}
			}
		} catch (fetchErr) {
			if (fetchErr && fetchErr.name === 'AbortError') {
				const timeoutErr = new Error('请求超时，请检查网络或服务状态后重试')
				timeoutErr.status = 504
				throw timeoutErr
			}
			throw fetchErr
		} finally {
			if (timeoutId !== null) window.clearTimeout(timeoutId)
		}

		if (response.status === 401 || response.status === 403) {
			if (opts.auth !== false) {
				handleAuthExpired()
			}
			const msg = (payload && payload.message) || '账号或密码错误，或无管理员权限'
			const authErr = new Error(msg)
			authErr.status = response.status
			throw authErr
		}

		if (!response.ok || (payload && typeof payload.code === 'number' && payload.code !== 0)) {
			const msg = (payload && payload.message) || ('请求失败（HTTP ' + response.status + '）')
			const reqErr = new Error(msg)
			reqErr.status = response.status
			throw reqErr
		}

		if (payload && Object.prototype.hasOwnProperty.call(payload, 'data')) {
			return payload.data
		}
		return payload
	}

	function togglePasswordVisibility() {
		const isPassword = dom.loginPassword.type === 'password'
		dom.loginPassword.type = isPassword ? 'text' : 'password'
		dom.eyeIconOpen.classList.toggle('hidden', isPassword)
		dom.eyeIconClosed.classList.toggle('hidden', !isPassword)
		dom.togglePasswordBtn.setAttribute('aria-label', isPassword ? '隐藏密码' : '显示密码')
	}

	async function handleLoginSubmit(event) {
		event.preventDefault()
		const username = String(dom.loginUsername.value || '').trim()
		const password = String(dom.loginPassword.value || '')

		if (!username || !password) {
			showLoginView('请输入管理员账号与密码')
			return
		}

		dom.loginError.classList.add('hidden')
		dom.loginSubmitBtn.disabled = true
		dom.loginSubmitText.textContent = '正在验证身份…'

		try {
			const data = await apiRequest('/api/admin/login', {
				method: 'POST',
				auth: false,
				body: { username: username, password: password }
			})
			const token = (data && (data.token || data.accessToken)) || ''
			if (!token) {
				throw new Error('登录响应缺少令牌')
			}
			const adminName = (data && (data.username || (data.admin && data.admin.username))) || username
			setSession(token, adminName)
			dom.loginPassword.value = ''
			showDashboardView()
			showToast('欢迎回来，' + adminName, 'success')
			await loadAllDashboardData()
		} catch (error) {
			showLoginView(error.message || '登录失败，请检查账号密码')
		} finally {
			dom.loginSubmitBtn.disabled = false
			dom.loginSubmitText.textContent = '安全登录控制台'
		}
	}

	function renderOverview(data) {
		const info = data || {}
		const userCount = toNumber(info.userCount ?? info.user_count, 0)
		const recognitionCount = toNumber(info.recognitionCount ?? info.recognition_count, 0)
		const favoriteCount = toNumber(info.favoriteCount ?? info.favorite_count, 0)
		const pendingCount = toNumber(info.pendingFeedbackCount ?? info.pending_feedback_count, 0)
		const totalFeedback = toNumber(info.totalFeedbackCount ?? info.total_feedback_count, pendingCount)
		const inviteUsed = toNumber(info.inviteUsedCount ?? info.invite_used_count, 0)
		const inviteTotal = toNumber(info.inviteTotalCount ?? info.invite_total_count, 0)

		dom.kpiUserCount.textContent = userCount.toLocaleString('zh-CN')
		dom.kpiRecognitionCount.textContent = recognitionCount.toLocaleString('zh-CN')
		dom.kpiFavoriteCount.textContent = favoriteCount.toLocaleString('zh-CN')
		dom.kpiPendingCount.textContent = String(pendingCount)
		dom.kpiTotalFeedback.textContent = '/ 共 ' + totalFeedback + ' 条'

		dom.kpiPendingBadge.className = 'alert-badge'
		if (pendingCount === 0) {
			dom.kpiPendingBadge.classList.add('clear')
			dom.kpiPendingBadge.textContent = '已清零'
		} else if (pendingCount >= 5) {
			dom.kpiPendingBadge.classList.add('urgent')
			dom.kpiPendingBadge.textContent = pendingCount + ' 项待处理'
		} else {
			dom.kpiPendingBadge.textContent = pendingCount + ' 项待处理'
		}

		dom.kpiInviteProgress.textContent = inviteUsed + ' / ' + inviteTotal
		const percent = inviteTotal > 0 ? Math.min(100, Math.round((inviteUsed / inviteTotal) * 100)) : 0
		dom.kpiInviteBar.style.width = percent + '%'

		renderTopSpecies(unwrapArray(info.topSpecies ?? info.top_species, ['items', 'list']))
	}

	function renderTopSpecies(list) {
		clearNode(dom.topSpeciesList)
		if (!list.length) {
			dom.topSpeciesList.appendChild(createEl('div', 'empty-state', '暂无 AI 识图排行数据'))
			return
		}

		const topList = list.slice(0, 10)
		const maxCount = topList.reduce(function (max, item) {
			const c = toNumber(item.count ?? item.recognitionCount ?? item.total, 0)
			return c > max ? c : max
		}, 1)

		topList.forEach(function (item, idx) {
			const rank = idx + 1
			const name = item.speciesName || item.species_name || item.name || '未知物种'
			const count = toNumber(item.count ?? item.recognitionCount ?? item.total, 0)
			const widthPct = Math.max(8, Math.round((count / maxCount) * 100))

			const row = createEl('div', 'rank-row')
			const head = createEl('div', 'rank-row-head')
			const left = createEl('div', 'rank-left')
			const badgeClass = rank <= 3 ? 'rank-num top-' + rank : 'rank-num'
			left.appendChild(createEl('span', badgeClass, String(rank)))
			left.appendChild(createEl('span', 'rank-name', name))

			head.appendChild(left)
			head.appendChild(createEl('span', 'rank-count', count + ' 次'))

			const track = createEl('div', 'rank-bar-track')
			const fill = createEl('div', 'rank-bar-fill')
			fill.style.width = widthPct + '%'
			track.appendChild(fill)

			row.appendChild(head)
			row.appendChild(track)
			dom.topSpeciesList.appendChild(row)
		})
	}

	function buildFeedbackCard(item) {
		const id = item.id
		const typeKey = String(item.type || 'other').toLowerCase()
		const statusKey = String(item.status || 'pending').toLowerCase()
		const typeInfo = FEEDBACK_TYPE_MAP[typeKey] || FEEDBACK_TYPE_MAP.other
		const statusInfo = FEEDBACK_STATUS_MAP[statusKey] || FEEDBACK_STATUS_MAP.pending

		const submitter = item.nickname || item.username || item.userName || item.author || '游客'
		const contact = item.contact ? String(item.contact) : '未留联系方式'
		const createdAt = formatTime(item.createdAt ?? item.created_at)
		const existingReply = String(item.adminReply ?? item.admin_reply ?? '').trim()
		const handledAt = item.handledAt ?? item.handled_at

		const card = createEl('article', 'feedback-item')

		const top = createEl('div', 'feedback-top')
		const tags = createEl('div', 'feedback-tags')
		tags.appendChild(createEl('span', 'badge ' + typeInfo.className, typeInfo.label))
		tags.appendChild(createEl('span', 'badge ' + statusInfo.className, statusInfo.label))
		tags.appendChild(createEl('span', 'mono-code', '#' + id))

		const meta = createEl('div', 'feedback-meta')
		meta.appendChild(createEl('span', '', '提交人：' + submitter))
		meta.appendChild(createEl('span', '', '联系：' + contact))
		meta.appendChild(createEl('span', '', '时间：' + createdAt))

		top.appendChild(tags)
		top.appendChild(meta)
		card.appendChild(top)

		card.appendChild(createEl('p', 'feedback-content', item.content || ''))

		if (existingReply) {
			const replyBox = createEl('div', 'feedback-existing-reply')
			const replyPrefix = handledAt ? '管理员回复（' + formatTime(handledAt) + '）：' : '管理员回复：'
			replyBox.textContent = replyPrefix + existingReply
			card.appendChild(replyBox)
		}

		const isExpanded = state.expandedFeedbackId === id
		const actionBar = createEl('div', 'feedback-actions-bar')
		const toggleBtn = createEl('button', 'btn btn-secondary btn-sm', isExpanded ? '收起处理面板' : '回复 / 更新状态')
		toggleBtn.type = 'button'
		actionBar.appendChild(toggleBtn)

		const quickBtns = createEl('div', 'feedback-editor-btns')
		if (statusKey !== 'resolved') {
			const quickResolveBtn = createEl('button', 'btn btn-success btn-sm', '一键标为已解决')
			quickResolveBtn.type = 'button'
			quickResolveBtn.addEventListener('click', function () {
				submitFeedbackUpdate(id, 'resolved', existingReply, [quickResolveBtn])
			})
			quickBtns.appendChild(quickResolveBtn)
		}
		actionBar.appendChild(quickBtns)
		card.appendChild(actionBar)

		const editor = createEl('div', 'feedback-editor' + (isExpanded ? '' : ' hidden'))
		const textarea = createEl('textarea', 'feedback-textarea')
		textarea.placeholder = '输入给用户的处理回复或内部处理备注（可留空直接改状态）…'
		textarea.value = existingReply

		const editorBtns = createEl('div', 'feedback-editor-btns')
		const markRepliedBtn = createEl('button', 'btn btn-primary btn-sm', '标记已回复')
		markRepliedBtn.type = 'button'
		const markResolvedBtn = createEl('button', 'btn btn-success btn-sm', '标记已解决')
		markResolvedBtn.type = 'button'

		markRepliedBtn.addEventListener('click', function () {
			submitFeedbackUpdate(id, 'replied', textarea.value, [markRepliedBtn, markResolvedBtn])
		})
		markResolvedBtn.addEventListener('click', function () {
			submitFeedbackUpdate(id, 'resolved', textarea.value, [markRepliedBtn, markResolvedBtn])
		})

		editorBtns.appendChild(markRepliedBtn)
		editorBtns.appendChild(markResolvedBtn)
		editor.appendChild(textarea)
		editor.appendChild(editorBtns)
		card.appendChild(editor)

		toggleBtn.addEventListener('click', function () {
			const nextOpen = editor.classList.contains('hidden')
			state.expandedFeedbackId = nextOpen ? id : null
			editor.classList.toggle('hidden', !nextOpen)
			toggleBtn.textContent = nextOpen ? '收起处理面板' : '回复 / 更新状态'
			if (nextOpen) {
				textarea.focus()
			}
		})

		return card
	}

	function renderFeedbacks(list) {
		clearNode(dom.feedbackList)
		if (!list.length) {
			dom.feedbackList.appendChild(createEl('div', 'empty-state', '当前筛选条件下暂无意见反馈记录'))
			return
		}
		list.forEach(function (item) {
			dom.feedbackList.appendChild(buildFeedbackCard(item))
		})
	}

	async function submitFeedbackUpdate(id, status, replyText, buttons) {
		const btnList = buttons || []
		btnList.forEach(function (btn) {
			btn.disabled = true
		})

		try {
			await apiRequest('/api/admin/feedbacks/' + encodeURIComponent(id), {
				method: 'PATCH',
				body: {
					status: status,
					adminReply: String(replyText || '').trim()
				}
			})
			state.expandedFeedbackId = null
			showToast('反馈 #' + id + ' 状态已更新', 'success')
			await Promise.all([loadOverview(), loadFeedbacks()])
		} catch (error) {
			if (error.status !== 401 && error.status !== 403) {
				showToast(error.message || '保存反馈状态失败', 'error')
			}
		} finally {
			btnList.forEach(function (btn) {
				btn.disabled = false
			})
		}
	}

	function renderUsers(list) {
		clearNode(dom.usersTbody)
		if (!list.length) {
			const tr = createEl('tr')
			const td = createEl('td', 'empty-cell', '暂无注册用户数据')
			td.colSpan = 5
			tr.appendChild(td)
			dom.usersTbody.appendChild(tr)
			return
		}

		list.forEach(function (user) {
			const tr = createEl('tr')
			const username = user.username || '--'
			const nickname = user.nickname || '--'
			const studentId = user.studentId ?? user.student_id ?? ''
			const recCount = toNumber(user.recognitionCount ?? user.recognition_count, 0)
			const favCount = toNumber(user.favoriteCount ?? user.favorite_count, 0)
			const createdAt = formatTime(user.createdAt ?? user.created_at)
			const lastLogin = formatTime(user.lastLoginAt ?? user.last_login_at)

			tr.appendChild(createEl('td', '', username))
			tr.appendChild(createEl('td', '', nickname))
			tr.appendChild(createEl('td', '', studentId || '未填写'))
			tr.appendChild(createEl('td', '', recCount + ' 次 / ' + favCount + ' 收藏'))
			tr.appendChild(createEl('td', '', createdAt + ' · 最近 ' + lastLogin))
			dom.usersTbody.appendChild(tr)
		})
	}

	function renderInvites(list) {
		clearNode(dom.invitesTbody)
		if (!list.length) {
			const tr = createEl('tr')
			const td = createEl('td', 'empty-cell', '暂无内测邀请码记录')
			td.colSpan = 5
			tr.appendChild(td)
			dom.invitesTbody.appendChild(tr)
			return
		}

		list.forEach(function (inv) {
			const tr = createEl('tr')
			const code = inv.code || '--'
			const batch = inv.batch || 'default'
			const usedCount = toNumber(inv.usedCount ?? inv.used_count, 0)
			const maxUses = toNumber(inv.maxUses ?? inv.max_uses, 1)
			const usedBy = inv.usedBy ?? inv.used_by ?? ''
			const usedAt = inv.usedAt ?? inv.used_at

			const codeTd = createEl('td')
			codeTd.appendChild(createEl('span', 'mono-code', code))

			const progressTd = createEl('td')
			const isExhausted = maxUses > 0 && usedCount >= maxUses
			const statusBadge = createEl(
				'span',
				'badge ' + (isExhausted ? 'badge-status-resolved' : 'badge-status-pending'),
				(isExhausted ? '已核销 ' : '可用 ') + usedCount + '/' + maxUses
			)
			progressTd.appendChild(statusBadge)

			tr.appendChild(codeTd)
			tr.appendChild(createEl('td', '', batch))
			tr.appendChild(progressTd)
			tr.appendChild(createEl('td', '', usedBy || '未使用'))
			tr.appendChild(createEl('td', '', usedAt ? formatTime(usedAt) : '--'))
			dom.invitesTbody.appendChild(tr)
		})
	}

	function formatDurationSec(seconds) {
		const total = Math.max(0, Math.floor(toNumber(seconds, 0)))
		if (total < 60) return total + ' 秒'
		const mins = Math.floor(total / 60)
		if (mins < 60) return mins + ' 分 ' + (total % 60) + ' 秒'
		const hours = Math.floor(mins / 60)
		if (hours < 24) return hours + ' 小时 ' + (mins % 60) + ' 分'
		const days = Math.floor(hours / 24)
		return days + ' 天 ' + (hours % 24) + ' 小时'
	}

	function formatMs(ms) {
		const val = toNumber(ms, 0)
		return val > 0 ? Math.round(val).toLocaleString('zh-CN') + ' ms' : '--'
	}

	function providerLabel(key) {
		return PROVIDER_LABEL_MAP[key] || key || '未知'
	}

	function stopAutoRefresh() {
		if (state.aiAutoTimer) {
			window.clearInterval(state.aiAutoTimer)
			state.aiAutoTimer = null
		}
		state.aiAutoRefresh = false
		if (dom.aiAutoRefreshBtn) {
			dom.aiAutoRefreshBtn.textContent = '自动刷新：关'
			dom.aiAutoRefreshBtn.setAttribute('aria-pressed', 'false')
			dom.aiAutoRefreshBtn.classList.remove('btn-primary')
			dom.aiAutoRefreshBtn.classList.add('btn-secondary')
		}
	}

	function toggleAutoRefresh() {
		if (state.aiAutoRefresh) {
			stopAutoRefresh()
			showToast('已关闭监控自动刷新', 'success')
			return
		}
		if (!dom.aiAutoRefreshBtn) return
		state.aiAutoRefresh = true
		dom.aiAutoRefreshBtn.textContent = '自动刷新：30s 开'
		dom.aiAutoRefreshBtn.setAttribute('aria-pressed', 'true')
		dom.aiAutoRefreshBtn.classList.remove('btn-secondary')
		dom.aiAutoRefreshBtn.classList.add('btn-primary')
		showToast('已开启每 30 秒自动刷新监控', 'success')
		runSettledTasks(buildMonitorTasks(), false)
		state.aiAutoTimer = window.setInterval(function () {
			if (!state.token || state.loading) return
			runSettledTasks(buildMonitorTasks(), true)
		}, 30000)
	}

	function renderTelemetry(data) {
		const info = data || {}
		const summary = info.summary || {}
		const runtime = info.runtime || {}
		const llm = runtime.llm || {}
		const circuit = llm.primaryCircuit || {}
		const vision = runtime.vision || {}
		const tts = runtime.tts || {}
		const kbCache = runtime.kbCache || {}

		const totalCalls = toNumber(summary.totalCalls, 0)
		const calls24h = toNumber(summary.calls24h, 0)
		const fallbackCalls = toNumber(summary.fallbackCalls, 0)
		const cacheHitCalls = toNumber(summary.cacheHitCalls, 0)
		const errorCalls = toNumber(summary.errorCalls, 0)

		dom.aiKpiTotal.textContent = totalCalls.toLocaleString('zh-CN')
		dom.aiKpi24hSub.textContent = '近 24h：' + calls24h + ' 次 · 容灾 ' + fallbackCalls + ' · 缓存 ' + cacheHitCalls + ' · 异常 ' + errorCalls

		dom.aiKpiSuccessBadge.className = 'alert-badge'
		if (summary.successRate === null || summary.successRate === undefined) {
			dom.aiKpiSuccessBadge.classList.add('clear')
			dom.aiKpiSuccessBadge.textContent = '暂无样本'
		} else if (summary.successRate >= 90) {
			dom.aiKpiSuccessBadge.classList.add('clear')
			dom.aiKpiSuccessBadge.textContent = '成功率 ' + summary.successRate + '%'
		} else {
			dom.aiKpiSuccessBadge.classList.add('urgent')
			dom.aiKpiSuccessBadge.textContent = '成功率 ' + summary.successRate + '%'
		}

		dom.aiKpiAvgLatency.textContent = formatMs(summary.avgLatencyMs)
		dom.aiKpiTtftBadge.textContent = '首字 ' + formatMs(summary.avgFirstTokenMs)
		const totalTokens = toNumber(summary.totalTokens, 0)
		const reasoningChars = toNumber(summary.totalReasoningChars, 0)
		const replyChars = toNumber(summary.totalReplyChars, 0)
		dom.aiKpiUsageSub.textContent = 'Tokens ' + totalTokens.toLocaleString('zh-CN') + ' · 思考 ' + reasoningChars.toLocaleString('zh-CN') + ' 字 · 输出 ' + replyChars.toLocaleString('zh-CN') + ' 字符'

		dom.aiRuntimeLlmModel.textContent = llm.defaultModel || '--'
		dom.aiRuntimeCircuitBadge.className = 'alert-badge'
		if (circuit.state === 'open') {
			dom.aiRuntimeCircuitBadge.classList.add('urgent')
			dom.aiRuntimeCircuitBadge.textContent = '熔断降级中 ' + toNumber(circuit.reopenInSec, 0) + 's'
		} else {
			dom.aiRuntimeCircuitBadge.classList.add('clear')
			dom.aiRuntimeCircuitBadge.textContent = '熔断器闭合 · 正常'
		}
		const primaryLabel = (llm.primaryHost || '默认网关') + (llm.primaryConfigured ? '(已配)' : '(缺Key)')
		const fallbackLabel = llm.fallbackConfigured
			? (llm.fallbackModel || '热备') + '@' + (llm.fallbackHost || '备用')
			: '未配置'
		dom.aiRuntimeLlmSub.textContent = '主：' + primaryLabel + ' · 备：' + fallbackLabel

		const wsCount = toNumber(runtime.wsConnections, 0)
		dom.aiRuntimeWsUptime.textContent = 'WS ' + wsCount + ' 在线 · 运行 ' + formatDurationSec(runtime.uptimeSec)
		dom.aiRuntimeVersionBadge.textContent = 'v' + (runtime.version || '--') + ' · ' + (runtime.nodeVersion || 'Node')
		const visionTag = vision.baiduConfigured && vision.visionConfigured
			? '百度+VL双擎'
			: (vision.baiduConfigured ? '百度识图' : (vision.visionConfigured ? 'VL视觉' : '未配置'))
		const speciesTotal = toNumber(kbCache.speciesCount, 0)
		dom.aiRuntimeCacheSub.textContent =
			visionTag +
			(speciesTotal > 0 ? ' · 图鉴 ' + speciesTotal + '种' : '') +
			' · 图缓存 ' + toNumber(vision.imageCacheSize, 0) + '/' + toNumber(vision.imageCacheLimit, 64) +
			' · TTS ' + toNumber(tts.cacheSize, 0) + '/' + toNumber(tts.cacheLimit, 60) +
			' · 内存 ' + toNumber(runtime.rssMb, 0) + 'MB'

		renderModelStats(unwrapArray(info.byModel, ['list', 'items']))
		renderKindAndProviderStats(unwrapArray(info.byKind, ['list']), unwrapArray(info.byProvider, ['list']))
	}

	function renderModelStats(list) {
		clearNode(dom.aiModelStatsList)
		if (!list.length) {
			dom.aiModelStatsList.appendChild(createEl('div', 'empty-state', '暂无模型调用记录'))
			return
		}
		const maxCalls = list.reduce(function (max, item) {
			const c = toNumber(item.calls, 0)
			return c > max ? c : max
		}, 1)

		list.forEach(function (item, idx) {
			const calls = toNumber(item.calls, 0)
			const ok = toNumber(item.successCalls, 0)
			const err = toNumber(item.errorCalls, 0)
			const fb = toNumber(item.fallbackCalls, 0)
			const rate = (ok + err) > 0 ? Math.round((ok / (ok + err)) * 100) + '%' : '--'
			const widthPct = Math.max(8, Math.round((calls / maxCalls) * 100))

			const row = createEl('div', 'rank-row')
			const head = createEl('div', 'rank-row-head')
			const left = createEl('div', 'rank-left')
			const badgeClass = idx < 3 ? 'rank-num top-' + (idx + 1) : 'rank-num'
			left.appendChild(createEl('span', badgeClass, String(idx + 1)))
			left.appendChild(createEl('span', 'rank-name', item.model || '未指定'))
			head.appendChild(left)
			head.appendChild(createEl('span', 'rank-count', calls + ' 次 · 均 ' + formatMs(item.avgLatencyMs)))

			const track = createEl('div', 'rank-bar-track')
			const fill = createEl('div', 'rank-bar-fill')
			fill.style.width = widthPct + '%'
			track.appendChild(fill)

			const metaText = '成功率 ' + rate +
				(fb > 0 ? ' · 容灾 ' + fb + ' 次' : '') +
				(toNumber(item.totalTokens, 0) > 0 ? ' · Tokens ' + toNumber(item.totalTokens, 0).toLocaleString('zh-CN') : '') +
				(toNumber(item.reasoningChars, 0) > 0 ? ' · 思考 ' + toNumber(item.reasoningChars, 0) + ' 字' : '')
			row.appendChild(head)
			row.appendChild(track)
			row.appendChild(createEl('div', 'model-sub-meta', metaText))
			dom.aiModelStatsList.appendChild(row)
		})
	}

	function renderKindAndProviderStats(kinds, providers) {
		clearNode(dom.aiKindStatsList)
		if (!kinds.length) {
			dom.aiKindStatsList.appendChild(createEl('div', 'empty-state', '暂无能力通道统计'))
		} else {
			kinds.forEach(function (item) {
				const info = AI_KIND_MAP[item.kind] || { label: item.kind || '其他' }
				const card = createEl('div', 'kind-stat-card')
				const top = createEl('div', 'kind-stat-top')
				top.appendChild(createEl('span', 'kind-stat-name', info.label))
				top.appendChild(createEl('span', 'kind-stat-count', toNumber(item.calls, 0) + ' 次'))
				const meta = createEl(
					'div',
					'kind-stat-meta',
					'均耗时 ' + formatMs(item.avgLatencyMs) +
					' · 缓存 ' + toNumber(item.cacheHitCalls, 0) +
					' · 异常 ' + toNumber(item.errorCalls, 0)
				)
				card.appendChild(top)
				card.appendChild(meta)
				dom.aiKindStatsList.appendChild(card)
			})
		}

		clearNode(dom.aiProviderChips)
		providers.forEach(function (item) {
			const chip = createEl('span', 'provider-chip')
			chip.appendChild(createEl('span', '', providerLabel(item.provider)))
			chip.appendChild(createEl('strong', '', toNumber(item.calls, 0) + '次'))
			if (toNumber(item.avgLatencyMs, 0) > 0) {
				chip.appendChild(createEl('span', '', formatMs(item.avgLatencyMs)))
			}
			dom.aiProviderChips.appendChild(chip)
		})
	}

	function renderAiLogs(payload) {
		const data = payload || {}
		const list = unwrapArray(data, ['list', 'items'])
		const total = toNumber(data.total, list.length)
		const page = toNumber(data.page, state.aiLogPage)
		const pageSize = toNumber(data.pageSize, 15)
		const totalPages = Math.max(1, Math.ceil(total / pageSize))
		state.aiLogHasMore = Boolean(data.hasMore)

		dom.aiLogsSummaryText.textContent = '共 ' + total + ' 条调用记录'
		dom.aiLogsPageText.textContent = '第 ' + page + ' / ' + totalPages + ' 页'
		dom.aiLogsPrevBtn.disabled = page <= 1
		dom.aiLogsNextBtn.disabled = !state.aiLogHasMore

		clearNode(dom.aiLogsTbody)
		if (!list.length) {
			const tr = createEl('tr')
			const td = createEl('td', 'empty-cell', '暂无匹配条件的模型调用日志，在 App 发起 AI 问答、识图或朗读后将实时显示于此')
			td.colSpan = 8
			tr.appendChild(td)
			dom.aiLogsTbody.appendChild(tr)
			return
		}

		list.forEach(function (item) {
			const tr = createEl('tr')
			const kindInfo = AI_KIND_MAP[item.kind] || { label: item.kind, className: 'badge-kind-provider_test' }
			const statusInfo = AI_STATUS_MAP[item.status] || AI_STATUS_MAP.ok

			tr.appendChild(createEl('td', '', formatTime(item.createdAt)))

			const userTd = createEl('td')
			userTd.appendChild(createEl('div', 'cell-main', item.nickname || item.username || '游客'))
			if (item.username && item.nickname && item.username !== item.nickname) {
				userTd.appendChild(createEl('div', 'cell-sub', '@' + item.username))
			}
			tr.appendChild(userTd)

			const kindTd = createEl('td')
			kindTd.appendChild(createEl('span', 'badge ' + kindInfo.className, kindInfo.label))
			tr.appendChild(kindTd)

			const modelTd = createEl('td')
			modelTd.appendChild(createEl('div', 'cell-main', item.model || item.requestedModel || '--'))
			const routeDesc = providerLabel(item.provider) +
				(item.requestedModel && item.model && item.requestedModel !== item.model
					? ' · 原请求 ' + item.requestedModel
					: '')
			modelTd.appendChild(createEl('div', 'cell-sub', routeDesc))
			tr.appendChild(modelTd)

			const statusTd = createEl('td')
			statusTd.appendChild(createEl('span', 'badge ' + statusInfo.className, statusInfo.label))
			tr.appendChild(statusTd)

			const timeTd = createEl('td')
			timeTd.appendChild(createEl('div', 'cell-main', formatMs(item.latencyMs)))
			if (toNumber(item.firstTokenMs, 0) > 0) {
				timeTd.appendChild(createEl('div', 'cell-sub', '首字 ' + formatMs(item.firstTokenMs)))
			}
			tr.appendChild(timeTd)

			const usageTd = createEl('td')
			const usageParts = []
			if (toNumber(item.ragHits, 0) > 0) usageParts.push('RAG ' + item.ragHits + '词条')
			if (toNumber(item.reasoningChars, 0) > 0) usageParts.push('思考 ' + item.reasoningChars + '字')
			if (item.kind === 'tts' && toNumber(item.replyChars, 0) > 0) {
				usageParts.push('音频 ' + Math.round(item.replyChars / 1024) + 'KB')
			} else if (item.kind === 'identify' && toNumber(item.replyChars, 0) > 0) {
				usageParts.push('候选 ' + item.replyChars + '个')
			} else if (toNumber(item.replyChars, 0) > 0) {
				usageParts.push('答复 ' + item.replyChars + '字')
			}
			if (toNumber(item.totalTokens, 0) > 0) usageParts.push('Tokens ' + item.totalTokens)
			usageTd.appendChild(createEl('div', 'cell-sub', usageParts.length ? usageParts.join(' · ') : '--'))
			tr.appendChild(usageTd)

			const summaryTd = createEl('td')
			if (item.summary) summaryTd.appendChild(createEl('div', 'cell-main', item.summary))
			if (item.errorMessage) summaryTd.appendChild(createEl('div', 'cell-error', item.errorMessage))
			if (!item.summary && !item.errorMessage) summaryTd.appendChild(createEl('div', 'cell-sub', '--'))
			tr.appendChild(summaryTd)

			dom.aiLogsTbody.appendChild(tr)
		})
	}

	function renderListError(container, text) {
		if (!container) return
		clearNode(container)
		container.appendChild(createEl('div', 'empty-state', text))
	}

	function renderTableError(tbody, colSpan, text) {
		if (!tbody) return
		clearNode(tbody)
		const tr = createEl('tr')
		const td = createEl('td', 'empty-cell', text)
		td.colSpan = colSpan
		tr.appendChild(td)
		tbody.appendChild(tr)
	}

	function renderTelemetryError(message) {
		const msg = message || '模型运行态加载失败，请点击「刷新数据」重试'
		if (dom.aiRuntimeCacheSub) dom.aiRuntimeCacheSub.textContent = msg
		if (dom.aiRuntimeCircuitBadge) {
			dom.aiRuntimeCircuitBadge.className = 'alert-badge urgent'
			dom.aiRuntimeCircuitBadge.textContent = '获取失败'
		}
		renderListError(dom.aiModelStatsList, msg)
		renderListError(dom.aiKindStatsList, msg)
	}

	async function loadTelemetry() {
		const data = await apiRequest('/api/admin/telemetry')
		renderTelemetry(data)
	}

	async function loadAiLogs() {
		const params = ['page=' + state.aiLogPage, 'pageSize=15']
		if (state.aiLogKind) params.push('kind=' + encodeURIComponent(state.aiLogKind))
		if (state.aiLogStatus) params.push('status=' + encodeURIComponent(state.aiLogStatus))
		const data = await apiRequest('/api/admin/ai-logs?' + params.join('&'))
		renderAiLogs(data)
	}

	async function loadOverview() {
		const data = await apiRequest('/api/admin/overview')
		renderOverview(data)
	}

	async function loadFeedbacks() {
		const query = state.feedbackFilter === 'all'
			? ''
			: '?status=' + encodeURIComponent(state.feedbackFilter)
		const data = await apiRequest('/api/admin/feedbacks' + query)
		renderFeedbacks(unwrapArray(data, ['items', 'list', 'feedbacks']))
	}

	async function loadUsers() {
		const data = await apiRequest('/api/admin/users')
		renderUsers(unwrapArray(data, ['items', 'list', 'users']))
	}

	async function loadInvites() {
		const data = await apiRequest('/api/admin/invites')
		renderInvites(unwrapArray(data, ['items', 'list', 'invites']))
	}

	function buildMonitorTasks() {
		return [
			{ run: loadTelemetry, onError: renderTelemetryError },
			{ run: loadAiLogs, onError: function (msg) { renderTableError(dom.aiLogsTbody, 8, msg) } }
		]
	}

	async function runSettledTasks(tasks, silentToast) {
		const settled = await Promise.allSettled(tasks.map(function (task) { return task.run() }))
		let firstErrMsg = ''
		settled.forEach(function (res, idx) {
			if (res.status !== 'rejected') return
			const error = res.reason || {}
			if (error.status === 401 || error.status === 403) return
			const msg = error.message || '加载后台数据失败，请点击刷新重试'
			tasks[idx].onError(msg)
			if (!firstErrMsg) firstErrMsg = msg
		})
		if (firstErrMsg && !silentToast) {
			showToast(firstErrMsg, 'error')
		}
	}

	async function loadAllDashboardData() {
		if (!state.token || state.loading) return
		state.loading = true
		if (dom.refreshAllBtn) dom.refreshAllBtn.disabled = true
		if (dom.refreshIcon) dom.refreshIcon.classList.add('spinning')

		const tasks = [
			{ run: loadOverview, onError: function (msg) { renderListError(dom.topSpeciesList, msg) } },
			{ run: loadFeedbacks, onError: function (msg) { renderListError(dom.feedbackList, msg) } },
			{ run: loadUsers, onError: function (msg) { renderTableError(dom.usersTbody, 5, msg) } },
			{ run: loadInvites, onError: function (msg) { renderTableError(dom.invitesTbody, 5, msg) } }
		].concat(buildMonitorTasks())

		try {
			await runSettledTasks(tasks, false)
		} finally {
			state.loading = false
			if (dom.refreshAllBtn) dom.refreshAllBtn.disabled = false
			if (dom.refreshIcon) dom.refreshIcon.classList.remove('spinning')
		}
	}

	function bind(el, eventName, handler) {
		if (el) el.addEventListener(eventName, handler)
	}

	function bindEvents() {
		bind(dom.togglePasswordBtn, 'click', togglePasswordVisibility)
		bind(dom.loginForm, 'submit', handleLoginSubmit)

		bind(dom.refreshAllBtn, 'click', function () {
			loadAllDashboardData()
		})

		bind(dom.logoutBtn, 'click', function () {
			setSession('', '')
			showLoginView('')
			showToast('已安全退出管理后台', 'success')
		})

		bind(dom.feedbackFilterTabs, 'click', function (event) {
			const btn = event.target.closest('button[data-status]')
			if (!btn) return
			const nextStatus = btn.getAttribute('data-status') || 'all'
			state.feedbackFilter = nextStatus
			state.expandedFeedbackId = null

			const tabs = dom.feedbackFilterTabs.querySelectorAll('.tab-btn')
			tabs.forEach(function (tab) {
				const active = tab === btn
				tab.classList.toggle('active', active)
				tab.setAttribute('aria-selected', active ? 'true' : 'false')
			})
			loadFeedbacks().catch(function (error) {
				if (error.status !== 401 && error.status !== 403) {
					const msg = error.message || '筛选反馈失败'
					renderListError(dom.feedbackList, msg)
					showToast(msg, 'error')
				}
			})
		})

		bind(dom.opsSubTabs, 'click', function (event) {
			const btn = event.target.closest('button[data-panel]')
			if (!btn) return
			const nextPanel = btn.getAttribute('data-panel') || 'users'
			if (nextPanel === state.opsPanel) return
			state.opsPanel = nextPanel

			const tabs = dom.opsSubTabs.querySelectorAll('.tab-btn')
			tabs.forEach(function (tab) {
				const active = tab === btn
				tab.classList.toggle('active', active)
				tab.setAttribute('aria-selected', active ? 'true' : 'false')
			})

			if (dom.usersPanel) dom.usersPanel.classList.toggle('hidden', nextPanel !== 'users')
			if (dom.invitesPanel) dom.invitesPanel.classList.toggle('hidden', nextPanel !== 'invites')
		})

		bind(dom.aiAutoRefreshBtn, 'click', toggleAutoRefresh)

		function reloadAiLogs(fallbackMsg) {
			loadAiLogs().catch(function (error) {
				if (error.status !== 401 && error.status !== 403) {
					const msg = error.message || fallbackMsg
					renderTableError(dom.aiLogsTbody, 8, msg)
					showToast(msg, 'error')
				}
			})
		}

		bind(dom.aiLogKindTabs, 'click', function (event) {
			const btn = event.target.closest('button[data-kind]')
			if (!btn) return
			const nextKind = btn.getAttribute('data-kind') || ''
			state.aiLogKind = nextKind
			state.aiLogPage = 1

			const tabs = dom.aiLogKindTabs.querySelectorAll('.tab-btn')
			tabs.forEach(function (tab) {
				const active = tab === btn
				tab.classList.toggle('active', active)
				tab.setAttribute('aria-selected', active ? 'true' : 'false')
			})
			reloadAiLogs('筛选调用日志失败')
		})

		bind(dom.aiLogStatusSelect, 'change', function () {
			state.aiLogStatus = dom.aiLogStatusSelect.value || ''
			state.aiLogPage = 1
			reloadAiLogs('筛选调用状态失败')
		})

		bind(dom.aiLogsPrevBtn, 'click', function () {
			if (state.aiLogPage <= 1) return
			state.aiLogPage -= 1
			reloadAiLogs('翻页失败')
		})

		bind(dom.aiLogsNextBtn, 'click', function () {
			if (!state.aiLogHasMore) return
			state.aiLogPage += 1
			reloadAiLogs('翻页失败')
		})
	}

	function bootstrap() {
		restoreSession()
		bindEvents()
		if (state.token) {
			showDashboardView()
			loadAllDashboardData()
		} else {
			showLoginView('')
		}
	}

	bootstrap()
})()
