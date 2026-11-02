const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ROOT = __dirname
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data')
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })

const SECRET_FILE = path.join(DATA_DIR, 'secret.key')

function loadSecret() {
	if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET
	if (fs.existsSync(SECRET_FILE)) {
		const saved = fs.readFileSync(SECRET_FILE, 'utf8').trim()
		if (saved) return saved
	}
	const secret = crypto.randomBytes(32).toString('hex')
	fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 })
	return secret
}

const originList = (process.env.CORS_ORIGINS ||
	'http://127.0.0.1:5180,http://localhost:5180,http://127.0.0.1:8080,http://localhost:8080')
	.split(',')
	.map((item) => item.trim())
	.filter(Boolean)

module.exports = {
	ROOT,
	DATA_DIR,
	DB_PATH: process.env.DB_PATH || path.join(DATA_DIR, 'app.db'),
	PORT: Number(process.env.PORT) || 3000,
	HOST: process.env.HOST || '127.0.0.1',
	TOKEN_TTL: Number(process.env.AUTH_TTL) || 7 * 24 * 60 * 60 * 1000,
	SECRET: loadSecret(),
	CORS_ORIGINS: originList,
	VERSION: '1.0.0'
}
