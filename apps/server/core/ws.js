const crypto = require('node:crypto')
const { TextDecoder } = require('node:util')

/**
 * 零依赖 RFC 6455 WebSocket 服务端。
 * 只实现本项目用到的能力：握手、文本帧、分片重组、控制帧、心跳与关闭。
 */

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const MAX_MESSAGE_BYTES = 256 * 1024
const HEARTBEAT_INTERVAL = 25000
const IDLE_TIMEOUT = 75000

const connections = new Set()
let heartbeatTimer = null

function rejectHandshake(socket, status, message) {
	if (!socket.destroyed) {
		socket.write(
			'HTTP/1.1 ' + status + ' ' + message + '\r\n' +
			'Connection: close\r\nContent-Length: 0\r\n\r\n'
		)
		socket.destroy()
	}
}

function encodeFrame(opcode, payload) {
	const length = payload.length
	let header
	if (length < 126) {
		header = Buffer.from([0x80 | opcode, length])
	} else if (length < 65536) {
		header = Buffer.alloc(4)
		header[0] = 0x80 | opcode
		header[1] = 126
		header.writeUInt16BE(length, 2)
	} else {
		header = Buffer.alloc(10)
		header[0] = 0x80 | opcode
		header[1] = 127
		header.writeBigUInt64BE(BigInt(length), 2)
	}
	return Buffer.concat([header, payload])
}

class WSConnection {
	constructor(socket, req, id) {
		this.socket = socket
		this.req = req
		this.id = id
		this.closed = false
		this.buffer = Buffer.alloc(0)
		this.fragments = []
		this.fragmentOpcode = 0
		this.fragmentSize = 0
		this.lastActivity = Date.now()
		this.messageHandlers = []
		this.closeHandlers = []

		socket.setNoDelay(true)
		socket.setKeepAlive(true, 15000)
		socket.on('data', (chunk) => this.onData(chunk))
		socket.on('close', () => this.cleanup())
		socket.on('error', () => {
			if (!this.closed) {
				this.closed = true
				socket.destroy()
				this.cleanup()
			}
		})
	}

	onMessage(handler) {
		if (typeof handler === 'function') this.messageHandlers.push(handler)
	}

	onClose(handler) {
		if (typeof handler === 'function') this.closeHandlers.push(handler)
	}

	sendText(text) {
		if (this.closed || this.socket.destroyed) return
		this.lastActivity = Date.now()
		this.socket.write(encodeFrame(0x1, Buffer.from(String(text), 'utf8')))
	}

	sendJson(obj) {
		this.sendText(JSON.stringify(obj))
	}

	ping() {
		if (this.closed || this.socket.destroyed) return
		this.socket.write(encodeFrame(0x9, Buffer.alloc(0)))
	}

	sendCloseFrame(code, reason) {
		const text = Buffer.from(String(reason || ''), 'utf8').slice(0, 123)
		const payload = Buffer.alloc(2 + text.length)
		payload.writeUInt16BE(code, 0)
		text.copy(payload, 2)
		this.socket.write(encodeFrame(0x8, payload))
	}

	close(code = 1000, reason = '') {
		if (this.closed) return
		this.closed = true
		if (!this.socket.destroyed) {
			this.sendCloseFrame(code, reason)
			this.socket.end()
		}
		this.cleanup()
	}

	terminate() {
		if (!this.socket.destroyed) this.socket.destroy()
		this.cleanup()
	}

	cleanup() {
		if (this.cleaned) return
		this.cleaned = true
		this.closed = true
		connections.delete(this)
		for (const handler of this.closeHandlers) {
			try {
				handler()
			} catch (error) {
				console.error('[ws] close handler error:', error)
			}
		}
	}

	onData(chunk) {
		if (this.closed) return
		this.lastActivity = Date.now()
		this.buffer = Buffer.concat([this.buffer, chunk])
		while (this.parseFrame()) {
			if (this.closed) return
		}
	}

	/** 从缓冲区解析一帧；数据不足返回 false，粘包时循环调用 */
	parseFrame() {
		if (this.buffer.length < 2) return false
		const first = this.buffer[0]
		const second = this.buffer[1]
		const fin = (first & 0x80) !== 0
		const rsv = first & 0x70
		const opcode = first & 0x0f
		const masked = (second & 0x80) !== 0
		let length = second & 0x7f
		let offset = 2

		if (rsv !== 0) {
			this.close(1002, 'RSV must be 0')
			return false
		}
		if (!masked) {
			this.close(1002, 'client frame must be masked')
			return false
		}

		if (length === 126) {
			if (this.buffer.length < 4) return false
			length = this.buffer.readUInt16BE(2)
			offset = 4
		} else if (length === 127) {
			if (this.buffer.length < 10) return false
			const bigLength = this.buffer.readBigUInt64BE(2)
			if (bigLength > BigInt(MAX_MESSAGE_BYTES)) {
				this.close(1009, 'message too big')
				return false
			}
			length = Number(bigLength)
			offset = 10
		}

		if (length > MAX_MESSAGE_BYTES) {
			this.close(1009, 'message too big')
			return false
		}
		if (this.buffer.length < offset + 4 + length) return false

		const mask = this.buffer.slice(offset, offset + 4)
		offset += 4
		const payload = Buffer.from(this.buffer.slice(offset, offset + length))
		for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]
		this.buffer = this.buffer.slice(offset + length)

		this.handleFrame(fin, opcode, payload)
		return true
	}

	handleFrame(fin, opcode, payload) {
		// 控制帧：Ping / Pong / Close
		if (opcode >= 0x8) {
			if (!fin || payload.length > 125) {
				this.close(1002, 'invalid control frame')
				return
			}
			if (opcode === 0x9) {
				this.socket.write(encodeFrame(0xa, payload))
				return
			}
			if (opcode === 0xa) return
			if (opcode === 0x8) {
				let code = 1000
				if (payload.length >= 2) code = payload.readUInt16BE(0)
				if (code < 1000 || code > 4999) code = 1000
				this.close(code, '')
				return
			}
			this.close(1002, 'unknown control frame')
			return
		}

		if (opcode === 0x1 || opcode === 0x2) {
			if (this.fragmentOpcode !== 0) {
				this.close(1002, 'unexpected new data frame')
				return
			}
			if (fin) {
				this.deliver(opcode, payload)
			} else {
				this.fragmentOpcode = opcode
				this.fragments = [payload]
				this.fragmentSize = payload.length
			}
			return
		}

		if (opcode === 0x0) {
			if (this.fragmentOpcode === 0) {
				this.close(1002, 'unexpected continuation frame')
				return
			}
			this.fragmentSize += payload.length
			if (this.fragmentSize > MAX_MESSAGE_BYTES) {
				this.close(1009, 'fragmented message too big')
				return
			}
			this.fragments.push(payload)
			if (fin) {
				const full = Buffer.concat(this.fragments)
				const op = this.fragmentOpcode
				this.fragments = []
				this.fragmentOpcode = 0
				this.fragmentSize = 0
				this.deliver(op, full)
			}
			return
		}

		this.close(1002, 'unsupported opcode')
	}

	deliver(opcode, payload) {
		if (opcode === 0x2) {
			this.close(1003, 'binary frames not supported')
			return
		}
		let text
		try {
			text = new TextDecoder('utf-8', { fatal: true }).decode(payload)
		} catch (error) {
			this.close(1007, 'invalid utf-8')
			return
		}
		for (const handler of this.messageHandlers) {
			try {
				handler(text)
			} catch (error) {
				console.error('[ws] message handler error:', error)
			}
		}
	}
}

/**
 * 处理 HTTP Upgrade：校验握手、写 101、注册连接并回调业务层。
 * 返回 WSConnection；握手失败返回 null。
 */
function handleUpgrade(req, socket, head, onConnection) {
	const upgrade = String(req.headers.upgrade || '').toLowerCase()
	const key = String(req.headers['sec-websocket-key'] || '').trim()
	const version = String(req.headers['sec-websocket-version'] || '13').trim()

	if (req.method !== 'GET' || upgrade !== 'websocket' || !key) {
		rejectHandshake(socket, 400, 'Bad Request')
		return null
	}
	if (version !== '13') {
		rejectHandshake(socket, 426, 'Upgrade Required')
		return null
	}

	const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64')
	socket.write(
		'HTTP/1.1 101 Switching Protocols\r\n' +
		'Upgrade: websocket\r\n' +
		'Connection: Upgrade\r\n' +
		'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
	)

	const connection = new WSConnection(socket, req, 'ws_' + crypto.randomBytes(6).toString('hex'))
	connections.add(connection)
	ensureHeartbeat()

	if (typeof onConnection === 'function') {
		try {
			onConnection(connection, req)
		} catch (error) {
			console.error('[ws] connection handler error:', error)
			connection.close(1011, 'server error')
		}
	}

	// 客户端可能在 101 响应后立刻发帧，和握手同包到达；业务回调注册后再喂给解析器
	if (head && head.length) connection.onData(head)
	return connection
}

/** 每 25 秒巡检：75 秒无收发的连接发 Ping，彻底无响应则关闭 */
function ensureHeartbeat() {
	if (heartbeatTimer) return
	heartbeatTimer = setInterval(() => {
		const now = Date.now()
		for (const connection of Array.from(connections)) {
			if (connection.closed) {
				connections.delete(connection)
				continue
			}
			const idle = now - connection.lastActivity
			if (idle > IDLE_TIMEOUT) {
				connection.close(1001, 'idle timeout')
			} else if (idle > HEARTBEAT_INTERVAL) {
				connection.ping()
			}
		}
	}, HEARTBEAT_INTERVAL)
	if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref()
}

function closeAll(code = 1001, reason = 'server shutting down') {
	for (const connection of Array.from(connections)) {
		connection.close(code, reason)
	}
	connections.clear()
	if (heartbeatTimer) {
		clearInterval(heartbeatTimer)
		heartbeatTimer = null
	}
}

function connectionCount() {
	return connections.size
}

module.exports = {
	handleUpgrade,
	closeAll,
	connectionCount,
	MAX_MESSAGE_BYTES
}
