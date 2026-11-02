const db = require('../lib/db')
const { readBody, sendOk } = require('../lib/http')
const { requireUser } = require('../lib/auth')
const { CODES, HttpError } = require('../lib/errors')
const { asString, isNickname, isBio } = require('../lib/validate')

async function profile(req, res) {
	const row = requireUser(req)
	const body = await readBody(req)
	const patch = {}

	if (body.nickname !== undefined) {
		const nickname = asString(body.nickname).trim()
		if (!isNickname(nickname)) throw new HttpError(CODES.PARAM, '昵称为 2–12 个字')
		patch.nickname = nickname
	}

	if (body.avatar !== undefined) {
		const avatar = asString(body.avatar)
		if (avatar.length > 500) throw new HttpError(CODES.PARAM, '头像地址过长')
		patch.avatar = avatar
	}

	if (body.bio !== undefined) {
		const bio = asString(body.bio)
		if (!isBio(bio)) throw new HttpError(CODES.PARAM, '个性签名最多 60 个字')
		patch.bio = bio
	}

	const updated = db.updateProfile(row.id, patch)
	sendOk(res, { user: db.toPublicUser(updated) })
}

async function stats(req, res) {
	const row = requireUser(req)
	const joinDays = Math.max(1, Math.ceil((Date.now() - Number(row.created_at)) / 86400000))
	sendOk(res, {
		favoriteCount: db.countFavorites(row.id),
		joinDays,
		lastLoginAt: row.last_login_at || 0,
		recognizeCount: 0
	})
}

module.exports = { profile, stats }
