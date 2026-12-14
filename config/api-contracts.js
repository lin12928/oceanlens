/**
 * 全站共享 API 路径契约与标准请求头常量（v3.0 冻结版）。
 * 所有业务模块统一从这里取相对路径，避免字符串拼错与前后端接口漂移。
 */

export const API_HEADERS = {
	DEVICE_ID: 'X-Device-Id',
	REQUEST_ID: 'X-Request-Id',
	AUTHORIZATION: 'Authorization'
}

export const API_CONTRACTS = {
	HEALTH: '/health',
	AUTH: {
		LOGIN: '/auth/login',
		REGISTER: '/auth/register',
		ME: '/auth/me',
		LOGOUT: '/auth/logout',
		CHECK_USERNAME: '/auth/check-username'
	},
	USER: {
		PROFILE: '/user/profile',
		STATS: '/user/stats',
		PASSWORD: '/user/password',
		ACCOUNT: '/user/account'
	},
	FAVORITES: {
		LIST: '/user/favorites',
		CLEAR: '/user/favorites',
		ITEM: (speciesId) => '/user/favorites/' + encodeURIComponent(speciesId)
	},
	RECOGNITIONS: {
		LIST: '/user/recognitions',
		CREATE: '/user/recognitions',
		CLEAR: '/user/recognitions',
		ITEM: (id) => '/user/recognitions/' + encodeURIComponent(id)
	},
	SPECIES: {
		LIST: '/species',
		GROUPS: '/species/groups',
		HOME: '/species/home',
		FEED: '/species/feed',
		DETAIL: (id) => '/species/' + encodeURIComponent(id)
	},
	BIOMES: {
		LIST: '/species/biomes',
		DETAIL: (key) => '/species/biomes/' + encodeURIComponent(key)
	},
	ARTICLES: {
		LIST: '/species/articles',
		DETAIL: (id) => '/species/articles/' + encodeURIComponent(id)
	},
	AI: {
		MODELS: '/ai/models',
		CHAT: '/ai/chat',
		IDENTIFY: '/ai/identify',
		TTS: '/ai/tts',
		WS: '/api/ai/ws',
		PROVIDER_MODELS: '/ai/provider-models',
		PROVIDER_TEST: '/ai/provider-test'
	},
	FEEDBACK: {
		CREATE: '/feedback'
	},
	SPOTS: {
		LIST: '/spots',
		DETAIL: (id) => '/spots/' + encodeURIComponent(id),
		GUIDES: (id) => '/spots/' + encodeURIComponent(id) + '/guides',
		FAVORITE: (id) => '/spots/' + encodeURIComponent(id) + '/favorite'
	},
	CHECKINS: {
		CREATE: '/checkins',
		MINE: '/checkins/mine'
	},
	GEO: {
		COASTAL_CONTEXT: '/geo/coastal-context',
		NEARBY_SPOTS: '/geo/nearby-spots',
		SEARCH: '/geo/search',
		ROUTE: '/geo/route'
	}
}

export default API_CONTRACTS
