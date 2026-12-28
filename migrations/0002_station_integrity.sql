-- 驿站完整性与安全加固（幂等；ALTER ADD COLUMN 由 scripts/apply-d1-migrations.py 先查 PRAGMA 跳过已存在列）
-- 注意：ALTER TABLE ADD COLUMN 非 IF NOT EXISTS，请勿绕过执行器手工重复执行。

CREATE TABLE IF NOT EXISTS yz_auth_codes (
  email TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS yz_rate_limits (
  bucket TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS yz_daily_limits (
  owner TEXT NOT NULL,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner, kind, day)
);

CREATE TABLE IF NOT EXISTS yz_pick_claims (
  email TEXT NOT NULL,
  lost_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (email, lost_id)
);

CREATE INDEX IF NOT EXISTS yz_pick_claims_email_day ON yz_pick_claims(email, day);
CREATE INDEX IF NOT EXISTS yz_letters_to_sent ON yz_letters(to_email, sent_at);
CREATE INDEX IF NOT EXISTS yz_letters_from_sent ON yz_letters(from_email, sent_at);

ALTER TABLE yz_players ADD COLUMN sent_day TEXT NOT NULL DEFAULT '';
ALTER TABLE yz_players ADD COLUMN sent_count INTEGER NOT NULL DEFAULT 0;
