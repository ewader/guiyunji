#!/usr/bin/env python3
"""生成 data/lunarnewmoons.yaml：每个农历月初一对应的公历日期与月名。

用途：归云居按农历日算月相（初一新月、十五十六满月……）。
覆盖 2024–2035（与 solartimes.yaml 一致），前后各多备一个月边界。
重新生成：python3 scripts/gen-lunar-months.py（依赖 lunardate）
"""
from datetime import date, timedelta
from pathlib import Path

from lunardate import LunarDate

MONTH_NAMES = ['正月', '二月', '三月', '四月', '五月', '六月',
               '七月', '八月', '九月', '十月', '冬月', '腊月']

start = date(2023, 12, 1)
end = date(2036, 1, 31)
rows = []
d = start
while d <= end:
    ld = LunarDate.from_solar_date(d.year, d.month, d.day)
    if ld.day == 1:
        name = ('闰' if ld.isLeapMonth else '') + MONTH_NAMES[ld.month - 1]
        rows.append((d.isoformat(), name))
    d += timedelta(days=1)

out = Path(__file__).resolve().parent.parent / 'data' / 'lunarnewmoons.yaml'
with out.open('w', encoding='utf-8') as f:
    f.write('# 农历每月初一（新月）的公历日期与月名，供归云居算月相。\n')
    f.write('# 由 scripts/gen-lunar-months.py 用 lunardate 生成，勿手改日期。\n')
    f.write('months:\n')
    for ds, name in rows:
        f.write(f'  - start: "{ds}"\n    name: {name}\n')
print(f'{out}: {len(rows)} months')
