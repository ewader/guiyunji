#!/usr/bin/env python3
"""归云居内容校验（兼作物同步检查）。

用法：python3 scripts/guiyunju-sync.py

查四块：
1. 数据完整性：data/guiyunju.yaml 的作物、食谱、节气场景、节气农事手记
   —— 必填字段、ID 唯一、节气名合法、颜色/天气齐全、链接文章存在、标题对得上。
2. 代码对应：assets/guiyunju.js 里的 CROP_STAGES（生长阶段）、PANTRY（窖藏物）、
   JAR_KIND（坛子）与 YAML 的 ID/画稿互相引用得通。
3. 文章同步与反向入口：front matter 的 guiyunju 标记（name/id/aka 归一到正式作物）
   能对上作物；模拟 single.html 规则核对每个作物都能被至少一篇文章反向带出；
   近 21 天标题/tags 提到现有作物却漏标的给出提醒。
4. 食谱覆盖：可食作物未出现在任何食谱 uses 里的列为 WARN（不拦发布）。

ERROR 会让脚本以 1 退出（发布前先修）；WARN 只提醒，不拦发布。
"""
import datetime
import glob
import os
import re
import sys

try:
    import yaml
except ImportError:
    sys.exit("需要 PyYAML：pip install --user pyyaml")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "guiyunju.yaml")
POSTS = os.path.join(ROOT, "content", "posts")
JS = os.path.join(ROOT, "assets", "guiyunju.js")

TERMS = [
    "立春", "雨水", "惊蛰", "春分", "清明", "谷雨",
    "立夏", "小满", "芒种", "夏至", "小暑", "大暑",
    "立秋", "处暑", "白露", "秋分", "寒露", "霜降",
    "立冬", "小雪", "大雪", "冬至", "小寒", "大寒",
]
SEASONS = {"spring", "summer", "autumn", "winter"}
WX_KEYS = {"sunny", "cloudy", "rain", "snow"}
COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
# 纤维/染料/木材/园林观赏等非厨房作物（提示新食谱时排除；与前端分类口径一致）
NON_EDIBLE_IDS = {
    "luwei", "changpu", "shuixian", "lamei", "yinxing", "song", "liu", "huai",
    "yuqian", "sang", "feng", "mian", "ma", "lancao", "honghua", "zicao",
}

errors = []
warns = []
oks = []


def err(msg):
    errors.append(msg)


def warn(msg):
    warns.append(msg)


def ok(msg):
    oks.append(msg)


def load_front_matter(path):
    text = open(path, encoding="utf-8").read()
    m = re.match(r"^\+\+\+\s*\n(.*?)\n\+\+\+\s*\n", text, re.S)
    if m:
        try:
            import tomllib
            obj = tomllib.loads(m.group(1))
            return obj if isinstance(obj, dict) else {}
        except Exception:
            return {}
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.S)
    if not m:
        return {}
    try:
        obj = yaml.safe_load(m.group(1)) or {}
        return obj if isinstance(obj, dict) else {}
    except yaml.YAMLError:
        return {}


def norm_url(u):
    u = str(u or "").strip()
    if not u:
        return ""
    if not u.startswith("/"):
        u = "/" + u
    if not u.endswith("/"):
        u += "/"
    return u


def build_article_index():
    """url → {title, base, date, marks}，url 来自 front matter 的 url/slug。"""
    index = {}
    for path in sorted(glob.glob(os.path.join(POSTS, "*.md"))):
        base = os.path.basename(path)
        fm = load_front_matter(path)
        if fm.get("draft") is True:
            continue
        title = str(fm.get("title", "")).strip()
        url = fm.get("url") or ""
        if not url:
            slug = fm.get("slug") or ""
            if not slug:
                m = re.match(r"^\d{4}-\d{2}-\d{2}-(.+)$", base)
                slug = m.group(1) if m else ""
            if slug:
                url = "/posts/%s/" % slug
        url = norm_url(url)
        if url:
            index[url] = {"title": title, "base": base, "fm": fm}
    return index


def js_object_keys(src, name):
    """取出 `var NAME = { ... };` 第一层键名（按 4 空格缩进的条目）。"""
    m = re.search(r"var\s+%s\s*=\s*\{\n(.*?)\n  \};" % re.escape(name), src, re.S)
    if not m:
        return None
    block = m.group(1)
    keys = []
    for line in block.splitlines():
        km = re.match(r"^\s{2,6}(['\"]?)([A-Za-z_][A-Za-z0-9_]*)\1\s*:", line)
        if km:
            keys.append(km.group(2))
    return keys


def check_yaml(data, articles):
    crops = data.get("crops") or []
    recipes = data.get("recipes") or []
    terms = data.get("terms") or []
    term_notes = data.get("term_notes") or []

    if not crops:
        err("crops 为空")
    if not terms:
        err("terms 为空")
    if not term_notes:
        err("term_notes 为空")

    crop_ids = set()
    crop_by_id = {}
    crop_names = []
    known = {}
    by_name = {}
    by_aka = {}
    for i, c in enumerate(crops):
        tag = "crops[%d]" % i
        cid = str(c.get("id") or "").strip()
        name = str(c.get("name") or "").strip()
        if not cid or not re.match(r"^[a-z][a-z0-9-]*$", cid):
            err("%s id 缺失或不是小写英文：%r" % (tag, cid))
            continue
        tag = "作物 %s（%s）" % (cid, name or "无名")
        if cid in crop_ids:
            err("%s 重复" % tag)
        crop_ids.add(cid)
        crop_by_id[cid] = c
        if not name:
            err("%s 缺 name" % tag)
        else:
            crop_names.append(name)
        known[cid] = name
        if name:
            known[name] = name
            by_name[name] = c
        aka_raw = c.get("aka") or []
        if isinstance(aka_raw, str):
            aka_raw = [aka_raw]
        for a in aka_raw:
            a = str(a).strip()
            if a:
                known[a] = name
                by_aka[a] = c

        art = str(c.get("art") or cid)
        need = c.get("need")
        if not isinstance(need, int) or need <= 0 or need > 24 * 30:
            err("%s need 应为正的小时数，现为 %r" % (tag, need))
        at = c.get("at")
        if not isinstance(at, list) or not at:
            err("%s at（当令节气）缺失或为空" % tag)
        else:
            if len(set(at)) != len(at):
                err("%s at 有重复节气 %r" % (tag, at))
            for t in at:
                if t not in TERMS:
                    err("%s at 里有未知节气 %r" % (tag, t))
        if not str(c.get("quote") or "").strip():
            warn("%s 缺 quote（收成卡一句话）" % tag)
        if "water" in c and not isinstance(c.get("water"), bool):
            err("%s water 应为 true/false" % tag)

        link = norm_url(c.get("link"))
        lt = str(c.get("linkTitle") or "").strip()
        if not link:
            err("%s 缺 link" % tag)
        elif link not in articles:
            err("%s link 指向的文章不存在：%s" % (tag, link))
        else:
            atitle = articles[link]["title"]
            if not lt:
                err("%s 缺 linkTitle" % tag)
            elif lt != atitle:
                warn("%s linkTitle 与文章标题不一致：\n         YAML：%s\n         文章：%s（%s）" % (tag, lt, atitle, articles[link]["base"]))

    # 节气场景配色
    term_names = []
    for i, t in enumerate(terms):
        tn = str(t.get("name") or "").strip()
        tag = "terms[%d] %s" % (i, tn or "无名")
        if tn not in TERMS:
            err("%s 节气名不对" % tag)
            continue
        if tn in term_names:
            err("%s 重复" % tag)
        term_names.append(tn)
        if t.get("season") not in SEASONS:
            err("%s season 应为 spring/summer/autumn/winter，现为 %r" % (tag, t.get("season")))
        for key in ("sky", "ground", "mtn", "pond"):
            cols = t.get(key)
            if not isinstance(cols, list) or len(cols) != 2 or not all(COLOR_RE.match(str(x)) for x in cols):
                err("%s %s 应为两个 #RRGGBB 色值，现为 %r" % (tag, key, cols))
        wx = t.get("wx")
        if not isinstance(wx, dict):
            err("%s wx 缺失" % tag)
        else:
            for k in WX_KEYS:
                v = wx.get(k)
                if not isinstance(v, int) or v < 0:
                    err("%s wx.%s 应为非负整数，现为 %r" % (tag, k, v))
            extra = set(wx) - WX_KEYS
            if extra:
                warn("%s wx 有未知天气键 %r" % (tag, sorted(extra)))
    missing_terms = [t for t in TERMS if t not in term_names]
    if missing_terms:
        err("terms 缺节气：%s" % "、".join(missing_terms))

    # 节气农事手记
    note_names = []
    for i, n in enumerate(term_notes):
        tn = str(n.get("name") or "").strip()
        tag = "term_notes[%d] %s" % (i, tn or "无名")
        if tn not in TERMS:
            err("%s 节气名不对" % tag)
            continue
        if tn in note_names:
            err("%s 重复" % tag)
        note_names.append(tn)
        txt = str(n.get("nongshi") or "").strip()
        if not txt:
            err("%s 缺 nongshi" % tag)
        elif len(txt) > 36:
            warn("%s nongshi 偏长（%d 字），图卡上会折行，建议 30 字内" % (tag, len(txt)))
    missing_notes = [t for t in TERMS if t not in note_names]
    if missing_notes:
        err("term_notes 缺节气：%s" % "、".join(missing_notes))

    # 食谱
    recipe_ids = set()
    for i, r in enumerate(recipes):
        rid = str(r.get("id") or "").strip()
        tag = "食谱 %s（%s）" % (rid or "?", r.get("name") or "无名")
        if not rid:
            err("recipes[%d] 缺 id" % i)
            continue
        if rid in recipe_ids:
            err("%s id 重复" % tag)
        recipe_ids.add(rid)
        if not str(r.get("name") or "").strip():
            err("%s 缺 name" % tag)
        uses = r.get("uses")
        if not isinstance(uses, dict) or not uses:
            err("%s uses 缺失或为空" % tag)
        else:
            for k, v in uses.items():
                if k not in crop_ids and k not in PANTRY_IDS:
                    err("%s uses 里的食材 %r 不在作物或窖藏物里" % (tag, k))
                if not isinstance(v, int) or v <= 0:
                    err("%s uses.%s 份数应为正整数，现为 %r" % (tag, k, v))
        if not str(r.get("note") or "").strip():
            warn("%s 缺 note" % tag)
        when = r.get("when") or {}
        if when:
            wt = when.get("term")
            if wt and wt not in TERMS:
                err("%s when.term 不是节气：%r" % (tag, wt))
        link = norm_url(r.get("link"))
        lt = str(r.get("linkTitle") or "").strip()
        if not link:
            err("%s 缺 link" % tag)
        elif link not in articles:
            err("%s link 指向的文章不存在：%s" % (tag, link))
        else:
            atitle = articles[link]["title"]
            if not lt:
                err("%s 缺 linkTitle" % tag)
            elif lt != atitle:
                warn("%s linkTitle 与文章标题不一致：\n         YAML：%s\n         文章：%s（%s）" % (tag, lt, atitle, articles[link]["base"]))

    used_ingredients = set()
    for r in recipes:
        u = r.get("uses") or {}
        if isinstance(u, dict):
            used_ingredients.update(u.keys())
    unused_edible = [c["name"] for c in crops if c.get("id") not in used_ingredients and c.get("id") not in NON_EDIBLE_IDS]
    if unused_edible:
        warn("可食用但未出现在任何食谱 uses 里的作物（%d 种）：%s" % (len(unused_edible), "、".join(unused_edible)))

    return {
        "crops": crops,
        "known": known,
        "by_name": by_name,
        "by_aka": by_aka,
        "crop_ids": crop_ids,
        "crop_by_id": crop_by_id,
        "crop_names": crop_names,
        "recipe_ids": recipe_ids,
    }


def match_crop(mark, info):
    """与 single.html 一致：依次按 id、name、aka 匹配到正式作物。"""
    m = str(mark or "").strip()
    if not m:
        return None
    return info["crop_by_id"].get(m) or info["by_name"].get(m) or info["by_aka"].get(m)


def extract_marks(raw):
    """返回 (marks_list, extra_link, format_error)。兼容字符串、字符串数组、带 link 的表。"""
    if raw is None or raw == "":
        return [], "", False
    if isinstance(raw, str):
        return [raw], "", False
    if isinstance(raw, dict):
        link = raw.get("link")
        if link is not None and not isinstance(link, str):
            return [], "", True
        return [], link or "", False
    if isinstance(raw, list):
        if not all(isinstance(x, str) for x in raw):
            return [], "", True
        return raw, "", False
    return [], "", True


def check_js(info):
    src = open(JS, encoding="utf-8").read()
    stages = js_object_keys(src, "CROP_STAGES")
    pantry = js_object_keys(src, "PANTRY")
    jars = js_object_keys(src, "JAR_KIND")
    global PANTRY_IDS
    if stages is None:
        err("assets/guiyunju.js 里没找到 CROP_STAGES")
        stages = []
    if pantry is None:
        err("assets/guiyunju.js 里没找到 PANTRY")
        pantry = []
    if jars is None:
        err("assets/guiyunju.js 里没找到 JAR_KIND")
        jars = []

    renderer_match = re.search(r"function\s+cropSVG\(id,\s*stage,\s*pond\)\s*\{([\s\S]*?)\n  \}", src)
    renderer = renderer_match.group(1) if renderer_match else ""
    if not renderer:
        err("assets/guiyunju.js 里没找到 cropSVG 作物绘制分发")
    art_match = re.search(r"var\s+NEW_CROP_ART\s*=\s*\{([\s\S]*?)\n  \};", src)
    generic_arts = set()
    if art_match:
        for line in art_match.group(1).splitlines():
            m = re.match(r"^\s{2,6}([a-z][a-z0-9]*)\s*:\s*\{", line)
            if m:
                generic_arts.add(m.group(1))
    for cid, c in info["crop_by_id"].items():
        art = str(c.get("art") or cid)
        if stages and art not in stages:
            err("作物 %s 的 art=%r 在 CROP_STAGES 里没有阶段定义" % (cid, art))
        if renderer and art not in generic_arts and not re.search(r"id\s*===\s*['\"]%s['\"]" % re.escape(art), renderer):
            err("作物 %s 的 art=%r 没有 cropSVG 绘制分支（也不在 NEW_CROP_ART）" % (cid, art))
    used_art = {str(c.get("art") or cid) for cid, c in info["crop_by_id"].items()}
    for a in generic_arts:
        if a not in used_art:
            warn("NEW_CROP_ART.%s 没有作物用到" % a)
    for k in stages:
        if k not in used_art and k != "he":
            warn("CROP_STAGES 里的 %r 没有被任何作物用到" % k)
    # 阶段表与通用画稿配置的基础一致性
    stage_names_len = {}
    for k in (stages or []):
        km0 = re.search(r"^\s{2,6}%s:\s*(STAGE_[A-Z0-9_]+)" % re.escape(k), src, re.M)
        if km0:
            sm = re.search(r"var\s+%s\s*=\s*\{\s*names:\s*\[([^\]]*)\]" % km0.group(1), src)
            if sm:
                stage_names_len[k] = len([x for x in sm.group(1).split(",") if x.strip()])
    for cid, c in info["crop_by_id"].items():
        art = str(c.get("art") or cid)
        if art in generic_arts:
            gm = re.search(r"\n\s{2,6}%s:\s*\{([^\n]*)\}" % re.escape(art), src)
            if gm:
                nm = re.search(r"\bn:\s*(\d+)", gm.group(1))
                if nm and art in stage_names_len:
                    if int(nm.group(1)) != stage_names_len[art] - 2:
                        err("NEW_CROP_ART.%s 的 n=%s 与 CROP_STAGES 阶段数 %d 不一致" % (art, nm.group(1), stage_names_len[art]))
                km = re.search(r"k:\s*'([a-z]+)'", gm.group(1))
                if km and km.group(1) not in ("leaf", "root", "grain", "vine", "tree", "aqua"):
                    err("NEW_CROP_ART.%s 的画稿类型 k=%r 不认识" % (art, km.group(1)))

    if set(pantry) != set(jars):
        only_p = sorted(set(pantry) - set(jars))
        only_j = sorted(set(jars) - set(pantry))
        if only_p:
            err("PANTRY 有、JAR_KIND 缺的窖藏物：%s" % "、".join(only_p))
        if only_j:
            err("JAR_KIND 有、PANTRY 缺的窖藏物：%s" % "、".join(only_j))
    for k in jars:
        if k not in info["crop_ids"] and k not in pantry:
            err("JAR_KIND.%s 既不是作物也不是 PANTRY 物" % k)


def check_articles(info):
    crop_names = info["crop_names"]
    missing, hints, marked = [], [], []
    for path in sorted(glob.glob(os.path.join(POSTS, "*.md"))):
        fm = load_front_matter(path)
        base = os.path.basename(path)
        title = str(fm.get("title", ""))
        raw_marks = fm.get("guiyunju")
        marks, _, bad_format = extract_marks(raw_marks)
        if bad_format:
            err("%s 的 guiyunju 标记格式不对（应为作物名字符串或字符串数组）：%r" % (base, raw_marks))
            continue
        if marks:
            for m0 in marks:
                name = str(m0).strip()
                if not name:
                    continue
                crop = match_crop(name, info)
                if crop:
                    marked.append((crop["name"], base, title))
                else:
                    missing.append((name, base, title))
        else:
            dm = re.match(r"(\d{4}-\d{2}-\d{2})", base)
            recent = bool(dm) and datetime.date.fromisoformat(dm.group(1)) >= datetime.date.today() - datetime.timedelta(days=21)
            if not recent:
                continue
            tags = [str(t).strip() for t in (fm.get("tags") or [])]
            for name in crop_names:
                if name in title or name in tags:
                    hints.append((name, base, title))
                    break
    for name, base, title in marked:
        ok("%s ← %s（%s）" % (name, base, title))
    for name, base, title in missing:
        err("文章标了 guiyunju = ['%s']，但归云居里没有这个作物：%s（%s）" % (name, base, title))
    for name, base, title in hints:
        warn("近 21 天的文章提到现有作物「%s」，但没写 guiyunju 标记：%s（%s）" % (name, base, title))
    if not marked and not missing:
        warn("目前还没有文章写 guiyunju 标记（写了才能和归云居的作物/食谱串起来）")


def reverse_for_article(fm, page_url, info):
    """模拟 layouts/_default/single.html：先按标记（name/id/aka）顺序匹配，再按 crop.link 反查，按 id 去重。"""
    marks, extra_link, _ = extract_marks(fm.get("guiyunju"))
    out, seen = [], set()

    def add(cid):
        if cid and cid not in seen:
            seen.add(cid)
            out.append(cid)

    for m0 in marks:
        c = match_crop(m0, info)
        if c:
            add(c["id"])
    page_norm = norm_url(page_url)
    extra_norm = norm_url(extra_link)
    for c in info["crops"]:
        cl = norm_url(c.get("link"))
        if (cl and cl == page_norm) or (extra_norm and cl == extra_norm):
            add(c["id"])
    return out


def check_reverse_coverage(info, articles):
    """每个作物都必须至少能被一篇文章按模板规则反向带出；crop.link 目标必须能带出本作物。"""
    covered = set()
    for url, ent in articles.items():
        ids = reverse_for_article(ent["fm"], url, info)
        covered.update(ids)

    # 逐作物核对自己的 link 文章能反查到它，且 link 目标 front matter 显式标记格式正确
    for c in info["crops"]:
        cid, cname = c["id"], c["name"]
        link = norm_url(c.get("link"))
        if link in articles:
            fm = articles[link]["fm"]
            _, _, bad = extract_marks(fm.get("guiyunju"))
            if bad:
                err("作物 %s（%s）link 指向的文章 %s 里 guiyunju 标记格式不对" % (cid, cname, articles[link]["base"]))
            got = reverse_for_article(fm, link, info)
            if cid not in got:
                err("作物 %s（%s）的 link 文章 %s 未能按模板规则反向带出它" % (cid, cname, link))
        if cid not in covered:
            err("作物 %s（%s）没有任何文章能通过 guiyunju 标记或 link 反向带出（无反向入口）" % (cid, cname))
    return len(covered)


PANTRY_IDS = set()


def check_shijie_world(gyj_data):
    """校验 data/shijie.yaml 与生成的 data/shijie_windows.yaml（不含第三期 yaji）。"""
    import importlib.util
    shijie_path = os.path.join(ROOT, "data", "shijie.yaml")
    win_path = os.path.join(ROOT, "data", "shijie_windows.yaml")
    if not os.path.exists(shijie_path):
        err("缺少 data/shijie.yaml（世界设定单一来源）")
        return
    crop_at = {c.get("id"): (c.get("at") or []) for c in gyj_data.get("crops") or []}
    try:
        spec = importlib.util.spec_from_file_location(
            "gen_yizhan_catalog", os.path.join(ROOT, "scripts", "gen-yizhan-catalog.py"))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        shijie = mod.validate_shijie(yaml.safe_load(open(shijie_path, encoding="utf-8")) or {}, crop_at)
    except Exception as e:
        err("data/shijie.yaml 校验失败：%s" % e)
        return
    if not os.path.exists(win_path):
        err("缺少 data/shijie_windows.yaml（跑 python3 scripts/gen-yizhan-catalog.py 生成）")
        return
    wins = (yaml.safe_load(open(win_path, encoding="utf-8")) or {}).get("windows") or []
    if len(wins) != 287:
        err("shijie_windows.yaml 窗口数应为 287，实际 %d（勿手改）" % len(wins))
        return
    tset = set(w.get("term") for w in wins)
    if tset != set(TERMS):
        err("shijie_windows.yaml 去重节气集合不是完整 24 节气")
    bad_before = len(errors)
    for i, w in enumerate(wins):
        for k in ("startUnix", "endUnix"):
            v = w.get(k)
            if not isinstance(v, int) or isinstance(v, bool):
                err("窗口 %s 非整数秒 idx=%d" % (k, i))
        if w.get("startUnix", 0) >= w.get("endUnix", 0):
            err("窗口时间非递增 idx=%d" % i)
        if i + 1 < len(wins) and w.get("endUnix") != wins[i + 1].get("startUnix"):
            err("相邻窗口未首尾相接 idx=%d" % i)
    if len(errors) == bad_before:
        ok("世界设定 shijie.yaml（24 驿站）与交节窗口表一致")


def check_yaji_world():
    """第三期：data/yaji.yaml 存在时做目录合法性校验。"""
    import importlib.util
    yaji_path = os.path.join(ROOT, "data", "yaji.yaml")
    if not os.path.exists(yaji_path):
        return
    try:
        spec = importlib.util.spec_from_file_location(
            "gen_yizhan_catalog", os.path.join(ROOT, "scripts", "gen-yizhan-catalog.py"))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        yaji = mod.validate_yaji(yaml.safe_load(open(yaji_path, encoding="utf-8")) or {})
        ok("雅物与信纸目录 data/yaji.yaml 合法")
        ach_path = os.path.join(ROOT, "data", "achievements.yaml")
        if os.path.exists(ach_path):
            mod.validate_achievements(yaml.safe_load(open(ach_path, encoding="utf-8")) or {}, yaji[2])
            ok("成就邮票目录 data/achievements.yaml 合法")
    except Exception as e:
        err("data/yaji.yaml / achievements.yaml 校验失败：%s" % e)


def main():
    try:
        data = yaml.safe_load(open(DATA, encoding="utf-8")) or {}
    except FileNotFoundError:
        sys.exit("找不到 %s" % DATA)
    except yaml.YAMLError as e:
        sys.exit("data/guiyunju.yaml 解析失败：%s" % e)
    articles = build_article_index()

    # 先从 JS 拿 PANTRY keys，供 YAML 食谱校验使用
    src = open(JS, encoding="utf-8").read()
    p_keys = js_object_keys(src, "PANTRY")
    global PANTRY_IDS
    PANTRY_IDS = set(p_keys or [])

    info = check_yaml(data, articles)
    check_js(info)
    check_articles(info)
    covered_n = check_reverse_coverage(info, articles)
    check_shijie_world(data)
    check_yaji_world()

    print("反向入口覆盖 %d/%d 作物" % (covered_n, len(info["crop_ids"])))
    if oks:
        print("已挂到归云居的作物文章：")
        for line in oks:
            print("  OK   " + line)
    if warns:
        print("\n提醒（不拦发布，顺手看看）：")
        for line in warns:
            print("  WARN " + line)
    if errors:
        print("\n需要修的错：")
        for line in errors:
            print("  ERROR " + line)
    print("\n合计：%d 条错误 · %d 条提醒" % (len(errors), len(warns)))
    if errors:
        return 1
    print("归云居内容校验通过。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
