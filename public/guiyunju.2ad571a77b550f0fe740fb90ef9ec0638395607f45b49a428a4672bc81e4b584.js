/**
 * 归云集 · 归云居
 * 数据：#gyjData（由 Hugo 模板从 data/guiyunju.yaml、solartimes、solarnotes 拼出）
 * 规则：真实节气与天气；一日浇一次水，雨雪天自动算浇过；有草当日不长；
 *       当令作物长得快、收 2 份，非时慢一半、收 1 份；熟了不烂。
 * 存档：本机 localStorage；填邮箱后经 /api/guiyunju 存 D1。
 */
(function () {
  'use strict';

  var dataEl = document.getElementById('gyjData');
  var root = document.getElementById('gyj');
  if (!dataEl || !root) return;

  var DATA;
  try {
    DATA = JSON.parse(dataEl.textContent);
  } catch (e) {
    return;
  }

  var CROPS = {};
  var CROP_LIST = DATA.crops || [];
  for (var ci = 0; ci < CROP_LIST.length; ci++) CROPS[CROP_LIST[ci].id] = CROP_LIST[ci];
  var RECIPES = DATA.recipes || [];
  var PALETTE = DATA.palette || {};
  var NOTES = DATA.notes || {};
  var ORDER = DATA.order || [];

  /* ───────── 日期与节气（一律按北京时间 UTC+8，不依赖设备时区） ───────── */
  var DAY = 86400000;
  var TZ8 = 8 * 3600000;

  function todayNum() { return Math.floor((Date.now() + TZ8) / DAY); }
  function dayStr(num) { return new Date(num * DAY).toISOString().slice(0, 10); }
  function parseDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
  }
  function hash01(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
    return (h >>> 0) / 4294967296;
  }

  /* 把 "MM-DD HH:MM"（北京时间）转成毫秒时间戳 */
  function termTs(year, at) {
    var m = /^(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(at || ''));
    if (!m) return 0;
    return Date.UTC(year, +m[1] - 1, +m[2], +m[3] - 8, +m[4]);
  }
  function termDayNum(ts) { return Math.floor((ts + TZ8) / DAY); }

  /* 全部交节的时刻表，按时间排好 */
  var TERM_TIMELINE = [];
  (function () {
    var years = DATA.years || [];
    for (var yi = 0; yi < years.length; yi++) {
      var y = years[yi];
      for (var oi = 0; oi < ORDER.length; oi++) {
        var name = ORDER[oi];
        var at = y.terms && y.terms[name];
        if (!at) continue;
        var ts = termTs(y.year, at);
        if (ts) TERM_TIMELINE.push({ name: name, ts: ts, day: termDayNum(ts) });
      }
    }
    TERM_TIMELINE.sort(function (a, b) { return a.ts - b.ts; });
  })();

  function termAt(ms) {
    var cur = null;
    for (var i = 0; i < TERM_TIMELINE.length; i++) {
      if (TERM_TIMELINE[i].ts <= ms) cur = TERM_TIMELINE[i];
      else break;
    }
    if (!cur) cur = TERM_TIMELINE[0];
    return cur || { name: ORDER[0], ts: 0, day: 0 };
  }
  function termAtDay(dayN) {
    return termAt(dayN * DAY - TZ8 + 12 * 3600000);
  }
  function termIndex(name) {
    for (var i = 0; i < ORDER.length; i++) if (ORDER[i] === name) return i;
    return 0;
  }
  function nextTermAfter(ts) {
    for (var i = 0; i < TERM_TIMELINE.length; i++) {
      if (TERM_TIMELINE[i].ts > ts) return TERM_TIMELINE[i];
    }
    return null;
  }

  var WX_NAME = { sunny: '晴', cloudy: '阴', rain: '雨', snow: '雪' };

  function weatherForDay(dayN) {
    var t = termAtDay(dayN);
    var pal = PALETTE[t.name] || {};
    var wx = pal.wx || { sunny: 4, cloudy: 4, rain: 2, snow: 0 };
    var keys = ['sunny', 'cloudy', 'rain', 'snow'];
    var total = 0;
    for (var i = 0; i < keys.length; i++) total += Math.max(0, wx[keys[i]] || 0);
    if (!total) return 'sunny';
    var r = hash01(dayStr(dayN) + '|' + t.name) * total;
    var acc = 0;
    for (var k = 0; k < keys.length; k++) {
      acc += Math.max(0, wx[keys[k]] || 0);
      if (r < acc) return keys[k];
    }
    return 'sunny';
  }

  var ctx = {};
  function refreshCtx() {
    var ms = Date.now();
    var t = termAt(ms);
    var next = nextTermAfter(t.ts);
    var tn = todayNum();
    var daysIn = Math.max(0, tn - t.day);
    var hou = Math.min(2, Math.floor(daysIn / 5));
    var note = NOTES[t.name] || { hou: [], hounote: [], text: '', cite: '' };
    var pal = PALETTE[t.name] || {};
    ctx = {
      term: t.name,
      termIdx: termIndex(t.name),
      termDay: t.day,
      daysIn: daysIn,
      hou: hou,
      houName: (note.hou && note.hou[hou]) || '',
      houNote: (note.hounote && note.hounote[hou]) || '',
      note: note,
      palette: pal,
      season: pal.season || 'winter',
      today: tn,
      todayStr: dayStr(tn),
      weather: weatherForDay(tn),
      next: next,
      daysToNext: next ? Math.max(0, next.day - tn) : 0,
      isNine: null,
    };
    /* 数九：冬至起 81 天，每 9 天一个九 */
    if (ctx.term === '冬至' || ctx.term === '小寒' || ctx.term === '大寒' || (ctx.term === '立春' && ctx.daysIn < 10)) {
      var dz = null;
      for (var i = TERM_TIMELINE.length - 1; i >= 0; i--) {
        if (TERM_TIMELINE[i].name === '冬至' && TERM_TIMELINE[i].day <= tn) { dz = TERM_TIMELINE[i]; break; }
      }
      if (dz) {
        var dn = tn - dz.day;
        if (dn >= 0 && dn < 81) ctx.isNine = { day: dn + 1, jiu: Math.floor(dn / 9) + 1 };
      }
    }
    return ctx;
  }
  function isWet() { return ctx.weather === 'rain' || ctx.weather === 'snow'; }
  function inSeason(cropId, termName) {
    var c = CROPS[cropId];
    return !!(c && c.at && c.at.indexOf(termName || ctx.term) >= 0);
  }
  function growRate(cropId, termName) { return inSeason(cropId, termName) ? 1 : 0.5; }

  /* ───────── 存档 ───────── */
  var EMAIL_KEY = 'gyj_email';
  var ANON_KEY = 'gyj_anon_v1';
  function cacheKey(email) { return email ? 'gyj_cache_' + email : ANON_KEY; }

  function blankPlot() {
    return { seed: null, tilled: false, weed: false, prog: 0, need: 0, plantedDay: null, wateredDay: null };
  }
  function freshState() {
    return { v: 1, lastDay: null, plots: [blankPlot(), blankPlot(), blankPlot(), blankPlot()], warehouse: {}, dishes: {}, sound: true };
  }
  function fixPlot(p) {
    var b = blankPlot();
    if (!p || typeof p !== 'object') return b;
    if (p.seed && CROPS[p.seed]) {
      b.seed = p.seed;
      b.need = +p.need || CROPS[p.seed].need;
      b.prog = Math.max(0, Math.min(b.need, +p.prog || 0));
      b.plantedDay = p.plantedDay || null;
      b.wateredDay = p.wateredDay || null;
      b.weed = !!p.weed;
      b.tilled = !!p.tilled;
    } else {
      b.tilled = !!p.tilled;
    }
    return b;
  }
  function normalizeState(raw) {
    var s = freshState();
    if (!raw || typeof raw !== 'object') return s;
    s.lastDay = typeof raw.lastDay === 'string' && parseDay(raw.lastDay) !== null ? raw.lastDay : null;
    if (raw.plots && raw.plots.length === 4) {
      for (var i = 0; i < 4; i++) s.plots[i] = fixPlot(raw.plots[i]);
    }
    if (raw.warehouse && typeof raw.warehouse === 'object') {
      for (var k in raw.warehouse) {
        if (CROPS[k]) {
          var n = Math.floor(+raw.warehouse[k] || 0);
          if (n > 0) s.warehouse[k] = Math.min(9999, n);
        }
      }
    }
    if (raw.dishes && typeof raw.dishes === 'object') {
      for (var r in raw.dishes) {
        var m = Math.floor(+raw.dishes[r] || 0);
        if (m > 0) s.dishes[r] = Math.min(9999, m);
      }
    }
    s.sound = raw.sound !== false;
    return s;
  }
  function hasProgress(s) {
    if (!s) return false;
    for (var i = 0; i < 4; i++) if (s.plots[i] && s.plots[i].seed) return true;
    for (var k in s.warehouse) if (s.warehouse[k] > 0) return true;
    for (var r in s.dishes) if (s.dishes[r] > 0) return true;
    return false;
  }

  function readCache(key) {
    try {
      var t = localStorage.getItem(key);
      if (!t) return null;
      var o = JSON.parse(t);
      if (!o || typeof o !== 'object') return null;
      return { state: normalizeState(o.state), ts: +o.ts || 0, dirty: !!o.dirty };
    } catch (e) { return null; }
  }
  function writeCache(key, wrap) {
    try { localStorage.setItem(key, JSON.stringify(wrap)); } catch (e) {}
  }

  var email = '';
  try { email = (localStorage.getItem(EMAIL_KEY) || '').toLowerCase(); } catch (e) {}
  var cache = null;
  var state = freshState();
  var syncInfo = { ts: 0, dirty: false, mode: email ? 'cloud' : 'local' };

  function bootState() {
    cache = readCache(cacheKey(email));
    if (cache) {
      state = cache.state;
      syncInfo.ts = cache.ts;
      syncInfo.dirty = cache.dirty;
    } else {
      state = freshState();
    }
  }
  function persistLocal(dirty) {
    if (dirty !== undefined) syncInfo.dirty = dirty;
    writeCache(cacheKey(email), { state: state, ts: Date.now(), dirty: syncInfo.dirty });
  }

  /* ───────── 音效（可静音） ───────── */
  var ac = null;
  function tone(freq, dur, type, gain, slideTo) {
    if (!state.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
      g.gain.value = gain || 0.04;
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + dur + 0.02);
    } catch (e) {}
  }
  function noise(dur, gain) {
    if (!state.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var s = ac.createBufferSource(); s.buffer = buf;
      var f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 1.2;
      var g = ac.createGain(); g.gain.value = gain || 0.06;
      s.connect(f); f.connect(g); g.connect(ac.destination); s.start();
    } catch (e) {}
  }
  function sfx(kind) {
    if (kind === 'plant') { tone(180, 0.12, 'sine', 0.05, 90); noise(0.08, 0.03); }
    else if (kind === 'water') { noise(0.28, 0.07); tone(620, 0.18, 'sine', 0.015, 880); }
    else if (kind === 'weed') { noise(0.12, 0.04); tone(240, 0.1, 'triangle', 0.03, 180); }
    else if (kind === 'harvest') { tone(660, 0.12, 'sine', 0.04); setTimeout(function () { tone(880, 0.16, 'sine', 0.035); }, 110); }
    else if (kind === 'cook') { tone(330, 0.14, 'triangle', 0.04, 440); setTimeout(function () { tone(550, 0.18, 'sine', 0.03); }, 130); }
    else if (kind === 'crane') { tone(880, 0.35, 'sine', 0.03, 660); }
    else if (kind === 'deny') { tone(150, 0.12, 'sine', 0.035); }
  }

  var $ = function (id) { return document.getElementById(id); };
  var toastT;
  function toast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(function () { el.classList.remove('on'); }, 2300);
  }

  /* ───────── 作物图形（SVG，随生长阶段变） ───────── */
  function leaf(x, y, len, w, ang, fill, stroke, sw) {
    var d = 'M0 0 C ' + w + ' ' + (-len * 0.34).toFixed(1) + ' ' + (w * 0.85).toFixed(1) + ' ' + (-len * 0.78).toFixed(1) +
      ' 0 ' + (-len) + ' C ' + (-w * 0.85).toFixed(1) + ' ' + (-len * 0.78).toFixed(1) + ' ' + (-w) + ' ' + (-len * 0.34).toFixed(1) + ' 0 0 Z';
    return '<path d="' + d + '" transform="translate(' + x + ',' + y + ') rotate(' + ang + ')" fill="' + fill +
      '" stroke="' + (stroke || 'none') + '" stroke-width="' + (sw || 0.8) + '"/>';
  }
  function pinnate(ang, len, col) {
    var out = '<g transform="rotate(' + ang + ')">';
    out += '<path d="M0 0 L0 ' + (-len) + '" stroke="' + col + '" stroke-width="1.4" fill="none"/>';
    for (var i = 0; i < 3; i++) {
      var y = -len * (0.32 + 0.22 * i), w = len * (0.3 - 0.05 * i);
      out += '<ellipse cx="' + (-w * 0.85).toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="' + w.toFixed(1) + '" ry="' + (w * 0.5).toFixed(1) +
        '" transform="rotate(-26 ' + (-w * 0.85).toFixed(1) + ' ' + y.toFixed(1) + ')" fill="' + col + '" opacity=".95"/>';
      out += '<ellipse cx="' + (w * 0.85).toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="' + w.toFixed(1) + '" ry="' + (w * 0.5).toFixed(1) +
        '" transform="rotate(26 ' + (w * 0.85).toFixed(1) + ' ' + y.toFixed(1) + ')" fill="' + col + '" opacity=".95"/>';
    }
    out += '<ellipse cx="0" cy="' + (-len).toFixed(1) + '" rx="' + (len * 0.15).toFixed(1) + '" ry="' + (len * 0.24).toFixed(1) + '" fill="' + col + '"/>';
    out += '</g>';
    return out;
  }
  var SHADOW = '<ellipse cx="0" cy="1" rx="21" ry="5.5" fill="rgba(120,104,78,.15)"/>';
  function stem(x1, y1, x2, y2, col, sw) {
    return '<path d="M' + x1 + ' ' + y1 + ' L ' + x2 + ' ' + y2 + '" stroke="' + col + '" stroke-width="' + (sw || 2) + '" fill="none" stroke-linecap="round"/>';
  }
  function pad(cx, cy, r, col) {
    var a = 0.36;
    var x1 = (cx + r * Math.cos(a)).toFixed(1), y1 = (cy + r * Math.sin(a)).toFixed(1);
    var x2 = (cx + r * Math.cos(-a)).toFixed(1), y2 = (cy + r * Math.sin(-a)).toFixed(1);
    return '<path d="M' + cx + ' ' + cy + ' L' + x1 + ' ' + y1 + ' A ' + r + ' ' + r + ' 0 1 0 ' + x2 + ' ' + y2 + ' Z" fill="' + (col || '#7a9a78') + '" stroke="#5f7d5e" stroke-width="0.9"/>' +
      '<path d="M' + cx + ' ' + cy + ' L' + (cx - r * 0.62).toFixed(1) + ' ' + (cy - r * 0.36).toFixed(1) +
      ' M' + cx + ' ' + cy + ' L' + (cx - r * 0.18).toFixed(1) + ' ' + (cy - r * 0.72).toFixed(1) +
      ' M' + cx + ' ' + cy + ' L' + (cx - r * 0.7).toFixed(1) + ' ' + (cy + r * 0.3).toFixed(1) + '" stroke="#6b8a69" stroke-width="0.7" fill="none" opacity=".75"/>';
  }
  function lotus(cx, cy) {
    var out = stem(cx, cy + 26, cx, cy, '#6f8a68', 2.2);
    var angs = [-52, -34, -16, 0, 16, 34, 52];
    for (var i = 0; i < angs.length; i++) {
      out += '<ellipse cx="0" cy="-8" rx="3.6" ry="9" transform="translate(' + cx + ',' + cy + ') rotate(' + angs[i] + ')" fill="' + (i % 2 ? '#f6d9dc' : '#f3e2e4') + '" stroke="#d8bcc0" stroke-width="0.8"/>';
    }
    out += '<circle cx="' + cx + '" cy="' + (cy + 1) + '" r="3" fill="#e6c98a"/>';
    return out;
  }

  function baicaiSVG(stage) {
    var out = '', i, angs;
    if (stage === 0) {
      return leaf(0, 0, 11, 4, -22, '#8fae83', '#6f8a68', 0.8) + leaf(0, 0, 11, 4, 22, '#8fae83', '#6f8a68', 0.8);
    }
    if (stage === 1) {
      angs = [-66, -40, -14, 14, 40, 66];
      for (i = 0; i < angs.length; i++) out += leaf(0, 0, 24, 8, angs[i], '#7c9873', '#5f7558', 0.9);
      out += leaf(0, 0, 18, 6.5, -7, '#93ad86', '#5f7558', 0.8) + leaf(0, 0, 18, 6.5, 7, '#93ad86', '#5f7558', 0.8);
      return out;
    }
    if (stage === 2) {
      angs = [-80, -54, 54, 80];
      for (i = 0; i < angs.length; i++) out += leaf(0, 0, 34, 11, angs[i], '#7c9873', '#5f7558', 0.9);
      out += '<ellipse cx="0" cy="-16" rx="13" ry="16" fill="#f7f3e4" stroke="#d9cfb6" stroke-width="1"/>';
      out += leaf(0, -12, 22, 8, -18, '#8fae83', '#5f7558', 0.8) + leaf(0, -12, 22, 8, 18, '#8fae83', '#5f7558', 0.8);
      return out;
    }
    out += SHADOW;
    angs = [-92, -70, 70, 92];
    for (i = 0; i < angs.length; i++) out += leaf(0, 0, 38, 12, angs[i], '#6f8a68', '#586e52', 1);
    out += '<path d="M-17 -4 C -21 -18 -19 -34 -10 -40 C -2 -45 2 -45 10 -40 C 19 -34 21 -18 17 -4 C 15 3 -15 3 -17 -4 Z" fill="#f8f4e6" stroke="#d6ccb2" stroke-width="1.1"/>';
    out += '<path d="M-7 -40 Q -3 -20 -7 -2 M7 -40 Q 3 -20 7 -2 M0 -42 L0 -2" stroke="#e4dbc4" stroke-width="1" fill="none"/>';
    out += leaf(0, -6, 34, 11, -104, '#7c9873', '#586e52', 0.9) + leaf(0, -6, 34, 11, 104, '#7c9873', '#586e52', 0.9);
    out += leaf(0, -36, 24, 8, -20, '#89a47e', '#586e52', 0.9) + leaf(0, -36, 24, 8, 20, '#89a47e', '#586e52', 0.9);
    out += leaf(0, -38, 18, 6.5, 0, '#93ad86', '#586e52', 0.8);
    return out;
  }
  function luoboPlant(scale) {
    var out = SHADOW, i, angs = [-56, -34, -12, 10, 32, 52];
    out += '<g transform="scale(' + (scale || 1) + ')">';
    out += '<g transform="translate(0,-14)">';
    for (i = 0; i < angs.length; i++) out += pinnate(angs[i], 25, i % 2 ? '#6f8a68' : '#7c9873');
    out += '</g>';
    out += '<path d="M-9 -14 C -14 -5 -14 7 -4 17 C -1 21 1 21 4 17 C 14 7 14 -5 9 -14 Q 0 -18 -9 -14 Z" fill="#f7f2e4" stroke="#c9bb9a" stroke-width="1"/>';
    out += '<path d="M-9 -14 C -12.5 -6 -12.5 2 -8.5 5 Q 0 9 8.5 5 C 12.5 2 12.5 -6 9 -14 Q 0 -18 -9 -14 Z" fill="#d98d7b" opacity=".9"/>';
    out += '<path d="M-2 20 q 1 4 -1 6 M3 19 q 1 3 0 5" stroke="#c9a99a" stroke-width="1" fill="none" stroke-linecap="round"/>';
    out += '<ellipse cx="0" cy="-15" rx="8" ry="3.2" fill="#7f9a6c"/>';
    out += '</g>';
    return out;
  }
  function luoboSVG(stage) {
    var out = '', i, angs;
    if (stage === 0) {
      return leaf(0, 0, 10, 3.6, -20, '#8fae83', '#6f8a68', 0.8) + leaf(0, 0, 10, 3.6, 20, '#8fae83', '#6f8a68', 0.8);
    }
    if (stage === 1) {
      angs = [-40, -16, 10, 34];
      for (i = 0; i < angs.length; i++) out += pinnate(angs[i], 22, '#7c9873');
      return out;
    }
    if (stage === 2) {
      return '<g transform="translate(0,-8)">' + luoboPlant(0.72) + '</g>';
    }
    return '<g transform="translate(0,-30)">' + luoboPlant(1) + '</g>';
  }
  function jiuhuangSVG(stage) {
    var n = stage === 0 ? 2 : stage === 1 ? 5 : stage === 2 ? 8 : 11;
    var maxLen = stage === 0 ? 10 : stage === 1 ? 20 : stage === 2 ? 28 : 34;
    var out = '', i;
    for (i = 0; i < n; i++) {
      var a = -30 + (60 / (n - 1 || 1)) * i + (i % 2 ? 3 : -3);
      var L = maxLen * (0.82 + ((i * 7) % 5) / 10);
      out += '<path d="M0 0 C ' + (a * 0.1).toFixed(1) + ' ' + (-L * 0.4).toFixed(1) + ' ' + (a * 0.42).toFixed(1) + ' ' + (-L * 0.78).toFixed(1) +
        ' ' + (a * 1.05).toFixed(1) + ' ' + (-L).toFixed(1) + '" stroke="' + (stage >= 2 ? '#d9bf63' : '#c9ab52') +
        '" stroke-width="' + (stage >= 2 ? 3.2 : 2.6) + '" fill="none" stroke-linecap="round"/>';
    }
    if (stage >= 2) {
      out = SHADOW + out;
      out += '<path d="M-3 0 L-3 9 M3 0 L3 9" stroke="#efe8d2" stroke-width="3.2" stroke-linecap="round"/>';
    }
    return out;
  }
  function suanSVG(stage) {
    if (stage === 0) {
      return '<path d="M0 0 C 0 -6 2 -10 4 -13" stroke="#7d9478" stroke-width="2.4" fill="none" stroke-linecap="round"/>';
    }
    if (stage === 1) {
      return '<g stroke="#7d9478" stroke-width="2.4" fill="none" stroke-linecap="round">' +
        '<path d="M0 0 C -4 -10 -6 -16 -4 -22"/><path d="M0 0 C 2 -12 3 -18 1 -24"/><path d="M0 0 C 6 -10 8 -15 7 -20"/></g>';
    }
    if (stage === 2) {
      var o = '<g stroke="#7d9478" stroke-width="2.5" fill="none" stroke-linecap="round">' +
        '<path d="M0 0 C -8 -12 -12 -22 -11 -30"/><path d="M0 0 C -3 -14 -4 -24 -2 -32"/>' +
        '<path d="M0 0 C 3 -14 4 -24 2 -32"/><path d="M0 0 C 8 -12 12 -22 11 -30"/></g>';
      o += '<ellipse cx="0" cy="0" rx="7.5" ry="6.5" fill="#f5efdc" stroke="#d8cdb0" stroke-width="0.9"/>';
      return o;
    }
    var out = SHADOW + '<g stroke="#7d9478" stroke-width="2.6" fill="none" stroke-linecap="round">';
    var xs = [-14, -8, 0, 8, 14];
    for (var i = 0; i < xs.length; i++) {
      var tip = xs[i] * 1.5, mid = xs[i] * 0.5;
      out += '<path d="M0 -4 Q ' + mid.toFixed(1) + ' -24 ' + tip.toFixed(1) + ' -34 q ' + (xs[i] > 0 ? 5 : -5) + ' -6 ' + (xs[i] > 0 ? 9 : -9) + ' -4"/>';
    }
    out += '</g>';
    out += '<ellipse cx="0" cy="0" rx="11.5" ry="10.5" fill="#f7f2e2" stroke="#d8cdb0" stroke-width="1"/>';
    out += '<path d="M-6 -5 Q 0 6 6 -5" stroke="#e2d8be" stroke-width="1" fill="none"/>';
    out += '<path d="M-3 -11 L-3 8 M3 -11 L3 8" stroke="#e6dcc4" stroke-width="0.9" fill="none"/>';
    return out;
  }
  function heSVG(stage) {
    if (stage === 0) return '<ellipse cx="0" cy="-2" rx="5" ry="3" fill="#8fae83" stroke="#6f8a68" stroke-width="0.8"/>';
    if (stage === 1) return pad(0, -3, 11);
    if (stage === 2) return stem(0, 0, 0, -26, '#6f8a68', 2.4) + pad(0, -28, 15);
    return stem(-12, 0, -12, -18, '#6f8a68', 2) + pad(-12, -20, 11) +
      stem(6, 0, 6, -32, '#6f8a68', 2.6) + pad(6, -36, 17) +
      lotus(20, -18);
  }
  function jiucaiSVG(stage) {
    var n = stage === 0 ? 3 : stage === 1 ? 7 : stage === 2 ? 12 : 17;
    var maxL = stage === 0 ? 13 : stage === 1 ? 22 : stage === 2 ? 30 : 38;
    var out = '', i;
    if (stage >= 2) out += SHADOW;
    for (i = 0; i < n; i++) {
      var a = -34 + (68 / (n - 1 || 1)) * i + (i % 3 - 1) * 2.4;
      var L = maxL * (0.8 + ((i * 5) % 7) / 16);
      var tipX = a * 1.12, tipY = -L;
      out += '<path d="M0 0 Q ' + (a * 0.35).toFixed(1) + ' ' + (-L * 0.55).toFixed(1) + ' ' + tipX.toFixed(1) + ' ' + tipY.toFixed(1) +
        '" stroke="' + (i % 2 ? '#5f8f55' : '#6fa062') + '" stroke-width="' + (stage >= 2 ? 3.2 : 2.6) +
        '" fill="none" stroke-linecap="round" opacity=".96"/>';
      out += '<path d="M0 -2 Q ' + (a * 0.3).toFixed(1) + ' ' + (-L * 0.5).toFixed(1) + ' ' + (tipX * 0.86).toFixed(1) + ' ' + (tipY + 3).toFixed(1) +
        '" stroke="#8db97b" stroke-width="0.8" fill="none" opacity=".7"/>';
    }
    out += '<path d="M-4 0 L-4 7 M0 0 L0 8 M4 0 L4 7" stroke="#f4f0e2" stroke-width="4.2" stroke-linecap="round"/>';
    out += '<path d="M-3 0 L-3 7 M3 0 L3 7" stroke="#e8e2cf" stroke-width="2.2" stroke-linecap="round"/>';
    return out;
  }
  function chaSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return leaf(0, 0, 10, 4.4, -24, '#8fae83', '#6f8a68', 0.8) + leaf(0, 0, 10, 4.4, 24, '#8fae83', '#6f8a68', 0.8) +
        '<path d="M0 -2 L0 -11" stroke="#c9d8a6" stroke-width="2" stroke-linecap="round"/>';
    }
    if (stage === 1) {
      for (i = 0; i < 5; i++) {
        var a1 = -56 + i * 28;
        out += leaf(0, 0, 20, 6.4, a1, '#5f8863', '#4b6f50', 0.9);
        out += '<path d="M0 0 L' + (Math.sin(a1 * Math.PI / 180) * 17).toFixed(1) + ' ' + (-Math.cos(a1 * Math.PI / 180) * 17).toFixed(1) + '" stroke="#a9c49a" stroke-width="0.7" opacity=".7"/>';
      }
      return out;
    }
    if (stage === 2) {
      for (i = 0; i < 7; i++) {
        var a2 = -66 + i * 22;
        out += leaf(0, 0, 25, 7.6, a2, i % 2 ? '#5c8560' : '#668e67', '#496d4d', 0.9);
        out += '<path d="M0 0 L' + (Math.sin(a2 * Math.PI / 180) * 21).toFixed(1) + ' ' + (-Math.cos(a2 * Math.PI / 180) * 21).toFixed(1) + '" stroke="#a9c49a" stroke-width="0.7" opacity=".7"/>';
      }
      out += '<path d="M-8 -20 Q -10 -32 -4 -38 M6 -24 Q 10 -34 8 -40" stroke="#8fb27a" stroke-width="2.4" fill="none" stroke-linecap="round"/>';
      out += leaf(-4, -36, 9, 3, -30, '#b7d494', '#86ac74', 0.7) + leaf(8, -38, 9, 3, 30, '#b7d494', '#86ac74', 0.7);
      return out;
    }
    out += SHADOW;
    for (i = 0; i < 9; i++) {
      var a3 = -74 + i * 18.5;
      out += leaf(0, 0, 30, 8.6, a3, i % 2 ? '#557e59' : '#618a62', '#446646', 1);
      out += '<path d="M0 0 L' + (Math.sin(a3 * Math.PI / 180) * 25).toFixed(1) + ' ' + (-Math.cos(a3 * Math.PI / 180) * 25).toFixed(1) + '" stroke="#a9c49a" stroke-width="0.7" opacity=".65"/>';
    }
    var shoots = [[-16, -22, -24, -36], [-6, -28, -10, -44], [6, -28, 8, -46], [16, -22, 26, -38], [0, -24, 1, -38]];
    for (i = 0; i < shoots.length; i++) {
      var s = shoots[i];
      out += '<path d="M' + s[0] + ' ' + s[1] + ' Q ' + ((s[0] + s[2]) / 2) + ' ' + ((s[1] + s[3]) / 2 - 2) + ' ' + s[2] + ' ' + s[3] +
        '" stroke="#9bbd7e" stroke-width="2.2" fill="none" stroke-linecap="round"/>';
      out += leaf(s[2], s[3], 9, 3.2, (i - 2) * 14 - 22, '#c4dca0', '#8fb47a', 0.7);
      out += leaf(s[2], s[3], 9, 3.2, (i - 2) * 14 + 24, '#cfe3ae', '#8fb47a', 0.7);
      out += '<path d="M' + s[2] + ' ' + s[3] + ' l ' + ((i - 2) * 1.6) + ' -8" stroke="#dcebb9" stroke-width="2.2" stroke-linecap="round"/>';
    }
    return out;
  }
  function guaSVG(stage) {
    if (stage === 0) return leaf(0, 0, 10, 5, -24, '#8fae83', '#6f8a68', 0.9) + leaf(0, 0, 10, 5, 24, '#8fae83', '#6f8a68', 0.9);
    var out = '<path d="M-18 0 Q -10 -16 6 -10 Q 18 -6 24 2" stroke="#7a9a6e" stroke-width="2" fill="none"/>' +
      '<path d="M6 -10 q 8 -8 2 -14" stroke="#7a9a6e" stroke-width="1.2" fill="none"/>';
    var L = stage >= 2 ? 26 : 18, W = stage >= 2 ? 12 : 9;
    out += leaf(-4, -2, L, W, -42, '#7a9a6e', '#5f7d5e', 0.9);
    out += leaf(2, 0, L, W, 38, '#6f9064', '#5f7d5e', 0.9);
    out += leaf(4, -4, L * 0.8, W * 0.8, 4, '#84a576', '#5f7d5e', 0.9);
    if (stage === 1) {
      out += '<circle cx="14" cy="-18" r="3.4" fill="#e9c25e" stroke="#c9a44a" stroke-width="0.7"/>';
      return out;
    }
    var rx = stage === 3 ? 15 : 9.5, ry = stage === 3 ? 12 : 7;
    var mx = -15, my = stage === 3 ? -11 : -4;
    out += '<ellipse cx="' + mx + '" cy="' + my + '" rx="' + rx + '" ry="' + ry + '" fill="' + (stage === 3 ? '#7fa563' : '#a4bd84') + '" stroke="#4f7347" stroke-width="1"/>';
    out += '<g stroke="#4f7347" stroke-width="' + (stage === 3 ? 1.6 : 1) + '" fill="none" opacity=".6">';
    for (var i = -2; i <= 2; i++) out += '<path d="M' + mx + ' ' + (my - ry + 1) + ' Q ' + (mx + i * rx * 0.42) + ' ' + my + ' ' + mx + ' ' + (my + ry - 1) + '" transform="rotate(' + (i * 9) + ' ' + mx + ' ' + my + ')"/>';
    out += '</g>';
    if (stage === 3) {
      out += '<circle cx="18" cy="-22" r="4" fill="#efd066" stroke="#c9a44a" stroke-width="0.8"/><circle cx="18" cy="-22" r="1.5" fill="#c9a44a"/>';
      out += '<path d="M-18 -2 q 6 -6 2 -12" stroke="#7a9a6e" stroke-width="1.2" fill="none"/>';
    }
    return out;
  }
  function daoSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      for (i = 0; i < 3; i++) out += '<path d="M' + (i - 1) * 3 + ' 0 Q ' + (i - 1) * 6 + ' -8 ' + (i - 1) * 9 + ' -14" stroke="#7da36b" stroke-width="2.2" fill="none" stroke-linecap="round"/>';
      return out;
    }
    var blades = stage === 1 ? 6 : stage === 2 ? 9 : 10;
    var maxL = stage === 1 ? 22 : stage === 2 ? 32 : 38;
    var col = stage === 3 ? '#b3a45a' : '#7fa469';
    for (i = 0; i < blades; i++) {
      var a = -26 + (52 / (blades - 1)) * i + (i % 2 ? 3 : -3);
      var L = maxL * (0.82 + ((i * 3) % 5) / 14);
      out += '<path d="M0 0 Q ' + (a * 0.2).toFixed(1) + ' ' + (-L * 0.5).toFixed(1) + ' ' + (a * 0.9).toFixed(1) + ' ' + (-L).toFixed(1) +
        '" stroke="' + (stage === 3 ? (i % 2 ? '#b3a45a' : '#9aa55d') : (i % 2 ? '#7fa469' : '#8fb377')) + '" stroke-width="' + (stage >= 2 ? 3 : 2.4) +
        '" fill="none" stroke-linecap="round"/>';
    }
    if (stage === 3) {
      out += SHADOW;
      var ears = [[-17, -30, -25, -40], [0, -38, 1, -48], [17, -30, 26, -40]];
      for (i = 0; i < ears.length; i++) {
        var e = ears[i];
        out += '<path d="M' + e[0] + ' ' + e[1] + ' Q ' + ((e[0] + e[2]) / 2 + (e[0] < 0 ? -2 : 2)) + ' ' + ((e[1] + e[3]) / 2 - 3) + ' ' + e[2] + ' ' + e[3] +
          '" stroke="#b7a24e" stroke-width="2" fill="none" stroke-linecap="round"/>';
        for (var k = 0; k < 5; k++) {
          var t = 0.3 + k * 0.16;
          var gx = e[0] + (e[2] - e[0]) * t, gy = e[1] + (e[3] - e[1]) * t;
          out += '<ellipse cx="' + gx.toFixed(1) + '" cy="' + gy.toFixed(1) + '" rx="2.6" ry="4" transform="rotate(' + (e[0] < 0 ? -32 : e[0] > 0 ? 32 : 6) + ' ' + gx.toFixed(1) + ' ' + gy.toFixed(1) + ')" fill="#dcc06a" stroke="#b89b48" stroke-width="0.6"/>';
        }
      }
    }
    return out;
  }
  function juSVG(stage) {
    var out = '', i;
    function lobed(cx, cy, L, ang, col) {
      return '<g transform="translate(' + cx + ',' + cy + ') rotate(' + ang + ')">' +
        '<path d="M0 0 Q ' + (L * 0.25) + ' ' + (-L * 0.3) + ' ' + (L * 0.1) + ' ' + (-L * 0.6) + ' Q ' + (L * 0.42) + ' ' + (-L * 0.6) + ' ' + (L * 0.3) + ' ' + (-L * 0.92) +
        ' Q ' + (L * 0.02) + ' ' + (-L * 0.8) + ' ' + (-L * 0.22) + ' ' + (-L * 0.95) + ' Q ' + (-L * 0.3) + ' ' + (-L * 0.6) + ' ' + (-L * 0.42) + ' ' + (-L * 0.55) +
        ' Q ' + (-L * 0.26) + ' ' + (-L * 0.26) + ' 0 0 Z" fill="' + col + '" stroke="#4f6d4c" stroke-width="0.8"/></g>';
    }
    if (stage === 0) return lobed(0, 0, 13, -24, '#7fa16f') + lobed(0, 0, 13, 24, '#8aab78');
    var n = stage === 1 ? 4 : (stage === 2 ? 5 : 6);
    if (stage >= 2) out += SHADOW;
    var angs = [-56, -32, -8, 16, 40, 62];
    for (i = 0; i < n; i++) out += lobed(0, 0, stage === 1 ? 20 : 24, angs[i], i % 2 ? '#6f9463' : '#7da26d');
    if (stage === 2) {
      out += '<path d="M0 -6 L0 -24" stroke="#7fa16f" stroke-width="2" fill="none"/>';
      out += '<circle cx="0" cy="-27" r="6" fill="#c9cf8a" stroke="#8fa05a" stroke-width="1"/>';
      out += '<path d="M-4 -27 Q 0 -21 4 -27 M-3 -30 Q 0 -32 3 -30" stroke="#8fa05a" stroke-width="0.9" fill="none"/>';
    }
    if (stage === 3) {
      out += '<path d="M0 -6 L0 -22" stroke="#6f9463" stroke-width="2.2" fill="none"/>';
      out += '<g transform="translate(0,-34)">';
      for (i = 0; i < 14; i++) out += '<ellipse cx="0" cy="-9" rx="2.8" ry="8.5" transform="rotate(' + (i * 25.7) + ')" fill="#f2cf62" stroke="#d1a83f" stroke-width="0.6"/>';
      for (i = 0; i < 10; i++) out += '<ellipse cx="0" cy="-5.5" rx="2.3" ry="6" transform="rotate(' + (i * 36 + 18) + ')" fill="#f6da7c" stroke="#d9b34a" stroke-width="0.5"/>';
      out += '<circle r="3.4" fill="#c9992f"/></g>';
    }
    return out;
  }
  function ouSVG(stage) {
    if (stage === 0) return '<ellipse cx="0" cy="-2" rx="5" ry="3" fill="#8fae83" stroke="#6f8a68" stroke-width="0.8"/><ellipse cx="0" cy="4" rx="12" ry="3" fill="none" stroke="#a9bdb4" stroke-width="0.7"/>';
    if (stage === 1) return '<ellipse cx="0" cy="4" rx="18" ry="4" fill="none" stroke="#a9bdb4" stroke-width="0.8"/>' + pad(0, -4, 12, '#7c9d7a');
    if (stage === 2) {
      return '<ellipse cx="0" cy="4" rx="24" ry="5" fill="none" stroke="#a9bdb4" stroke-width="0.8"/>' +
        stem(0, 0, 0, -24, '#6f8a68', 2.6) + pad(0, -28, 16, '#6f9370') + stem(16, 0, 16, -12, '#6f8a68', 1.8) + pad(16, -14, 9, '#86a67c');
    }
    return '<ellipse cx="0" cy="4" rx="30" ry="6" fill="none" stroke="#a9bdb4" stroke-width="0.9"/>' +
      stem(-12, 0, -12, -20, '#5f7d60', 2.4) + pad(-12, -24, 15, '#5e8564') +
      stem(8, 0, 8, -32, '#5f7d60', 2.8) + pad(8, -38, 18, '#668c69') +
      lotus(22, -22) +
      '<ellipse cx="-10" cy="8" rx="7" ry="2.6" fill="#efe3c9" stroke="#c9b594" stroke-width="0.7"/>';
  }
  function dongsunSVG(stage) {
    var h = stage === 0 ? 7 : stage === 1 ? 18 : stage === 2 ? 28 : 38;
    var w = stage === 0 ? 4 : stage === 1 ? 8 : stage === 2 ? 12 : 16;
    var out = '';
    if (stage >= 1) out += '<ellipse cx="0" cy="2" rx="' + (w + 5) + '" ry="4.5" fill="rgba(120,104,78,.18)"/>';
    out += '<ellipse cx="0" cy="1" rx="' + (w + 4) + '" ry="3.8" fill="#c2b091"/>';
    out += '<path d="M-' + w + ' 0 Q -' + (w * 0.8) + ' ' + (-h * 0.55) + ' -1 ' + (-h) + ' Q ' + (w * 0.8) + ' ' + (-h * 0.55) + ' ' + w + ' 0 Z" fill="#c2a06a" stroke="#8f7346" stroke-width="1"/>';
    out += '<path d="M' + (-w * 0.5) + ' ' + (-h * 0.08) + ' Q 0 ' + (-h * 0.2) + ' ' + (w * 0.55) + ' ' + (-h * 0.1) + ' M' + (-w * 0.42) + ' ' + (-h * 0.36) + ' Q 0 ' + (-h * 0.46) + ' ' + (w * 0.45) + ' ' + (-h * 0.34) + ' M' + (-w * 0.22) + ' ' + (-h * 0.62) + ' Q 0 ' + (-h * 0.7) + ' ' + (w * 0.24) + ' ' + (-h * 0.6) + '" stroke="#8f7346" stroke-width="1" fill="none" opacity=".8"/>';
    out += '<path d="M-' + (w * 0.25) + ' ' + (-h * 0.86) + ' Q -1 ' + (-h - 4) + ' 1 ' + (-h - 6) + '" stroke="#7f9a6c" stroke-width="2" fill="none" stroke-linecap="round"/>';
    if (stage >= 2) out += '<path d="M' + (w * 0.1) + ' ' + (-h * 0.9) + ' Q ' + (w * 0.5) + ' ' + (-h - 5) + ' ' + (w * 0.7) + ' ' + (-h - 2) + '" stroke="#7f9a6c" stroke-width="1.8" fill="none" stroke-linecap="round"/>';
    return out;
  }
  function cropSVG(id, stage) {
    if (id === 'baicai') return baicaiSVG(stage);
    if (id === 'luobo') return luoboSVG(stage);
    if (id === 'jiuhuang') return jiuhuangSVG(stage);
    if (id === 'suan') return suanSVG(stage);
    if (id === 'he') return heSVG(stage);
    if (id === 'jiucai') return jiucaiSVG(stage);
    if (id === 'cha') return chaSVG(stage);
    if (id === 'gua') return guaSVG(stage);
    if (id === 'dao') return daoSVG(stage);
    if (id === 'ju') return juSVG(stage);
    if (id === 'ou') return ouSVG(stage);
    if (id === 'dongsun') return dongsunSVG(stage);
    return heSVG(stage);
  }
  function weedSVG() {
    return '<g stroke="#8a9c6a" stroke-width="1.9" fill="none" stroke-linecap="round">' +
      '<path d="M-7 0 C -9 -7 -11 -11 -9 -15"/><path d="M0 0 C 0 -9 2 -12 0 -17"/><path d="M7 0 C 9 -7 11 -11 9 -14"/></g>' +
      '<circle cx="-9" cy="-16" r="2" fill="#e2c26a"/><circle cx="9" cy="-15" r="1.8" fill="#e2c26a"/>';
  }
  function seedIcon(id) { return '<svg viewBox="-34 -56 68 64" aria-hidden="true">' + cropSVG(CROPS[id].art || id, 3) + '</svg>'; }

  /* ───────── 场景与四畦 ───────── */
  var PLOT_POS = [
    { x: 118, y: 452, w: 128, h: 104 },
    { x: 262, y: 446, w: 128, h: 104 },
    { x: 406, y: 440, w: 128, h: 104 },
    { x: 550, y: 434, w: 128, h: 104 }
  ];

  function buildPlots() {
    var host = $('plotsSvg'), html = '';
    for (var i = 0; i < 4; i++) {
      var p = PLOT_POS[i];
      var cx = p.x + p.w / 2, by = p.y + p.h - 10;
      html += '<g class="plot" data-i="' + i + '">' +
        '<polygon class="hl" points="' + (p.x - 6) + ',' + (p.y - 4) + ' ' + (p.x + p.w + 6) + ',' + (p.y - 4) + ' ' + (p.x + p.w + 10) + ',' + (p.y + p.h + 8) + ' ' + (p.x - 10) + ',' + (p.y + p.h + 8) + '" fill="rgba(91,122,114,.10)" stroke="rgba(91,122,114,.45)" stroke-width="1"/>' +
        '<polygon class="soil" points="' + (p.x + 8) + ',' + (p.y + 6) + ' ' + (p.x + p.w - 8) + ',' + (p.y + 6) + ' ' + (p.x + p.w) + ',' + (p.y + p.h) + ' ' + p.x + ',' + (p.y + p.h) + '" fill="var(--soil)" stroke="#c2b295" stroke-width="1.2"/>' +
        '<g stroke="#c9bb9e" stroke-width="1" opacity=".55">' +
          '<path d="M ' + (p.x + 18) + ' ' + (p.y + 30) + ' L ' + (p.x + p.w - 18) + ' ' + (p.y + 30) + '"/>' +
          '<path d="M ' + (p.x + 13) + ' ' + (p.y + 54) + ' L ' + (p.x + p.w - 13) + ' ' + (p.y + 54) + '"/>' +
          '<path d="M ' + (p.x + 8) + ' ' + (p.y + 80) + ' L ' + (p.x + p.w - 8) + ' ' + (p.y + 80) + '"/>' +
        '</g>' +
        '<g class="till" opacity="0" stroke="#b8a583" stroke-width="1.6" fill="none" stroke-linecap="round">' +
          '<path d="M ' + (p.x + 22) + ' ' + (p.y + 24) + ' q 8 -5 16 0 t 16 0 t 16 0 t 16 0 t 16 0"/>' +
          '<path d="M ' + (p.x + 16) + ' ' + (p.y + 48) + ' q 8 -5 16 0 t 16 0 t 16 0 t 16 0 t 16 0 t 16 0"/>' +
          '<path d="M ' + (p.x + 12) + ' ' + (p.y + 72) + ' q 8 -5 16 0 t 16 0 t 16 0 t 16 0 t 16 0 t 16 0"/>' +
        '</g>' +
        '<g class="weed" transform="translate(' + (cx - 34) + ',' + (by - 4) + ') scale(1.1)"></g>' +
        '<g class="crop" transform="translate(' + cx + ',' + by + ') scale(1.4)"><g class="crop-in" data-crop="' + i + '"></g></g>' +
        '<path class="prog" d="" stroke="rgba(91,122,114,.55)" stroke-width="2.6" fill="none" stroke-linecap="round"/>' +
        '<circle class="ready-dot" data-dot="' + i + '" cx="' + (cx + 34) + '" cy="' + (by - 62) + '" r="4.5" fill="var(--cinnabar)" style="display:none"/>' +
        '</g>';
    }
    host.innerHTML = html;
  }

  function stageOf(p) {
    if (p.prog >= p.need) return 3;
    return Math.max(0, Math.min(2, Math.floor(p.prog / p.need * 3)));
  }

  function updatePlots(justGrown) {
    for (var i = 0; i < 4; i++) {
      var p = state.plots[i];
      var plotEl = document.querySelector('.plot[data-i="' + i + '"]');
      if (!plotEl) continue;
      var cropEl = plotEl.querySelector('.crop-in');
      var weedEl = plotEl.querySelector('.weed');
      var dot = plotEl.querySelector('.ready-dot');
      var soil = plotEl.querySelector('.soil');
      var prog = plotEl.querySelector('.prog');
      var pos = PLOT_POS[i], cx = pos.x + pos.w / 2;

      var wetNow = isWet() && !!p.seed;
      var wateredToday = p.wateredDay === ctx.todayStr;
      soil.setAttribute('fill', (wetNow || wateredToday) ? 'var(--soil-wet)' : (p.tilled ? 'var(--soil-loose)' : 'var(--soil)'));
      plotEl.querySelector('.till').setAttribute('opacity', p.tilled ? '.85' : '0');

      if (!p.seed) {
        cropEl.innerHTML = '';
        cropEl.setAttribute('class', 'crop-in');
        weedEl.innerHTML = p.weed ? '<g class="weed-in">' + weedSVG() + '</g>' : '';
        dot.style.display = 'none';
        prog.setAttribute('d', '');
        continue;
      }
      var st = stageOf(p);
      cropEl.innerHTML = cropSVG(CROPS[p.seed].art || p.seed, st);
      var hungry = !p.wateredDay && !isWet() && p.plantedDay !== ctx.todayStr && st < 3;
      cropEl.setAttribute('class', 'crop-in' + (st === 3 ? ' sway' : '') + (hungry ? ' wilt' : ''));
      weedEl.innerHTML = p.weed ? '<g class="weed-in">' + weedSVG() + '</g>' : '';
      dot.style.display = (p.prog >= p.need) ? '' : 'none';
      var ratio = Math.min(1, p.prog / p.need);
      var w = 76 * ratio;
      prog.setAttribute('d', 'M ' + (cx - 38) + ' ' + (pos.y + pos.h + 6) + ' L ' + (cx - 38 + w) + ' ' + (pos.y + pos.h + 6));
      if (justGrown === i) {
        cropEl.classList.remove('grow'); void cropEl.getBoundingClientRect();
        cropEl.classList.add('grow');
      }
    }
  }

  function renderScene() {
    var stage = $('stage');
    var pal = ctx.palette || {};
    function setVar(k, v) { if (v) stage.style.setProperty(k, v); }
    if (pal.sky) { setVar('--sky-a', pal.sky[0]); setVar('--sky-b', pal.sky[1]); }
    if (pal.ground) { setVar('--ground', pal.ground[0]); setVar('--ground-2', pal.ground[1]); }
    if (pal.mtn) { setVar('--mtn-1', pal.mtn[0]); setVar('--mtn-2', pal.mtn[1]); }
    if (pal.pond) { setVar('--pond-a', pal.pond[0]); setVar('--pond-b', pal.pond[1]); }
    stage.className = 'gyj-stage s-' + ctx.season + ' wx-' + ctx.weather;
    /* 日头随节气高低：夏至最高，冬至最低 */
    var alt = Math.cos((ctx.termIdx - 9) / 24 * Math.PI * 2);
    var sx = (560 + 34 * Math.sin((ctx.termIdx - 9) / 24 * Math.PI * 2)).toFixed(0);
    var sy = (142 - 40 * alt).toFixed(0);
    var sun = $('sunWrap');
    if (sun) sun.setAttribute('transform', 'translate(' + sx + ',' + sy + ')');
  }

  function renderFx() {
    var fx = $('fx');
    if (!fx) return;
    fx.innerHTML = '';
    var wx = ctx.weather;
    var s = '';
    if (wx === 'rain') {
      for (var i = 0; i < 70; i++) {
        var x = Math.random() * 1120, y = -Math.random() * 600, len = 9 + Math.random() * 10;
        var dur = 0.75 + Math.random() * 0.5, delay = -Math.random() * 2;
        s += '<line class="rain" x1="' + x.toFixed(0) + '" y1="' + y.toFixed(0) + '" x2="' + (x - 3.5).toFixed(1) + '" y2="' + (y + len).toFixed(1) + '" stroke="#9fb6c4" stroke-width="1.1" stroke-linecap="round" style="animation-duration:' + dur.toFixed(2) + 's;animation-delay:' + delay.toFixed(2) + 's"/>';
      }
    } else if (wx === 'snow') {
      for (var j = 0; j < 56; j++) {
        var sx = Math.random() * 1000, sr = 1 + Math.random() * 2.2, sd = 9 + Math.random() * 10, sl = -Math.random() * 18;
        s += '<circle class="snow" cx="' + sx.toFixed(0) + '" cy="0" r="' + sr.toFixed(1) + '" fill="var(--snow)" opacity=".85" style="animation-duration:' + sd.toFixed(1) + 's;animation-delay:' + sl.toFixed(1) + 's"/>';
      }
    } else {
      var sunny = wx === 'sunny';
      if (ctx.season === 'autumn' && (sunny || wx === 'cloudy')) {
        var n = sunny ? 14 : 6;
        for (var k = 0; k < n; k++) {
          var lx = Math.random() * 1000, lr = 1 + Math.random() * 1.8, ld = 11 + Math.random() * 10, ll = -Math.random() * 18;
          s += '<ellipse class="leafdrop" cx="' + lx.toFixed(0) + '" cy="0" rx="' + (lr * 1.8).toFixed(1) + '" ry="' + (lr * 0.9).toFixed(1) + '" fill="#b98b4e" opacity=".75" style="animation-duration:' + ld.toFixed(1) + 's;animation-delay:' + ll.toFixed(1) + 's"/>';
        }
      } else if (ctx.season === 'spring' && sunny) {
        for (var m = 0; m < 18; m++) {
          var cx = Math.random() * 900, cm = 1.2 + Math.random() * 1.4, cd = 13 + Math.random() * 9, cl = -Math.random() * 18;
          s += '<circle class="catkin" cx="' + cx.toFixed(0) + '" cy="0" r="' + cm.toFixed(1) + '" fill="#fffdf6" opacity=".7" style="animation-duration:' + cd.toFixed(1) + 's;animation-delay:' + cl.toFixed(1) + 's"/>';
        }
      }
    }
    fx.innerHTML = s;
  }

  function renderHud() {
    var p = ctx;
    $('termName').textContent = p.term;
    $('houName').textContent = ['初候', '二候', '三候'][p.hou] + (p.houName ? ' · ' + p.houName : '');
    $('wxTag').textContent = WX_NAME[p.weather];
    var line = p.term + ' · ' + ['初候', '二候', '三候'][p.hou] + (p.houName ? ' ' + p.houName : '');
    if (p.isNine) line += ' · 数九第 <b>' + p.isNine.day + '</b> 日';
    if (p.daysToNext > 0 && p.next) line += ' · 距' + p.next.name + ' ' + p.daysToNext + ' 日';
    $('nowLine').innerHTML = line;

    var water = 0, weed = 0, ready = 0;
    for (var i = 0; i < 4; i++) {
      var pl = state.plots[i];
      if (!pl.seed) { if (pl.weed) weed++; continue; }
      if (pl.prog >= pl.need) ready++;
      else if (!pl.weed && !isWet() && pl.wateredDay !== ctx.todayStr) water++;
      if (pl.weed) weed++;
    }
    $('cWater').className = 'chore' + (water ? ' on' : '');
    $('cWater').innerHTML = '待浇 <b>' + water + '</b>';
    $('cWeed').className = 'chore weed' + (weed ? ' on' : '');
    $('cWeed').innerHTML = '有草 <b>' + weed + '</b>';
    $('cReady').className = 'chore' + (ready ? ' on' : '');
    $('cReady').innerHTML = '可收 <b>' + ready + '</b>';
    var wet = isWet();
    $('cWx').className = 'chore wxday' + (wet ? ' on' : '');
    $('cWx').textContent = wet ? (ctx.weather === 'snow' ? '落雪，不必浇' : '有雨，不必浇') : '';

    var note = ctx.note || {};
    $('houPanelName').textContent = ctx.houName || ctx.term;
    $('houPanelSub').textContent = ctx.term + ' · ' + ['初候', '二候', '三候'][ctx.hou];
    var text = '';
    if (note.text) text = String(note.text).replace(/<[^>]+>/g, '');
    if (ctx.houNote) text += (text ? ' ' : '') + '候应：' + ctx.houNote + '。';
    $('houPanelText').textContent = text || '天地不言，四时行焉。';
    $('houPanelCite').textContent = note.cite || '《月令七十二候集解》';
  }

  function renderSeeds() {
    var inS = [], off = [];
    for (var i = 0; i < CROP_LIST.length; i++) {
      (inSeason(CROP_LIST[i].id) ? inS : off).push(CROP_LIST[i]);
    }
    var all = inS.concat(off);
    var html = '';
    for (var k = 0; k < all.length; k++) {
      var c = all[k];
      var on = state._seed === c.id;
      var isIn = inSeason(c.id);
      html += '<div class="seed' + (on ? ' on' : '') + (isIn ? '' : ' off') + '" data-seed="' + c.id + '" title="' + (isIn ? '当令：' + c.need + ' 日可收，收 2 份' : '非时：长得慢一半，收 1 份') + '">' +
        seedIcon(c.id) + '<span>' + c.name + '</span><span class="m">' + (isIn ? '当令 ' + c.need + '日' : '非时') + '</span></div>';
    }
    $('seeds').innerHTML = html;
    $('seedLbl').textContent = ctx.term + ' 当 令 · 共 ' + all.length + ' 样';
  }

  function renderTools() {
    var els = document.querySelectorAll('.gyj .tool');
    for (var i = 0; i < els.length; i++) els[i].classList.toggle('on', els[i].getAttribute('data-tool') === tool);
  }

  function renderWarehouse() {
    var host = $('warehouse'), html = '', total = 0, kinds = 0;
    for (var i = 0; i < CROP_LIST.length; i++) {
      var c = CROP_LIST[i], n = state.warehouse[c.id] || 0;
      if (!n) continue;
      total += n; kinds++;
      html += '<a class="wh-item" href="' + c.link + '" title="' + c.quote + '">' + seedIcon(c.id) + '<span>' + c.name + '<b>×' + n + '</b></span></a>';
    }
    host.innerHTML = html || '<p class="wh-empty">仓里还空着。去田里种一畦，熟了收进来。</p>';
    $('whCount').textContent = total ? kinds + ' 样 · 共 ' + total + ' 份' : '空仓';
  }

  function renderRecipes() {
    var host = $('recipes');
    if (!host) return;
    var html = '', cooked = 0, kinds = 0;
    var order = RECIPES.slice().sort(function (a, b) {
      return canCook(b) - canCook(a);
    });
    for (var i = 0; i < order.length; i++) {
      var r = order[i];
      var usesHtml = '';
      for (var id in r.uses) {
        if (!Object.prototype.hasOwnProperty.call(r.uses, id)) continue;
        var have = state.warehouse[id] || 0, need = r.uses[id];
        usesHtml += '<span class="' + (have < need ? 'lack' : '') + '">' + CROPS[id].name + ' ' + have + '/' + need + '</span>';
      }
      var times = state.dishes[r.id] || 0;
      if (times) { cooked += times; kinds++; }
      var ok = canCook(r);
      html += '<div class="recipe' + (ok ? ' can' : '') + '" data-r="' + r.id + '">' +
        '<div class="r-top"><span class="r-name">' + r.name + '</span><span class="r-times">' + (times ? '做过 ' + times + ' 次' : '') + '</span></div>' +
        '<div class="r-uses">' + usesHtml + '</div>' +
        '<div class="r-note">' + r.note + '</div>' +
        '<div class="r-foot"><a class="r-link" href="' + r.link + '" title="' + r.linkTitle + '">' + r.linkTitle + ' →</a>' +
        '<button class="btn cook" type="button" data-cook="' + r.id + '"' + (ok ? '' : ' disabled') + '>下锅</button></div>' +
        '</div>';
    }
    host.innerHTML = html;
    $('dishCount').textContent = cooked ? kinds + ' 样 · 共做了 ' + cooked + ' 次' : '还没开火';
  }

  function canCook(r) {
    for (var id in r.uses) {
      if (!Object.prototype.hasOwnProperty.call(r.uses, id)) continue;
      if ((state.warehouse[id] || 0) < r.uses[id]) return false;
    }
    return true;
  }

  function renderAccount() {
    var isIn = !!email;
    $('accOut').hidden = isIn;
    $('accIn').hidden = !isIn;
    $('accWho').textContent = email;
    $('accNote').textContent = isIn
      ? '进度跟着这个邮箱走；换设备填同一个邮箱就能接着种。这里只放田亩、仓库和食谱进度。'
      : '只凭邮箱区分存档，不设口令；这里只放田亩、仓库和食谱进度。不填也能玩，进度只存这台设备。';
    var st = $('accStatus');
    if (isIn) {
      if (syncInfo.dirty) { st.textContent = '有改动，正在同步…'; st.className = 'acc-status'; }
      else if (syncInfo.ts) { st.textContent = '云端已同步 ' + hhmm(syncInfo.ts); st.className = 'acc-status'; }
      else { st.textContent = '已连接'; st.className = 'acc-status'; }
    }
  }
  function hhmm(ts) {
    var d = new Date(ts + TZ8);
    var h = d.getUTCHours(), m = d.getUTCMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  function setStatus(msg, isErr) {
    if (!email) return;
    var st = $('accStatus');
    st.textContent = msg;
    st.className = 'acc-status' + (isErr ? ' err' : '');
  }

  /* ───────── 对话气泡 / 飞字 / 粒子 ───────── */
  var popT;
  function showPop(seal, title, html) {
    $('popSeal').textContent = seal;
    $('popTitle').textContent = title;
    $('popDesc').innerHTML = html;
    $('pop').classList.add('on');
    clearTimeout(popT);
    popT = setTimeout(function () { $('pop').classList.remove('on'); }, 5200);
  }
  function flyFrom(i, name) {
    var soil = document.querySelector('.plot[data-i="' + i + '"] .soil');
    if (!soil) return;
    var r = soil.getBoundingClientRect();
    var el = document.createElement('div');
    el.className = 'fly'; el.textContent = name;
    el.style.left = (r.left + r.width / 2) + 'px';
    el.style.top = (r.top + r.height / 2) + 'px';
    document.body.appendChild(el);
    requestAnimationFrame(function () {
      el.style.left = (window.innerWidth - 140) + 'px';
      el.style.top = (r.top + 120) + 'px';
      el.style.opacity = '0';
      el.style.transform = 'scale(.7)';
    });
    setTimeout(function () { el.remove(); }, 800);
  }
  function burst(i, kind) {
    var p = PLOT_POS[i], cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    var fx = $('fx');
    for (var k = 0; k < 10; k++) {
      var el = document.createElementNS('http://www.w3.org/2000/svg', (kind === 'water' || kind === 'grass') ? 'ellipse' : 'circle');
      if (kind === 'water') { el.setAttribute('rx', '2.2'); el.setAttribute('ry', '4.2'); el.setAttribute('fill', '#8fb3c9'); }
      else if (kind === 'grass') { el.setAttribute('rx', '1.6'); el.setAttribute('ry', '4'); el.setAttribute('fill', '#8a9c6a'); }
      else { el.setAttribute('r', (1.5 + Math.random() * 2).toFixed(1)); el.setAttribute('fill', '#b8a888'); }
      var sx = cx + (Math.random() - 0.5) * 80, sy = kind === 'water' ? cy - 70 : cy;
      el.setAttribute('cx', sx); el.setAttribute('cy', sy);
      el.setAttribute('opacity', '.9');
      fx.appendChild(el);
      var dx = (Math.random() - 0.5) * 46, dy = kind === 'water' ? 70 : (kind === 'grass' ? -34 - Math.random() * 16 : -30 - Math.random() * 26);
      (function (node, ax, ay) {
        try {
          if (node.animate) node.animate([{ transform: 'translate(0,0)', opacity: 0.9 }, { transform: 'translate(' + ax + 'px,' + ay + 'px)', opacity: 0 }], { duration: 650 + Math.random() * 200, easing: 'ease-out' });
        } catch (e) {}
        setTimeout(function () { node.remove(); }, 900);
      })(el, dx, dy);
    }
  }

  /* ───────── 农事 ───────── */
  var tool = 'hoe';
  var busy = false;

  function settle() {
    var s = state, tn = ctx.today;
    if (!s.lastDay) { s.lastDay = ctx.todayStr; return false; }
    var last = parseDay(s.lastDay);
    if (last === null) { s.lastDay = ctx.todayStr; return false; }
    if (tn <= last) return false;
    var from = Math.max(last + 1, tn - 40);
    for (var d = from; d <= tn; d++) {
      var ds = dayStr(d);
      var wx = weatherForDay(d);
      var wet = wx === 'rain' || wx === 'snow';
      var tname = termAtDay(d).name;
      for (var i = 0; i < 4; i++) {
        var p = s.plots[i];
        if (!p || !p.seed) continue;
        if (!p.weed && p.prog > 0 && p.prog < p.need) {
          var wc = (wet ? 0.04 : 0.12);
          if (hash01(ds + '|w|' + i + '|' + p.plantedDay) < wc) p.weed = true;
        }
        if (p.weed || p.prog >= p.need) continue;
        if (wet) p.prog = Math.min(p.need, p.prog + growRate(p.seed, tname));
      }
    }
    s.lastDay = ctx.todayStr;
    return true;
  }

  function checkNewDay() {
    if (todayNum() === ctx.today) return;
    refreshCtx();
    var changed = settle();
    renderAll();
    if (changed) toast('过了一日：' + ctx.term + '，' + WX_NAME[ctx.weather] + '。田里按日子算过了。');
    save(true);
  }

  function rerender(justGrown) {
    refreshCtxQuiet();
    renderScene();
    renderFx();
    renderHud();
    renderSeeds();
    updatePlots(justGrown);
    renderWarehouse();
    renderRecipes();
    renderTools();
    renderAccount();
  }
  function refreshCtxQuiet() { /* ctx 更新时间相关，日期未变就不重算天气 */ ctx.today = todayNum(); ctx.todayStr = dayStr(ctx.today); }

  function chooseTool(t) {
    tool = t;
    if (t !== 'seed') state._seed = null;
    renderTools();
    renderSeeds();
  }
  function chooseSeed(id) {
    if (!CROPS[id]) return;
    state._seed = (state._seed === id && tool === 'seed') ? null : id;
    if (state._seed) tool = 'seed';
    renderTools();
    renderSeeds();
    if (state._seed) toast('选了 ' + CROPS[id].name + '：点一块松过土的空畦下种。' + (inSeason(id) ? '当令，' + CROPS[id].need + ' 日可收。' : '非时，慢一半，收 1 份。'));
  }

  function plant(i, seedId) {
    var p = state.plots[i], c = CROPS[seedId];
    if (!c) return;
    if (p.seed) { toast('这一畦已经种上了'); sfx('deny'); return; }
    if (!p.tilled) { toast('土还板结着，先锄一下松土'); sfx('deny'); return; }
    p.seed = seedId; p.prog = 0; p.need = c.need; p.plantedDay = ctx.todayStr; p.wateredDay = null; p.weed = false;
    if (isWet()) p.prog = Math.min(p.need, growRate(seedId));
    sfx('plant'); burst(i, 'soil');
    save(); rerender(i);
    toast('播下 ' + c.name + '，' + (inSeason(seedId) ? c.need + ' 日可收' : '非时，约 ' + (c.need * 2) + ' 日可收') + '。' + (isWet() ? '今日有雨雪，土是湿的。' : '记得浇水。'));
  }
  function water(i) {
    var p = state.plots[i];
    if (!p.seed) { toast('这一畦还空着'); sfx('deny'); return; }
    if (p.prog >= p.need) { toast('已经熟了，快收吧'); sfx('deny'); return; }
    if (isWet()) { toast(ctx.weather === 'snow' ? '雪化了就是水，不必再浇' : '今日有雨，不必再浇'); sfx('deny'); return; }
    if (p.wateredDay === ctx.todayStr) { toast('土还湿着，明日再浇'); sfx('deny'); return; }
    if (p.weed) { toast('草抢着水呢，先锄草'); sfx('deny'); return; }
    p.wateredDay = ctx.todayStr;
    p.prog = Math.min(p.need, p.prog + growRate(p.seed));
    p.tilled = false;
    sfx('water'); burst(i, 'water');
    save(); rerender(i);
    toast(p.prog >= p.need ? '浇透了，' + CROPS[p.seed].name + '熟了，可以收了' : '浇透了。' + (inSeason(p.seed) ? '明日再浇一次。' : '非时，长得慢一半。'));
  }
  function hoe(i) {
    var p = state.plots[i];
    if (p.weed) {
      p.weed = false; p.tilled = true;
      sfx('weed'); burst(i, 'grass');
      save(); rerender();
      toast('草锄了，土也松了。');
      return;
    }
    if (p.tilled) { toast(p.seed ? '土还松着，不用再锄' : '土松好了，可以下种了'); sfx('deny'); return; }
    p.tilled = true;
    sfx('plant'); burst(i, 'soil');
    save(); rerender();
    toast(p.seed ? '松了土。' : '松了土，可以下种了。');
  }
  function harvest(i) {
    var p = state.plots[i];
    if (!p.seed) { toast('这一畦还空着'); sfx('deny'); return; }
    if (p.prog < p.need) { toast('还差一点，急不得（' + Math.ceil((p.need - p.prog) * (inSeason(p.seed) ? 1 : 2)) + ' 日左右）'); sfx('deny'); return; }
    var c = CROPS[p.seed];
    var amount = inSeason(p.seed) ? 2 : 1;
    state.warehouse[p.seed] = Math.min(9999, (state.warehouse[p.seed] || 0) + amount);
    flyFrom(i, c.name);
    state.plots[i] = blankPlot();
    sfx('harvest');
    save(); rerender();
    showPop('收', c.name + ' ×' + amount, c.quote + ' <a href="' + c.link + '">《' + c.linkTitle + '》 →</a>');
    toast('收了 ' + c.name + ' ×' + amount + '，已入仓。' + (inSeason(p.seed) ? '' : '（非时，只得 1 份）'));
  }
  function interact(i) {
    if (tool === 'seed') { if (state._seed) plant(i, state._seed); else toast('先在种子囊里选一样种子'); return; }
    if (tool === 'water') return water(i);
    if (tool === 'basket') return harvest(i);
    return hoe(i);
  }
  function cook(id) {
    var r = null;
    for (var i = 0; i < RECIPES.length; i++) if (RECIPES[i].id === id) r = RECIPES[i];
    if (!r) return;
    if (!canCook(r)) { toast('仓里的材料还不够'); sfx('deny'); return; }
    for (var k in r.uses) {
      if (!Object.prototype.hasOwnProperty.call(r.uses, k)) continue;
      state.warehouse[k] = (state.warehouse[k] || 0) - r.uses[k];
      if (state.warehouse[k] <= 0) delete state.warehouse[k];
    }
    state.dishes[r.id] = (state.dishes[r.id] || 0) + 1;
    sfx('cook');
    save(); rerender();
    showPop('膳', r.name, r.note + ' <a href="' + r.link + '">《' + r.linkTitle + '》 →</a>');
    toast('做好了 ' + r.name + '，吃掉了。');
  }

  /* ───────── 保存与云同步 ───────── */
  var saveT = null, saving = false, again = false;
  function save(silent) {
    persistLocal(true);
    if (!email) { if (silent) renderAccount(); return; }
    renderAccount();
    clearTimeout(saveT);
    saveT = setTimeout(cloudSave, 700);
  }
  function cloudSave() {
    if (!email) return;
    if (saving) { again = true; return; }
    saving = true;
    var body = JSON.stringify({ action: 'save', email: email, data: state });
    fetch('/api/guiyunju', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        saving = false;
        if (j && j.ok) {
          syncInfo.ts = j.updatedAt || Date.now();
          syncInfo.dirty = false;
          persistLocal(false);
          if (email) { setStatus('云端已同步 ' + hhmm(syncInfo.ts)); }
        } else {
          setStatus('同步没成功：' + ((j && j.error) || '稍后再试'), true);
        }
        if (again) { again = false; cloudSave(); }
      })
      .catch(function () {
        saving = false; again = false;
        setStatus('网络不通，存在本机了，联网后再同步', true);
      });
  }
  function apiPost(payload) {
    return fetch('/api/guiyunju', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json(); });
  }

  function login() {
    var raw = ($('accEmail').value || '').trim().toLowerCase();
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(raw)) {
      $('accEmail').focus();
      toast('邮箱格式不对，再核对一下');
      return;
    }
    var btn = $('accLogin');
    btn.disabled = true; btn.textContent = '正在取存档…';
    /* 先保留当前匿名进度，若云端是空的就传上去 */
    var localWas = email ? null : { state: JSON.parse(JSON.stringify(state)), ts: Date.now() };
    apiPost({ action: 'load', email: raw }).then(function (j) {
      btn.disabled = false; btn.textContent = '凭邮箱存取';
      if (!j || !j.ok) { toast('没连上存档：' + ((j && j.error) || '稍后再试')); return; }
      var prevEmail = email;
      if (prevEmail && prevEmail !== raw) persistLocal();
      email = raw;
      try { localStorage.setItem(EMAIL_KEY, email); } catch (e) {}
      var cloud = j.found ? normalizeState(j.data) : null;
      var localCache = readCache(cacheKey(email));
      if (cloud) {
        if (localCache && localCache.dirty && localCache.ts > (j.updatedAt || 0)) {
          /* 本机有未同步的改动：以本机为准，推上去 */
          state = localCache.state;
          syncInfo.ts = localCache.ts;
          syncInfo.dirty = true;
          refreshCtx(); settle(); renderAll();
          persistLocal(true);
          setStatus('本机有未同步的进度，正在上传…');
          cloudSave();
          toast('已登录：用本机进度覆盖云端。');
        } else {
          state = cloud;
          syncInfo.ts = j.updatedAt || Date.now();
          syncInfo.dirty = false;
          refreshCtx(); settle(); renderAll();
          persistLocal(false);
          setStatus('云端的进度已取回 ' + hhmm(syncInfo.ts));
          toast('已登录，取回了云端的田亩和仓库。');
        }
      } else {
        var seedState = localCache && hasProgress(localCache.state) ? localCache.state : (localWas && hasProgress(localWas.state) ? localWas.state : state);
        state = seedState;
        syncInfo.ts = 0; syncInfo.dirty = true;
        refreshCtx(); settle(); renderAll();
        persistLocal(true);
        setStatus('首次使用这个邮箱，正在存到云端…');
        cloudSave();
        toast(hasProgress(state) ? '已登录，把本机进度存到这个邮箱。' : '已登录，收成会记在这个邮箱下。');
      }
    }).catch(function () {
      btn.disabled = false; btn.textContent = '凭邮箱存取';
      toast('网络不通，没取到云端存档；先存本机了。');
    });
  }

  function logout() {
    if (!email) return;
    persistLocal();
    if (syncInfo.dirty) cloudSave();
    email = '';
    try { localStorage.removeItem(EMAIL_KEY); } catch (e) {}
    bootState();
    syncInfo.mode = 'local';
    refreshCtx(); settle(); renderAll();
    $('accEmail').value = '';
    toast('已换人：现在是不记名的本机进度。');
  }

  function syncNow() {
    if (!email) return;
    setStatus('正在同步…');
    cloudSave();
  }

  /* ───────── 装配事件 ───────── */
  function renderAll() {
    renderScene();
    renderFx();
    renderHud();
    renderSeeds();
    updatePlots();
    renderWarehouse();
    renderRecipes();
    renderTools();
    renderAccount();
  }

  function bind() {
    $('plotsSvg').addEventListener('click', function (e) {
      var g = e.target.closest ? e.target.closest('.plot') : null;
      if (!g) return;
      interact(+g.getAttribute('data-i'));
    });
    var tools = document.querySelectorAll('.gyj .tool');
    for (var i = 0; i < tools.length; i++) {
      tools[i].addEventListener('click', function () { chooseTool(this.getAttribute('data-tool')); });
    }
    $('seeds').addEventListener('click', function (e) {
      var s = e.target.closest ? e.target.closest('.seed') : null;
      if (!s) return;
      chooseSeed(s.getAttribute('data-seed'));
    });
    $('recipes').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-cook]') : null;
      if (!b) return;
      cook(b.getAttribute('data-cook'));
    });
    $('btnHou').addEventListener('click', function () { $('houPanel').classList.toggle('on'); });
    $('btnSound').addEventListener('click', function () {
      state.sound = !state.sound;
      this.classList.toggle('on', state.sound);
      persistLocal();
      toast(state.sound ? '声音开了' : '声音关了');
    });
    var crane = $('crane');
    if (crane) crane.addEventListener('click', function () {
      this.classList.add('call');
      sfx('crane');
      var lines = ['晴空一鹤排云上，便引诗情到碧霄。', '鹤鸣于九皋，声闻于野。', '闲云野鹤，各得其所。'];
      toast(lines[Math.floor(Math.random() * lines.length)]);
      var self = this;
      setTimeout(function () { self.classList.remove('call'); }, 1200);
    });
    $('accLogin').addEventListener('click', login);
    $('accEmail').addEventListener('keydown', function (e) { if (e.key === 'Enter') login(); });
    $('accLogout').addEventListener('click', logout);
    $('accSync').addEventListener('click', syncNow);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) checkNewDay(); });
    setInterval(checkNewDay, 60000);
    window.addEventListener('online', function () {
      if (email && syncInfo.dirty) { setStatus('网络回来了，正在同步…'); cloudSave(); }
    });
  }

  function adjustViewBox() {
    var svg = $('scene');
    if (!svg) return;
    if (window.innerWidth <= 820) svg.setAttribute('viewBox', '70 310 860 290');
    else svg.setAttribute('viewBox', '0 0 1000 600');
  }

  /* 启动 */
  bootState();
  refreshCtx();
  var settled = settle();
  buildPlots();
  adjustViewBox();
  if (email) { $('accEmail').value = email; }
  $('btnSound').classList.toggle('on', state.sound);
  bind();
  renderAll();
  if (settled) {
    persistLocal(true);
    save();
  }
  /* 有邮箱：打开时和云端对一次（本机有未同步改动则上传，否则取云端） */
  if (email) {
    setStatus('正在核对云端存档…');
    apiPost({ action: 'load', email: email }).then(function (j) {
      if (!j || !j.ok || !j.found) {
        if (j && j.ok && hasProgress(state)) { syncInfo.dirty = true; cloudSave(); }
        return;
      }
      var localWrap = readCache(cacheKey(email));
      if (localWrap && localWrap.dirty && localWrap.ts > (j.updatedAt || 0)) {
        setStatus('本机有改动，正在上传…');
        cloudSave();
        return;
      }
      var cloud = normalizeState(j.data);
      state = cloud;
      syncInfo.ts = j.updatedAt || Date.now();
      syncInfo.dirty = false;
      refreshCtx();
      settle();
      persistLocal(false);
      renderAll();
      setStatus('云端已同步 ' + hhmm(syncInfo.ts));
    }).catch(function () {
      setStatus('离线中：先用本机进度，联网后自动同步', true);
    });
  }
  window.addEventListener('resize', adjustViewBox);
})();
