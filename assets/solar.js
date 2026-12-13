/**
 * 归云集 — 二十四节气时间轴
 * 数据来自页面内嵌的 #solarData（layouts/partials/solar-section.html 输出）：
 *   order  节气顺序（立春 … 大寒）
 *   years  [{year, fixed, terms:{节气名:"MM-DD HH:MM"}}]
 *   links  节气名 → 该节气专文路径（没有即「待补」）
 *   notes  节气名 → {text, cite}
 * 日期一律由交节时刻推导，不在模板里写死。
 */
(function () {
  'use strict';

  var dataEl = document.getElementById('solarData');
  var track = document.getElementById('solarTrack');
  if (!dataEl || !track) return;

  var data;
  try {
    data = JSON.parse(dataEl.textContent);
  } catch (e) {
    return;
  }

  var ORDER = data.order || [];
  var YEARS = (data.years || []).slice();
  var LINKS = data.links || {};
  var NOTES = data.notes || {};
  var now = new Date();

  if (!ORDER.length || !YEARS.length) return;

  /* ── 工具 ── */
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /* "MM-DD HH:MM" → {md:"MM.DD", hm:"HH:MM", date:Date, edge:bool} */
  function parse(year, at) {
    var md = at.slice(0, 5);
    var hm = at.slice(6, 11);
    var mm = +md.slice(0, 2);
    var dd = +md.slice(3, 5);
    var hh = +hm.slice(0, 2);
    var mi = +hm.slice(3, 5);
    return {
      md: md.replace('-', '.'),
      hm: hm,
      date: new Date(year, mm - 1, dd, hh, mi, 0, 0),
      edge: (hh >= 23 || (hh === 0 && mi <= 30))
    };
  }

  function yearEntry(y) {
    for (var i = 0; i < YEARS.length; i++) {
      if (YEARS[i].year === y) return YEARS[i];
    }
    return null;
  }

  /* 下一次交节：跨年份取最近的未来节气（时令专页右侧摘要用） */
  function nextTerm() {
    var best = null;
    YEARS.forEach(function (entry) {
      ORDER.forEach(function (name) {
        var at = entry.terms[name];
        if (!at) return;
        var t = parse(entry.year, at);
        if (t.date > now && (!best || t.date < best.date)) {
          best = { name: name, date: t.date, md: t.md, hm: t.hm };
        }
      });
    });
    return best;
  }

  /* 当前节气：本年已交节且最晚者；若一个都没交节（1 月初），退回上一年的大寒 */
  function currentTerm(entry) {
    var best = null;
    ORDER.forEach(function (name) {
      var at = entry.terms[name];
      if (!at) return;
      var t = parse(entry.year, at);
      if (t.date <= now && (!best || t.date > best.date)) {
        best = { name: name, date: t.date, md: t.md, hm: t.hm, edge: t.edge };
      }
    });
    return best;
  }

  /* ── 渲染 ── */
  var noteEl = document.getElementById('solarBarNote');
  var nowEl = document.getElementById('solarNow');

  var activeYear = (function () {
    var y = now.getFullYear();
    if (yearEntry(y)) return y;
    // 没当年数据，取最接近的
    var best = YEARS[0].year;
    YEARS.forEach(function (e) {
      if (Math.abs(e.year - y) < Math.abs(best - y)) best = e.year;
    });
    return best;
  })();

  /* 上方「时令笺」：既显示当前节气，也可被悬停／聚焦替换 */
  var state = { entry: null, cur: null, hover: null };

  var SEASON = ['春', '夏', '秋', '冬'];
  var SEASON_IDX = ['孟', '仲', '季'];
  var MONTH = ['正月', '二月', '三月', '四月', '五月', '六月',
    '七月', '八月', '九月', '十月', '十一月', '十二月'];
  var HOU_LABEL = ['初候', '二候', '三候'];

  function termMeta(name) {
    var i = ORDER.indexOf(name);
    if (i < 0) return null;
    return {
      i: i,
      season: SEASON_IDX[Math.floor((i % 6) / 2)] + SEASON[Math.floor(i / 6)],
      month: MONTH[Math.floor(i / 2)] + (i % 2 === 0 ? '节' : '中'),
      deg: (315 + i * 15) % 360
    };
  }

  function cardHTML(entry, name) {
    var t = entry.terms[name] ? parse(entry.year, entry.terms[name]) : null;
    var note = NOTES[name] || {};
    var written = !!LINKS[name];
    var isCur = !!(state.cur && state.cur.name === name);
    var meta = termMeta(name) || { i: 0, season: '', month: '', deg: 0 };
    var when = '';
    if (t) {
      when = '<b>' + entry.year + '.' + t.md + ' ' + t.hm + ' 交节</b>' +
        (isCur ? '当下之节' : (t.date <= now ? '已过' : '未到')) +
        (t.edge ? '　·　近午夜交节' : '');
    }

    var hou = '';
    if (note.hou && note.hou.length === 3) {
      hou = '<div class="sc-hou">' + note.hou.map(function (h, k) {
        return '<div><span>' + HOU_LABEL[k] + '</span><b>' + h + '</b></div>';
      }).join('') + '</div>';
    }

    return '<span class="wm" aria-hidden="true">' + SEASON[Math.floor(meta.i / 6)] + '</span>' +
      '<div class="sc-top">' +
        '<span class="sec-tag">时令笺</span>' +
        '<span class="sc-season">' + meta.season + ' · ' + meta.month + '</span>' +
        '<span class="sc-idx">第 ' + (meta.i + 1) + ' 节 / 24</span>' +
      '</div>' +
      '<div class="sc-main">' +
        '<div class="sc-name">' + name + '<small>太阳黄经 ' + meta.deg + '°</small></div>' +
        (when ? '<div class="sc-at">' + when + '</div>' : '') +
      '</div>' +
      hou +
      (note.text
        ? '<p class="sc-note">' + note.text +
          (note.cite ? '<cite>—— ' + note.cite + '</cite>' : '') + '</p>'
        : '') +
      '<div class="sc-foot">' +
        (written
          ? '<a class="sc-link" href="' + LINKS[name] + '">读这一节 →</a>'
          : '<span class="sc-link is-todo">这一节的文章还没写</span>') +
        '<span class="sc-hint">悬停时间轴可换看</span>' +
      '</div>';
  }

  function showCard(name) {
    if (!nowEl || !state.entry) return;
    if (name) {
      nowEl.innerHTML = cardHTML(state.entry, name);
      nowEl.classList.toggle('is-preview', !(state.cur && state.cur.name === name));
      return;
    }
    nowEl.innerHTML =
      '<div class="sc-top"><span class="sec-tag">时令笺</span><span class="sc-season">二十四节气</span></div>' +
      '<div class="sc-main"><div class="sc-name">—<small>该年尚未交节</small></div></div>';
    nowEl.classList.remove('is-preview');
  }

  function render(entry) {
    if (!entry) return;
    state.entry = entry;
    state.cur = currentTerm(entry);
    state.hover = null;

    /* 时间轴 */
    track.innerHTML = ORDER.map(function (name) {
      var at = entry.terms[name];
      var t = at ? parse(entry.year, at) : null;
      var written = !!LINKS[name];
      var cls = ['solar-cell'];
      var isNow = state.cur && name === state.cur.name;
      if (isNow) cls.push('is-now');
      else if (!written) cls.push('is-todo');
      else cls.push('is-past');
      if (t && t.edge) cls.push('is-edge');

      var inner = '<span class="n">' + name + '</span>' +
        '<span class="d">' + (t ? t.md : '—') + '</span>' +
        '<span class="t">' + (t ? t.hm : '') + '</span>';

      var body = written ? '<a href="' + LINKS[name] + '">' + inner + '</a>' : inner;
      var title = name + '　' + entry.year + '.' + (t ? t.md + ' ' + t.hm : '') + ' 交节' +
        (t && t.edge ? '（近午夜，日期以当天为准）' : '') +
        (written ? '' : '　尚无文章');
      return '<div class="' + cls.join(' ') + '" data-term="' + name + '" title="' + title + '">' + body + '</div>';
    }).join('');

    showCard(state.cur ? state.cur.name : null);

    /* 时令专页右侧：下一次交节 */
    var nextEl = document.getElementById('solarNext');
    if (nextEl) {
      var nx = nextTerm();
      nextEl.textContent = nx
        ? nx.name + '　' + nx.md + ' ' + nx.hm
        : '——';
    }

    /* 图例末尾的补注 */
    if (noteEl) {
      var edges = ORDER.filter(function (n) {
        var at = entry.terms[n];
        return at && parse(entry.year, at).edge;
      });
      noteEl.textContent = edges.length ? '· ' + entry.year + ' 年近午夜交节：' + edges.join('、') : '';
    }
  }

  /* 悬停／聚焦某个节气 → 上方卡片换成它；移开 → 回到当前节气 */
  function preview(target) {
    if (!target || !target.closest) return;
    var cell = target.closest('.solar-cell');
    if (!cell) return;
    var name = cell.getAttribute('data-term');
    if (!name || name === state.hover) return;
    state.hover = name;
    showCard(name);
  }
  function restore() {
    if (state.hover === null) return;
    state.hover = null;
    showCard(state.cur ? state.cur.name : null);
  }

  track.addEventListener('mouseover', function (e) { preview(e.target); });
  track.addEventListener('mouseleave', restore);
  track.addEventListener('focusin', function (e) { preview(e.target); });
  track.addEventListener('focusout', restore);
  track.addEventListener('click', function (e) {
    /* 待补的节气没有链接，点一下也在上方看它的释义 */
    if (e.target.closest('a')) return;
    preview(e.target);
  });

  render(yearEntry(activeYear));

  /* 跨过交节时刻后自动刷新高亮（页面长开时） */
  var timer = setInterval(function () {
    var entry = yearEntry(activeYear);
    if (!entry) return;
    var cur = currentTerm(entry);
    var name = cur ? cur.name : null;
    var was = state.cur ? state.cur.name : null;
    if (name !== was && state.hover === null) {
      render(entry);
      clearInterval(timer);
    }
  }, 60000);
})();
