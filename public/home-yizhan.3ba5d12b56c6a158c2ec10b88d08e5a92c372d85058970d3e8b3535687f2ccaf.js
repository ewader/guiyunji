/**
 * 归云集首页 · 卷四「归云驿站 · 今日驿笺」
 * 只调 /api/yizhan 的 home 动作（最近 3 条驿笺 + 2 封架上新笺，均不含邮箱）。
 * 正式域名 www.guiyun.org 走 guiyunji.pages.dev 的函数；同源/本地直接走 /api/yizhan。
 */
(function () {
  'use strict';
  var JIE = ['立春', '雨水', '惊蛰', '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑',
    '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒'];
  var inflight = null;

  function stName(i) { i = Number(i); return i === 24 ? '归云驿' : (JIE[i] || '') + '驿'; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function excerpt(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function iso(t) {
    try { return new Date(Number(t) || Date.now()).toISOString(); } catch (e) { return ''; }
  }
  function rel(at, now) {
    var d = Math.max(0, now - (Number(at) || 0));
    var m = Math.floor(d / 60000);
    if (m < 1) return '方才';
    if (m < 60) return m + ' 分钟前';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' 小时前';
    var dd = Math.floor(h / 24);
    return dd === 1 ? '昨日' : dd + ' 日前';
  }
  function apiURL() {
    var h = location.hostname;
    if (h === 'guiyun.org' || h === 'www.guiyun.org') return 'https://guiyunji.pages.dev/api/yizhan';
    return '/api/yizhan';
  }
  function meta(alias, station) {
    var st = stName(station);
    return '<p class="yz-note-meta"><span class="yz-meta-name">' + esc(alias) + '</span>' +
      (st ? '<i>·</i><span class="yz-meta-st">' + esc(st) + '</span>' : '') + '</p>';
  }
  function noteHTML(n, now) {
    return '<a class="yz-note-link" href="/yizhan/#notes"><article class="yz-note">' +
      '<div class="yz-note-top"><span class="yz-sign">' + esc(n.sign || '留笺') + '</span>' +
      '<time class="yz-note-time" datetime="' + esc(iso(n.at)) + '">' + esc(rel(n.at, now)) + '</time></div>' +
      '<p class="yz-note-text">' + esc(n.text) + '</p>' +
      meta(n.alias, n.station) + '</article></a>';
  }
  function shelfHTML(s, now) {
    return '<a class="yz-shelf-link" href="/yizhan/#shelf/' + (Number(s.id) || '') + '"><article class="yz-shelf">' +
      '<div class="yz-shelf-top"><span class="yz-theme">' + esc(s.theme || '山中来信') + '</span>' +
      '<time class="yz-note-time" datetime="' + esc(iso(s.at)) + '">' + esc(rel(s.at, now)) + '</time></div>' +
      '<h3 class="yz-shelf-title">' + esc(s.title || '无题') + '</h3>' +
      '<p class="yz-shelf-text">' + esc(excerpt(s.body, 56)) + '</p>' +
      meta(s.alias, s.station) + '</article></a>';
  }

  function bindRetry() {
    var btns = document.querySelectorAll('[data-yz-retry]');
    for (var i = 0; i < btns.length; i++) btns[i].addEventListener('click', load);
  }

  function load() {
    var box = document.querySelector('[data-yz-home]');
    if (!box) return;
    var notesEl = document.getElementById('yzHomeNotes');
    var shelfEl = document.getElementById('yzHomeShelf');
    if (!notesEl || !shelfEl) return;
    var statusEl = document.getElementById('yzHomeStatus');

    if (inflight) { try { inflight.abort(); } catch (e) {} }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    inflight = ctrl;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 10000) : null;

    notesEl.innerHTML = '<p class="yz-home-loading">正在取今日驿笺……</p>';
    shelfEl.innerHTML = '<p class="yz-home-loading">正在取架上新笺……</p>';
    if (statusEl) statusEl.textContent = '正在取今日驿笺';

    var init = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'home' })
    };
    if (ctrl) init.signal = ctrl.signal;

    fetch(apiURL(), init).then(function (r) { return r.json(); }).then(function (j) {
      if (inflight !== ctrl) return;
      if (timer) clearTimeout(timer);
      if (!j || !j.ok || !Array.isArray(j.notes) || !Array.isArray(j.shelf)) throw new Error('bad home payload');
      var now = Number(j.now) || Date.now();
      notesEl.innerHTML = j.notes.length
        ? j.notes.map(function (n) { return noteHTML(n, now); }).join('')
        : '<p class="yz-home-loading">驿亭里还没有新笺，<a href="/yizhan/#notes">去留第一笺 →</a></p>';
      shelfEl.innerHTML = j.shelf.length
        ? j.shelf.map(function (s) { return shelfHTML(s, now); }).join('')
        : '<p class="yz-home-loading">书架上还空着，<a href="/yizhan/#shelf">去写第一封信 →</a></p>';
      box.classList.add('is-ready');
      if (statusEl) statusEl.textContent = '今日驿笺已更新';
    }).catch(function () {
      if (inflight !== ctrl) return;
      if (timer) clearTimeout(timer);
      notesEl.innerHTML = '<p class="yz-home-loading">山中有信，今日驿笺没取到。<button type="button" class="yz-home-retry" data-yz-retry>重试</button> 或 <a href="/yizhan/">去驿站坐坐 →</a></p>';
      shelfEl.innerHTML = '<p class="yz-home-loading">架上新笺也没取到，可 <button type="button" class="yz-home-retry" data-yz-retry>重试</button> 或 <a href="/yizhan/#shelf">去书架看看 →</a></p>';
      if (statusEl) statusEl.textContent = '驿笺暂时没取到，可点重试';
      bindRetry();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
  else load();

  function updateTermNotice() {
    try {
      var list = window.GY_HOME_TERM_NOTICES;
      if (!Array.isArray(list)) return;
      var nowSec = Date.now() / 1000, w = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].s <= nowSec && nowSec < list[i].e) { w = list[i]; break; }
      }
      if (!w) return;
      var host = document.querySelector('.hb-notice');
      if (!host) return;
      var row = host.querySelector('[data-term-notice]');
      if (!row) {
        row = document.createElement('a');
        row.className = 'hb-notice-row';
        row.setAttribute('data-term-notice', '1');
        row.innerHTML = '<span class="hb-tag"></span><span class="hb-title"></span><span class="hb-meta"></span>';
        var head = host.querySelector('.hb-notice-head');
        if (head && head.nextSibling) host.insertBefore(row, head.nextSibling); else host.appendChild(row);
      }
      row.setAttribute('href', w.url);
      row.querySelector('.hb-tag').textContent = w.t + ' · 当令';
      row.querySelector('.hb-title').textContent = w.title;
      row.querySelector('.hb-meta').textContent = w.meta;
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', updateTermNotice);
  else updateTermNotice();
})();
