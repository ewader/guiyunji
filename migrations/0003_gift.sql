-- 第二期：随信寄山居小礼与资产流水表
-- 注意：ALTER ADD COLUMN 由 scripts/apply-d1-migrations.py 查 PRAGMA 跳过已存在列，请勿绕过执行器手工重复执行

ALTER TABLE yz_letters ADD COLUMN gift TEXT;
ALTER TABLE yz_letters ADD COLUMN gift_state TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS gyj_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  kind TEXT NOT NULL,
  item TEXT NOT NULL DEFAULT '',
  delta INTEGER NOT NULL DEFAULT 0,
  ref_id INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS gyj_ledger_email_at ON gyj_ledger(email, at);
