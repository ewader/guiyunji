/**
 * 归云集首页 · 卷四「归云驿站 · 今日驿笺」
 * 只调 /api/yizhan 的 home 动作（最近 3 条驿笺 + 2 封架上新笺，均不含邮箱）。
 * 正式域名 www.guiyun.org 走 guiyunji.pages.dev 的函数；同源/本地直接走 /api/yizhan。
 */
(function () {
  'use strict';
  var JIE = ['立春', '雨水', '惊蛰', '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑',
    '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒'];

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
    return '<article class="yz-note">' +
      '<div class="yz-note-top"><span class="yz-sign">' + esc(n.sign || '留笺') + '</span>' +
      '<time class="yz-note-time">' + esc(rel(n.at, now)) + '</time></div>' +
      '<p class="yz-note-text">' + esc(n.text) + '</p>' +
      meta(n.alias, n.station) + '</article>';
  }
  function shelfHTML(s, now) {
    return '<article class="yz-shelf">' +
      '<div class="yz-shelf-top"><span class="yz-theme">' + esc(s.theme || '山中来信') + '</span>' +
      '<time class="yz-note-time">' + esc(rel(s.at, now)) + '</time></div>' +
      '<h3 class="yz-shelf-title">' + esc(s.title || '无题') + '</h3>' +
      '<p class="yz-shelf-text">' + esc(excerpt(s.body, 56)) + '</p>' +
      meta(s.alias, s.station) + '</article>';
  }

  function load() {
    var box = document.querySelector('[data-yz-home]');
    if (!box) return;
    var notesEl = document.getElementById('yzHomeNotes');
    var shelfEl = document.getElementById('yzHomeShelf');
    if (!notesEl || !shelfEl) return;

    var fallback = '<p class="yz-home-loading">山中有信，今日驿笺没取到，<a href="/yizhan/">去驿站坐坐 →</a></p>';
    fetch(apiURL(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'home' })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.ok || !Array.isArray(j.notes) || !Array.isArray(j.shelf)) throw new Error('bad home payload');
      var now = Number(j.now) || Date.now();
      notesEl.innerHTML = j.notes.length
        ? j.notes.map(function (n) { return noteHTML(n, now); }).join('')
        : '<p class="yz-home-loading">驿亭里还没有新笺，<a href="/yizhan/">去留第一笺 →</a></p>';
      shelfEl.innerHTML = j.shelf.length
        ? j.shelf.map(function (s) { return shelfHTML(s, now); }).join('')
        : '<p class="yz-home-loading">书架上还空着，<a href="/yizhan/">去写第一封信 →</a></p>';
      box.classList.add('is-ready');
    }).catch(function () {
      notesEl.innerHTML = fallback;
      shelfEl.innerHTML = '<p class="yz-home-loading">架上的新笺，<a href="/yizhan/">去驿站看 →</a></p>';
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
  else load();
})();
