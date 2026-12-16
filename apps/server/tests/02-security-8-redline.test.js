const assert = require('node:assert/strict')
const { test } = require('node:test')
const { randomBytes, randomUUID, scryptSync } = require('node:crypto')
const { mkdtempSync, rmSync } = require('node:fs')
const { once } = require('node:events')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

// 所有 HTTP 套件走真实路由，数据库和上传目录仅存于当次用例的临时目录。
async function startServer(t, { uploadMaxMb = 5 } = {}) {
	const directory = mkdtempSync(join(tmpdir(), 'oceanlens-wp18f-'))
	const uploadDirectory = join(directory, 'uploads')
	const dbPath = join(directory, 'app.db')
	const adminPassword = randomBytes(16).toString('hex')
	const env = {
		DATA_DIR: directory,
		DB_PATH: dbPath,
		AUTH_SECRET: randomBytes(32).toString('hex'),
		PUBLIC_DIR: '',
		BAIDU_API_KEY: '',
		BAIDU_SECRET_KEY: '',
		LLM_API_KEY: '',
		LLM_FALLBACK_API_KEY: '',
		VISION_API_KEY: ''
	}
	const previousEnv = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]))
	Object.assign(process.env, env)
	let server
	let database
	let config
	let previousConfig
	t.after(async () => {
		try {
			if (server?.listening) {
				await new Promise((resolve, reject) => {
					server.close((error) => error ? reject(error) : resolve())
					server.closeAllConnections()
				})
			}
		} finally {
			try {
				database?.close()
			} finally {
				if (config && previousConfig) Object.assign(config, previousConfig)
				for (const [key, value] of Object.entries(previousEnv)) {
					if (value === undefined) delete process.env[key]
					else process.env[key] = value
				}
				rmSync(directory, { recursive: true, force: true })
			}
		}
	})

	config = require('../config')
	const settings = {
		DATA_DIR: directory,
		DB_PATH: dbPath,
		ADMIN_USER: 'qa_admin',
		ADMIN_PASS: adminPassword,
		UPLOAD_DIR: uploadDirectory,
		UPLOAD_MAX_MB: uploadMaxMb
	}
	previousConfig = Object.fromEntries(Object.keys(settings).map((key) => [key, config[key]]))
	Object.assign(config, settings)
	database = require('../core/db')
	const db = database.init(dbPath)
	const { createServer, registerRoutes } = require('../index')
	registerRoutes()
	server = createServer()
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const baseUrl = 'http://127.0.0.1:' + server.address().port

	async function request(method, path, { token, json, form, headers = {} } = {}) {
		const requestHeaders = new Headers(headers)
		if (token) requestHeaders.set('Authorization', 'Bearer ' + token)
		if (json !== undefined) requestHeaders.set('Content-Type', 'application/json')
		return fetch(baseUrl + path, {
			method,
			headers: requestHeaders,
			body: json === undefined ? form : JSON.stringify(json),
			signal: AbortSignal.timeout(8000)
		})
	}

	async function adminLogin() {
		return expectJson(await request('POST', '/api/admin/login', {
			json: { username: settings.ADMIN_USER, password: adminPassword }
		}), 200)
	}

	async function userLogin(nickname = '观海同学', loginPassword = '9Qa' + randomBytes(8).toString('hex')) {
		const username = 'qa_' + randomBytes(6).toString('hex')
		const user = database.createUser({ username, password: loginPassword, nickname, studentId: username })
		const session = await expectJson(await request('POST', '/api/auth/login', {
			json: { username, password: loginPassword }
		}), 200)
		assert.equal(session.user.id, user.id)
		return session
	}

	return { request, adminLogin, userLogin, db, uploadDirectory }
}

async function expectJson(response, status) {
	const body = await response.json()
	assert.equal(response.status, status, response.url + ' ' + String(body.message))
	assert.equal(typeof body.message, 'string')
	assert.ok(body.message.length > 0)
	assert.equal(typeof body.code, 'number')
	assert.ok(Object.hasOwn(body, 'data'))
	if (status === 200) {
		assert.equal(body.code, 0)
		assert.equal(body.message, 'ok')
	} else {
		// v2 认证仍使用旧业务码，v3 新增接口由调用方另外核对标准业务码。
		assert.notEqual(body.code, 0)
	}
	return body.data
}

function assertNoPasswordFields(value) {
	if (value === null || typeof value !== 'object') return
	for (const [key, nested] of Object.entries(value)) {
		assert.doesNotMatch(key, /^password(?:_?(?:hash|salt))?$/i)
		assertNoPasswordFields(nested)
	}
}

function registerSecurityTests() {
	test('S1 管理端按身份返回 401/403，停用后旧会话失效', async (t) => {
		const { request, adminLogin, userLogin, db } = await startServer(t)
		const { token: userToken } = await userLogin()
		const { token, admin } = await adminLogin()
		for (const route of ['/api/admin/me', '/api/admin/spots', '/api/admin/chat-logs']) {
			await expectJson(await request('GET', route), 401)
			await expectJson(await request('GET', route, { token: userToken }), 403)
			await expectJson(await request('GET', route, { token }), 200)
		}
		const result = db.prepare('UPDATE admins SET status = ? WHERE id = ?').run(0, admin.id)
		assert.equal(result.changes, 1)
		await expectJson(await request('GET', '/api/admin/me', { token }), 401)
		await expectJson(await request('GET', '/api/admin/spots', { token }), 401)
	})

	test('S2 管理员和普通用户的 scrypt 哈希与盐只在 SQLite 中', async (t) => {
		const { request, adminLogin, userLogin, db } = await startServer(t)
		const admin = await adminLogin()
		const plain = '9Qa' + randomBytes(8).toString('hex')
		const first = await userLogin('第一位', plain)
		const second = await userLogin('第二位', plain)
		const query = db.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?')
		const firstRow = query.get(first.user.id)
		const secondRow = query.get(second.user.id)
		const adminRow = db.prepare('SELECT password_hash, password_salt FROM admins WHERE id = ?').get(admin.admin.id)
		for (const row of [firstRow, secondRow, adminRow]) {
			assert.match(row.password_salt, /^[0-9a-f]{32}$/)
			assert.match(row.password_hash, /^[0-9a-f]{128}$/)
		}
		assert.notEqual(firstRow.password_salt, secondRow.password_salt)
		assert.notEqual(firstRow.password_hash, secondRow.password_hash)
		assert.equal(firstRow.password_hash === scryptSync(plain, firstRow.password_salt, 64).toString('hex'), true)
		assert.equal(secondRow.password_hash === scryptSync(plain, secondRow.password_salt, 64).toString('hex'), true)
		const adminPlain = require('../config').ADMIN_PASS
		assert.equal(adminRow.password_hash === scryptSync(adminPlain, adminRow.password_salt, 64).toString('hex'), true)
		assertNoPasswordFields(admin)
		assertNoPasswordFields(first)
		assertNoPasswordFields(await expectJson(await request('GET', '/api/admin/me', { token: admin.token }), 200))
		assertNoPasswordFields(await expectJson(await request('GET', '/api/auth/me', { token: first.token }), 200))
	})

	test('S4 搜索参数保留普通引号文本并精确返回对应的记录', async (t) => {
		const { request, adminLogin, userLogin } = await startServer(t)
		const { token } = await adminLogin()
		const { user } = await userLogin("O'Brien")
		await userLogin('另一位同学')
		const keyword = encodeURIComponent("O'Brien")
		const data = await expectJson(await request('GET', '/api/admin/users?keyword=' + keyword, { token }), 200)
		assert.equal(data.total, 1)
		assert.deepEqual(data.list.map((item) => item.id), [user.id])
	})

	test('S8 普通用户仅可更新资料白名单，停用后保留读权限', async (t) => {
		const { request, adminLogin, userLogin, db } = await startServer(t)
		const adminSession = await adminLogin()
		const { token, user } = await userLogin()
		const rowForUser = db.prepare('SELECT nickname, status, username, token_version FROM users WHERE id = ?')
		const before = rowForUser.get(user.id)
		await expectJson(await request('PATCH', '/api/user/profile', {
			token, json: { nickname: '新昵称', status: 0, username: 'other_name', token_version: 99 }
		}), 200)
		assert.deepEqual({ ...rowForUser.get(user.id) }, { ...before, nickname: '新昵称' })
		await expectJson(await request('PATCH', '/api/admin/users/' + user.id + '/status', {
			token: adminSession.token, json: { status: 0 }
		}), 200)
		await expectJson(await request('PATCH', '/api/user/profile', { token, json: { nickname: '被拒绝' } }), 403)
		const read = await expectJson(await request('GET', '/api/auth/me', { token }), 200)
		assert.equal(read.user.id, user.id)
		assert.deepEqual({ ...rowForUser.get(user.id) }, { ...before, nickname: '新昵称', status: 0 })
	})

	test('S8 成功、拒绝和未知路由均带安全头及请求 ID', async (t) => {
		const { request } = await startServer(t)
		const requestId = randomUUID()
		const cases = [
			['/api/health', 200, requestId],
			['/api/admin/me', 401],
			['/api/qa-missing', 404]
		]
		for (const [path, status, suppliedId] of cases) {
			const response = await request('GET', path, { headers: suppliedId ? { 'X-Request-Id': suppliedId } : {} })
			await expectJson(response, status)
			const actualId = response.headers.get('x-request-id')
			if (suppliedId) assert.equal(actualId, suppliedId)
			else assert.match(actualId || '', /^[0-9a-f-]{36}$/i)
			assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
			assert.equal(response.headers.get('x-frame-options'), 'DENY')
			assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
		}
	})

	test('管理员登录错误达到限额后返回 429', async (t) => {
		const { request } = await startServer(t)
		for (let attempt = 0; attempt < 6; attempt += 1) {
			await expectJson(await request('POST', '/api/admin/login', {
				json: { username: 'qa_unknown', password: randomBytes(16).toString('hex') }
			}), attempt < 5 ? 401 : 429)
		}
	})
}

if (require.main === module) registerSecurityTests()

module.exports = { startServer, expectJson }
