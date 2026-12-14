-- v3.0 基线表结构（兼容 v2.6.0 已有全部核心业务表）
-- 任何表结构变更严禁直接修改本文件，请新增后续编号迁移脚本。

CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	username TEXT NOT NULL COLLATE NOCASE UNIQUE,
	nickname TEXT NOT NULL,
	student_id TEXT NOT NULL DEFAULT '',
	avatar TEXT NOT NULL DEFAULT '',
	bio TEXT NOT NULL DEFAULT '',
	password_hash TEXT NOT NULL,
	password_salt TEXT NOT NULL,
	token_version INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS favorites (
	user_id TEXT NOT NULL,
	species_id TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	PRIMARY KEY (user_id, species_id),
	FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_favorites_user ON favorites(user_id);

CREATE TABLE IF NOT EXISTS recognitions (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	species_id TEXT,
	species_name TEXT NOT NULL,
	score TEXT NOT NULL DEFAULT '',
	thumb TEXT NOT NULL DEFAULT '',
	client_id TEXT,
	created_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_recognitions_user ON recognitions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS species_groups (
	key TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	sort_order INTEGER NOT NULL,
	icon TEXT NOT NULL,
	emoji TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS species (
	id INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	aliases_json TEXT NOT NULL,
	latin_name TEXT NOT NULL,
	en_name TEXT NOT NULL,
	group_key TEXT NOT NULL,
	group_name TEXT NOT NULL,
	is_local INTEGER NOT NULL DEFAULT 0,
	iucn_code TEXT NOT NULL,
	iucn_label TEXT NOT NULL,
	summary TEXT NOT NULL,
	detail_json TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_species_group ON species(group_key);
CREATE INDEX IF NOT EXISTS idx_species_local ON species(is_local);
CREATE INDEX IF NOT EXISTS idx_species_iucn ON species(iucn_code);

CREATE TABLE IF NOT EXISTS feedbacks (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT,
	type TEXT NOT NULL DEFAULT 'other',
	content TEXT NOT NULL,
	contact TEXT NOT NULL DEFAULT '',
	client_ip TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'pending',
	admin_reply TEXT NOT NULL DEFAULT '',
	handled_at INTEGER,
	created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invite_codes (
	code TEXT PRIMARY KEY,
	batch TEXT NOT NULL DEFAULT 'batch1',
	max_uses INTEGER NOT NULL DEFAULT 1,
	used_count INTEGER NOT NULL DEFAULT 0,
	used_by TEXT NOT NULL DEFAULT '',
	used_at INTEGER,
	created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_call_logs (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	kind TEXT NOT NULL,
	user_id TEXT NOT NULL DEFAULT '',
	provider TEXT NOT NULL DEFAULT '',
	requested_model TEXT NOT NULL DEFAULT '',
	model TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'ok',
	latency_ms INTEGER NOT NULL DEFAULT 0,
	first_token_ms INTEGER NOT NULL DEFAULT 0,
	prompt_tokens INTEGER NOT NULL DEFAULT 0,
	completion_tokens INTEGER NOT NULL DEFAULT 0,
	total_tokens INTEGER NOT NULL DEFAULT 0,
	reasoning_chars INTEGER NOT NULL DEFAULT 0,
	reply_chars INTEGER NOT NULL DEFAULT 0,
	rag_hits INTEGER NOT NULL DEFAULT 0,
	fallback_used INTEGER NOT NULL DEFAULT 0,
	cache_hit INTEGER NOT NULL DEFAULT 0,
	summary TEXT NOT NULL DEFAULT '',
	error_message TEXT NOT NULL DEFAULT '',
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_call_logs_created ON ai_call_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_call_logs_kind ON ai_call_logs(kind, created_at DESC);
