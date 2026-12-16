-- 观海识物 OceanLens · 16 张核心 SQLite 表结构与行数快速核对脚本
-- 可在 DBeaver / sqlite3 CLI 直接执行，或配合 `npm run db:verify` 自动校验

SELECT name AS table_name
FROM sqlite_master
WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
ORDER BY name;

SELECT 'schema_migrations' AS tbl, COUNT(*) AS row_count FROM schema_migrations
UNION ALL SELECT 'admins', COUNT(*) FROM admins
UNION ALL SELECT 'users', COUNT(*) FROM users
UNION ALL SELECT 'species_groups', COUNT(*) FROM species_groups
UNION ALL SELECT 'species', COUNT(*) FROM species
UNION ALL SELECT 'articles', COUNT(*) FROM articles
UNION ALL SELECT 'coastal_spots', COUNT(*) FROM coastal_spots
UNION ALL SELECT 'spot_guides', COUNT(*) FROM spot_guides
UNION ALL SELECT 'checkins', COUNT(*) FROM checkins
UNION ALL SELECT 'spot_favorites', COUNT(*) FROM spot_favorites
UNION ALL SELECT 'favorites', COUNT(*) FROM favorites
UNION ALL SELECT 'recognitions', COUNT(*) FROM recognitions
UNION ALL SELECT 'feedbacks', COUNT(*) FROM feedbacks
UNION ALL SELECT 'invite_codes', COUNT(*) FROM invite_codes
UNION ALL SELECT 'ai_call_logs', COUNT(*) FROM ai_call_logs
UNION ALL SELECT 'ai_chat_logs', COUNT(*) FROM ai_chat_logs;
