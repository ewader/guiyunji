#!/usr/bin/env python3
"""生成驿站/世界共享数据：
  functions/api/_catalog.js        作物/熟食名称、驿市档位、雅物/信纸/门牌/成就邮票白名单
  functions/api/_world.js          24 节气驿站、四域与精确交节时间窗
  data/shijie_windows.yaml         同一份精确交节时间窗（供 Hugo 模板直接读整数秒）

用法：python3 scripts/gen-yizhan-catalog.py
"""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "guiyunju.yaml")
SHIJIE_SRC = os.path.join(ROOT, "data", "shijie.yaml")
SOLARTIMES_SRC = os.path.join(ROOT, "data", "solartimes.yaml")
YAJI_SRC = os.path.join(ROOT, "data", "yaji.yaml")
ACHIEVEMENTS_SRC = os.path.join(ROOT, "data", "achievements.yaml")
OUT = os.path.join(ROOT, "functions", "api", "_catalog.js")
OUT_WORLD = os.path.join(ROOT, "functions", "api", "_world.js")
OUT_WIN_YAML = os.path.join(ROOT, "data", "shijie_windows.yaml")

SLUG_RE = re.compile(r"^[a-z][a-z0-9-]{0,30}$")
YAJI_ID_RE = re.compile(r"^[a-z][a-z0-9-]{1,24}$")
CSS_RE = re.compile(r"^paper-[a-z-]+$")

# 驿市收成价：粮果茶与稀罕物 2 文，寻常菜蔬 1 文，做好的熟食 6 文
SELL_TIER2 = [
    "dao", "mai", "yumi", "dou", "shu", "ji", "liang", "cha", "gua", "biqi",
    "ou", "dongsun", "lingjiao", "jiaobai", "baihe", "yimi", "ganzhe", "huasheng",
    "shanyao", "shi", "lizi", "putao", "juzi", "tao", "xing", "li", "zao",
    "shiliu", "pipa", "yangmei", "lizhi", "pingguo", "cheng", "hetao", "mei",
    "gui", "shuixian", "lamei",
]


def validate_shijie(data, crop_at_map):
    """校验 data/shijie.yaml；返回规范化后的 shijie（失败抛 ValueError）。"""
    order = data.get("order") or []
    if len(order) != 24 or len(set(order)) != 24:
        raise ValueError("shijie.order 必须是 24 个不重复节气")
    domains = data.get("domains") or []
    if len(domains) != 4:
        raise ValueError("shijie.domains 必须是 4 个驿域")
    for d in domains:
        for k in ("name", "motto", "color", "tint"):
            if not d.get(k):
                raise ValueError("shijie.domains 缺字段 %s" % k)
    hub = data.get("hub") or {}
    for k in ("jie", "name", "brief", "resident"):
        if not hub.get(k):
            raise ValueError("shijie.hub 缺字段 %s" % k)
    if hub.get("domain") != -1:
        raise ValueError("shijie.hub.domain 必须为 -1")

    terms = data.get("terms") or []
    if len(terms) != 24:
        raise ValueError("shijie.terms 必须为 24 项")
    slugs = set()
    norm_terms = []
    for i, t in enumerate(terms):
        if t.get("jie") != order[i]:
            raise ValueError("shijie.terms[%d].jie 与 order 不一致：%s" % (i, t.get("jie")))
        slug = t.get("slug") or ""
        if not SLUG_RE.match(slug) or slug in slugs:
            raise ValueError("shijie.terms[%d] slug 非法或重复：%s" % (i, slug))
        slugs.add(slug)
        for k in ("name", "resident", "brief"):
            if not t.get(k):
                raise ValueError("shijie.terms[%d] 缺字段 %s" % (i, k))
        if t.get("domain") not in (0, 1, 2, 3):
            raise ValueError("shijie.terms[%d].domain 须在 0..3" % i)
        cc = t.get("crops") or []
        if not (3 <= len(cc) <= 5):
            raise ValueError("节气 %s crops 须为 3–5 个首选作物（当前 %d）" % (t["jie"], len(cc)))
        for cid in cc:
            if cid not in crop_at_map:
                raise ValueError("节气 %s 引用了未知作物 id：%s" % (t["jie"], cid))
            if t["jie"] not in (crop_at_map[cid] or []):
                raise ValueError("作物 %s 的 at 不含节气 %s，不能配为首选" % (cid, t["jie"]))
        act = t.get("activity") or {}
        if not act.get("title") or not act.get("body"):
            raise ValueError("节气 %s 缺 activity.title/body" % t["jie"])
        norm_terms.append({
            "jie": t["jie"],
            "slug": slug,
            "name": t["name"],
            "resident": t["resident"],
            "domain": t["domain"],
            "brief": t["brief"],
            "crops": list(cc),
            "activity": {"title": act["title"], "body": act["body"]},
        })
    return {
        "order": list(order),
        "domains": [
            {"name": d["name"], "motto": d["motto"], "color": d["color"], "tint": d["tint"]}
            for d in domains
        ],
        "hub": {
            "jie": hub["jie"], "name": hub["name"], "brief": hub["brief"],
            "resident": hub["resident"], "domain": -1,
        },
        "terms": norm_terms,
    }


def build_windows(shijie):
    """按 solartimes.yaml 精确交节时刻生成相邻交节时间窗（整数 unix 秒）。"""
    st = yaml.safe_load(open(SOLARTIMES_SRC, encoding="utf-8")) or {}
    tz = timezone(timedelta(hours=8))
    order_idx = {t: i for i, t in enumerate(shijie["order"])}
    points = []
    for y in st.get("years") or []:
        yr = int(y.get("year"))
        for t in y.get("terms") or []:
            if t.get("name") not in order_idx:
                raise ValueError("solartimes 出现未知节气：" + str(t.get("name")))
            at = str(t.get("at") or "")
            try:
                dt = datetime.strptime("%d-%s" % (yr, at), "%Y-%m-%d %H:%M").replace(tzinfo=tz)
            except ValueError as e:
                raise ValueError("solartimes at 格式错误 %s %s" % (yr, at)) from e
            points.append((int(dt.timestamp()), t["name"], order_idx[t["name"]]))
    points.sort(key=lambda p: p[0])
    windows = []
    for k in range(len(points) - 1):
        s, name, idx = points[k]
        e = points[k + 1][0]
        if not s < e:
            raise ValueError("交节时刻未严格递增")
        windows.append({
            "term": name,
            "termIndex": idx,
            "stationIndex": idx,
            "startUnix": s,
            "endUnix": e,
        })
    if len(windows) != 287:
        raise ValueError("交节窗口数应为 287（2024–2035 共 288 点相邻配对），实际 %d" % len(windows))
    return windows


def validate_yaji(data):
    """第三期：校验 data/yaji.yaml，返回规范化 PAPER_CATALOG / PROP_CATALOG / DOORPLATE_CATALOG / 前端列表。"""
    papers_list, props_list, doorplates_list = [], [], []
    seen = set()
    paper_cat, prop_cat, doorplate_cat = {}, {}, {}
    for p in data.get("papers") or []:
        pid = p.get("id") or ""
        if not YAJI_ID_RE.match(pid) or pid in seen:
            raise ValueError("雅物/信纸 id 非法或重复：" + pid)
        seen.add(pid)
        name = p.get("name") or ""
        price = p.get("price")
        css = p.get("css") or ""
        if not name or not isinstance(price, int) or isinstance(price, bool) or not (0 <= price <= 999):
            raise ValueError("信纸 name/price 非法：" + pid)
        if not CSS_RE.match(css):
            raise ValueError("信纸 css 非法：" + css)
        has_ss = "seasonSeal" in p and p["seasonSeal"] is not None
        ss = p["seasonSeal"] if has_ss else -1
        if has_ss:
            if ss not in (0, 1, 2, 3) or price != 0:
                raise ValueError("信纸 %s 的 seasonSeal 须在 0..3 且 price 为 0" % pid)
        elif price <= 0:
            raise ValueError("可购信纸 %s price 须大于 0（或改用 seasonSeal）" % pid)
        desc = p.get("desc") or ""
        paper_cat[pid] = {"name": name, "price": price, "css": css, "seasonSeal": ss}
        papers_list.append({"id": pid, "name": name, "price": price, "css": css, "desc": desc, "seasonSeal": ss})
    for p in data.get("props") or []:
        pid = p.get("id") or ""
        if not YAJI_ID_RE.match(pid) or pid in seen:
            raise ValueError("雅物/信纸 id 非法或重复：" + pid)
        seen.add(pid)
        name = p.get("name") or ""
        price = p.get("price")
        limit = p.get("limit")
        art = p.get("art") or ""
        if not name or not isinstance(price, int) or isinstance(price, bool) or not (1 <= price <= 999):
            raise ValueError("雅物 name/price 非法：" + pid)
        if not isinstance(limit, int) or isinstance(limit, bool) or not (1 <= limit <= 99):
            raise ValueError("雅物 limit 非法：" + pid)
        if art not in ("orchid", "lantern", "fence", "cat"):
            raise ValueError("雅物 art 未支持：" + pid)
        desc = p.get("desc") or ""
        prop_cat[pid] = {"name": name, "price": price, "limit": limit, "art": art}
        props_list.append({"id": pid, "name": name, "price": price, "limit": limit, "art": art, "desc": desc})
    for p in data.get("doorplates") or []:
        pid = p.get("id") or ""
        if not YAJI_ID_RE.match(pid) or pid in seen:
            raise ValueError("门牌装扮 id 非法或重复：" + pid)
        seen.add(pid)
        name = p.get("name") or ""
        art = p.get("art") or ""
        if not name or art not in ("wisteria", "bamboo", "snow", "lantern"):
            raise ValueError("门牌装扮 name/art 非法：" + pid)
        desc = p.get("desc") or ""
        doorplate_cat[pid] = {"name": name, "art": art}
        doorplates_list.append({"id": pid, "name": name, "art": art, "desc": desc})
    return paper_cat, prop_cat, doorplate_cat, {
        "papers": papers_list, "props": props_list, "doorplates": doorplates_list
    }


ACH_METRICS = {
    "notes", "sent", "picked", "seals", "shelf", "tea", "teaReplies", "visited", "seasonSeals"
}
ACH_CODE_RE = re.compile(r"^A-\d{2}$")


def validate_achievements(data, doorplate_cat):
    """校验 data/achievements.yaml，返回规范化 ACHIEVEMENT_CATALOG 与前端列表。"""
    cat, front = {}, []
    seen_ids, seen_codes = set(), set()
    for a in data.get("achievements") or []:
        aid = a.get("id") or ""
        code = a.get("code") or ""
        name = a.get("name") or ""
        desc = a.get("desc") or ""
        metric = a.get("metric") or ""
        target = a.get("target")
        dp = a.get("doorplate") or ""
        if not YAJI_ID_RE.match(aid) or aid in seen_ids:
            raise ValueError("成就 id 非法或重复：" + aid)
        seen_ids.add(aid)
        if not ACH_CODE_RE.match(code) or code in seen_codes:
            raise ValueError("成就编号非法或重复：" + code)
        seen_codes.add(code)
        if not name or not desc:
            raise ValueError("成就 %s 缺 name/desc" % aid)
        if metric not in ACH_METRICS:
            raise ValueError("成就 %s 的 metric 未支持：%s" % (aid, metric))
        if not isinstance(target, int) or isinstance(target, bool) or not (1 <= target <= 999):
            raise ValueError("成就 %s 的 target 非法" % aid)
        if dp and dp not in doorplate_cat:
            raise ValueError("成就 %s 引用了未知门牌装扮：%s" % (aid, dp))
        cat[aid] = {"code": code, "name": name, "metric": metric, "target": target, "doorplate": dp}
        front.append({"id": aid, "code": code, "name": name, "desc": desc,
                      "metric": metric, "target": target, "doorplate": dp})
    if not cat:
        raise ValueError("成就目录不能为空")
    return cat, front


def main():
    with open(SRC, encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    crops, crop_at_map = {}, {}
    for c in data.get("crops") or []:
        cid, name = c.get("id"), c.get("name")
        if not cid or not name:
            raise SystemExit("存在缺 id/name 的作物")
        if cid in crops:
            raise SystemExit("作物 id 重复：" + cid)
        crops[cid] = name
        crop_at_map[cid] = c.get("at") or []
    dishes = {}
    for r in data.get("recipes") or []:
        rid, name = r.get("id"), r.get("name")
        if not rid or not name:
            raise SystemExit("存在缺 id/name 的食谱")
        if rid in dishes:
            raise SystemExit("食谱 id 重复：" + rid)
        dishes[rid] = name
    missing = [cid for cid in SELL_TIER2 if cid not in crops]
    if missing:
        raise SystemExit("SELL_TIER2 含未知作物：" + ", ".join(missing))

    try:
        shijie = validate_shijie(yaml.safe_load(open(SHIJIE_SRC, encoding="utf-8")) or {}, crop_at_map)
        windows = build_windows(shijie)
    except (ValueError, yaml.YAMLError) as e:
        raise SystemExit("世界设定/交节窗口校验失败：" + str(e))

    catalog_lines = [
        "/* 由 scripts/gen-yizhan-catalog.py 从 data/guiyunju.yaml 生成，请勿手改 */",
        "export const CROP_NAMES = " + json.dumps(crops, ensure_ascii=False, indent=2) + ";",
        "",
        "export const DISH_NAMES = " + json.dumps(dishes, ensure_ascii=False, indent=2) + ";",
        "",
        "export const SELL_TIER2 = new Set(" + json.dumps(SELL_TIER2, ensure_ascii=False) + ");",
        "",
    ]
    if os.path.exists(YAJI_SRC):
        try:
            paper_cat, prop_cat, doorplate_cat, yaji_front = validate_yaji(yaml.safe_load(open(YAJI_SRC, encoding="utf-8")) or {})
        except (ValueError, yaml.YAMLError) as e:
            raise SystemExit("雅物目录 data/yaji.yaml 校验失败：" + str(e))
        catalog_lines += [
            "export const PAPER_CATALOG = " + json.dumps(paper_cat, ensure_ascii=False, indent=2) + ";",
            "",
            "export const PROP_CATALOG = " + json.dumps(prop_cat, ensure_ascii=False, indent=2) + ";",
            "",
            "export const DOORPLATE_CATALOG = " + json.dumps(doorplate_cat, ensure_ascii=False, indent=2) + ";",
            "",
        ]
    else:
        doorplate_cat = {}
    if os.path.exists(ACHIEVEMENTS_SRC):
        try:
            ach_cat, ach_front = validate_achievements(yaml.safe_load(open(ACHIEVEMENTS_SRC, encoding="utf-8")) or {}, doorplate_cat)
        except (ValueError, yaml.YAMLError) as e:
            raise SystemExit("成就目录 data/achievements.yaml 校验失败：" + str(e))
        catalog_lines += [
            "export const ACHIEVEMENT_CATALOG = " + json.dumps(ach_cat, ensure_ascii=False, indent=2) + ";",
            "",
        ]
    else:
        ach_front = []
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(catalog_lines))

    terms_raw = shijie["terms"]
    stations = [
        {
            "i": i,
            "jie": t["jie"],
            "slug": t["slug"],
            "name": t["name"],
            "brief": t["brief"],
            "resident": t["resident"],
            "domain": t["domain"],
        }
        for i, t in enumerate(terms_raw)
    ]
    hub = dict(shijie["hub"])
    hub.update({"i": 24, "slug": ""})
    hub = {"i": 24, "jie": hub["jie"], "slug": "", "name": hub["name"], "brief": hub["brief"], "resident": hub["resident"], "domain": -1}
    world_lines = [
        "/* 由 scripts/gen-yizhan-catalog.py 从 data/shijie.yaml + data/solartimes.yaml 生成，请勿手改 */",
        "export const DOMAINS = " + json.dumps(shijie["domains"], ensure_ascii=False, separators=(",", ":")) + ";",
        "export const DOMAIN_NAMES = " + json.dumps([d["name"] for d in shijie["domains"]], ensure_ascii=False, separators=(",", ":")) + ";",
        "export const STATIONS = " + json.dumps(stations, ensure_ascii=False, separators=(",", ":")) + ";",
        "export const HUB = " + json.dumps(hub, ensure_ascii=False, separators=(",", ":")) + ";",
        "export const TERM_ORDER = " + json.dumps(shijie["order"], ensure_ascii=False, separators=(",", ":")) + ";",
        "export const TERM_WINDOWS = " + json.dumps(windows, ensure_ascii=False, separators=(",", ":")) + ";",
        "",
    ]
    with open(OUT_WORLD, "w", encoding="utf-8") as f:
        f.write("\n".join(world_lines))

    with open(OUT_WIN_YAML, "w", encoding="utf-8") as f:
        f.write("# 自动生成，请勿手改（源：data/solartimes.yaml；运行 python3 scripts/gen-yizhan-catalog.py）\n")
        f.write(yaml.safe_dump({"windows": windows}, allow_unicode=True, sort_keys=False, width=120))

    msg = "已生成 %s（作物 %d，熟食 %d，二文档 %d）" % (OUT, len(crops), len(dishes), len(SELL_TIER2))
    print(msg)
    print("已生成 %s 与 %s（24 驿站，%d 个交节窗口）" % (OUT_WORLD, OUT_WIN_YAML, len(windows)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
