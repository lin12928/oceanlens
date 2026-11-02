/**
 * 用 Chrome DevTools Protocol 生成三张验收截图。
 *
 * 前置：H5 开发服务器已在 http://127.0.0.1:5180 运行。
 * 运行：node tools/screenshot.mjs
 *
 * 只用 Node 内置能力（fetch / WebSocket / child_process），不装额外依赖。
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = Number(process.env.CDP_PORT || 9333)
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:5180'
const OUT_DIR = path.resolve('docs/screenshots')

const sleep = (ms) => delay(ms)

async function waitForDebugger() {
	for (let i = 0; i < 80; i++) {
		try {
			const response = await fetch(`http://127.0.0.1:${PORT}/json/version`)
			if (response.ok) return
		} catch (e) {}
		await sleep(200)
	}
	throw new Error('Chrome 调试端口未就绪')
}

async function createTab(url) {
	const response = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, {
		method: 'PUT'
	})
	if (!response.ok) throw new Error('创建标签页失败: HTTP ' + response.status)
	return response.json()
}

class Cdp {
	constructor(wsUrl) {
		this.ws = new WebSocket(wsUrl)
		this.seq = 0
		this.pending = new Map()
	}

	async open() {
		await new Promise((resolve, reject) => {
			this.ws.onopen = resolve
			this.ws.onerror = reject
		})
		this.ws.onmessage = (event) => {
			const message = JSON.parse(event.data)
			if (message.id && this.pending.has(message.id)) {
				const task = this.pending.get(message.id)
				this.pending.delete(message.id)
				if (message.error) task.reject(new Error(JSON.stringify(message.error)))
				else task.resolve(message.result)
			}
		}
	}

	send(method, params = {}) {
		const id = ++this.seq
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject })
			this.ws.send(JSON.stringify({ id, method, params }))
		})
	}

	close() {
		this.ws.close()
	}
}

async function evaluate(cdp, expression) {
	const result = await cdp.send('Runtime.evaluate', {
		expression,
		returnByValue: true,
		awaitPromise: true
	})
	if (result.exceptionDetails) {
		throw new Error('页面执行失败: ' + JSON.stringify(result.exceptionDetails))
	}
	return result.result ? result.result.value : undefined
}

async function navigate(cdp, hash) {
	await cdp.send('Page.navigate', { url: `${APP_URL}/#${hash}` })
	await sleep(2600)
}

async function shot(cdp, name) {
	const { data } = await cdp.send('Page.captureScreenshot', {
		format: 'png',
		fromSurface: true,
		captureBeyondViewport: false
	})
	const file = path.join(OUT_DIR, name)
	fs.writeFileSync(file, Buffer.from(data, 'base64'))
	console.log('已生成:', file)
}

async function fillByIndex(cdp, index, text) {
	await evaluate(cdp, `(() => {
		const inputs = document.querySelectorAll('input')
		if (!inputs[${index}]) throw new Error('找不到第 ${index} 个输入框')
		inputs[${index}].focus()
		inputs[${index}].value = ''
		return true
	})()`)
	await cdp.send('Input.insertText', { text })
	await sleep(300)
}

async function main() {
	if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true })

	const userDataDir = path.join(os.tmpdir(), 'cxk-screenshot-' + Date.now())

	const chrome = spawn(CHROME, [
		'--headless=new',
		'--disable-gpu',
		`--remote-debugging-port=${PORT}`,
		`--user-data-dir=${userDataDir}`,
		'--no-first-run',
		'--no-default-browser-check',
		'--hide-scrollbars',
		'--force-device-scale-factor=1',
		'about:blank'
	], { stdio: 'ignore' })

	try {
		await waitForDebugger()
		const tab = await createTab('about:blank')
		const cdp = new Cdp(tab.webSocketDebuggerUrl)
		await cdp.open()

		await cdp.send('Page.enable')
		await cdp.send('Runtime.enable')
		await cdp.send('Emulation.setDeviceMetricsOverride', {
			width: 390,
			height: 844,
			deviceScaleFactor: 2,
			mobile: true,
			screenWidth: 390,
			screenHeight: 844
		})
		await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

		// 1. 个人中心（未登录）：清掉本地会话后重载
		await navigate(cdp, '/pages/profile/profile')
		await evaluate(cdp, 'localStorage.clear(); location.reload(); true')
		await sleep(3200)
		await shot(cdp, '个人中心-未登录.png')

		// 2. 登录页：空表单
		await navigate(cdp, '/pages/login/login')
		await shot(cdp, '登录页.png')

		// 3. 个人中心（已登录）：真实填写演示账号并点击登录
		await navigate(cdp, '/pages/login/login')
		await fillByIndex(cdp, 0, '2502580009')
		await fillByIndex(cdp, 1, 'cxk123456')
		await evaluate(cdp, `(() => {
			const button = document.querySelector('.submit-btn')
			if (!button) throw new Error('找不到登录按钮')
			button.click()
			return true
		})()`)
		await sleep(2600)
		await navigate(cdp, '/pages/profile/profile')
		await sleep(800)
		await shot(cdp, '个人中心-已登录.png')

		if (process.env.SHOT_REGISTER === '1') {
			await navigate(cdp, '/pages/register/register')
			const { data } = await cdp.send('Page.captureScreenshot', {
				format: 'png',
				fromSurface: true,
				captureBeyondViewport: false
			})
			const preview = path.join(os.tmpdir(), 'cxk-register-preview.png')
			fs.writeFileSync(preview, Buffer.from(data, 'base64'))
			console.log('注册页预览:', preview)
		}

		const hash = await evaluate(cdp, 'location.hash')
		const token = await evaluate(cdp, `localStorage.getItem('auth_token') || ''`)
		console.log('当前路由:', hash)
		console.log('登录态 token:', token ? '已写入' : '未写入')
		cdp.close()
	} finally {
		if (process.platform === 'win32') {
			// Chrome 的子进程会被系统托管，launcher 的 PID 可能已经退出，
			// 先按 PID 杀树，再按本次专用的 user-data-dir 兜底清理
			spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' })
			const psCommand = `Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*${userDataDir}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`
			spawnSync('powershell.exe', ['-NoProfile', '-Command', psCommand], { stdio: 'ignore' })
			try {
				fs.rmSync(userDataDir, { recursive: true, force: true })
			} catch (e) {}
		} else {
			chrome.kill()
		}
	}
}

main().catch((error) => {
	console.error(error)
	process.exitCode = 1
})
