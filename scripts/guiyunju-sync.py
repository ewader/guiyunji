#!/usr/bin/env python3
"""归云居作物同步检查。

约定：文章写到可种的庄稼时，在 front matter 写 guiyunju = ['荸荠']。
本脚本比对 data/guiyunju.yaml 的作物清单，列出还没进归云居的作物；
顺带对标题/tags 里出现作物名却没标 guiyunju 的文章给一条提醒。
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


def main():
    data = yaml.safe_load(open(DATA, encoding="utf-8"))
    crops = data.get("crops", [])
    known = {}
    for c in crops:
        known[str(c.get("id", ""))] = c.get("name", "")
        known[str(c.get("name", ""))] = c.get("name", "")
        for a in c.get("aka", []) or []:
            known[str(a)] = c.get("name", "")
    crop_names = [c.get("name", "") for c in crops if c.get("name")]

    missing, hints, ok = [], [], []
    for path in sorted(glob.glob(os.path.join(POSTS, "*.md"))):
        fm = load_front_matter(path)
        base = os.path.basename(path)
        title = str(fm.get("title", ""))
        marks = fm.get("guiyunju")
        if marks:
            if isinstance(marks, str):
                marks = [marks]
            for name in marks:
                name = str(name).strip()
                if not name:
                    continue
                if name in known:
                    ok.append((name, base, title))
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

    if ok:
        print("已入库的作物文章：")
        for name, base, title in ok:
            print(f"  OK   {name} ← {base}（{title}）")
    if hints:
        print("\n提醒：标题或 tags 提到现有作物，但没写 guiyunju：")
        for name, base, title in hints:
            print(f"  HINT {name} ← {base}（{title}）")
    if missing:
        print("\n还没进归云居的作物（需要在 data/guiyunju.yaml 与 assets/guiyunju.js 补上）：")
        for name, base, title in missing:
            print(f"  MISS {name} ← {base}（{title}）")
        return 1
    print("\n没有缺的作物。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
