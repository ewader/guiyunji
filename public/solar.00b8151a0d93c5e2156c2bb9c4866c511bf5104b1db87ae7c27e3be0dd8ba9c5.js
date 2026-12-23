/**
 * 归云集 — 二十四节气时间轴
 * 数据来自页面内嵌的 #solarData（layouts/partials/solar-section.html 输出）：
 *   order  节气顺序（立春 … 大寒）
 *   years  [{year, fixed, terms:{节气名:"MM-DD HH:MM"}}]
 *   links  节气名 → 该节气专文路径（没有即「待补」）
 *   notes  节气名 → {text, cite, hou, hounote}
 * 日期一律由交节时刻推导，不在模板里写死。
 *
 * 岁时轴一个周期从当年的立春起、到次年的 小寒／大寒 止：
 * data 按公历年收，轴上的「小寒」「大寒」要顺延一年取，否则排在冬至后的两节错位一年。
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

  /* 节气年 year 的 24 节：立春(year) … 冬至(year) + 小寒(year+1) + 大寒(year+1) */
  function axisList(year) {
    var cur = yearEntry(year);
    var nxt = yearEntry(year + 1);
    var out = [];
    ORDER.forEach(function (name, i) {
      var moved = i >= 22;
      var y = moved ? year + 1 : year;
      var entry = moved ? nxt : cur;
      var at = entry && entry.terms ? entry.terms[name] : null;
      if (!at && cur && cur.terms) {
        /* 下一年还没收录时退回当年值，至少不空着 */
        at = cur.terms[name];
        y = year;
      }
      if (!at) {
        out.push({ name: name, idx: i, year: y, md: '—', hm: '', date: null, edge: false });
        return;
      }
      var t = parse(y, at);
      out.push({ name: name, idx: i, year: y, md: t.md, hm: t.hm, date: t.date, edge: t.edge });
    });
    return out;
  }

  /* 现在所处的节气年：没过立春还算上一年 */
  function solarYear() {
    var y = now.getFullYear();
    var e = yearEntry(y);
    if (e && e.terms && e.terms['立春']) {
      if (now < parse(y, e.terms['立春']).date) y -= 1;
    }
    if (!yearEntry(y)) {
      var best = YEARS[0].year;
      YEARS.forEach(function (en) {
        if (Math.abs(en.year - y) < Math.abs(best - y)) best = en.year;
      });
      y = best;
    } else if (y + 1 > YEARS[YEARS.length - 1].year) {
      y = Math.min(y, YEARS[YEARS.length - 1].year - 1);
    }
    return y;
  }

  /* 下一次交节：跨年份取最近的未来节气（右侧摘要用） */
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

  /* 当前节气：本节气年里已交节且最晚者 */
  function currentTerm(list) {
    var best = null;
    list.forEach(function (t) {
      if (!t.date || t.date > now) return;
      if (!best || t.date > best.date) best = t;
    });
    return best;
  }

  /* ── 渲染 ── */
  var noteEl = document.getElementById('solarBarNote');
  var nowEl = document.getElementById('solarNow');

  var activeYear = solarYear();

  /* 上方「时令笺」：既显示当前节气，也可被悬停／聚焦替换 */
  var state = { year: activeYear, list: [], cur: null, hover: null };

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

  /* 当前落在本节的第几候：交节起把本节三等分。非当下之节返回 -1 */
  function houNow(name) {
    if (!state.cur || state.cur.name !== name || !state.cur.date) return -1;
    var nx = nextTerm();
    if (!nx || !nx.date || nx.date <= state.cur.date) return 0;
    var span = nx.date - state.cur.date;
    var k = Math.floor((now - state.cur.date) / (span / 3));
    return Math.max(0, Math.min(2, k));
  }

  function cardHTML(name, tm) {
    var note = NOTES[name] || {};
    var written = !!LINKS[name];
    var isCur = !!(state.cur && state.cur.name === name);
    var meta = termMeta(name) || { i: 0, season: '', month: '', deg: 0 };
    var when = '';
    if (tm && tm.date) {
      when = '<b>' + tm.year + '.' + tm.md + ' ' + tm.hm + ' 交节</b>' +
        (isCur ? '当下之节' : (tm.date <= now ? '已过' : '未到')) +
        (tm.edge ? '　·　近午夜交节' : '');
    }

    var curHou = houNow(name);
    var glosses = note.hounote || [];
    var hou = '';
    if (note.hou && note.hou.length === 3) {
      hou = '<div class="sc-hou">' + note.hou.map(function (h, k) {
        var gl = glosses[k] || '';
        var cls = k === curHou ? ' class="is-now"' : '';
        var tip = gl ? ' title="' + h + '：' + gl + '"' : '';
        return '<div' + cls + tip + '>' +
          '<span>' + HOU_LABEL[k] + '</span>' +
          '<b>' + h + '</b>' +
          (gl ? '<small>' + gl + '</small>' : '') +
        '</div>';
      }).join('') + '</div>';
    }

    /* 古注与白话分开排：「…」一段作引文，后半句作白话 */
    var quoteHTML = '';
    var glossHTML = '';
    var txt = note.text || '';
    var m = txt.match(/^(\u300c[^\u300d]*\u300d)([\s\S]*)$/);
    if (m) {
      quoteHTML = '<blockquote class="sc-quote">' + m[1] +
        (note.cite ? '<cite>—— ' + note.cite + '</cite>' : '') + '</blockquote>';
      if (m[2]) glossHTML = '<p class="sc-gloss">' + m[2] + '</p>';
    } else if (txt) {
      glossHTML = '<p class="sc-gloss">' + txt + '</p>';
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
      quoteHTML + glossHTML +
      '<div class="sc-foot">' +
        (written
          ? '<a class="sc-link" href="' + LINKS[name] + '">读这一节 →</a>'
          : '<span class="sc-link is-todo">这一节的文章还没写</span>') +
        '<span class="sc-hint">悬停时间轴可换看</span>' +
      '</div>';
  }

  function showCard(name) {
    if (!nowEl || !state.list.length) return;
    var tm = null;
    if (name) {
      for (var i = 0; i < state.list.length; i++) {
        if (state.list[i].name === name) { tm = state.list[i]; break; }
      }
    }
    if (tm) {
      nowEl.innerHTML = cardHTML(name, tm);
      nowEl.classList.toggle('is-preview', !(state.cur && state.cur.name === name));
      return;
    }
    nowEl.innerHTML =
      '<div class="sc-top"><span class="sec-tag">时令笺</span><span class="sc-season">二十四节气</span></div>' +
      '<div class="sc-main"><div class="sc-name">—<small>该年尚未交节</small></div></div>';
    nowEl.classList.remove('is-preview');
  }

  function cellLabel(tm, written) {
    var when = tm.date ? tm.year + '.' + tm.md + ' ' + tm.hm + ' 交节' : '交节时刻未收';
    return tm.name + '　' + when + (tm.edge ? '（近午夜）' : '') +
      '　' + (written ? '已写' : '尚无文章');
  }

  function render(year) {
    var list = axisList(year);
    if (!list.length) return;
    state.year = year;
    state.list = list;
    state.cur = currentTerm(list);
    state.hover = null;

    /* 时间轴 */
    track.innerHTML = list.map(function (tm) {
      var name = tm.name;
      var written = !!LINKS[name];
      var cls = ['solar-cell'];
      var isNow = state.cur && name === state.cur.name;
      if (isNow) cls.push('is-now');
      else if (!written) cls.push('is-todo');
      else cls.push('is-past');
      if (tm.edge) cls.push('is-edge');

      var inner = '<span class="n">' + name + '</span>' +
        '<span class="d">' + (tm.md || '—') + '</span>' +
        '<span class="t">' + (tm.hm || '') + '</span>';

      var label = cellLabel(tm, written);
      var body;
      if (written) {
        body = '<a href="' + LINKS[name] + '" aria-label="' + label + '">' + inner + '</a>';
      } else {
        body = inner;
      }
      var attrs = ' class="' + cls.join(' ') + '" data-term="' + name + '" title="' + label + '"';
      if (!written) attrs += ' role="button" tabindex="0" aria-label="' + label + '"';
      return '<div' + attrs + '>' + body + '</div>';
    }).join('');

    showCard(state.cur ? state.cur.name : null);

    /* 移动端横向滑动时，把当前节气滚到中间 */
    if (track.scrollWidth > track.clientWidth + 4) {
      var nowCell = track.querySelector('.solar-cell.is-now');
      if (nowCell) {
        var tr = track.getBoundingClientRect();
        var nr = nowCell.getBoundingClientRect();
        var want = track.scrollLeft + (nr.left - tr.left) - (track.clientWidth - nr.width) / 2;
        track.scrollLeft = Math.max(0, want);
      }
    }

    /* 时令专页右侧：下一次交节 + 距今天数 */
    var nextEl = document.getElementById('solarNext');
    if (nextEl) {
      var nx = nextTerm();
      if (nx) {
        var diff = nx.date - now;
        var days = diff < 86400000 ? '不到一日' : '距 ' + Math.ceil(diff / 86400000) + ' 天';
        nextEl.innerHTML = nx.name + '　' + nx.md + ' ' + nx.hm +
          '<span class="sa-days">' + days + '</span>';
      } else {
        nextEl.textContent = '——';
      }
    }

    /* 图例末尾的补注 */
    if (noteEl) {
      var edges = list.filter(function (tm) { return tm.edge; }).map(function (tm) { return tm.name; });
      noteEl.textContent = edges.length ? '· 近午夜交节：' + edges.join('、') : '';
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

  function cellFocusable(cell) {
    if (cell.getAttribute('tabindex') !== null) return cell;
    return cell.querySelector('a, [tabindex]');
  }

  track.addEventListener('mouseover', function (e) { preview(e.target); });
  track.addEventListener('mouseleave', restore);
  track.addEventListener('focusin', function (e) { preview(e.target); });
  track.addEventListener('focusout', function (e) {
    if (!e.relatedTarget || !track.contains(e.relatedTarget)) restore();
  });
  track.addEventListener('click', function (e) {
    /* 待补的节气没有链接，点一下也在上方看它的释义 */
    if (e.target.closest('a')) return;
    preview(e.target);
  });
  track.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'Enter' || k === ' ') {
      var btn = e.target.closest ? e.target.closest('.solar-cell[role="button"]') : null;
      if (btn) {
        e.preventDefault();
        preview(btn);
      }
      return;
    }
    if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
    var cells = Array.prototype.slice.call(track.children);
    var cur = e.target.closest ? e.target.closest('.solar-cell') : null;
    var i = cells.indexOf(cur);
    if (i < 0) return;
    var j = i;
    if (k === 'ArrowRight') j = Math.min(cells.length - 1, i + 1);
    else if (k === 'ArrowLeft') j = Math.max(0, i - 1);
    else if (k === 'Home') j = 0;
    else j = cells.length - 1;
    if (j === i) return;
    e.preventDefault();
    var f = cellFocusable(cells[j]);
    if (f) f.focus();
  });

  render(activeYear);

  /* 跨过交节时刻后自动刷新高亮（页面长开时） */
  var timer = setInterval(function () {
    var y = solarYear();
    if (y !== state.year) {
      render(y);
      return;
    }
    var cur = currentTerm(state.list);
    var name = cur ? cur.name : null;
    var was = state.cur ? state.cur.name : null;
    if (name !== was && state.hover === null) {
      render(state.year);
    }
  }, 60000);
})();
