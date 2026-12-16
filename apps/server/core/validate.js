const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/

function asString(value) {
	return typeof value === 'string' ? value : ''
}

function isUsername(value) {
	return USERNAME_RE.test(asString(value).trim())
}

function isPassword(value) {
	const password = asString(value)
	return password.length >= 6 && password.length <= 20 && !/\s/.test(password)
}

function hasLetterAndDigit(value) {
	const password = asString(value)
	return /[A-Za-z]/.test(password) && /\d/.test(password)
}

function isNickname(value) {
	const length = Array.from(asString(value).trim()).length
	return length >= 2 && length <= 12
}

function isBio(value) {
	return Array.from(asString(value)).length <= 60
}

function isSpeciesId(value) {
	return /^\d{1,6}$/.test(asString(value))
}

function isSpeciesName(value) {
	const length = Array.from(asString(value).trim()).length
	return length >= 1 && length <= 40
}

function isScore(value) {
	return asString(value).length <= 10
}

function isThumb(value) {
	const thumb = asString(value)
	if (!thumb) return true
	return thumb.indexOf('data:image/') === 0 && thumb.length <= 48 * 1024
}

function isClientId(value) {
	const clientId = asString(value)
	return !clientId || clientId.length <= 40
}

module.exports = {
	asString,
	isUsername,
	isPassword,
	hasLetterAndDigit,
	isNickname,
	isBio,
	isSpeciesId,
	isSpeciesName,
	isScore,
	isThumb,
	isClientId
}
