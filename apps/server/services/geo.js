const config = require('../config')
const { CODES, HttpError } = require('../core/errors')

const EARTH_RADIUS_M = 6371000
const DEFAULT_CHECKIN_RADIUS_M = 500

function makeParamError(message, field, fieldMessage) {
	const err = new HttpError(CODES.PARAM, message, 400)
	err.data = null
	if (field) {
		err.errors = [{ field, message: fieldMessage || message }]
	}
	return err
}

/**
 * 解析坐标数值，严格拒绝空串、布尔值、数组、对象、NaN 与 Infinity。
 */
function parseCoordinate(value) {
	if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'object') {
		return Number.NaN
	}
	if (typeof value === 'string' && value.trim() === '') {
		return Number.NaN
	}
	const num = Number(value)
	return Number.isFinite(num) ? num : Number.NaN
}

function isValidLatitude(lat) {
	return Number.isFinite(lat) && lat >= -90 && lat <= 90
}

function isValidLongitude(lng) {
	return Number.isFinite(lng) && lng >= -180 && lng <= 180
}

/**
 * 校验单组经纬度坐标，返回规范化结果与字段级 errors[]。
 */
function validateCoords(rawLat, rawLng) {
	const lat = parseCoordinate(rawLat)
	const lng = parseCoordinate(rawLng)
	const errors = []

	if (!isValidLatitude(lat)) {
		errors.push({ field: 'lat', message: '纬度须为 -90 到 90 之间的有效数字' })
	}
	if (!isValidLongitude(lng)) {
		errors.push({ field: 'lng', message: '经度须为 -180 到 180 之间的有效数字' })
	}

	return {
		valid: errors.length === 0,
		lat,
		lng,
		errors
	}
}

function toRadians(deg) {
	return (deg * Math.PI) / 180
}

/**
 * Haversine 球面大圆距离公式，严格按 (lat1, lng1, lat2, lng2) 顺序传参。
 * 返回四舍五入后的整数米数。
 */
function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
	const p1 = validateCoords(lat1, lng1)
	if (!p1.valid) {
		throw makeParamError('起点经纬度坐标不合法', p1.errors[0].field, p1.errors[0].message)
	}
	const p2 = validateCoords(lat2, lng2)
	if (!p2.valid) {
		throw makeParamError('目标经纬度坐标不合法', p2.errors[0].field, p2.errors[0].message)
	}

	const dLat = toRadians(p2.lat - p1.lat)
	const dLng = toRadians(p2.lng - p1.lng)
	const radLat1 = toRadians(p1.lat)
	const radLat2 = toRadians(p2.lat)

	const sinHalfLat = Math.sin(dLat / 2)
	const sinHalfLng = Math.sin(dLng / 2)
	const rawA =
		sinHalfLat * sinHalfLat +
		Math.cos(radLat1) * Math.cos(radLat2) * sinHalfLng * sinHalfLng
	const a = Math.min(1, Math.max(0, rawA))
	const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
	return Math.round(EARTH_RADIUS_M * c)
}

/**
 * 动态读取当前打卡允许半径（米），优先读取环境变量以便测试与热配置。
 */
function getCheckinRadiusM() {
	const envVal = Number(process.env.CHECKIN_RADIUS_M)
	if (Number.isFinite(envVal) && envVal > 0) {
		return Math.round(envVal)
	}
	const cfgVal = Number(config.CHECKIN_RADIUS_M)
	if (Number.isFinite(cfgVal) && cfgVal > 0) {
		return Math.round(cfgVal)
	}
	return DEFAULT_CHECKIN_RADIUS_M
}

module.exports = {
	EARTH_RADIUS_M,
	DEFAULT_CHECKIN_RADIUS_M,
	parseCoordinate,
	isValidLatitude,
	isValidLongitude,
	validateCoords,
	haversineDistanceMeters,
	haversineMeters: haversineDistanceMeters,
	getCheckinRadiusM
}
