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

  function render(entry) {
    if (!entry) return;
    var cur = currentTerm(entry);

    /* 时间轴 */
    track.innerHTML = ORDER.map(function (name) {
      var at = entry.terms[name];
      var t = at ? parse(entry.year, at) : null;
      var written = !!LINKS[name];
      var cls = ['solar-cell'];
      var isNow = cur && name === cur.name;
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
      return '<div class="' + cls.join(' ') + '" title="' + title + '">' + body + '</div>';
    }).join('');

    /* 当前节气卡 */
    if (!nowEl) return;
    if (cur) {
      var note = NOTES[cur.name] || {};
      var written = !!LINKS[cur.name];
      nowEl.innerHTML =
        '<div class="solar-now-name">' + cur.name +
          '<small>' + entry.year + '.' + cur.md + '　' + cur.hm + ' 交节' +
          (cur.edge ? '<br><b>近午夜交节，日期为当天</b>' : '') + '</small>' +
        '</div>' +
        '<p class="solar-now-text">' + (note.text || '') +
          (note.cite ? '<cite>—— ' + note.cite + '</cite>' : '') + '</p>' +
        (written
          ? '<a class="solar-now-link" href="' + LINKS[cur.name] + '">读这一节 →</a>'
          : '<span class="solar-now-link is-todo">待补</span>');
    } else {
      nowEl.innerHTML =
        '<div class="solar-now-name">—<small>该年尚未交节</small></div>' +
        '<p class="solar-now-text">所选年份的第一个节气尚未到来。</p>';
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

  render(yearEntry(activeYear));

  /* 跨过交节时刻后自动刷新高亮（页面长开时） */
  var timer = setInterval(function () {
    var before = track.querySelector('.is-now');
    var entry = yearEntry(activeYear);
    if (!entry) return;
    var cur = currentTerm(entry);
    var name = cur ? cur.name : null;
    if ((before ? before.querySelector('.n').textContent : null) !== name) {
      render(entry);
      clearInterval(timer);
    }
  }, 60000);
})();
