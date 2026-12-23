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

  /* 正式域名（EdgeOne）没有 D1 绑定，存档接口走 Cloudflare Pages 的同一份函数（已放行跨域） */
  var API_URL = '/api/guiyunju';
  (function () {
    var h = location.hostname;
    if (h === 'guiyun.org' || h === 'www.guiyun.org') API_URL = 'https://guiyunji.pages.dev/api/guiyunju';
  })();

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

  /* ───────── 作物图形（SVG，中式淡彩卡通，随生长阶段变） ───────── */
  var ART_INK = '#3d4a3a';
  function _grad(id, bottom, top) {
    return '<linearGradient id="ga-' + id + '" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="' + bottom + '"/><stop offset="1" stop-color="' + top + '"/></linearGradient>';
  }
  var ART_DEFS = '<defs>' +
    _grad('leaf', '#3f7d49', '#8ec86b') +
    _grad('leaf2', '#34703f', '#74b25b') +
    _grad('leafL', '#69a659', '#cde890') +
    _grad('leafD', '#235a38', '#4f9150') +
    _grad('tea', '#285c3e', '#63a45c') +
    _grad('teaN', '#8abf5f', '#dceea0') +
    _grad('white', '#e2d8bc', '#fffef6') +
    '<linearGradient id="ga-bai" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#e5dabe"/><stop offset=".42" stop-color="#faf6e4"/><stop offset=".78" stop-color="#d6e5aa"/><stop offset="1" stop-color="#9cc674"/></linearGradient>' +
    _grad('garlic', '#d3c2de', '#fffdf6') +
    _grad('radishPink', '#c8555f', '#f3a5a0') +
    _grad('gold', '#c88a2c', '#fae088') +
    _grad('straw', '#b48f3c', '#f3dc90') +
    _grad('pale', '#c9a648', '#fdf1b0') +
    _grad('pink', '#e18a9c', '#fcd6dc') +
    _grad('pinkD', '#c45d7a', '#f2a6b7') +
    _grad('yellow', '#e29822', '#ffe685') +
    _grad('yellow2', '#cf7d1c', '#ffd35a') +
    _grad('brown', '#7a5630', '#d0a35e') +
    _grad('brownD', '#5c3f24', '#a87c44') +
    _grad('melon', '#2c683d', '#74b256') +
    _grad('stripe', '#173f27', '#2a6438') +
    _grad('pod', '#8ea84a', '#d6e591') +
    _grad('root', '#e3cfae', '#fff8e8') +
    _grad('mud', '#7d6849', '#c2ad8a') +
    '</defs>';

  function A(n) { return Math.round(n * 10) / 10; }
  function g(name) { return 'url(#ga-' + name + ')'; }
  function artSoil(rx, ry) {
    return '<ellipse cx="0" cy="1.5" rx="' + rx + '" ry="' + (ry || 5) + '" fill="#8a7352" opacity=".26"/>' +
      '<ellipse cx="-1" cy="0.5" rx="' + A(rx * 0.62) + '" ry="' + A((ry || 5) * 0.5) + '" fill="#6f5c40" opacity=".22"/>';
  }
  function artStem(d, w, col) {
    return '<path d="' + d + '" stroke="' + ART_INK + '" stroke-width="' + A(w + 1.3) + '" fill="none" stroke-linecap="round"/>' +
      '<path d="' + d + '" stroke="' + col + '" stroke-width="' + A(w) + '" fill="none" stroke-linecap="round"/>';
  }
  function artLeaf(x, y, len, w, ang, grad, opt) {
    opt = opt || {};
    var sw = opt.sw || 1.2, ink = opt.ink || ART_INK;
    var d = 'M0 0 C ' + A(w * 0.95) + ' ' + A(-len * 0.16) + ' ' + A(w * 1.05) + ' ' + A(-len * 0.62) + ' ' + A(w * 0.18) + ' ' + A(-len * 0.9) +
      ' Q 0 ' + A(-len * 1.02) + ' ' + A(-w * 0.18) + ' ' + A(-len * 0.9) +
      ' C ' + A(-w * 1.05) + ' ' + A(-len * 0.62) + ' ' + A(-w * 0.95) + ' ' + A(-len * 0.16) + ' 0 0 Z';
    var s = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">' +
      '<path d="' + d + '" fill="' + grad + '" stroke="' + ink + '" stroke-width="' + sw + '" stroke-linejoin="round"/>';
    if (opt.vein !== false) {
      s += '<path d="M0 -1.5 L0 ' + A(-len * 0.84) + '" stroke="' + ink + '" stroke-width="' + (opt.vw || 0.8) + '" opacity=".42" fill="none" stroke-linecap="round"/>';
      s += '<path d="M0 ' + A(-len * 0.34) + ' q ' + A(w * 0.45) + ' ' + A(-len * 0.14) + ' ' + A(w * 0.62) + ' ' + A(-len * 0.3) + '" stroke="' + ink + '" stroke-width="0.55" opacity=".3" fill="none"/>';
      s += '<path d="M0 ' + A(-len * 0.34) + ' q ' + A(-w * 0.45) + ' ' + A(-len * 0.14) + ' ' + A(-w * 0.62) + ' ' + A(-len * 0.3) + '" stroke="' + ink + '" stroke-width="0.55" opacity=".3" fill="none"/>';
    }
    if (opt.shine !== false) {
      s += '<path d="M' + A(-w * 0.42) + ' ' + A(-len * 0.3) + ' Q ' + A(-w * 0.58) + ' ' + A(-len * 0.55) + ' ' + A(-w * 0.2) + ' ' + A(-len * 0.82) + '" stroke="#ffffff" stroke-width="' + A(Math.max(0.9, w * 0.2)) + '" opacity=".32" fill="none" stroke-linecap="round"/>';
    }
    s += '</g>';
    return s;
  }
  function ruffleLeaf(x, y, len, w, ang, grad, rib) {
    var d = 'M0 0 C ' + A(-w) + ' ' + A(-len * 0.1) + ' ' + A(-w * 1.18) + ' ' + A(-len * 0.34) + ' ' + A(-w * 0.8) + ' ' + A(-len * 0.48) +
      ' C ' + A(-w * 1.16) + ' ' + A(-len * 0.62) + ' ' + A(-w * 0.78) + ' ' + A(-len * 0.84) + ' ' + A(-w * 0.24) + ' ' + A(-len * 0.95) +
      ' Q 0 ' + A(-len * 1.05) + ' ' + A(w * 0.24) + ' ' + A(-len * 0.95) +
      ' C ' + A(w * 0.78) + ' ' + A(-len * 0.84) + ' ' + A(w * 1.16) + ' ' + A(-len * 0.62) + ' ' + A(w * 0.8) + ' ' + A(-len * 0.48) +
      ' C ' + A(w * 1.18) + ' ' + A(-len * 0.34) + ' ' + A(w) + ' ' + A(-len * 0.1) + ' 0 0 Z';
    var s = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">' +
      '<path d="' + d + '" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="1.2" stroke-linejoin="round"/>';
    if (rib) {
      var rl = (typeof rib === 'number' ? rib : 0.7) * len;
      s += '<path d="M0 0 L0 ' + A(-rl) + '" stroke="#f6f3e1" stroke-width="' + A(Math.max(1.6, w * 0.34)) + '" stroke-linecap="round"/>' +
        '<path d="M0 ' + A(-rl + len * 0.1) + ' L0 ' + A(-rl - len * 0.03) + '" stroke="#f6f3e1" stroke-width="' + A(Math.max(0.8, w * 0.16)) + '" stroke-linecap="round"/>' +
        '<path d="M0 1 L0 ' + A(-rl) + '" stroke="' + ART_INK + '" stroke-width="0.55" opacity=".26" fill="none"/>' +
        '<path d="M0 ' + A(-len * 0.2) + ' q ' + A(-w * 0.4) + ' ' + A(-len * 0.08) + ' ' + A(-w * 0.6) + ' ' + A(-len * 0.14) + ' M0 ' + A(-len * 0.2) + ' q ' + A(w * 0.4) + ' ' + A(-len * 0.08) + ' ' + A(w * 0.6) + ' ' + A(-len * 0.14) + '" stroke="' + ART_INK + '" stroke-width="0.55" opacity=".26" fill="none"/>';
    } else {
      s += '<path d="M' + A(-w * 0.45) + ' ' + A(-len * 0.22) + ' Q ' + A(-w * 0.66) + ' ' + A(-len * 0.52) + ' ' + A(-w * 0.2) + ' ' + A(-len * 0.82) + '" stroke="#ffffff" stroke-width="' + A(Math.max(0.9, w * 0.18)) + '" opacity=".3" fill="none" stroke-linecap="round"/>';
    }
    s += '</g>';
    return s;
  }
  function blade(x, y, len, curve, w, ang, grad, sw) {
    var d = 'M' + A(-w) + ' 0 C ' + A(-w) + ' ' + A(-len * 0.4) + ' ' + A(curve * 0.4 - w * 0.55) + ' ' + A(-len * 0.78) + ' ' + A(curve) + ' ' + A(-len) +
      ' C ' + A(curve * 0.4 + w * 0.55) + ' ' + A(-len * 0.78) + ' ' + A(w) + ' ' + A(-len * 0.4) + ' ' + A(w) + ' 0 Z';
    return '<path d="' + d + '" transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="' + (sw || 1) + '" stroke-linejoin="round"/>';
  }
  function melonLeaf(x, y, len, ang, grad, opt) {
    opt = opt || {};
    var L = len;
    var d = 'M0 0 C ' + A(-L * 0.25) + ' ' + A(-L * 0.08) + ' ' + A(-L * 0.55) + ' ' + A(-L * 0.2) + ' ' + A(-L * 0.5) + ' ' + A(-L * 0.4) +
      ' C ' + A(-L * 0.72) + ' ' + A(-L * 0.36) + ' ' + A(-L * 0.7) + ' ' + A(-L * 0.62) + ' ' + A(-L * 0.42) + ' ' + A(-L * 0.62) +
      ' C ' + A(-L * 0.45) + ' ' + A(-L * 0.86) + ' ' + A(-L * 0.18) + ' ' + A(-L * 0.82) + ' 0 ' + A(-L * 0.98) +
      ' C ' + A(L * 0.18) + ' ' + A(-L * 0.82) + ' ' + A(L * 0.45) + ' ' + A(-L * 0.86) + ' ' + A(L * 0.42) + ' ' + A(-L * 0.62) +
      ' C ' + A(L * 0.7) + ' ' + A(-L * 0.62) + ' ' + A(L * 0.72) + ' ' + A(-L * 0.36) + ' ' + A(L * 0.5) + ' ' + A(-L * 0.4) +
      ' C ' + A(L * 0.55) + ' ' + A(-L * 0.2) + ' ' + A(L * 0.25) + ' ' + A(-L * 0.08) + ' 0 0 Z';
    var s = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')">' +
      '<path d="' + d + '" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<path d="M0 -1 L0 ' + A(-L * 0.8) + ' M0 ' + A(-L * 0.2) + ' L' + A(-L * 0.36) + ' ' + A(-L * 0.5) + ' M0 ' + A(-L * 0.2) + ' L' + A(L * 0.36) + ' ' + A(-L * 0.5) + ' M0 ' + A(-L * 0.34) + ' L' + A(-L * 0.28) + ' ' + A(-L * 0.68) + ' M0 ' + A(-L * 0.34) + ' L' + A(L * 0.28) + ' ' + A(-L * 0.68) + '" stroke="' + ART_INK + '" stroke-width="0.75" opacity=".4" fill="none" stroke-linecap="round"/>';
    if (opt.shine !== false) s += '<path d="M' + A(-L * 0.34) + ' ' + A(-L * 0.26) + ' Q ' + A(-L * 0.44) + ' ' + A(-L * 0.44) + ' ' + A(-L * 0.24) + ' ' + A(-L * 0.62) + '" stroke="#ffffff" stroke-width="1.4" opacity=".3" fill="none" stroke-linecap="round"/>';
    s += '</g>';
    return s;
  }
  function lyrate(ang, len, grad, ox, oy) {
    var w = len * 0.205;
    var s = '<g transform="translate(' + A(ox || 0) + ',' + A(oy || 0) + ') rotate(' + A(ang) + ')">';
    s += artStem('M0 0 Q -1 ' + A(-len * 0.25) + ' 0 ' + A(-len * 0.48), Math.max(1.4, len * 0.055), '#7aa55e');
    s += artLeaf(0, -len * 0.34, len * 0.34, w * 0.74, -58, grad, { sw: 0.95, vein: false, shine: false });
    s += artLeaf(0, -len * 0.34, len * 0.34, w * 0.74, 58, grad, { sw: 0.95, vein: false, shine: false });
    s += artLeaf(0, -len * 0.52, len * 0.32, w * 0.68, -60, grad, { sw: 0.95, vein: false, shine: false });
    s += artLeaf(0, -len * 0.52, len * 0.32, w * 0.68, 60, grad, { sw: 0.95, vein: false, shine: false });
    s += artLeaf(0, -len * 0.48, len * 0.56, w, 0, grad, { sw: 1.05 });
    s += '</g>';
    return s;
  }
  function petal(x, y, len, w, ang, grad, sw) {
    var d = 'M0 0 C ' + A(w) + ' ' + A(-len * 0.28) + ' ' + A(w * 0.92) + ' ' + A(-len * 0.74) + ' 0 ' + A(-len) +
      ' C ' + A(-w * 0.92) + ' ' + A(-len * 0.74) + ' ' + A(-w) + ' ' + A(-len * 0.28) + ' 0 0 Z';
    return '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(ang) + ')"><path d="' + d + '" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="' + (sw || 0.9) + '" stroke-linejoin="round"/>' +
      '<path d="M0 ' + A(-len * 0.1) + ' L0 ' + A(-len * 0.78) + '" stroke="' + ART_INK + '" stroke-width="0.5" opacity=".22" fill="none"/></g>';
  }
  function lotusPad(cx, cy, r, squash, grad, rot) {
    var n = 32, i, a, rr, pts = [];
    for (i = 0; i < n; i++) {
      a = i / n * Math.PI * 2;
      rr = r * (1 + 0.055 * Math.sin(a * 7 + (rot || 0)));
      pts.push(A(cx + Math.cos(a) * rr) + ' ' + A(cy + Math.sin(a) * rr * squash));
    }
    var out = '<path d="M' + pts.join(' L') + ' Z" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="1.3" stroke-linejoin="round"/>';
    for (i = 0; i < 12; i++) {
      a = i / 12 * Math.PI * 2 + 0.2;
      var ex = cx + Math.cos(a) * r * 0.9, ey = cy + Math.sin(a) * r * 0.9 * squash;
      out += '<path d="M' + A(cx) + ' ' + A(cy + r * 0.04) + ' Q ' + A(cx + (ex - cx) * 0.5 + Math.sin(a) * 1.6) + ' ' + A(cy + (ey - cy) * 0.5) + ' ' + A(ex) + ' ' + A(ey) + '" stroke="' + ART_INK + '" stroke-width="0.6" opacity=".28" fill="none"/>';
    }
    out += '<circle cx="' + A(cx) + '" cy="' + A(cy + r * 0.04) + '" r="' + A(Math.max(1.4, r * 0.13)) + '" fill="#d3e6ac" stroke="' + ART_INK + '" stroke-width="0.7"/>';
    out += '<path d="M' + A(cx - r * 0.55) + ' ' + A(cy - r * 0.3 * squash) + ' Q ' + A(cx - r * 0.15) + ' ' + A(cy - r * 0.72 * squash) + ' ' + A(cx + r * 0.38) + ' ' + A(cy - r * 0.6 * squash) + '" stroke="#ffffff" stroke-width="' + A(r * 0.1) + '" opacity=".28" fill="none" stroke-linecap="round"/>';
    return out;
  }
  function lotusBloom(cx, cy, s) {
    var out = '', i, angs = [-68, -46, -24, 0, 24, 46, 68];
    for (i = 0; i < angs.length; i++) out += petal(cx, cy, 17 * s, 5.6 * s, angs[i], g('pinkD'), 0.9);
    var a2 = [-52, -32, -12, 8, 28, 48];
    for (i = 0; i < a2.length; i++) out += petal(cx, cy + 1 * s, 14 * s, 5.2 * s, a2[i], g('pink'), 0.9);
    out += '<ellipse cx="' + A(cx) + '" cy="' + A(cy - 3 * s) + '" rx="' + A(4.4 * s) + '" ry="' + A(3 * s) + '" fill="#f3d36d" stroke="' + ART_INK + '" stroke-width="0.8"/>';
    out += '<circle cx="' + A(cx - 1.4 * s) + '" cy="' + A(cy - 3.6 * s) + '" r="' + A(0.8 * s) + '" fill="#b8862e"/><circle cx="' + A(cx + 1.4 * s) + '" cy="' + A(cy - 3.2 * s) + '" r="' + A(0.8 * s) + '" fill="#b8862e"/>';
    return out;
  }
  function lotusBud(cx, cy, s) {
    return petal(cx, cy, 17 * s, 6 * s, -24, g('pinkD'), 0.9) + petal(cx, cy, 17 * s, 6 * s, 24, g('pinkD'), 0.9) +
      petal(cx, cy + 1, 19 * s, 6.4 * s, 0, g('pink'), 0.9) +
      '<path d="M' + A(cx - 3 * s) + ' ' + A(cy + 1) + ' Q ' + A(cx - 6 * s) + ' ' + A(cy - 6 * s) + ' ' + A(cx - 2 * s) + ' ' + A(cy - 11 * s) + '" stroke="#6f9a68" stroke-width="' + A(2 * s) + '" fill="none" stroke-linecap="round"/>';
  }
  function ricePanicle(dir, len, grad, green) {
    var out = '', i;
    var p0 = [0, 0], p1 = [dir * 5, -len * 1.04], p2 = [dir * 16, -len * 0.64];
    var d = 'M0 0 Q ' + A(p1[0]) + ' ' + A(p1[1]) + ' ' + A(p2[0]) + ' ' + A(p2[1]);
    out += '<path d="' + d + '" stroke="' + ART_INK + '" stroke-width="2.2" fill="none" stroke-linecap="round"/>';
    out += '<path d="' + d + '" stroke="' + (green ? '#a9c574' : '#d2b055') + '" stroke-width="1.2" fill="none" stroke-linecap="round"/>';
    for (i = 0; i < 9; i++) {
      var t = 0.4 + i * 0.07;
      var x = (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0];
      var y = (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1];
      var tx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
      var ty = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
      var ang = Math.atan2(ty, tx) * 180 / Math.PI + 90;
      var side = i % 2 ? 1 : -1;
      var ox = Math.cos(ang * Math.PI / 180) * side * 2.4, oy = Math.sin(ang * Math.PI / 180) * side * 2.4;
      out += '<ellipse cx="' + A(x + ox) + '" cy="' + A(y + oy) + '" rx="1.9" ry="3.2" transform="rotate(' + A(ang + side * 22) + ' ' + A(x + ox) + ' ' + A(y + oy) + ')" fill="' + grad + '" stroke="' + ART_INK + '" stroke-width="0.65"/>';
    }
    return out;
  }
  function chiveFlower(x, y, s, col) {
    var out = '', i;
    for (i = 0; i < 7; i++) {
      var a = i * 51.4;
      out += '<ellipse cx="0" cy="' + A(-4.4 * s) + '" rx="' + A(1.9 * s) + '" ry="' + A(3.6 * s) + '" transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + A(a) + ')" fill="' + (col || '#fffdf4') + '" stroke="' + ART_INK + '" stroke-width="0.6"/>';
    }
    out += '<circle cx="' + A(x) + '" cy="' + A(y) + '" r="' + A(1.6 * s) + '" fill="#d9c06a"/>';
    return out;
  }

  function baicaiSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return artSoil(13, 3.5) + artLeaf(0, 0, 12, 5.4, -40, g('leafL')) + artLeaf(0, 0, 12, 5.4, 40, g('leafL'));
    }
    if (stage === 1) {
      out = artSoil(18, 4);
      var a1 = [-66, -34, 0, 34, 66];
      for (i = 0; i < a1.length; i++) out += artLeaf(0, -1, i === 2 ? 21 : 18, 7, a1[i], i % 2 ? g('leaf') : g('leafL'));
      return out;
    }
    if (stage === 2) {
      out = artSoil(25, 5);
      out += ruffleLeaf(0, -1, 24, 10, -74, g('leaf2'), 0.6) + ruffleLeaf(0, -1, 24, 10, 74, g('leaf2'), 0.6);
      out += '<ellipse cx="0" cy="-13" rx="11" ry="13" fill="' + g('bai') + '" stroke="' + ART_INK + '" stroke-width="1.2"/>';
      out += '<path d="M-5 -21 Q -2 -12 -5 -3 M4 -21 Q 2 -12 5 -3" stroke="#9c8f72" stroke-width="0.7" opacity=".45" fill="none"/>';
      out += ruffleLeaf(0, -2, 27, 11, -48, g('leaf'), 0.5) + ruffleLeaf(0, -2, 27, 11, 48, g('leaf'), 0.5);
      out += ruffleLeaf(0, -8, 22, 9, -20, g('leafL'), 0.52) + ruffleLeaf(0, -8, 22, 9, 20, g('leafL'), 0.52);
      out += ruffleLeaf(0, -12, 18, 8, 0, g('leafL'), 0.5);
      return out;
    }
    out = artSoil(31, 6);
    out += ruffleLeaf(-17, -3, 33, 12, -74, g('leaf2'), false) + ruffleLeaf(17, -3, 33, 12, 74, g('leaf2'), false);
    out += '<path d="M-16 -4 C -19 -15 -17 -29 -9 -38 C -4 -43 4 -43 9 -38 C 17 -29 19 -15 16 -4 C 12 3 -12 3 -16 -4 Z" fill="' + g('bai') + '" stroke="' + ART_INK + '" stroke-width="1.3" stroke-linejoin="round"/>';
    out += '<path d="M-7 -39 Q -4 -20 -7 -3 M0 -41 L0 -2 M7 -39 Q 4 -20 7 -3" stroke="#a89a7c" stroke-width="0.8" opacity=".55" fill="none"/>';
    out += '<path d="M-11 -12 Q -14 -22 -10 -31" stroke="#ffffff" stroke-width="2.4" opacity=".55" fill="none" stroke-linecap="round"/>';
    out += ruffleLeaf(-15, -6, 28, 11, -52, g('leaf'), false) + ruffleLeaf(15, -6, 28, 11, 52, g('leaf'), false);
    out += ruffleLeaf(-9, -27, 22, 9.5, -34, g('leafL'), false) + ruffleLeaf(9, -27, 22, 9.5, 34, g('leafL'), false);
    out += ruffleLeaf(0, -29, 24, 10, 0, g('leafL'), false);
    return out;
  }
  function luoboRoot(scale, depth) {
    var s = '<g transform="scale(' + scale + ')">';
    s += '<path d="M-9 -14 C -13 -3 -9 5 -1 12 Q 0 14 1 12 C 9 5 13 -3 9 -14 Q 0 -18 -9 -14 Z" fill="' + g('white') + '" stroke="' + ART_INK + '" stroke-width="1.2" stroke-linejoin="round"/>';
    s += '<path d="M-9 -14 C -9 -8 -8 -5 -7 -3 Q 0 1 7 -3 C 8 -5 9 -8 9 -14 Q 0 -18 -9 -14 Z" fill="' + g('radishPink') + '" stroke="' + ART_INK + '" stroke-width="1.1" stroke-linejoin="round"/>';
    s += '<path d="M-8 -8 Q 0 -5 8 -8" stroke="#ffffff" stroke-width="0.9" opacity=".4" fill="none"/>';
    s += '<path d="M-11 -1 Q 0 1.5 11 -1 M-8 4 Q 0 6 8 4 M-4 8.5 Q 0 10 4 8.5" stroke="#b7a98c" stroke-width="0.7" opacity=".55" fill="none"/>';
    s += '<path d="M-1 13 q -1 3 -3 4.5 M1 13 q 1 3 2 4.5" stroke="#a8977a" stroke-width="0.9" fill="none" stroke-linecap="round"/>';
    s += '<path d="M-5 -12 Q -7 -2 -4 4" stroke="#ffffff" stroke-width="2" opacity=".55" fill="none" stroke-linecap="round"/>';
    s += '</g>';
    return s;
  }
  function luoboSVG(stage) {
    var out = '', i, angs;
    if (stage === 0) {
      return artSoil(13, 3.5) + artLeaf(0, 0, 12, 5.6, -42, g('leafL')) + artLeaf(0, 0, 12, 5.6, 42, g('leafL'));
    }
    if (stage === 1) {
      out = artSoil(18, 4);
      angs = [-52, -18, 16, 48];
      for (i = 0; i < angs.length; i++) out += lyrate(angs[i], 26, i % 2 ? g('leaf') : g('leafL'));
      return out;
    }
    if (stage === 2) {
      out = artSoil(24, 5);
      out += '<g transform="translate(0,3) scale(0.68)">' + luoboRoot(1) + '</g>';
      angs = [-68, -41, -14, 14, 41, 68];
      for (i = 0; i < angs.length; i++) out += lyrate(angs[i], 31, i % 2 ? g('leaf') : g('leafL'), 0, -2);
      return out;
    }
    out = artSoil(28, 6);
    out += luoboRoot(1, 0);
    angs = [-72, -49, -25, 0, 25, 49, 72];
    for (i = 0; i < angs.length; i++) out += lyrate(angs[i], i === 3 ? 40 : 35, i % 2 ? g('leaf') : g('leafL'), 0, -13);
    return out;
  }
  function jiuhuangSVG(stage) {
    var n = stage === 0 ? 3 : stage === 1 ? 7 : stage === 2 ? 11 : 16;
    var maxL = stage === 0 ? 13 : stage === 1 ? 21 : stage === 2 ? 31 : 40;
    var out = '', i;
    if (stage >= 2) out += artSoil(stage === 2 ? 18 : 23, 5);
    if (stage === 3) out += blade(0, 0, 7, 0, 10, 0, g('white'), 1);
    for (i = 0; i < n; i++) {
      var a = n > 1 ? -26 + (52 / (n - 1)) * i : 0;
      var L = maxL * (0.78 + ((i * 5) % 7) / 15);
      var bend = a * 0.16 + (i % 2 ? 2.2 : -2.2);
      out += blade(A((a / 26) * (stage >= 2 ? 5 : 2)), 0, L, bend, stage >= 2 ? 2.1 : 1.6, a * 0.55, i % 3 === 0 ? g('pale') : (i % 3 === 1 ? '#f6e7a0' : '#eed684'), stage >= 2 ? 1 : 0.85);
    }
    if (stage === 3) {
      out += '<path d="M-9.5 1 Q 0 -2.5 9.5 1 Q 0 5 -9.5 1 Z" fill="' + g('white') + '" opacity=".85"/>';
    }
    return out;
  }
  function suanSVG(stage) {
    var out = '', i;
    var clove = '<path d="M-6 0 C -8 -4 -5 -8 0 -9 C 5 -8 8 -4 6 0 Q 0 3 -6 0 Z" fill="' + g('garlic') + '" stroke="' + ART_INK + '" stroke-width="1"/>';
    if (stage === 0) {
      return artSoil(11, 3.5) + clove + blade(0, -5, 17, 3.5, 2.6, 0, g('leafL'));
    }
    if (stage === 1) {
      out = artSoil(14, 4) + clove;
      var a1 = [-34, -18, 0, 18, 34];
      for (i = 0; i < a1.length; i++) out += blade(0, -4, 24 + (i % 2) * 3, a1[i] * 0.22, 2.5, a1[i], i % 2 ? g('leaf') : g('leafL'));
      return out;
    }
    if (stage === 2) {
      out = artSoil(17, 4.5) + clove;
      var a2 = [-40, -24, -8, 8, 24, 40];
      for (i = 0; i < a2.length; i++) out += blade(0, -4, 33 + (i % 2) * 3, a2[i] * 0.3, 2.7, a2[i], i % 2 ? g('leaf') : g('leafL'));
      out += '<path d="M0 -20 C 1 -36 12 -42 12 -50 C 12 -55 4 -55 6 -48" stroke="' + ART_INK + '" stroke-width="3.4" fill="none" stroke-linecap="round"/>';
      out += '<path d="M0 -20 C 1 -36 12 -42 12 -50 C 12 -55 4 -55 6 -48" stroke="#a8cf7c" stroke-width="2" fill="none" stroke-linecap="round"/>';
      return out;
    }
    out = artSoil(22, 6);
    out += '<path d="M-12 -2 C -15 -10 -9 -16 0 -17 C 9 -16 15 -10 12 -2 C 9 3 -9 3 -12 -2 Z" fill="' + g('garlic') + '" stroke="' + ART_INK + '" stroke-width="1.2" stroke-linejoin="round"/>';
    out += '<path d="M-6 -16 Q -8 -7 -5 -1 M0 -17 L0 -1 M6 -16 Q 8 -7 5 -1" stroke="#9a86ac" stroke-width="0.8" opacity=".6" fill="none"/>';
    out += '<path d="M-4 2 q -1 4 -3 5 M0 2 L0 7 M4 2 q 1 4 3 5" stroke="#b9a98c" stroke-width="1" fill="none" stroke-linecap="round"/>';
    out += '<path d="M-7 -11 Q -10 -8 -8 -4" stroke="#ffffff" stroke-width="1.8" opacity=".6" fill="none" stroke-linecap="round"/>';
    var a3 = [-44, -27, -9, 9, 27, 44];
    for (i = 0; i < a3.length; i++) out += blade(0, -15, 36 + (i % 2) * 4, a3[i] * 0.3, 2.8, a3[i], i % 2 ? g('leaf') : g('leafL'));
    out += '<path d="M0 -30 C 1 -42 11 -45 12 -50 C 13 -54 7 -55 6 -50 C 8 -52 10 -50 9 -47 C 6 -42 2 -42 1 -34" stroke="' + ART_INK + '" stroke-width="3.4" fill="none" stroke-linecap="round"/>';
    out += '<path d="M0 -30 C 1 -42 11 -45 12 -50 C 13 -54 7 -55 6 -50 C 8 -52 10 -50 9 -47 C 6 -42 2 -42 1 -34" stroke="#a8cf7c" stroke-width="2" fill="none" stroke-linecap="round"/>';
    out += '<g transform="translate(5,-51) rotate(28)"><path d="M0 0 C -4 -3 -5 -7 0 -10 C 5 -7 4 -3 0 0 Z" fill="' + g('garlic') + '" stroke="' + ART_INK + '" stroke-width="0.9"/><circle cx="-1.4" cy="-4" r="1" fill="#b79bc8"/><circle cx="1.4" cy="-5" r="1" fill="#b79bc8"/></g>';
    return out;
  }
  function heSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return '<ellipse cx="0" cy="2" rx="12" ry="3" fill="none" stroke="#9db9b8" stroke-width="1" opacity=".7"/>' +
        artStem('M0 2 Q -2 -3 1 -7', 1.6, '#7fa868') +
        '<path d="M1 -7 C -6 -10 -7 -16 0 -18 C 5 -19 7 -14 3 -11 C 0 -9 0 -13 2 -13" fill="' + g('leafL') + '" stroke="' + ART_INK + '" stroke-width="1"/>';
    }
    if (stage === 1) {
      out = '<ellipse cx="0" cy="2" rx="17" ry="3.5" fill="none" stroke="#9db9b8" stroke-width="1" opacity=".7"/>';
      out += artStem('M0 1 Q -1 -10 0 -20', 2.2, '#7fa868');
      out += lotusPad(0, -22, 14, 0.66, g('leaf'), 0.4);
      return out;
    }
    if (stage === 2) {
      out = '<ellipse cx="0" cy="2" rx="22" ry="4" fill="none" stroke="#9db9b8" stroke-width="1" opacity=".7"/>';
      out += artStem('M6 1 Q 8 -8 11 -16', 2, '#7fa868');
      out += lotusPad(12, -19, 12, 0.64, g('leaf2'), 1);
      out += artStem('M-6 1 Q -10 -10 -7 -24', 2.4, '#7fa868');
      out += lotusPad(-5, -28, 15, 0.68, g('leaf'), 0.2);
      out += artStem('M16 1 Q 20 -8 19 -16', 1.6, '#7fa868');
      out += lotusBud(19, -15, 0.78);
      return out;
    }
    out = '<ellipse cx="0" cy="2" rx="27" ry="4.5" fill="none" stroke="#9db9b8" stroke-width="1" opacity=".7"/>';
    out += artStem('M-8 1 Q -14 -8 -13 -22', 2.2, '#7fa868');
    out += lotusPad(-15, -25, 13, 0.64, g('leaf2'), 2);
    out += artStem('M4 1 Q 8 -14 4 -28', 2.8, '#7fa868');
    out += lotusPad(3, -34, 19, 0.68, g('leaf'), 0.5);
    out += artStem('M-2 1 Q -4 -14 14 -24', 2, '#7fa868');
    out += lotusBloom(17, -24, 1.02);
    return out;
  }
  function jiucaiSVG(stage) {
    var n = stage === 0 ? 3 : stage === 1 ? 8 : stage === 2 ? 13 : 18;
    var maxL = stage === 0 ? 13 : stage === 1 ? 23 : stage === 2 ? 31 : 35;
    var out = '', i;
    if (stage >= 2) out += artSoil(stage === 2 ? 19 : 24, 5);
    for (i = 0; i < n; i++) {
      var a = n > 1 ? -30 + (60 / (n - 1)) * i : 0;
      var L = maxL * (0.8 + ((i * 5) % 7) / 15);
      var bend = a * 0.18 + (i % 2 ? 2.6 : -2.6);
      out += blade(A((a / 30) * (stage >= 2 ? 6 : 2)), 0, L, bend, stage >= 2 ? 2.2 : 1.6, a * 0.55, i % 3 === 0 ? g('leaf') : (i % 3 === 1 ? '#5f9e58' : '#79b768'), stage >= 2 ? 1 : 0.85);
    }
    if (stage === 3) {
      out += '<path d="M-9.5 1 Q 0 -2.5 9.5 1 Q 0 5 -9.5 1 Z" fill="' + g('white') + '" opacity=".85"/>';
      out += artStem('M8 -16 Q 12 -32 8 -44', 1.4, '#7fb068');
      out += chiveFlower(8, -46, 0.95);
      out += artStem('M-10 -12 Q -18 -26 -16 -36', 1.2, '#7fb068');
      out += chiveFlower(-16, -38, 0.75);
    }
    return out;
  }
  function chaSVG(stage) {
    var out = '', i;
    function shoot(x, y, ang, s) {
      var o = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + ang + ')">';
      o += artLeaf(0, 0, 9 * s, 2.7 * s, -34, g('teaN'), { sw: 0.8, vein: false });
      o += artLeaf(0, 0, 9 * s, 2.7 * s, 34, g('teaN'), { sw: 0.8, vein: false });
      o += artLeaf(0, 0, 7 * s, 1.8 * s, 0, g('teaN'), { sw: 0.7, vein: false });
      return o + '</g>';
    }
    if (stage === 0) {
      return artSoil(13, 3.5) + artLeaf(0, -3, 12, 5.2, -34, g('leafL')) + artLeaf(0, -3, 12, 5.2, 34, g('leafL')) + artLeaf(0, -4, 9, 2.6, 0, g('teaN'), { sw: 0.8 });
    }
    if (stage === 1) {
      out = artSoil(16, 4) + artStem('M0 1 L0 -12', 2, '#6f9a58');
      out += artLeaf(0, -6, 16, 5.4, -62, g('tea')) + artLeaf(0, -8, 16, 5.4, 62, g('tea'));
      out += artLeaf(0, -11, 17, 5.6, -28, g('leaf2')) + artLeaf(0, -11, 17, 5.6, 28, g('leaf2'));
      out += shoot(0, -15, 0, 0.95);
      return out;
    }
    if (stage === 2) {
      out = artSoil(22, 5);
      out += artStem('M0 1 Q -6 -8 -12 -18', 2, '#6f9a58') + artStem('M0 1 Q 2 -10 8 -22', 2, '#6f9a58') + artStem('M0 1 L0 -22', 2.2, '#6f9a58');
      out += artLeaf(-12, -17, 18, 5.9, -78, g('tea')) + artLeaf(-12, -17, 18, 5.9, -44, g('leaf2'));
      out += artLeaf(8, -20, 19, 6, 76, g('tea')) + artLeaf(8, -20, 19, 6, 42, g('leaf2'));
      out += artLeaf(0, -20, 20, 6.2, -28, g('leaf2')) + artLeaf(0, -20, 20, 6.2, 28, g('leaf2'));
      out += shoot(-12, -19, -14, 0.9) + shoot(8, -22, 14, 0.9) + shoot(0, -24, 0, 1);
      return out;
    }
    out = artSoil(27, 6);
    out += artStem('M0 1 Q -10 -9 -19 -19', 2.2, '#5f8c52') + artStem('M0 1 Q 8 -10 18 -21', 2.2, '#5f8c52') + artStem('M0 1 L0 -24', 2.4, '#5f8c52');
    out += artLeaf(-18, -18, 21, 6.8, -86, g('tea')) + artLeaf(18, -20, 21, 6.8, 86, g('tea'));
    out += artLeaf(-18, -20, 20, 6.5, -56, g('leaf2')) + artLeaf(18, -22, 20, 6.5, 56, g('leaf2'));
    out += artLeaf(0, -22, 22, 7, -33, g('tea')) + artLeaf(0, -22, 22, 7, 33, g('tea'));
    out += artLeaf(-8, -26, 20, 6.4, -24, g('leaf2')) + artLeaf(8, -26, 20, 6.4, 24, g('leaf2'));
    out += shoot(-18, -21, -24, 0.95) + shoot(18, -23, 24, 0.95) + shoot(0, -28, 0, 1.1) + shoot(-7, -28, -12, 0.85);
    return out;
  }
  function guaSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return artSoil(15, 3.5) + artLeaf(0, 0, 12, 8, -58, g('leafL'), { vein: true }) + artLeaf(0, 0, 12, 8, 58, g('leafL'), { vein: true });
    }
    if (stage === 1) {
      out = artSoil(20, 4.5);
      out += artStem('M-10 1 Q -2 -7 8 -2', 2, '#7aa564');
      out += melonLeaf(-8, -1, 19, -58, g('leaf')) + melonLeaf(8, -1, 18, 46, g('leafL'));
      out += '<path d="M8 -2 q 6 -2 8 -7 q 0 5 -4 7 q 5 0 7 4 q -5 -1 -8 0" stroke="#7aa564" stroke-width="1.3" fill="none" stroke-linecap="round"/>';
      return out;
    }
    if (stage === 2) {
      out = artSoil(26, 5);
      out += artStem('M-22 1 Q -8 -3 6 -1 Q 16 0 22 -3', 2.2, '#7aa564');
      out += melonLeaf(-16, -1, 23, -62, g('leaf')) + melonLeaf(-4, -2, 20, -18, g('leafL')) + melonLeaf(16, -1, 23, 48, g('leaf'));
      out += '<path d="M22 -3 q 6 -4 4 -10 q -1 5 -5 6 q 4 -6 0 -9 q -3 3 0 8" stroke="#7aa564" stroke-width="1.3" fill="none" stroke-linecap="round"/>';
      out += '<ellipse cx="-7" cy="-10" rx="9.5" ry="8" fill="' + g('melon') + '" stroke="' + ART_INK + '" stroke-width="1.1"/>';
      out += '<path d="M-7 -17.5 Q -11 -10 -7 -2.5 M-7 -17.5 Q -3 -10 -7 -2.5 M-15 -12 Q -10 -10 -6 -3 M1 -12 Q -4 -10 -8 -3" stroke="' + g('stripe') + '" stroke-width="1.5" fill="none" opacity=".8" stroke-linecap="round"/>';
      out += '<ellipse cx="-10" cy="-13" rx="2.4" ry="1.5" fill="#ffffff" opacity=".35" transform="rotate(-30 -10 -13)"/>';
      out += '<path d="M6 -12 Q 10 -19 6 -24" stroke="#7aa564" stroke-width="1.4" fill="none" stroke-linecap="round"/>';
      out += '<g transform="translate(8,-24)"><circle r="2.8" fill="' + g('yellow') + '" stroke="' + ART_INK + '" stroke-width="0.8"/><circle cx="2.4" cy="-1.8" r="2.2" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="-2.4" cy="-1.8" r="2.2" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="1.8" cy="2" r="2.2" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="-1.8" cy="2" r="2.2" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle r="1.5" fill="#e08a1e"/></g>';
      return out;
    }
    out = artSoil(30, 6);
    out += artStem('M-26 2 Q -16 -2 -4 0', 2.2, '#7aa564');
    out += melonLeaf(-22, -1, 25, -66, g('leaf')) + melonLeaf(22, 1, 25, 56, g('leaf2'));
    out += '<path d="M24 1 q 7 -4 5 -12 q -2 6 -6 8 q 5 -7 0 -11 q -4 4 0 10" stroke="#7aa564" stroke-width="1.4" fill="none" stroke-linecap="round"/>';
    out += '<ellipse cx="-4" cy="-15" rx="17" ry="15" fill="' + g('melon') + '" stroke="' + ART_INK + '" stroke-width="1.4"/>';
    var bows = [-11, -6, 0, 6, 11];
    for (i = 0; i < bows.length; i++) {
      var b = bows[i], yTop = -15 - Math.sqrt(Math.max(0, 1 - (b / 17) * (b / 17))) * 15, yBot = -15 + Math.sqrt(Math.max(0, 1 - (b / 17) * (b / 17))) * 15;
      out += '<path d="M' + A(-4 + b) + ' ' + A(yTop + 1) + ' Q ' + A(-4 + b * 2.1) + ' -15 ' + A(-4 + b) + ' ' + A(yBot - 1) + '" stroke="' + g('stripe') + '" stroke-width="' + (i === 2 ? 2.6 : 2.1) + '" fill="none" opacity=".78" stroke-linecap="round"/>';
    }
    out += '<ellipse cx="-10" cy="-22" rx="5" ry="2.6" fill="#ffffff" opacity=".35" transform="rotate(-32 -10 -22)"/>';
    out += '<path d="M3 -30 q 2 -4 6 -4" stroke="' + ART_INK + '" stroke-width="0.8" opacity=".5" fill="none" stroke-linecap="round"/>';
    out += '<g transform="translate(-25,-18)"><circle r="3.4" fill="' + g('yellow') + '" stroke="' + ART_INK + '" stroke-width="0.8"/><circle cx="3" cy="-2.2" r="2.7" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="-3" cy="-2.2" r="2.7" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="2.2" cy="2.4" r="2.7" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle cx="-2.2" cy="2.4" r="2.7" fill="#ffe685" stroke="' + ART_INK + '" stroke-width="0.7"/><circle r="1.8" fill="#e08a1e"/></g>';
    out += melonLeaf(-12, -2, 18, -26, g('leafL'));
    return out;
  }
  function daoSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return artSoil(13, 3.5) + blade(0, 0, 13, 0, 1.6, -20, g('leafL'), 0.9) + blade(0, 0, 14, 1, 1.7, 0, g('leaf'), 0.9) + blade(0, 0, 13, 0, 1.6, 20, g('leafL'), 0.9);
    }
    if (stage === 1) {
      out = artSoil(18, 4);
      var a1 = [-30, -20, -10, 0, 10, 20, 30];
      for (i = 0; i < a1.length; i++) out += blade(0, 0, 22 + (i % 2) * 4, a1[i] * 0.25, 1.9, a1[i] * 0.8, i % 2 ? g('leaf') : g('leafL'), 0.95);
      return out;
    }
    var n3 = stage === 2 ? 10 : 9, max3 = stage === 2 ? 32 : 33;
    out = artSoil(22, 5);
    if (stage === 3) out += ricePanicle(-1, 32, g('gold'), false) + ricePanicle(1, 34, g('gold'), false) + ricePanicle(0.3, 38, g('gold'), false);
    else out += ricePanicle(-0.6, 26, g('pod'), true) + ricePanicle(0.6, 27, g('pod'), true);
    for (i = 0; i < n3; i++) {
      var a3 = -28 + (56 / (n3 - 1)) * i;
      out += blade(0, 0, max3 * (0.82 + ((i * 3) % 5) / 13), a3 * 0.3, 2.1, a3 * 0.75, stage === 3 ? (i % 2 ? g('straw') : '#b9b45f') : (i % 2 ? g('leaf') : g('leafL')), 1);
    }
    return out;
  }
  function juSVG(stage) {
    var out = '', i;
    function juFlower(cx, cy, r) {
      var o = '<circle cx="' + A(cx) + '" cy="' + A(cy) + '" r="' + A(r * 0.5) + '" fill="#c98a22"/>';
      for (i = 0; i < 14; i++) o += '<ellipse cx="' + A(cx) + '" cy="' + A(cy - r * 0.62) + '" rx="' + A(r * 0.2) + '" ry="' + A(r * 0.5) + '" transform="rotate(' + A(i * 25.7 + 6) + ' ' + A(cx) + ' ' + A(cy) + ')" fill="' + g('yellow2') + '" stroke="' + ART_INK + '" stroke-width="' + A(Math.max(0.6, r * 0.055)) + '"/>';
      for (i = 0; i < 12; i++) o += '<ellipse cx="' + A(cx) + '" cy="' + A(cy - r * 0.52) + '" rx="' + A(r * 0.2) + '" ry="' + A(r * 0.46) + '" transform="rotate(' + A(i * 30) + ' ' + A(cx) + ' ' + A(cy) + ')" fill="' + g('yellow') + '" stroke="' + ART_INK + '" stroke-width="' + A(Math.max(0.6, r * 0.055)) + '"/>';
      for (i = 0; i < 9; i++) o += '<ellipse cx="' + A(cx) + '" cy="' + A(cy - r * 0.36) + '" rx="' + A(r * 0.17) + '" ry="' + A(r * 0.4) + '" transform="rotate(' + A(i * 40 + 14) + ' ' + A(cx) + ' ' + A(cy) + ')" fill="#ffe98f" stroke="' + ART_INK + '" stroke-width="' + A(Math.max(0.5, r * 0.05)) + '"/>';
      o += '<circle cx="' + A(cx) + '" cy="' + A(cy) + '" r="' + A(r * 0.24) + '" fill="#b06a1e" stroke="' + ART_INK + '" stroke-width="0.7"/>';
      o += '<circle cx="' + A(cx - r * 0.08) + '" cy="' + A(cy - r * 0.06) + '" r="' + A(r * 0.07) + '" fill="#f2c65a"/><circle cx="' + A(cx + r * 0.09) + '" cy="' + A(cy + r * 0.06) + '" r="' + A(r * 0.06) + '" fill="#f2c65a"/>';
      return o;
    }
    if (stage === 0) return artSoil(13, 3.5) + melonLeaf(0, 0, 13, -62, g('leafL'), { shine: false }) + melonLeaf(0, 0, 13, 62, g('leafL'), { shine: false });
    if (stage === 1) {
      out = artSoil(17, 4);
      out += melonLeaf(0, -1, 20, -68, g('leaf')) + melonLeaf(0, -1, 20, 68, g('leaf')) + melonLeaf(0, -2, 21, -36, g('leafL')) + melonLeaf(0, -2, 21, 36, g('leafL')) + melonLeaf(0, -4, 18, 0, g('leaf'));
      return out;
    }
    if (stage === 2) {
      out = artSoil(22, 5) + artStem('M0 1 L0 -30', 2.2, '#6f9a58');
      out += melonLeaf(0, -6, 22, -72, g('leaf')) + melonLeaf(0, -6, 22, 72, g('leaf'));
      out += melonLeaf(0, -13, 21, -40, g('leafL')) + melonLeaf(0, -13, 21, 40, g('leafL'));
      out += melonLeaf(0, -18, 18, 0, g('leaf'));
      out += '<g transform="translate(-9,-36) rotate(-14)"><circle r="5" fill="#c9d17c" stroke="' + ART_INK + '" stroke-width="0.9"/><path d="M-4 -2 Q 0 3 4 -2 M-3 1 Q 0 5 3 1" stroke="#87994a" stroke-width="0.9" fill="none"/></g>';
      out += '<g transform="translate(8,-42) rotate(10)"><circle r="4.2" fill="' + g('yellow') + '" stroke="' + ART_INK + '" stroke-width="0.9"/><circle r="1.6" fill="#c98a22"/></g>';
      out += artStem('M9 -42 Q 12 -38 9 -34', 1.2, '#6f9a58');
      return out;
    }
    out = artSoil(27, 6);
    out += artStem('M0 1 L0 -26', 2.6, '#5f8c52') + artStem('M0 -14 Q -10 -22 -16 -26', 2, '#5f8c52') + artStem('M0 -14 Q 11 -22 17 -28', 2, '#5f8c52');
    out += melonLeaf(-14, -2, 24, -76, g('leaf')) + melonLeaf(15, -2, 24, 76, g('leaf'));
    out += melonLeaf(-8, -8, 22, -46, g('leafL')) + melonLeaf(8, -8, 22, 46, g('leafL'));
    out += melonLeaf(0, -12, 18, 0, g('leaf'));
    out += juFlower(-17, -29, 11.5) + juFlower(18, -31, 11);
    out += juFlower(0, -41, 14.5);
    return out;
  }
  function lotusRootRun(x, y, ang, s, segs) {
    var o = '<g transform="translate(' + A(x) + ',' + A(y) + ') rotate(' + ang + ') scale(' + s + ')">';
    var lens = [], i, total = 0;
    for (i = 0; i < segs; i++) { var l = 15 + (i % 2) * 3; lens.push(l); total += l; }
    var cx = -total / 2;
    for (i = 0; i < segs; i++) {
      var l = lens[i], h = 5.4 - (i % 2) * 0.5, mid = cx + l / 2;
      o += '<path d="M' + A(cx) + ' 0 C ' + A(cx) + ' ' + A(-h * 0.95) + ' ' + A(mid - l * 0.22) + ' ' + A(-h * 1.1) + ' ' + A(mid) + ' ' + A(-h * 1.05) + ' C ' + A(mid + l * 0.22) + ' ' + A(-h * 1.1) + ' ' + A(cx + l) + ' ' + A(-h * 0.95) + ' ' + A(cx + l) + ' 0 C ' + A(cx + l) + ' ' + A(h * 0.95) + ' ' + A(mid + l * 0.22) + ' ' + A(h * 1.1) + ' ' + A(mid) + ' ' + A(h * 1.05) + ' C ' + A(mid - l * 0.22) + ' ' + A(h * 1.1) + ' ' + A(cx) + ' ' + A(h * 0.95) + ' ' + A(cx) + ' 0 Z" fill="' + g('root') + '" stroke="' + ART_INK + '" stroke-width="1.15" stroke-linejoin="round"/>';
      o += '<path d="M' + A(cx + 2) + ' ' + A(-h * 0.6) + ' Q ' + A(mid) + ' ' + A(-h * 0.85) + ' ' + A(cx + l - 2) + ' ' + A(-h * 0.6) + '" stroke="#e6c9b8" stroke-width="1.2" opacity=".7" fill="none"/>';
      o += '<path d="M' + A(mid - 3) + ' ' + A(-h * 0.45) + ' L' + A(mid + 4) + ' ' + A(-h * 0.35) + ' M' + A(mid - 2) + ' ' + A(-h * 0.1) + ' L' + A(mid + 4) + ' ' + A(-h * 0.05) + '" stroke="#b79a7a" stroke-width="0.7" opacity=".6" fill="none" stroke-linecap="round"/>';
      // 节
      o += '<ellipse cx="' + A(cx + l) + '" cy="0" rx="1.8" ry="' + A(h * 0.95) + '" fill="#9c7c58" stroke="' + ART_INK + '" stroke-width="0.7"/>';
      // 细须
      o += '<path d="M' + A(mid + 2) + ' ' + A(h * 0.9) + ' q -2 4 -5 5 M' + A(mid - 4) + ' ' + A(h * 0.95) + ' q 1 3 3 5" stroke="#9c7c58" stroke-width="0.8" fill="none" stroke-linecap="round"/>';
      o += '<path d="M' + A(mid - l * 0.25) + ' ' + A(-h * 0.5) + ' Q ' + A(mid - l * 0.05) + ' ' + A(-h * 0.72) + ' ' + A(mid + l * 0.18) + ' ' + A(-h * 0.56) + '" stroke="#ffffff" stroke-width="1.5" opacity=".55" fill="none" stroke-linecap="round"/>';
      cx += l;
    }
    // 断面孔
    o += '<ellipse cx="' + A(-total / 2) + '" cy="0" rx="2.6" ry="4.6" fill="#fff3dc" stroke="' + ART_INK + '" stroke-width="0.9"/>';
    o += '<circle cx="' + A(-total / 2 - 0.3) + '" cy="-1.8" r="0.9" fill="#b79a7a"/><circle cx="' + A(-total / 2 + 0.6) + '" cy="0.6" r="0.9" fill="#b79a7a"/><circle cx="' + A(-total / 2 - 0.6) + '" cy="2.2" r="0.7" fill="#b79a7a"/>';
    o += '</g>';
    return o;
  }
  function ouSVG(stage) {
    var out = '';
    if (stage === 0) {
      return artSoil(16, 4) +
        '<ellipse cx="-7" cy="1" rx="8" ry="3.8" fill="' + g('root') + '" stroke="' + ART_INK + '" stroke-width="1"/>' +
        artStem('M4 1 Q 2 -4 4 -8', 1.6, '#7fa868') +
        '<path d="M4 -8 C -3 -11 -4 -17 3 -19 C 8 -20 10 -15 6 -12 C 3 -10 3 -14 5 -14" fill="' + g('leafL') + '" stroke="' + ART_INK + '" stroke-width="1"/>';
    }
    if (stage === 1) {
      out = artSoil(20, 4.5);
      out += '<ellipse cx="-4" cy="1" rx="10" ry="4.5" fill="' + g('root') + '" stroke="' + ART_INK + '" stroke-width="1"/>';
      out += artStem('M2 0 Q 0 -8 2 -15', 2.2, '#7fa868');
      out += lotusPad(2, -17, 11, 0.66, g('leaf'), 0.6);
      return out;
    }
    if (stage === 2) {
      out = artSoil(26, 5);
      out += artStem('M8 1 Q 12 -9 8 -20', 2.2, '#7fa868');
      out += lotusPad(8, -24, 15, 0.68, g('leaf2'), 1);
      out += artStem('M-10 1 Q -16 -10 -12 -24', 2.4, '#7fa868');
      out += lotusPad(-12, -28, 16, 0.7, g('leaf'), 0.3);
      out += lotusRootRun(0, 2, -6, 0.92, 2);
      return out;
    }
    out = artSoil(32, 6);
    out += artStem('M14 1 Q 18 -7 17 -14', 2, '#7fa868');
    out += lotusPad(18, -18, 12, 0.66, g('leaf2'), 2);
    out += artStem('M-4 1 Q -10 -14 -4 -28', 2.8, '#7fa868');
    out += lotusPad(-4, -34, 18, 0.72, g('leaf'), 0.4);
    out += lotusRootRun(2, -1, -5, 1.02, 3);
    return out;
  }
  function dongsunSVG(stage) {
    var out = '', i;
    if (stage === 0) {
      return artSoil(15, 4) + '<path d="M-8 1 L-3 -2 M4 1 L1 -3 M9 0 L7 -2" stroke="#8a7352" stroke-width="0.9" opacity=".55" fill="none" stroke-linecap="round"/>' +
        '<path d="M-3 1 C -4 -3 -2 -6 0 -8 C 2 -6 4 -3 3 1 Z" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-width="1"/>' +
        blade(0, -7, 6, 1, 1.2, 10, g('leafL'), 0.8);
    }
    var h = stage === 1 ? 19 : stage === 2 ? 31 : 41;
    var w = stage === 1 ? 7 : stage === 2 ? 11.5 : 16;
    out = artSoil(w + 8, stage === 3 ? 6 : 5);
    if (stage === 3) {
      // 左右竹叶衬托
      out += artLeaf(-13, -8, 22, 4.4, -64, g('leafD'), { sw: 1, vein: false }) + artLeaf(13, -10, 22, 4.4, 64, g('leaf'), { sw: 1, vein: false });
    }
    // 笋体
    out += '<path d="M-' + A(w) + ' 0 C -' + A(w * 0.96) + ' ' + A(-h * 0.42) + ' -' + A(w * 0.5) + ' ' + A(-h * 0.86) + ' ' + A(-w * 0.06) + ' ' + A(-h) +
      ' C ' + A(w * 0.5) + ' ' + A(-h * 0.86) + ' ' + A(w * 0.96) + ' ' + A(-h * 0.42) + ' ' + A(w) + ' 0 Q 0 ' + A(h * 0.07) + ' -' + A(w) + ' 0 Z" fill="' + g('brown') + '" stroke="' + ART_INK + '" stroke-width="1.35" stroke-linejoin="round"/>';
    var layers = stage === 1 ? 2 : stage === 2 ? 4 : 6;
    for (i = layers - 1; i >= 0; i--) {
      var t = (i + 0.72) / (layers + 0.9);
      var yy = -h * t, ww = w * (1 - t * 0.9);
      var peak = yy - h * (0.16 - t * 0.1);
      out += '<path d="M' + A(-ww) + ' ' + A(yy) + ' Q 0 ' + A(peak) + ' ' + A(ww) + ' ' + A(yy) + ' L' + A(ww) + ' ' + A(yy + h * 0.2) + ' Q 0 ' + A(peak + h * 0.12) + ' ' + A(-ww) + ' ' + A(yy + h * 0.2) + ' Z" fill="' + (i % 2 ? '#e4c489' : '#fff4d8') + '" opacity="' + (0.14 + 0.05 * (i % 2)) + '"/>';
      out += '<path d="M' + A(-ww) + ' ' + A(yy) + ' Q 0 ' + A(peak) + ' ' + A(ww) + ' ' + A(yy) + '" stroke="' + ART_INK + '" stroke-width="1.05" opacity=".7" fill="none" stroke-linecap="round"/>';
      out += '<path d="M' + A(-ww * 0.8) + ' ' + A(yy - h * 0.02) + ' Q 0 ' + A(peak + h * 0.022) + ' ' + A(ww * 0.8) + ' ' + A(yy - h * 0.02) + '" stroke="#f3d9a2" stroke-width="1.4" opacity=".5" fill="none" stroke-linecap="round"/>';
      if (i <= 1) {
        var fx = ww * 1.0, fy = yy - h * 0.03, fl = h * 0.085;
        out += '<path d="M' + A(-fx) + ' ' + A(fy) + ' q -3 ' + A(-fl * 0.5) + ' -5.5 ' + A(-fl) + ' q 4.4 ' + A(fl * 0.15) + ' 6.4 ' + A(fl * 0.5) + ' Z" fill="' + g('brownD') + '" stroke="' + ART_INK + '" stroke-width="0.8" stroke-linejoin="round"/>';
        out += '<path d="M' + A(fx) + ' ' + A(fy) + ' q 3 ' + A(-fl * 0.5) + ' 5.5 ' + A(-fl) + ' q -4.4 ' + A(fl * 0.15) + ' -6.4 ' + A(fl * 0.5) + ' Z" fill="' + g('brownD') + '" stroke="' + ART_INK + '" stroke-width="0.8" stroke-linejoin="round"/>';
      }
    }
    // 高光与绒毛
    out += '<path d="M' + A(-w * 0.62) + ' ' + A(-h * 0.14) + ' Q ' + A(-w * 0.74) + ' ' + A(-h * 0.4) + ' ' + A(-w * 0.36) + ' ' + A(-h * 0.66) + '" stroke="#ffffff" stroke-width="' + A(Math.max(1.4, w * 0.16)) + '" opacity=".32" fill="none" stroke-linecap="round"/>';
    out += '<path d="M' + A(-w * 0.2) + ' ' + A(-h * 0.2) + ' q 1.5 2 0 3.5 M' + A(w * 0.3) + ' ' + A(-h * 0.36) + ' q 1.5 2 0 3.5" stroke="#6b4c2a" stroke-width="0.8" opacity=".5" fill="none" stroke-linecap="round"/>';
    // 笋尖青叶
    out += blade(0, -h + 1, stage === 1 ? 7 : 11, -2, stage === 1 ? 1.6 : 2.3, -16, g('leafL'), 0.9) + blade(0, -h + 1, stage === 1 ? 6 : 9, 2, stage === 1 ? 1.4 : 2, 14, g('leaf'), 0.9);
    if (stage >= 2) out += blade(0, -h + 2, 6, 0, 1.4, 0, g('leafL'), 0.8);
    return out;
  }
  function cropSVG(id, stage) {
    var s;
    if (id === 'baicai') s = baicaiSVG(stage);
    else if (id === 'luobo') s = luoboSVG(stage);
    else if (id === 'jiuhuang') s = jiuhuangSVG(stage);
    else if (id === 'suan') s = suanSVG(stage);
    else if (id === 'he') s = heSVG(stage);
    else if (id === 'jiucai') s = jiucaiSVG(stage);
    else if (id === 'cha') s = chaSVG(stage);
    else if (id === 'gua') s = guaSVG(stage);
    else if (id === 'dao') s = daoSVG(stage);
    else if (id === 'ju') s = juSVG(stage);
    else if (id === 'ou') s = ouSVG(stage);
    else if (id === 'dongsun') s = dongsunSVG(stage);
    else s = heSVG(stage);
    /* 幼苗本身体积小，在田里略放大一点才看得清 */
    if (stage === 0 && id !== 'ou') return '<g transform="scale(1.3)">' + s + '</g>';
    if (stage === 1) return '<g transform="scale(1.12)">' + s + '</g>';
    return s;
  }
  function weedSVG() {
    return '<g stroke="#7f9560" stroke-width="1.8" fill="none" stroke-linecap="round">' +
      '<path d="M-7 0 C -9 -7 -11 -11 -9 -15"/><path d="M0 0 C 0 -9 2 -12 0 -17"/><path d="M7 0 C 9 -7 11 -11 9 -14"/></g>' +
      artLeaf(-9, -11, 7, 3.4, -56, g('leafL'), { sw: 0.7, vein: false, shine: false }) +
      artLeaf(0, -12, 8, 3.6, 2, g('leafL'), { sw: 0.7, vein: false, shine: false }) +
      artLeaf(9, -10, 7, 3.4, 58, g('leafL'), { sw: 0.7, vein: false, shine: false }) +
      '<circle cx="-10" cy="-16" r="2" fill="#f4efe0" stroke="' + ART_INK + '" stroke-width="0.6"/><circle cx="10" cy="-15" r="1.8" fill="#f4efe0" stroke="' + ART_INK + '" stroke-width="0.6"/>';
  }
  function seedIcon(id) { return '<svg viewBox="-36 -58 72 66" aria-hidden="true">' + ART_DEFS + cropSVG(CROPS[id].art || id, 3) + '</svg>'; }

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
        '<g class="crop" transform="translate(' + cx + ',' + by + ') scale(1.6)"><g class="crop-in" data-crop="' + i + '"></g></g>' +
        '<path class="prog" d="" stroke="rgba(91,122,114,.55)" stroke-width="2.6" fill="none" stroke-linecap="round"/>' +
        '<circle class="ready-dot" data-dot="' + i + '" cx="' + (cx + 48) + '" cy="' + (by - 88) + '" r="4.5" fill="var(--cinnabar)" style="display:none"/>' +
        '</g>';
    }
    host.innerHTML = ART_DEFS + html;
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

  var WH_ICON = '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<ellipse cx="32" cy="55" rx="21" ry="4" fill="#e6dfcf"/>' +
    '<path d="M15 27 L49 27 L45 52 Q32 56 19 52 Z" fill="#f8f2e2" stroke="#a3b49a" stroke-width="2" stroke-linejoin="round"/>' +
    '<path d="M11 27 Q32 13 53 27" fill="#ece2ca" stroke="#a3b49a" stroke-width="2" stroke-linecap="round"/>' +
    '<path d="M23 36 L23 47 M32 36 L32 48 M41 36 L41 47" stroke="#c9bda3" stroke-width="1.7" stroke-linecap="round"/>' +
    '<path d="M22 17 Q25 10 31 12 M35 11 Q38 6 43 8" stroke="#a3b49a" stroke-width="2" fill="none" stroke-linecap="round"/>' +
    '</svg>';

  function renderWarehouse() {
    var host = $('warehouse'), html = '', total = 0, kinds = 0;
    for (var i = 0; i < CROP_LIST.length; i++) {
      var c = CROP_LIST[i], n = state.warehouse[c.id] || 0;
      if (!n) continue;
      total += n; kinds++;
      html += '<a class="wh-item" href="' + c.link + '" title="' + c.quote + '">' +
        '<span class="wh-n">×' + n + '</span>' +
        '<span class="wh-art">' + seedIcon(c.id) + '</span>' +
        '<span class="wh-name">' + c.name + '</span></a>';
    }
    host.innerHTML = html || '<div class="wh-empty">' + WH_ICON + '<p>仓里还空着。去田里种一畦，熟了收进来。</p></div>';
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
        usesHtml += '<span class="ing' + (have < need ? ' lack' : '') + '">' + CROPS[id].name + ' <b>' + have + '/' + need + '</b></span>';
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
    fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })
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
    return fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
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
