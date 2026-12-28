#!/usr/bin/env python3
"""由 data/guiyunju.yaml 生成 functions/api/_catalog.js（驿站只读作物/熟食名称与驿市档位）。

用法：python3 scripts/gen-yizhan-catalog.py
"""
import json
import os
import sys

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "guiyunju.yaml")
OUT = os.path.join(ROOT, "functions", "api", "_catalog.js")

# 驿市收成价：粮果茶与稀罕物 2 文，寻常菜蔬 1 文，做好的熟食 6 文
SELL_TIER2 = [
    "dao", "mai", "yumi", "dou", "shu", "ji", "liang", "cha", "gua", "biqi",
    "ou", "dongsun", "lingjiao", "jiaobai", "baihe", "yimi", "ganzhe", "huasheng",
    "shanyao", "shi", "lizi", "putao", "juzi", "tao", "xing", "li", "zao",
    "shiliu", "pipa", "yangmei", "lizhi", "pingguo", "cheng", "hetao", "mei",
    "gui", "shuixian", "lamei",
]


def main():
    with open(SRC, encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    crops = {}
    for c in data.get("crops") or []:
        cid, name = c.get("id"), c.get("name")
        if not cid or not name:
            raise SystemExit("存在缺 id/name 的作物")
        if cid in crops:
            raise SystemExit("作物 id 重复：" + cid)
        crops[cid] = name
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

    lines = [
        "/* 由 scripts/gen-yizhan-catalog.py 从 data/guiyunju.yaml 生成，请勿手改 */",
        "export const CROP_NAMES = " + json.dumps(crops, ensure_ascii=False, indent=2) + ";",
        "",
        "export const DISH_NAMES = " + json.dumps(dishes, ensure_ascii=False, indent=2) + ";",
        "",
        "export const SELL_TIER2 = new Set(" + json.dumps(SELL_TIER2, ensure_ascii=False) + ");",
        "",
    ]
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print("已生成 %s（作物 %d，熟食 %d，二文档 %d）" % (OUT, len(crops), len(dishes), len(SELL_TIER2)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
