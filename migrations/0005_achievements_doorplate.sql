-- 第四期：成就邮票与门牌轻装扮
-- 门牌装扮的持有量复用 yz_props（prop_id 为门牌 id），当前悬挂门牌记在 yz_players.doorplate。
-- 注意：ALTER ADD COLUMN 由 scripts/apply-d1-migrations.py 查 PRAGMA 跳过已存在列，请勿绕过执行器手工重复执行。

CREATE TABLE IF NOT EXISTS yz_achievements (
  email TEXT NOT NULL,
  ach_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (email, ach_id)
);

ALTER TABLE yz_players ADD COLUMN doorplate TEXT NOT NULL DEFAULT '';
