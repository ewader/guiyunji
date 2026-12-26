/* 归云集 · 岁时节庆层
   给每个岁时节日一套轻装饰：站名旁朱砂小印 + 首页「岁时笺」，共 13 个节日。
   元旦（12-30 ~ 01-03）跨度跨年；腊八、小年、元宵、二月二、端午、七夕、中秋、重阳
   在节前三天到当天出现；除夕、寒食节前两天到当天；春节从初一到初七；清明当天和次日。
   今天是哪天一律按北京时间（UTC+8）算；节日日期来自 baseof 注入的 window.GY_FESTS
   （源头 data/lunarfests.yaml）。网址加 ?fest=2027-02-06 可预览指定日期。 */
(function () {
  'use strict';

  var FESTS = window.GY_FESTS || {};
  function ymdToNum(y, m, d) { return Math.floor(Date.UTC(y, m - 1, d) / 86400000); }
  function todayNum() {
    var q = null;
    try {
      var m = /[?&]fest=(\d{4}-\d{2}-\d{2})/.exec(location.search || '');
      if (m) q = m[1];
    } catch (e) {}
    if (q) {
      var p = q.split('-');
      return ymdToNum(+p[0], +p[1], +p[2]);
    }
    return Math.floor((Date.now() + 8 * 3600000) / 86400000);
  }

  /* ── 节日配置：印文、画稿、出现窗口（节前几天 / 节后几天）、文案 ── */
  var LUNAR = {
    '元旦': '一月一日', '腊八': '腊月初八', '小年': '腊月廿三', '除夕': '腊月最后一日', '春节': '正月初一',
    '元宵': '正月十五', '二月二': '二月初二', '寒食': '清明前一日', '清明': '节气',
    '端午': '五月初五', '七夕': '七月初七', '中秋': '八月十五', '重阳': '九月初九'
  };
  var CONF = {
    '元旦': { key: 'yuandan', seal: '元旦', art: 'meiDeng', before: 2, after: 2,
      dayTitle: '元旦', preTitle: '岁末', postTitle: '新岁',
      dayLine: '一元复始，万象更新。', preLine: '旧岁将尽，新元将启。', postLine: '一元复始，万象更新。' },
    '腊八': { key: 'laba', seal: '岁朝', art: 'laba', before: 3, after: 0,
      dayTitle: '腊八', preTitle: '腊八将至',
      dayLine: '过了腊八就是年，喝碗热粥暖一暖。', preLine: '腊八将近，年味渐浓。' },
    '小年': { key: 'xiaonian', seal: '小年', art: 'xiaonian', before: 3, after: 0,
      dayTitle: '小年', preTitle: '小年将至',
      dayLine: '二十三，糖瓜粘，灶王上天言好事。', preLine: '小年将近，扫尘备糖瓜。' },
    '除夕': { key: 'chuxi', seal: '除夕', art: 'chuxi', before: 2, after: 0,
      dayTitle: '除夕', preTitle: '除夕将至',
      dayLine: '爆竹声中一岁除，春风送暖入屠苏。', preLine: '扫尘、贴福、备年饭，只等除夕。' },
    '春节': { key: 'chunjie', seal: '新春', art: 'meiDeng', before: 0, after: 6,
      dayTitle: '春节', postTitle: '正月',
      dayLine: '一元复始，万象更新。', postLine: '正月里来是新年，见面道声新年好。' },
    '元宵': { key: 'yuanxiao', seal: '元宵', art: 'yuanxiao', before: 3, after: 0,
      dayTitle: '元宵', preTitle: '元宵将至',
      dayLine: '灯火良宵，花好月圆。', preLine: '正月十五闹元宵，灯先挂起来了。' },
    '二月二': { key: 'eryue', seal: '岁朝', art: 'eryue', before: 3, after: 0,
      dayTitle: '龙抬头', preTitle: '二月二将至',
      dayLine: '二月二，龙抬头，春耕从此起。', preLine: '柳梢软了，二月二龙要抬头。' },
    '寒食': { key: 'hanshi', seal: '寒食', art: 'hanshi', before: 2, after: 0,
      dayTitle: '寒食', preTitle: '寒食将至',
      dayLine: '寒食禁火，青团新绿。', preLine: '寒食将近，柳色青青。' },
    '清明': { key: 'qingming', seal: '清明', art: 'qingming', before: 0, after: 1,
      dayTitle: '清明', postTitle: '清明', postLine: '清明过后，踏青插柳，雨洗青山。',
      dayLine: '清明时节，踏青插柳，纸鸢上天。' },
    '端午': { key: 'duanwu', seal: '端午', art: 'duanwu', before: 3, after: 0,
      dayTitle: '端午', preTitle: '端午将至',
      dayLine: '艾叶菖蒲挂上门，剥只粽子过端阳。', preLine: '粽叶泡上了，端午将近。' },
    '七夕': { key: 'qixi', seal: '七夕', art: 'qixi', before: 3, after: 0,
      dayTitle: '七夕', preTitle: '七夕将至',
      dayLine: '金风玉露一相逢，便胜却人间无数。', preLine: '星河渐明，七夕将近。' },
    '中秋': { key: 'zhongqiu', seal: '中秋', art: 'zhongqiu', before: 3, after: 0,
      dayTitle: '中秋', preTitle: '中秋将至',
      dayLine: '但愿人长久，千里共婵娟。', preLine: '桂子飘香，月快圆了。' },
    '重阳': { key: 'chongyang', seal: '重阳', art: 'chongyang', before: 3, after: 0,
      dayTitle: '重阳', preTitle: '重阳将至',
      dayLine: '九九重阳，登高赏菊，茱萸插鬓。', preLine: '菊花开好了，重阳将近。' }
  };
  var ORDER = ['元旦', '腊八', '小年', '除夕', '春节', '元宵', '二月二', '寒食', '清明', '端午', '七夕', '中秋', '重阳'];

  var EV = [];
  Object.keys(FESTS).forEach(function (y) {
    var t = FESTS[y] || {};
    ORDER.forEach(function (name) {
      if (!t[name] || !CONF[name]) return;
      var p = t[name].split('-');
      EV.push({ name: name, num: ymdToNum(+y, +p[0], +p[1]), c: CONF[name] });
    });
  });
  if (!EV.length) return;
  EV.sort(function (a, b) { return a.num - b.num; });

  function cnDay(n) { return ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][n - 1] || String(n); }

  function phaseFor(tn) {
    var cand = [];
    EV.forEach(function (e) {
      var d = tn - e.num;
      if (d >= -e.c.before && d <= e.c.after) cand.push({ e: e, d: d });
    });
    if (!cand.length) return null;
    /* 正日优先；同为正日（如 2031 元旦即腊八）时农历节日优先。
       没有正日时：元旦完整占住自己的窗口（12-30~01-03），其余取最近，再按 ORDER 次序 */
    var exact = cand.filter(function (x) { return x.d === 0; });
    var pick;
    if (exact.length) {
      pick = null;
      for (var i = 0; i < exact.length; i++) {
        if (exact[i].e.name !== '元旦') { pick = exact[i]; break; }
      }
      pick = pick || exact[0];
    } else {
      cand.sort(function (a, b) {
        var ay = a.e.name === '元旦' ? 0 : 1, by = b.e.name === '元旦' ? 0 : 1;
        if (ay !== by) return ay - by;
        if (Math.abs(a.d) !== Math.abs(b.d)) return Math.abs(a.d) - Math.abs(b.d);
        return ORDER.indexOf(a.e.name) - ORDER.indexOf(b.e.name);
      });
      pick = cand[0];
    }
    var best = pick.e;
    var c = best.c, d = pick.d, title, line, meta;
    if (d < 0) {
      title = c.preTitle || (best.name + '将至');
      line = c.preLine || c.dayLine;
      meta = '距' + best.name + ' ' + (-d) + ' 天';
    } else if (d === 0) {
      title = c.dayTitle; line = c.dayLine; meta = LUNAR[best.name] || '';
    } else {
      title = c.postTitle || c.dayTitle;
      line = c.postLine || c.dayLine;
      if (c.key === 'chunjie') meta = '正月初' + cnDay(d + 1);
      else if (c.key === 'yuandan') {
        var nextSpring = null;
        EV.forEach(function (e) { if (e.name === '春节' && e.num > tn && !nextSpring) nextSpring = e; });
        meta = nextSpring ? '距春节 ' + (nextSpring.num - tn) + ' 天' : '';
      } else meta = '';
    }
    return { key: c.key, seal: c.seal, art: c.art, title: title, line: line, meta: meta };
  }

  /* ── 工笔小品：共用零件 ── */
  function blossom(cx, cy, r, fill, center) {
    var s = '<g transform="translate(' + cx + ',' + cy + ')">';
    for (var i = 0; i < 5; i++) {
      s += '<ellipse cx="0" cy="' + (-r * 0.62).toFixed(2) + '" rx="' + (r * 0.46).toFixed(2) +
        '" ry="' + (r * 0.62).toFixed(2) + '" fill="' + fill + '" transform="rotate(' + (i * 72) + ')"/>';
    }
    s += '<circle r="' + (r * 0.24).toFixed(2) + '" fill="' + (center || '#f0cf78') + '"/>';
    for (var j = 0; j < 5; j++) {
      var a = (j * 72 - 90) * Math.PI / 180;
      s += '<circle cx="' + (Math.cos(a) * r * 0.48).toFixed(2) + '" cy="' + (Math.sin(a) * r * 0.48).toFixed(2) +
        '" r="0.65" fill="#f8e3ac"/>';
    }
    return s + '</g>';
  }
  function plumSvg() {
    var red = 'var(--cinnabar)';
    return '<svg class="fest-plum" viewBox="0 0 280 170" aria-hidden="true">' +
      '<g fill="none" stroke="var(--fest-branch,#6d5a4b)" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M278 18 C 236 22 214 38 190 54 C 168 69 146 74 124 92 C 108 105 94 114 74 126" stroke-width="3"/>' +
        '<path d="M224 32 C 214 48 198 58 180 64" stroke-width="1.8"/>' +
        '<path d="M166 74 C 154 90 150 104 142 120" stroke-width="1.8"/>' +
        '<path d="M132 88 C 118 78 106 64 98 50" stroke-width="1.8"/>' +
        '<path d="M102 110 C 86 104 72 94 62 80" stroke-width="1.6"/>' +
        '<path d="M206 44 C 204 58 208 70 214 80" stroke-width="1.4"/>' +
      '</g>' +
      blossom(98, 50, 7.4, red) + blossom(142, 120, 8, red) + blossom(180, 64, 6.4, red) +
      blossom(62, 80, 6.4, red) + blossom(214, 80, 5.8, 'var(--cinnabar-soft,' + red + ')') +
      '<circle cx="74" cy="126" r="3" fill="var(--cinnabar-deep,' + red + ')"/>' +
      '<circle cx="166" cy="74" r="2.5" fill="var(--cinnabar-deep,' + red + ')"/>' +
      '<circle cx="224" cy="32" r="2.7" fill="var(--cinnabar-deep,' + red + ')"/>' +
      '<circle cx="112" cy="74" r="2.3" fill="var(--cinnabar-deep,' + red + ')"/>' +
      '</svg>';
  }
  function lanternSvg(cls) {
    return '<svg class="fest-lantern ' + cls + '" viewBox="0 0 44 106" aria-hidden="true">' +
      '<line x1="22" y1="0" x2="22" y2="13" stroke="var(--fest-branch,#6d5a4b)" stroke-width="1.4"/>' +
      '<rect x="15" y="12" width="14" height="5" rx="1.5" fill="var(--fest-gold,#d9a441)"/>' +
      '<path d="M22 17 C 4 22 4 56 22 61 C 40 56 40 22 22 17 Z" fill="var(--cinnabar)" stroke="var(--cinnabar-deep,#a83424)" stroke-width="1.1"/>' +
      '<path d="M22 18 C 13 24 13 54 22 60 M22 18 C 31 24 31 54 22 60" fill="none" stroke="#f0cf78" stroke-width="1" opacity=".55"/>' +
      '<rect x="15" y="60" width="14" height="5" rx="1.5" fill="var(--fest-gold,#d9a441)"/>' +
      '<circle cx="22" cy="68" r="2.6" fill="var(--fest-gold,#d9a441)"/>' +
      '<g stroke="var(--cinnabar)" stroke-width="1.5" stroke-linecap="round">' +
        '<path d="M22 72 L22 98"/><path d="M19 72 L17 94"/><path d="M25 72 L27 94"/>' +
      '</g></svg>';
  }
  function wrap(inner) {
    return '<svg class="fest-plum" viewBox="0 0 280 170" aria-hidden="true">' + inner + '</svg>';
  }
  var BR = 'var(--fest-branch,#6d5a4b)', RED = 'var(--cinnabar)', DEEP = 'var(--cinnabar-deep,#9c2e1f)';

  /* 腊八：腊梅枝 + 一碗腊八粥 */
  function artLaba() {
    var yel = '#e3b24a';
    return wrap(
      '<g fill="none" stroke="' + BR + '" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M272 34 C 238 34 214 48 190 62 C 166 76 140 86 110 98" stroke-width="3"/>' +
        '<path d="M216 44 C 208 60 196 68 184 72" stroke-width="1.8"/>' +
        '<path d="M160 82 C 150 98 148 112 144 126" stroke-width="1.8"/>' +
        '<path d="M236 38 C 232 52 236 62 242 72" stroke-width="1.4"/>' +
        '<path d="M126 92 C 112 84 100 72 92 58" stroke-width="1.5"/>' +
      '</g>' +
      blossom(92, 58, 6.6, yel, '#b98724') + blossom(132, 96, 7.4, yel, '#b98724') +
      blossom(184, 72, 6.6, yel, '#b98724') + blossom(242, 72, 5.8, yel, '#b98724') +
      '<circle cx="272" cy="34" r="2.8" fill="#b98724"/><circle cx="112" cy="100" r="2.4" fill="#b98724"/>' +
      '<g transform="translate(186,118)">' +
        '<ellipse cx="0" cy="30" rx="48" ry="9" fill="#3a3a30" opacity=".12"/>' +
        '<path d="M-36 4 Q -33 29 0 29 Q 33 29 36 4 Z" fill="#e9e2d0" stroke="#b9ab8b" stroke-width="1.6"/>' +
        '<ellipse cx="0" cy="4" rx="36" ry="9" fill="#f5efe0" stroke="#b9ab8b" stroke-width="1.6"/>' +
        '<ellipse cx="0" cy="4" rx="29" ry="6.5" fill="#a8694a"/>' +
        '<circle cx="-14" cy="3" r="3" fill="#e7c04a"/><circle cx="-4" cy="1" r="2.6" fill="#b83b2a"/>' +
        '<circle cx="8" cy="4" r="3" fill="#f3e2c0"/><circle cx="17" cy="2" r="2.4" fill="#8aa05e"/>' +
        '<circle cx="1" cy="7" r="2" fill="#6b4a3a"/>' +
        '<path d="M-12 -12 q 5 -7 0 -15 M2 -14 q 5 -7 0 -15 M14 -12 q 5 -7 0 -14" fill="none" stroke="#fffdf7" stroke-width="1.8" opacity=".85" stroke-linecap="round"/>' +
      '</g>');
  }
  /* 小年：梅枝 + 一碟糖瓜 */
  function artXiaonian() {
    var red = 'var(--cinnabar)';
    return wrap(
      '<g fill="none" stroke="' + BR + '" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M274 28 C 238 32 214 46 190 60 C 166 74 140 82 104 100" stroke-width="2.8"/>' +
        '<path d="M216 42 C 206 58 194 66 180 70" stroke-width="1.8"/>' +
        '<path d="M156 78 C 146 94 144 108 140 122" stroke-width="1.8"/>' +
        '<path d="M240 36 C 236 50 240 60 246 70" stroke-width="1.4"/>' +
      '</g>' +
      blossom(104, 100, 7.2, red) + blossom(140, 80, 6, red) +
      blossom(196, 62, 6.4, red) + blossom(246, 70, 5.6, red) +
      '<circle cx="274" cy="28" r="2.8" fill="' + DEEP + '"/><circle cx="158" cy="90" r="2.4" fill="' + DEEP + '"/>' +
      '<circle cx="218" cy="44" r="2.5" fill="' + DEEP + '"/>' +
      '<g transform="translate(178,124)">' +
        '<ellipse cx="0" cy="20" rx="48" ry="10" fill="#3a3a30" opacity=".12"/>' +
        '<ellipse cx="0" cy="12" rx="46" ry="11" fill="#fbf8f0" stroke="#cfc3aa" stroke-width="1.6"/>' +
        '<ellipse cx="0" cy="9" rx="35" ry="7" fill="#f1ece0"/>' +
        '<circle cx="-2" cy="-10" r="12" fill="#e8b65c" stroke="#b6802f" stroke-width="1.3"/>' +
        '<circle cx="-17" cy="-3" r="13" fill="#e0a94c" stroke="#b6802f" stroke-width="1.4"/>' +
        '<circle cx="14" cy="-2" r="13" fill="#e5ae52" stroke="#b6802f" stroke-width="1.4"/>' +
        '<g fill="#fff3d6" opacity=".85"><circle cx="-21" cy="-7" r="1.2"/><circle cx="-13" cy="-1" r="1.1"/>' +
        '<circle cx="-17" cy="-9" r="1"/><circle cx="10" cy="-6" r="1.2"/><circle cx="18" cy="0" r="1.1"/>' +
        '<circle cx="14" cy="-8" r="1"/><circle cx="-1" cy="-14" r="1.1"/><circle cx="3" cy="-8" r="1"/></g>' +
      '</g>');
  }
  /* 元宵：灯笼 + 一碗汤圆 */
  function artYuanxiao() {
    return lanternSvg('a') + lanternSvg('b') + wrap(
      '<circle cx="92" cy="46" r="28" fill="#f0d48a" opacity=".28"/>' +
      '<g transform="translate(108,108)">' +
        '<ellipse cx="0" cy="30" rx="46" ry="9" fill="#3a3a30" opacity=".12"/>' +
        '<path d="M-34 4 Q -31 28 0 28 Q 31 28 34 4 Z" fill="#e9e2d0" stroke="#b9ab8b" stroke-width="1.6"/>' +
        '<ellipse cx="0" cy="4" rx="34" ry="8.5" fill="#f5efe0" stroke="#b9ab8b" stroke-width="1.6"/>' +
        '<circle cx="-14" cy="-1" r="8" fill="#fffdf7"/><circle cx="0" cy="-4" r="8" fill="#fffdf7"/>' +
        '<circle cx="14" cy="-1" r="8" fill="#fffdf7"/>' +
        '<path d="M-10 -16 q 5 -7 0 -15 M4 -18 q 5 -7 0 -15" fill="none" stroke="#fffdf7" stroke-width="1.8" opacity=".9" stroke-linecap="round"/>' +
      '</g>');
  }
  /* 二月二：柳枝 + 春燕 */
  function artEryue() {
    var leaves = [[152, 72], [134, 88], [116, 106], [102, 130], [196, 52], [216, 40], [238, 31],
      [172, 86], [176, 106], [116, 42], [136, 50], [258, 56], [260, 76]];
    var lv = '';
    for (var i = 0; i < leaves.length; i++) {
      lv += '<ellipse cx="' + leaves[i][0] + '" cy="' + leaves[i][1] + '" rx="8" ry="3" fill="#9db97f" transform="rotate(' +
        (i % 2 ? 32 : -28) + ' ' + leaves[i][0] + ' ' + leaves[i][1] + ')"/>';
    }
    return wrap(
      '<g fill="none" stroke="#6f8f5a" stroke-linecap="round">' +
        '<path d="M268 24 C 226 30 190 44 160 66 C 136 84 116 104 102 128" stroke-width="2.6"/>' +
        '<path d="M214 38 C 196 62 180 86 170 118" stroke-width="1.7"/>' +
        '<path d="M176 54 C 156 52 136 48 116 40" stroke-width="1.7"/>' +
        '<path d="M262 26 C 252 48 250 68 258 88" stroke-width="1.4"/>' +
      '</g>' + lv +
      '<g fill="var(--fest-ink,#3a4448)"><path d="M54 84 q 13 -11 24 -2 q 8 -8 20 -8 q -9 8 -11 17 q -14 8 -27 -2 q -11 2 -19 10 q 5 -9 13 -15 z"/>' +
      '<path d="M46 120 q 9 -8 17 -2 q 6 -6 15 -6 q -7 6 -8 13 q -10 6 -20 -1 q -8 1 -14 7 q 4 -7 10 -11 z" opacity=".8"/></g>' +
      '<circle cx="30" cy="44" r="14" fill="#f0cf78" opacity=".35"/>');
  }
  /* 青团盘（寒食、清明共用） */
  function qingtuanPlate() {
    return '<g transform="translate(128,122)">' +
      '<ellipse cx="0" cy="22" rx="54" ry="11" fill="#3a3a30" opacity=".12"/>' +
      '<ellipse cx="0" cy="14" rx="52" ry="12" fill="#fbf8f0" stroke="#cfc3aa" stroke-width="1.6"/>' +
      '<ellipse cx="0" cy="11" rx="40" ry="8" fill="#f1ece0"/>' +
      '<circle cx="-20" cy="0" r="16" fill="#8dae6f" stroke="#5f7f4a" stroke-width="1.4"/>' +
      '<circle cx="2" cy="-5" r="16" fill="#97b678" stroke="#5f7f4a" stroke-width="1.4"/>' +
      '<circle cx="22" cy="1" r="16" fill="#8dae6f" stroke="#5f7f4a" stroke-width="1.4"/>' +
      '<ellipse cx="-24" cy="-5" rx="5" ry="2.6" fill="#c2d8a6" opacity=".7"/>' +
      '<ellipse cx="-2" cy="-10" rx="5" ry="2.6" fill="#c2d8a6" opacity=".7"/>' +
      '<ellipse cx="18" cy="-4" rx="5" ry="2.6" fill="#c2d8a6" opacity=".7"/></g>';
  }
  /* 寒食：柳枝 + 青团 */
  function artHanshi() {
    var leaves = [[236, 44], [242, 64], [246, 86], [220, 58], [210, 82], [198, 104], [172, 70], [150, 86], [128, 98]];
    var lv = '';
    for (var i = 0; i < leaves.length; i++) {
      lv += '<ellipse cx="' + leaves[i][0] + '" cy="' + leaves[i][1] + '" rx="8" ry="3" fill="#a7c08c" transform="rotate(' +
        (i % 2 ? 48 : 24) + ' ' + leaves[i][0] + ' ' + leaves[i][1] + ')"/>';
    }
    return wrap(
      '<g fill="none" stroke="#7f9e68" stroke-linecap="round">' +
        '<path d="M264 28 C 242 38 224 52 208 72 C 192 92 180 106 164 118" stroke-width="2.4"/>' +
        '<path d="M244 40 C 240 66 242 92 250 116" stroke-width="1.7"/>' +
        '<path d="M230 44 C 222 62 210 82 190 96" stroke-width="1.7"/>' +
      '</g>' + lv + qingtuanPlate());
  }
  /* 清明：柳丝 + 纸鸢 */
  function artQingming() {
    var leaves = [[232, 48], [238, 72], [240, 98], [214, 66], [204, 92], [188, 114], [252, 58], [254, 84]];
    var lv = '';
    for (var i = 0; i < leaves.length; i++) {
      lv += '<ellipse cx="' + leaves[i][0] + '" cy="' + leaves[i][1] + '" rx="8" ry="3" fill="#a7c08c" transform="rotate(' +
        (i % 2 ? 52 : 28) + ' ' + leaves[i][0] + ' ' + leaves[i][1] + ')"/>';
    }
    return wrap(
      '<g fill="none" stroke="#7f9e68" stroke-linecap="round">' +
        '<path d="M264 28 C 244 42 228 62 218 88 C 210 106 202 120 190 132" stroke-width="2.2"/>' +
        '<path d="M242 42 C 240 68 244 94 252 116" stroke-width="1.7"/>' +
        '<path d="M230 46 C 222 64 210 84 196 98" stroke-width="1.6"/>' +
      '</g>' + lv +
      '<g transform="translate(118,74) rotate(12)">' +
        '<path d="M0 -34 L26 0 L0 40 L-26 0 Z" fill="#f3e3c2" stroke="#b89a6a" stroke-width="1.6"/>' +
        '<path d="M0 -34 L0 40 M-26 0 L26 0" stroke="#b89a6a" stroke-width="1.2" fill="none"/>' +
        '<path d="M0 -10 l12 6 l-12 6 l-12 -6 z" fill="#c8422f" opacity=".8"/>' +
        '<path d="M0 40 q -12 14 -2 26 q 10 10 0 22 q -10 8 -2 20" fill="none" stroke="#b23a2e" stroke-width="1.4" stroke-linecap="round"/>' +
        '<path d="M-8 74 l-6 5 l8 3 M-6 94 l-7 4 l7 5" fill="#b23a2e" opacity=".8"/>' +
      '</g>');
  }
  /* 端午：艾草菖蒲 + 粽子 */
  function zongzi(cx, cy, s) {
    return '<g transform="translate(' + cx + ',' + cy + ') scale(' + s + ')">' +
      '<path d="M-30 20 Q -8 26 30 20 L0 -30 Z" fill="#6f9459" stroke="#4f6e3e" stroke-width="1.6" stroke-linejoin="round"/>' +
      '<path d="M0 -30 L-9 22 M0 -30 L10 22" fill="none" stroke="#d6d2a8" stroke-width="1.2" opacity=".8"/>' +
      '<path d="M-20 12 Q 0 17 20 12" fill="none" stroke="#e4dcb8" stroke-width="1.6"/>' +
      '<path d="M0 -30 q 4 -10 10 -12 q -2 8 -4 12" fill="#6f9459" stroke="#4f6e3e" stroke-width="1.2"/></g>';
  }
  function artDuanwu() {
    return wrap(
      '<g fill="none" stroke-linecap="round">' +
        '<path d="M62 144 C 58 104 54 68 44 34" stroke="#6f8f5a" stroke-width="4"/>' +
        '<path d="M84 144 C 84 104 88 68 96 30" stroke="#5f7f4a" stroke-width="4"/>' +
        '<path d="M104 146 C 112 108 126 76 146 50" stroke="#7f9e68" stroke-width="3.4"/>' +
      '</g>' +
      '<g fill="#7f9e68"><ellipse cx="52" cy="70" rx="10" ry="3.6" transform="rotate(-58 52 70)"/>' +
      '<ellipse cx="64" cy="102" rx="10" ry="3.6" transform="rotate(52 64 102)"/>' +
      '<ellipse cx="92" cy="62" rx="10" ry="3.6" transform="rotate(62 92 62)"/>' +
      '<ellipse cx="86" cy="96" rx="10" ry="3.6" transform="rotate(-54 86 96)"/>' +
      '<ellipse cx="126" cy="86" rx="10" ry="3.6" transform="rotate(58 126 86)"/></g>' +
      zongzi(214, 106, 1.25) + zongzi(242, 130, .85) +
      '<circle cx="168" cy="128" r="10" fill="' + RED + '" stroke="' + DEEP + '" stroke-width="1.2"/>' +
      '<path d="M168 118 L168 112 M162 132 q 6 8 12 0" fill="none" stroke="#d9a441" stroke-width="1.6"/>');
  }
  /* 七夕：双鹊星河 */
  function artQixi() {
    var stars = [[50, 58], [84, 34], [118, 52], [152, 30], [188, 44], [226, 36], [250, 62], [72, 96], [232, 96]];
    var st = '';
    for (var i = 0; i < stars.length; i++) st += '<circle cx="' + stars[i][0] + '" cy="' + stars[i][1] + '" r="' + (2 + (i % 2) * .8) + '" fill="#d9a441" opacity=".85"/>';
    function bird(cx, cy, s, flip) {
      return '<g transform="translate(' + cx + ',' + cy + ') scale(' + (flip ? -s : s) + ',' + s + ')">' +
        '<path d="M-18 0 Q -6 -9 4 -3 L 20 -12 Q 10 0 8 4 Q -2 8 -18 0 Z" fill="var(--fest-ink,#3a4448)"/>' +
        '<circle cx="-15" cy="-2" r="3.4" fill="var(--fest-ink,#3a4448)"/><path d="M-18 -2 l-7 1.4 l7 1.8 z" fill="#d9a441"/></g>';
    }
    return wrap(
      '<path d="M28 118 Q 140 76 252 110" fill="none" stroke="#d9a441" stroke-width="1.4" stroke-dasharray="1 7" stroke-linecap="round"/>' +
      st + bird(112, 88, 1.15, false) + bird(182, 80, 1.05, true) +
      '<circle cx="146" cy="114" r="5" fill="' + RED + '"/><circle cx="134" cy="120" r="2.4" fill="#d9a441"/>');
  }
  /* 中秋：满月 + 桂枝 + 月饼 */
  function artZhongqiu() {
    var leaves = [[248, 42], [228, 54], [208, 66], [186, 84], [164, 98], [140, 110], [232, 78], [212, 96]];
    var lv = '';
    for (var i = 0; i < leaves.length; i++) {
      lv += '<ellipse cx="' + leaves[i][0] + '" cy="' + leaves[i][1] + '" rx="8" ry="3.2" fill="#7f9e68" transform="rotate(' +
        (i % 2 ? 28 : -24) + ' ' + leaves[i][0] + ' ' + leaves[i][1] + ')"/>';
    }
    var fl = [[236, 58], [220, 72], [200, 84], [178, 98], [154, 106], [254, 48]];
    for (var j = 0; j < fl.length; j++) {
      lv += '<g transform="translate(' + fl[j][0] + ',' + fl[j][1] + ')">' +
        '<circle cx="-3.5" cy="0" r="2.6" fill="#f0cf78"/><circle cx="3.5" cy="0" r="2.6" fill="#f0cf78"/>' +
        '<circle cx="0" cy="-3.5" r="2.6" fill="#f0cf78"/><circle cx="0" cy="3.5" r="2.6" fill="#f0cf78"/></g>';
    }
    return wrap(
      '<circle cx="188" cy="64" r="46" fill="#f0d48a" opacity=".22"/>' +
      '<circle cx="188" cy="64" r="36" fill="#f7e9bf" stroke="#e3cd92" stroke-width="1.6"/>' +
      '<circle cx="176" cy="56" r="7" fill="#eedcae" opacity=".8"/><circle cx="198" cy="74" r="9" fill="#eedcae" opacity=".7"/>' +
      '<circle cx="200" cy="52" r="4.5" fill="#eedcae" opacity=".7"/>' +
      '<g fill="none" stroke="' + BR + '" stroke-linecap="round"><path d="M272 34 C 238 40 212 54 188 74 C 168 90 146 102 118 114" stroke-width="2.6"/></g>' +
      lv +
      '<g transform="translate(216,126)"><ellipse cx="0" cy="16" rx="30" ry="7" fill="#3a3a30" opacity=".14"/>' +
      '<circle r="23" fill="#c98a45" stroke="#9c672e" stroke-width="1.6"/>' +
      '<circle r="15" fill="none" stroke="#9c672e" stroke-width="1.2" stroke-dasharray="3 3"/>' +
      '<path d="M-6 0 h12 M0 -6 v12" stroke="#9c672e" stroke-width="1.4"/><circle r="3" fill="#9c672e"/></g>');
  }
  /* 重阳：菊花 + 茱萸 */
  function mum(cx, cy, r, color) {
    var s = '<g transform="translate(' + cx + ',' + cy + ')">';
    for (var i = 0; i < 12; i++) {
      s += '<ellipse cx="0" cy="' + (-r * 0.66).toFixed(2) + '" rx="' + (r * 0.26).toFixed(2) + '" ry="' +
        (r * 0.62).toFixed(2) + '" fill="' + color + '" transform="rotate(' + (i * 30) + ')" opacity=".95"/>';
    }
    return s + '<circle r="' + (r * 0.28).toFixed(2) + '" fill="#c9922e"/></g>';
  }
  function artChongyang() {
    return wrap(
      '<g fill="none" stroke="#7f9660" stroke-width="2.4" stroke-linecap="round">' +
        '<path d="M88 148 Q 82 108 72 82"/><path d="M106 148 Q 106 100 112 64"/><path d="M124 150 Q 140 118 158 94"/>' +
      '</g>' +
      '<g fill="#8da46c"><ellipse cx="66" cy="112" rx="10" ry="3.8" transform="rotate(-38 66 112)"/>' +
      '<ellipse cx="116" cy="102" rx="10" ry="3.8" transform="rotate(42 116 102)"/>' +
      '<ellipse cx="142" cy="124" rx="10" ry="3.8" transform="rotate(-28 142 124)"/></g>' +
      mum(72, 74, 21, '#e8be44') + mum(112, 54, 23, '#f3e2b8') + mum(160, 86, 17, '#dd9a3e') +
      '<g fill="none" stroke="' + BR + '" stroke-linecap="round">' +
        '<path d="M272 44 C 246 58 222 78 196 104" stroke-width="2.4"/>' +
        '<path d="M242 62 C 240 76 232 86 222 92" stroke-width="1.6"/>' +
        '<path d="M252 56 C 258 70 258 82 252 92" stroke-width="1.6"/>' +
      '</g>' +
      '<g fill="' + RED + '" stroke="' + DEEP + '" stroke-width="1"><circle cx="226" cy="90" r="6"/><circle cx="240" cy="82" r="5.6"/>' +
      '<circle cx="214" cy="100" r="5"/><circle cx="256" cy="88" r="5"/><circle cx="244" cy="98" r="4.4"/></g>' +
      '<g fill="#8da46c"><ellipse cx="206" cy="86" rx="8" ry="3" transform="rotate(-30 206 86)"/>' +
      '<ellipse cx="262" cy="70" rx="8" ry="3" transform="rotate(32 262 70)"/></g>');
  }
  /* 除夕鞭炮 */
  function firecrackerSvg() {
    var s = '<svg class="fest-extra fest-extra--fire" viewBox="0 0 60 84" aria-hidden="true">' +
      '<path d="M30 4 L30 18" stroke="#8a5a3a" stroke-width="2"/>';
    for (var i = 0; i < 5; i++) {
      var cy = 22 + i * 11, cx = (i % 2 ? 4 : -4);
      s += '<rect x="' + (cx - 4) + '" y="' + cy + '" width="8" height="11" rx="2.5" fill="' + RED + '" stroke="' + DEEP +
        '" stroke-width="1" transform="rotate(' + (i % 2 ? 16 : -16) + ' ' + cx + ' ' + (cy + 5) + ')"/>';
    }
    return s + '</svg>';
  }
  function artHtml(kind) {
    switch (kind) {
      case 'meiDeng': return plumSvg() + lanternSvg('a') + lanternSvg('b');
      case 'chuxi': return plumSvg() + lanternSvg('a') + lanternSvg('b') + firecrackerSvg();
      case 'laba': return artLaba();
      case 'xiaonian': return artXiaonian();
      case 'yuanxiao': return artYuanxiao();
      case 'eryue': return artEryue();
      case 'hanshi': return artHanshi();
      case 'qingming': return artQingming();
      case 'duanwu': return artDuanwu();
      case 'qixi': return artQixi();
      case 'zhongqiu': return artZhongqiu();
      case 'chongyang': return artChongyang();
      default: return plumSvg() + lanternSvg('a') + lanternSvg('b');
    }
  }
  function esc(s) { return String(s == null ? '' : s); }

  function main() {
    var tn = todayNum();
    var ph = phaseFor(tn);
    if (!ph) return;
    document.documentElement.setAttribute('data-fest', ph.key);

    /* 页头站名旁朱砂小印：全站都有 */
    var brand = document.querySelector('.site-head .brand');
    if (brand && !brand.querySelector('.fest-seal')) {
      var seal = document.createElement('span');
      seal.className = 'fest-seal';
      seal.textContent = ph.seal;
      seal.setAttribute('aria-hidden', 'true');
      brand.appendChild(seal);
    }

    /* 首页：首屏下一条「岁时笺」，点进归云居 */
    if (document.body.classList.contains('home')) {
      var hero = document.querySelector('.hero');
      if (!hero || document.querySelector('.fest-strip')) return;
      var base = window.GY_BASE || '/';
      var sec = document.createElement('section');
      sec.className = 'fest-strip';
      sec.setAttribute('aria-label', '岁时笺：' + ph.title);
      sec.innerHTML =
        '<div class="wrap"><a class="fest-card" href="' + base + 'guiyunju/">' +
          '<span class="fest-art" aria-hidden="true">' + artHtml(ph.art) + '</span>' +
          '<span class="fest-main">' +
            '<span class="fest-head"><span class="fest-seal">' + esc(ph.seal) + '</span>' +
              '<span class="fest-title">' + esc(ph.title) + '</span>' +
              (ph.meta ? '<span class="fest-meta">' + esc(ph.meta) + '</span>' : '') +
            '</span>' +
            '<span class="fest-line">' + esc(ph.line) + '</span>' +
          '</span>' +
          '<span class="fest-go">入归云居 →</span>' +
        '</a></div>';
      hero.insertAdjacentElement('afterend', sec);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main);
  else main();
})();
