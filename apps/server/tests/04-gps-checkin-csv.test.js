const assert = require('node:assert/strict')
const { test } = require('node:test')
const { randomUUID } = require('node:crypto')
const { startServer, expectJson } = require('./02-security-8-redline.test')

const spotFixture = { name: '海岸算距点', category: '海湾礁石', district: '泉州惠安', lat: 24, lng: 118 }

test('S6 Haversine 按纬度和经度算球面米数', async (t) => {
	await startServer(t)
	const { haversineDistanceMeters } = require('../services/geo')
	assert.equal(haversineDistanceMeters(24, 118, 24, 118), 0)
	assert.equal(haversineDistanceMeters(0, 0, 0, 1), 111195)
	assert.equal(haversineDistanceMeters(60, 0, 60, 1), 55597)
	assert.equal(haversineDistanceMeters(0, 179.9, 0, -179.9), 22239)
})

test('S6 打卡按服务器坐标算距，拒绝超界且保留每次半径快照', async (t) => {
	const { request, adminLogin, db } = await startServer(t)
	const oldRadius = process.env.CHECKIN_RADIUS_M
	t.after(() => {
		if (oldRadius === undefined) delete process.env.CHECKIN_RADIUS_M
		else process.env.CHECKIN_RADIUS_M = oldRadius
	})
	const { token } = await adminLogin()
	const { id: spotId } = await expectJson(await request('POST', '/api/admin/spots', { token, json: spotFixture }), 200)
	const headers = { 'X-Device-Id': randomUUID() }

	process.env.CHECKIN_RADIUS_M = '150'
	const near = await expectJson(await request('POST', '/api/checkins', {
		headers, json: { spotId, lat: 24.001, lng: 118, distance: 99999 }
	}), 200)
	assert.equal(near.spotId, spotId)
	assert.equal(near.distance_m, 111)
	assert.equal(near.radius_m, 150)
	assert.ok(Number.isInteger(near.id) && near.id > 0)

	const farPayload = { spotId, lat: 24.002, lng: 118, distance: 0 }
	const rejected = await request('POST', '/api/checkins', { headers, json: farPayload })
	const rejectedBody = await rejected.json()
	assert.equal(rejected.status, 400, rejectedBody.message)
	assert.equal(rejectedBody.code, 400)
	assert.match(rejectedBody.message, /222.*150/)
	assert.deepEqual(rejectedBody.data, { distance_m: 222, radius_m: 150, within_radius: false })
	const rows = db.prepare('SELECT id, distance_m, radius_m FROM checkins WHERE spot_id = ? ORDER BY id')
	assert.deepEqual(rows.all(spotId).map((row) => ({ ...row })), [{ id: near.id, distance_m: 111, radius_m: 150 }])

	process.env.CHECKIN_RADIUS_M = '250'
	const accepted = await expectJson(await request('POST', '/api/checkins', { headers, json: farPayload }), 200)
	assert.equal(accepted.distance_m, 222)
	assert.equal(accepted.radius_m, 250)
	assert.deepEqual(rows.all(spotId).map((row) => ({ ...row })), [
		{ id: near.id, distance_m: 111, radius_m: 150 },
		{ id: accepted.id, distance_m: 222, radius_m: 250 }
	])
	const mine = await expectJson(await request('GET', '/api/checkins/mine', { headers }), 200)
	assert.equal(mine.total, 2)
	assert.deepEqual(mine.list.map((row) => [row.id, row.radius_m]), [[accepted.id, 250], [near.id, 150]])
})

test('S7 打卡的原始昵称入库，CSV 用 BOM 和单引号安全输出', async (t) => {
	const { request, adminLogin, userLogin, db } = await startServer(t)
	const { token } = await adminLogin()
	const { id: spotId } = await expectJson(await request('POST', '/api/admin/spots', { token, json: spotFixture }), 200)
	const nicknames = ['=1+1', '+1+1', '-1+1', '@文本']
	for (const nickname of nicknames) {
		const user = await userLogin(nickname)
		const saved = await expectJson(await request('POST', '/api/checkins', {
			token: user.token, json: { spotId, lat: spotFixture.lat, lng: spotFixture.lng }
		}), 200)
		assert.equal(db.prepare('SELECT nickname FROM checkins WHERE id = ?').get(saved.id).nickname, nickname)
	}

	const csv = await request('GET', '/api/admin/checkins/export?spotId=' + spotId, { token })
	assert.equal(csv.status, 200)
	assert.match(csv.headers.get('content-type') || '', /^text\/csv\b/i)
	const bytes = Buffer.from(await csv.arrayBuffer())
	assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf])
	const [heading, ...lines] = bytes.subarray(3).toString('utf8').trimEnd().split(/\r?\n/)
	assert.match(heading, /用户昵称/)
	assert.equal(lines.length, nicknames.length)
	for (const nickname of nicknames) {
		assert.equal(lines.filter((line) => line.includes(",'" + nickname + ',')).length, 1)
		assert.equal(lines.some((line) => line.includes(',' + nickname + ',')), false)
	}
})
