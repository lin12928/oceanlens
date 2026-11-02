const USERNAME_RE = /^[A-Za-z0-9_.]{4,20}$/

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

module.exports = {
	asString,
	isUsername,
	isPassword,
	hasLetterAndDigit,
	isNickname,
	isBio,
	isSpeciesId
}
