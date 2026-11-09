const db = require('../lib/db')
const rate = require('../lib/rate-limit')
const { readBody, sendOk } = require('../lib/http')
const { requireUser } = require('../lib/auth')
const { CODES, HttpError } = require('../lib/errors')
const { hashPassword, verifyPassword } = require('../lib/password')
const {
	asString,
	isNickname,
	isBio,
	isPassword,
	hasLetterAndDigit
} = require('../lib/validate')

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
		recognizeCount: db.countRecognitions(row.id)
	})
}

async function password(req, res) {
	const row = requireUser(req)
	const body = await readBody(req)
	const oldPassword = asString(body.oldPassword)
	const newPassword = asString(body.newPassword)

	if (!oldPassword) {
		throw new HttpError(CODES.PARAM, '请输入当前密码')
	}
	if (!isPassword(newPassword) || !hasLetterAndDigit(newPassword)) {
		throw new HttpError(CODES.PARAM, '新密码为 6–20 位，且同时包含字母和数字')
	}
	if (oldPassword === newPassword) {
		throw new HttpError(CODES.PARAM, '新密码不能与当前密码相同')
	}

	const key = 'pwd:' + row.id
	if (rate.tooMany(key, 5, 60 * 1000)) {
		throw new HttpError(CODES.RATE_LIMIT, '操作太频繁，请稍后再试', 429)
	}

	if (!verifyPassword(oldPassword, row.password_salt, row.password_hash)) {
		rate.record(key)
		throw new HttpError(CODES.BAD_CREDENTIALS, '当前密码不正确')
	}

	rate.reset(key)
	const { salt, hash } = hashPassword(newPassword)
	db.updatePassword(row.id, salt, hash)
	db.bumpTokenVersion(row.id)
	sendOk(res, { changed: true })
}

/**
 * 注销账号：验密后删除用户、收藏与识别历史。
 * 演示账号删掉后立即重建，避免答辩前误删无法登录；旧 token 仍然失效。
 */
async function deleteAccount(req, res) {
	const row = requireUser(req)
	const key = 'del-account:' + row.id
	if (rate.tooMany(key, 5, 60 * 1000)) {
		throw new HttpError(CODES.RATE_LIMIT, '操作太频繁，请稍后再试', 429)
	}

	const body = await readBody(req)
	const password = asString(body.password)
	if (!password) {
		throw new HttpError(CODES.PARAM, '请输入密码')
	}
	if (!verifyPassword(password, row.password_salt, row.password_hash)) {
		rate.record(key)
		throw new HttpError(CODES.BAD_CREDENTIALS, '密码不正确', 400)
	}

	rate.reset(key)
	if (row.username === db.DEMO_USERNAME) {
		db.resetDemoAccount(row)
	} else {
		db.deleteAccount(row.id)
	}
	sendOk(res, { deleted: true })
}

module.exports = { profile, stats, password, deleteAccount }
