#!/usr/bin/env python3
"""幂等执行 migrations/*.sql（Cloudflare D1 或本地 SQLite）。

用法：
  python3 scripts/apply-d1-migrations.py                  # 默认 --dry-run，对线上只读检查并打印待执行项
  python3 scripts/apply-d1-migrations.py --dry-run
  python3 scripts/apply-d1-migrations.py --apply          # 对线上真正执行（仅主控运行）
  python3 scripts/apply-d1-migrations.py --local /tmp/a.db [--apply|--dry-run]
"""
import argparse
import glob
import json
import os
import re
import sqlite3
import sys
import time
import urllib.request

D1_DB_ID = "b5da7686-16da-401a-a8c5-02bbc752fbcf"
CRED_PATH = os.path.expanduser("~/项目/凭证/cf/pingzheng.txt")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIG_DIR = os.path.join(ROOT, "migrations")

ADD_COL_RE = re.compile(
    r'^\s*ALTER\s+TABLE\s+["`]?(\w+)["`]?\s+ADD\s+COLUMN\s+["`]?(\w+)["`]?',
    re.I,
)


def load_creds():
    acc = os.environ.get("CF_ACCOUNT_ID", "").strip()
    tok = os.environ.get("CF_API_TOKEN", "").strip()
    if acc and tok:
        return acc, tok
    try:
        with open(CRED_PATH, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or (":" not in line and "：" not in line):
                    continue
                parts = re.split(r"[:：]", line, maxsplit=1)
                k, v = parts[0].strip().lower(), parts[1].strip()
                if k.startswith("id"):
                    acc = acc or v
                elif "令牌" in k or "token" in k:
                    tok = tok or v
    except OSError as e:
        raise SystemExit("读取 Cloudflare 凭证失败：" + str(e))
    if not acc or not tok:
        raise SystemExit("未找到 Cloudflare account id 或 api 令牌")
    return acc, tok


class D1Client:
    def __init__(self):
        acc, tok = load_creds()
        self.url = "https://api.cloudflare.com/client/v4/accounts/%s/d1/database/%s/query" % (acc, D1_DB_ID)
        self.tok = tok

    def query(self, sql, params=None):
        payload = {"sql": sql}
        if params is not None:
            payload["params"] = params
        raw = json.dumps(payload).encode("utf-8")
        last_err = None
        for attempt in range(6):
            try:
                req = urllib.request.Request(
                    self.url, data=raw,
                    headers={"Authorization": "Bearer " + self.tok, "Content-Type": "application/json"},
                )
                with urllib.request.urlopen(req, timeout=40) as r:
                    body = json.loads(r.read().decode("utf-8"))
                if not body.get("success"):
                    raise RuntimeError("D1 查询失败：" + json.dumps(body.get("errors"), ensure_ascii=False))
                res = body.get("result") or [{}]
                return res[0] if res else {}
            except urllib.error.HTTPError as e:
                # 4xx 是 SQL/参数错误，重试无意义
                detail = e.read().decode("utf-8", "replace")[:400]
                raise RuntimeError("D1 HTTP %d：%s" % (e.code, detail))
            except RuntimeError:
                raise
            except Exception as e:
                last_err = e
                time.sleep(0.5 * (attempt + 1))
        raise RuntimeError("D1 网络请求失败：%s" % last_err)


def split_sql(text):
    lines = []
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("--"):
            continue
        lines.append(line)
    clean = "\n".join(lines)
    return [s.strip() for s in clean.split(";") if s.strip()]


def existing_cols_remote(client, table):
    res = client.query('PRAGMA table_info("%s")' % table.replace('"', ""))
    return set(r["name"] for r in (res.get("results") or []))


def existing_cols_local(conn, table):
    return set(r[1] for r in conn.execute('PRAGMA table_info("%s")' % table.replace('"', "")).fetchall())


def plan_statements(stmts, col_getter):
    """返回 (to_run, skipped_columns)，过滤已存在的 ADD COLUMN 列。col_getter 可缓存表列。"""
    to_run, skipped = [], []
    col_cache = {}
    for sql in stmts:
        m = ADD_COL_RE.match(sql)
        if m:
            t, c = m.group(1), m.group(2)
            if t not in col_cache:
                col_cache[t] = col_getter(t)
            if c in col_cache[t]:
                skipped.append("%s.%s" % (t, c))
                continue
            # 同一文件前一条已计划新增该列
            col_cache[t].add(c)
        to_run.append(sql)
    return to_run, skipped


def applied_versions_remote(client):
    r = client.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'yz_schema_migrations'")
    if not (r.get("results") or []):
        return set()
    r = client.query("SELECT version FROM yz_schema_migrations")
    return set(row["version"] for row in (r.get("results") or []))


def apply_local(db_path, files, do_apply):
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("CREATE TABLE IF NOT EXISTS yz_schema_migrations (version TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)")
        if not do_apply:
            conn.rollback()
        applied = set(r[0] for r in conn.execute("SELECT version FROM yz_schema_migrations").fetchall())
        for path in files:
            ver = os.path.basename(path)
            stmts = split_sql(open(path, encoding="utf-8").read())
            if ver in applied:
                print("[跳过] %s（已记录）" % ver)
                continue
            to_run, skipped = plan_statements(stmts, lambda t: existing_cols_local(conn, t))
            print("[%s] %s：执行 %d 条，跳过已有列 %s" % ("APPLY" if do_apply else "DRY-RUN", ver, len(to_run), skipped or "无"))
            if do_apply:
                try:
                    for s in to_run:
                        conn.execute(s)
                    conn.execute(
                        "INSERT OR IGNORE INTO yz_schema_migrations(version, applied_at) VALUES(?, ?)",
                        (ver, int(time.time() * 1000)),
                    )
                    conn.commit()
                except Exception:
                    conn.rollback()
                    raise
        return 0
    finally:
        conn.close()


def apply_remote(do_apply):
    client = D1Client()
    applied = applied_versions_remote(client)
    files = sorted(glob.glob(os.path.join(MIG_DIR, "*.sql")))
    if not files:
        print("未找到迁移文件")
        return 1
    print("模式：%s（目标：线上 D1 %s）" % ("APPLY" if do_apply else "DRY-RUN 只读", D1_DB_ID))
    if do_apply:
        client.query("CREATE TABLE IF NOT EXISTS yz_schema_migrations(version TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)")

    total_run = 0
    for path in files:
        ver = os.path.basename(path)
        stmts = split_sql(open(path, encoding="utf-8").read())
        if ver in applied:
            print("[跳过] %s（yz_schema_migrations 已记录）" % ver)
            continue
        to_run, skipped = plan_statements(stmts, lambda t: existing_cols_remote(client, t))
        total_run += len(to_run)
        print("[%s] %s：待执行 %d 条，跳过已有列 %s" % ("APPLY" if do_apply else "DRY-RUN", ver, len(to_run), skipped or "无"))
        for s in to_run:
            print("    %s" % " ".join(s.split())[:160])
        if do_apply:
            try:
                for s in to_run:
                    try:
                        client.query(s)
                    except RuntimeError as e:
                        m = ADD_COL_RE.match(s)
                        if m and "duplicate column" in str(e).lower():
                            # 上次请求实际已落库但响应丢失：确认列确实存在才跳过
                            if m.group(2) not in existing_cols_remote(client, m.group(1)):
                                raise
                            continue
                        raise
                client.query(
                    "INSERT OR IGNORE INTO yz_schema_migrations(version, applied_at) VALUES(?1, ?2)",
                    [ver, int(time.time() * 1000)],
                )
            except Exception as e:
                print("执行 %s 失败：%s" % (ver, e), file=sys.stderr)
                return 1
    if not do_apply:
        # 本地内存库按线上 DDL 克隆一遍验证语句可编译，绝不向线上发写 SQL
        r = client.query("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND type IN ('table','index') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
        mem = sqlite3.connect(":memory:")
        try:
            for row in r.get("results") or []:
                try:
                    mem.execute(row["sql"])
                except Exception:
                    pass
            for path in files:
                if os.path.basename(path) in applied:
                    continue
                stmts = split_sql(open(path, encoding="utf-8").read())
                to_run, _ = plan_statements(stmts, lambda t: existing_cols_local(mem, t))
                for s in to_run:
                    mem.execute(s)
            print("本地克隆 schema 预演通过（未对线上执行任何写 SQL）。")
        except Exception as e:
            print("预演失败：%s" % e, file=sys.stderr)
            return 1
        finally:
            mem.close()
        print("合计待执行语句 %d 条。" % total_run)
    return 0


def main():
    ap = argparse.ArgumentParser(description="D1 迁移幂等执行器")
    ap.add_argument("--dry-run", action="store_true", help="只读预演（默认）")
    ap.add_argument("--apply", action="store_true", help="真正执行迁移")
    ap.add_argument("--local", metavar="SQLITE_PATH", help="改对本地 sqlite 文件执行而非线上 D1")
    args = ap.parse_args()
    if args.apply and args.dry_run:
        ap.error("--apply 与 --dry-run 不能同时使用")
    do_apply = bool(args.apply)
    try:
        if args.local:
            return apply_local(args.local, sorted(glob.glob(os.path.join(MIG_DIR, "*.sql"))), do_apply)
        return apply_remote(do_apply)
    except Exception as e:
        print("迁移检查/执行出错：%s" % e, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
