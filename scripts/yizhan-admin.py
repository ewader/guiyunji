#!/usr/bin/env python3
"""归云驿站 · 站长本地审核 CLI（直接调 Cloudflare D1 query API，不新增线上接口或密钥）。

用法：
  python3 scripts/yizhan-admin.py                        # 等同于 --reports
  python3 scripts/yizhan-admin.py --reports
  python3 scripts/yizhan-admin.py --hide note 12         # kind: note/shelf/wall/tea/tea_reply
  python3 scripts/yizhan-admin.py --restore wall 12
  python3 scripts/yizhan-admin.py --ban someone@x.com 7
  python3 scripts/yizhan-admin.py --unban someone@x.com
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.request

D1_DB_ID = "b5da7686-16da-401a-a8c5-02bbc752fbcf"
CRED_PATH = os.path.expanduser("~/项目/凭证/cf/pingzheng.txt")

# 固定表映射，杜绝表名/列名注入
TARGETS = {
    "note": ("yz_notes", "text"),
    "shelf": ("yz_shelf", "body"),
    "wall": ("yz_walls", "text"),
    "tea": ("yz_tea", "body"),
    "tea_reply": ("yz_tea_replies", "text"),
}


def load_creds():
    acc = os.environ.get("CF_ACCOUNT_ID", "").strip()
    tok = os.environ.get("CF_API_TOKEN", "").strip()
    if acc and tok:
        return acc, tok
    with open(CRED_PATH, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or (":" not in line and "：" not in line):
                continue
            k, v = re.split(r"[:：]", line, maxsplit=1)
            k, v = k.strip().lower(), v.strip()
            if k.startswith("id"):
                acc = acc or v
            elif "令牌" in k or "token" in k:
                tok = tok or v
    if not acc or not tok:
        raise SystemExit("未找到 Cloudflare 凭证")
    return acc, tok


def d1_query(sql, params=None):
    acc, tok = load_creds()
    url = "https://api.cloudflare.com/client/v4/accounts/%s/d1/database/%s/query" % (acc, D1_DB_ID)
    raw = json.dumps({"sql": sql, "params": list(params or [])}).encode("utf-8")
    last_err = None
    for _ in range(4):
        try:
            req = urllib.request.Request(
                url, data=raw,
                headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=30) as r:
                body = json.loads(r.read().decode("utf-8"))
            if not body.get("success"):
                raise RuntimeError("D1 返回错误：" + json.dumps(body.get("errors"), ensure_ascii=False))
            res = body.get("result") or [{}]
            return res[0] if res else {}
        except urllib.error.HTTPError as e:
            raise RuntimeError("D1 HTTP %d：%s" % (e.code, e.read().decode("utf-8", "replace")[:300]))
        except Exception as e:
            last_err = e
            if not sql.lstrip().upper().startswith("SELECT"):
                break
    raise RuntimeError("请求 D1 失败：%s" % last_err)


def mask_email(email):
    s = str(email or "")
    if "@" not in s:
        return "***"
    local, domain = s.split("@", 1)
    head = local[:2] if len(local) >= 2 else local[:1]
    return (head or "*") + "***@" + domain


def fmt_time(ms):
    if not ms:
        return "-"
    return time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(ms / 1000 + 8 * 3600)) + "(北京)"


def list_reports():
    res = d1_query(
        "SELECT kind, ref_id, COUNT(*) AS cnt, MAX(at) AS last_at FROM yz_reports "
        "GROUP BY kind, ref_id ORDER BY last_at DESC LIMIT 200"
    )
    groups = res.get("results") or []
    print("举报汇总：共 %d 组对象" % len(groups))
    for g in groups:
        kind, ref_id = g["kind"], g["ref_id"]
        if kind not in TARGETS:
            print("- 未知 kind=%s id=%s 举报 %d 次" % (kind, ref_id, g["cnt"]))
            continue
        table, body_col = TARGETS[kind]
        # table/body_col 仅来自上方固定字典
        row = d1_query(
            'SELECT status, alias, "%s" AS preview FROM %s WHERE id = ?1' % (body_col, table),
            [ref_id],
        ).get("results") or []
        info = row[0] if row else {}
        status = info.get("status", "（目标已删除）")
        alias = info.get("alias", "-")
        preview = (info.get("preview") or "").replace("\n", " ")[:60]
        rep_rows = d1_query(
            "SELECT reporter FROM yz_reports WHERE kind = ?1 AND ref_id = ?2 ORDER BY at DESC LIMIT 10",
            [kind, ref_id],
        ).get("results") or []
        reporters = ", ".join(mask_email(r["reporter"]) for r in rep_rows)
        print("- [%s #%s] 状态=%s 举报=%d 最近=%s 作者=%s" % (kind, ref_id, status, g["cnt"], fmt_time(g["last_at"]), alias))
        print("    摘要：%s" % preview)
        print("    举报人（脱敏）：%s" % reporters)
    return 0


def set_status(kind, ref_id, status):
    if kind not in TARGETS:
        print("不支持的 kind：%s（可选 note/shelf/wall/tea/tea_reply）" % kind, file=sys.stderr)
        return 2
    if ref_id <= 0:
        print("id 必须为正整数", file=sys.stderr)
        return 2
    table = TARGETS[kind][0]
    res = d1_query("UPDATE %s SET status = ?1 WHERE id = ?2" % table, [status, ref_id])
    changes = int((res.get("meta") or {}).get("changes") or 0)
    if changes <= 0:
        print("未找到记录：%s id=%s" % (kind, ref_id), file=sys.stderr)
        return 1
    print("已将 %s id=%s 状态改为 %s（影响 %d 行）" % (kind, ref_id, status, changes))
    return 0


def set_ban(email, banned_until_ms):
    email = email.strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        print("邮箱格式不对", file=sys.stderr)
        return 2
    res = d1_query("UPDATE yz_players SET banned_until = ?1 WHERE email = ?2", [banned_until_ms, email])
    changes = int((res.get("meta") or {}).get("changes") or 0)
    if changes <= 0:
        print("未找到玩家：%s" % mask_email(email), file=sys.stderr)
        return 1
    if banned_until_ms > int(time.time() * 1000):
        print("已封禁 %s 至 %s" % (mask_email(email), fmt_time(banned_until_ms)))
    else:
        print("已解封 %s" % mask_email(email))
    return 0


def main():
    ap = argparse.ArgumentParser(description="归云驿站站长审核 CLI")
    ap.add_argument("--reports", action="store_true", help="列出举报汇总（默认）")
    ap.add_argument("--hide", nargs=2, metavar=("KIND", "ID"), help="隐藏内容")
    ap.add_argument("--restore", nargs=2, metavar=("KIND", "ID"), help="恢复内容")
    ap.add_argument("--ban", nargs=2, metavar=("EMAIL", "DAYS"), help="封禁账号 N 天")
    ap.add_argument("--unban", metavar="EMAIL", help="解除封禁")
    args = ap.parse_args()
    try:
        if args.hide:
            return set_status(args.hide[0], int(args.hide[1]), "hidden")
        if args.restore:
            return set_status(args.restore[0], int(args.restore[1]), "ok")
        if args.ban:
            days = float(args.ban[1])
            if days <= 0:
                print("封禁天数必须大于 0", file=sys.stderr)
                return 2
            return set_ban(args.ban[0], int(time.time() * 1000 + days * 86400000))
        if args.unban:
            return set_ban(args.unban, 0)
        return list_reports()
    except ValueError:
        print("ID 或天数不是合法数字", file=sys.stderr)
        return 2
    except Exception as e:
        print("操作失败：%s" % e, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
