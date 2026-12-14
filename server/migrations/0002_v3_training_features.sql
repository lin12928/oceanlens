-- v3.0 实训高标准新增业务与安全表结构
-- 含：多管理员表、海岸观察点、生态讲解词、观察点收藏、GPS实地打卡、科普专栏、AI问答质检日志。
-- 所有关联子表外键严格使用 ON DELETE RESTRICT ON UPDATE CASCADE，防止静默误删。

CREATE TABLE IF NOT EXISTS admins (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	username TEXT NOT NULL COLLATE NOCASE UNIQUE,
	name TEXT NOT NULL DEFAULT '系统管理员',
	password_hash TEXT NOT NULL,
	password_salt TEXT NOT NULL,
	status INTEGER NOT NULL DEFAULT 1,
	token_version INTEGER NOT NULL DEFAULT 1,
	last_login_at INTEGER,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS coastal_spots (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL UNIQUE,
	category TEXT NOT NULL,
	district TEXT NOT NULL,
	lng REAL NOT NULL,
	lat REAL NOT NULL,
	address TEXT NOT NULL DEFAULT '',
	open_time TEXT NOT NULL DEFAULT '',
	tide_tip TEXT NOT NULL DEFAULT '',
	image TEXT NOT NULL DEFAULT '',
	summary TEXT NOT NULL DEFAULT '',
	description TEXT NOT NULL DEFAULT '',
	biome_key TEXT NOT NULL DEFAULT 'intertidal',
	related_species_json TEXT NOT NULL DEFAULT '[]',
	status INTEGER NOT NULL DEFAULT 1,
	is_recommend INTEGER NOT NULL DEFAULT 0,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_coastal_spots_status_sort ON coastal_spots(status, sort_order ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_coastal_spots_district ON coastal_spots(district);
CREATE INDEX IF NOT EXISTS idx_coastal_spots_category ON coastal_spots(category);

CREATE TABLE IF NOT EXISTS spot_guides (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	spot_id INTEGER NOT NULL REFERENCES coastal_spots(id) ON DELETE RESTRICT ON UPDATE CASCADE,
	title TEXT NOT NULL,
	content TEXT NOT NULL,
	source TEXT NOT NULL DEFAULT '',
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_spot_guides_spot_title ON spot_guides(spot_id, title);
CREATE INDEX IF NOT EXISTS idx_spot_guides_spot_sort ON spot_guides(spot_id, sort_order ASC, id ASC);

CREATE TABLE IF NOT EXISTS spot_favorites (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	actor_key TEXT NOT NULL,
	user_id TEXT NOT NULL DEFAULT '',
	device_id TEXT NOT NULL DEFAULT '',
	spot_id INTEGER NOT NULL REFERENCES coastal_spots(id) ON DELETE RESTRICT ON UPDATE CASCADE,
	created_at INTEGER NOT NULL,
	UNIQUE(actor_key, spot_id)
);

CREATE INDEX IF NOT EXISTS idx_spot_favorites_actor ON spot_favorites(actor_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_spot_favorites_spot ON spot_favorites(spot_id);

CREATE TABLE IF NOT EXISTS checkins (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	actor_key TEXT NOT NULL,
	user_id TEXT NOT NULL DEFAULT '',
	device_id TEXT NOT NULL DEFAULT '',
	nickname TEXT NOT NULL DEFAULT '观海游客',
	spot_id INTEGER NOT NULL REFERENCES coastal_spots(id) ON DELETE RESTRICT ON UPDATE CASCADE,
	lat REAL NOT NULL,
	lng REAL NOT NULL,
	distance_m INTEGER NOT NULL,
	radius_m INTEGER NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkins_actor_created ON checkins(actor_key, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_checkins_spot_created ON checkins(spot_id, created_at DESC);

CREATE TABLE IF NOT EXISTS articles (
	id INTEGER PRIMARY KEY,
	slug TEXT NOT NULL UNIQUE,
	title TEXT NOT NULL,
	subtitle TEXT NOT NULL DEFAULT '',
	category TEXT NOT NULL DEFAULT '海洋科普',
	read_minutes INTEGER NOT NULL DEFAULT 5,
	cover_image TEXT NOT NULL DEFAULT '',
	summary TEXT NOT NULL DEFAULT '',
	sections_json TEXT NOT NULL DEFAULT '[]',
	related_ids_json TEXT NOT NULL DEFAULT '[]',
	status INTEGER NOT NULL DEFAULT 1,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_articles_status_sort ON articles(status, sort_order ASC, id ASC);

CREATE TABLE IF NOT EXISTS ai_chat_logs (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	conversation_id TEXT NOT NULL DEFAULT '',
	user_id TEXT NOT NULL DEFAULT '',
	device_id TEXT NOT NULL DEFAULT '',
	spot_id INTEGER,
	species_id INTEGER,
	question TEXT NOT NULL,
	answer TEXT NOT NULL DEFAULT '',
	provider TEXT NOT NULL DEFAULT '',
	model TEXT NOT NULL DEFAULT '',
	is_bad INTEGER NOT NULL DEFAULT 0,
	bad_reason TEXT NOT NULL DEFAULT '',
	error_msg TEXT NOT NULL DEFAULT '',
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_created ON ai_chat_logs(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_bad ON ai_chat_logs(is_bad, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_spot ON ai_chat_logs(spot_id);
CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_species ON ai_chat_logs(species_id);
