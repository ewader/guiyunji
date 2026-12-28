-- 第三期：雅物表、信纸列与岁时驿印表
-- 注意：ALTER ADD COLUMN 由执行器查 PRAGMA 跳过已存在列，请勿绕过执行器手工重复执行

ALTER TABLE yz_letters ADD COLUMN paper TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS yz_props (
  email TEXT NOT NULL,
  prop_id TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  acquired_at INTEGER NOT NULL,
  PRIMARY KEY (email, prop_id)
);

CREATE TABLE IF NOT EXISTS yz_seals (
  email TEXT NOT NULL,
  term TEXT NOT NULL,
  via TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (email, term)
);
