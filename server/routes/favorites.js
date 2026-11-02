const db = require('../lib/db')
const { sendOk } = require('../lib/http')
const { requireUser } = require('../lib/auth')
const { CODES, HttpError } = require('../lib/errors')
const { isSpeciesId } = require('../lib/validate')

async function list(req, res) {
	const row = requireUser(req)
	sendOk(res, { ids: db.listFavorites(row.id) })
}

async function add(req, res, ctx) {
	const row = requireUser(req)
	const speciesId = ctx.params.speciesId
	if (!isSpeciesId(speciesId)) throw new HttpError(CODES.PARAM, '物种 ID 不正确')
	db.addFavorite(row.id, speciesId)
	sendOk(res, { favorited: true, ids: db.listFavorites(row.id) })
}

async function remove(req, res, ctx) {
	const row = requireUser(req)
	const speciesId = ctx.params.speciesId
	if (!isSpeciesId(speciesId)) throw new HttpError(CODES.PARAM, '物种 ID 不正确')
	db.removeFavorite(row.id, speciesId)
	sendOk(res, { favorited: false, ids: db.listFavorites(row.id) })
}

module.exports = { list, add, remove }
