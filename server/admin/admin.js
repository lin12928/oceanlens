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
		expandedFeedbackId: null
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
		invitesTbody: document.getElementById('invites-tbody')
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

		const response = await window.fetch(path, {
			method: opts.method || 'GET',
			headers: headers,
			body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
		})

		let payload = null
		const contentType = response.headers.get('content-type') || ''
		if (contentType.indexOf('application/json') !== -1) {
			try {
				payload = await response.json()
			} catch (_) {
				payload = null
			}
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

	async function loadAllDashboardData() {
		if (!state.token || state.loading) return
		state.loading = true
		dom.refreshAllBtn.disabled = true
		dom.refreshIcon.classList.add('spinning')

		try {
			await Promise.all([
				loadOverview(),
				loadFeedbacks(),
				loadUsers(),
				loadInvites()
			])
		} catch (error) {
			if (error.status !== 401 && error.status !== 403) {
				showToast(error.message || '加载后台数据失败，请点击刷新重试', 'error')
			}
		} finally {
			state.loading = false
			dom.refreshAllBtn.disabled = false
			dom.refreshIcon.classList.remove('spinning')
		}
	}

	function bindEvents() {
		dom.togglePasswordBtn.addEventListener('click', togglePasswordVisibility)
		dom.loginForm.addEventListener('submit', handleLoginSubmit)

		dom.refreshAllBtn.addEventListener('click', function () {
			loadAllDashboardData()
		})

		dom.logoutBtn.addEventListener('click', function () {
			setSession('', '')
			showLoginView('')
			showToast('已安全退出管理后台', 'success')
		})

		dom.feedbackFilterTabs.addEventListener('click', function (event) {
			const btn = event.target.closest('button[data-status]')
			if (!btn) return
			const nextStatus = btn.getAttribute('data-status') || 'all'
			if (nextStatus === state.feedbackFilter) return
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
					showToast(error.message || '筛选反馈失败', 'error')
				}
			})
		})

		dom.opsSubTabs.addEventListener('click', function (event) {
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

			dom.usersPanel.classList.toggle('hidden', nextPanel !== 'users')
			dom.invitesPanel.classList.toggle('hidden', nextPanel !== 'invites')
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
