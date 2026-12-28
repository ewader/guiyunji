/* 归云集 · 全站「世界顶栏」：当前节气/当值驿站 + 同一邮箱下的驿站荷包与未读信。
   未登录不发任何请求；令牌兼容 JSON 字符串与裸串；401/网络异常静默降级，不弹提示不清令牌。 */
(function () {
  'use strict';
  var TOKEN_KEY = 'guiyun-yizhan-token-v1';
  var CACHE_KEY = 'gy_world_summary_v1';
  var TTL = 60000;

  function getToken() {
    try {
      var raw = localStorage.getItem(TOKEN_KEY);
      if (!raw) return '';
      var v = raw;
      try { v = JSON.parse(raw); } catch (e) {}
      return (typeof v === 'string' && v.length >= 20) ? v : '';
    } catch (e) { return ''; }
  }

  function apiUrl() {
    var h = '';
    try { h = location.hostname || ''; } catch (e) {}
    if (h === 'www.guiyun.org' || h === 'guiyun.org') return 'https://guiyunji.pages.dev/api/yizhan';
    return '/api/yizhan';
  }

  var inflight = null, inflightToken = '';

  function fetchSummary(force) {
    var tok = getToken();
    if (!tok) return Promise.resolve(null);
    if (!force) {
      try {
        var c = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
        if (c && c.token === tok && c.at && (Date.now() - c.at < TTL) && c.data) { renderMe(c.data); return Promise.resolve(c.data); }
      } catch (e) {}
    }
    if (inflight && inflightToken === tok) return inflight;
    inflightToken = tok;
    var myToken = tok;
    inflight = fetch(apiUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
      body: JSON.stringify({ action: 'summary' })
    }).then(function (r) {
      if (r.status === 401) { try { sessionStorage.removeItem(CACHE_KEY); } catch (e) {} return null; }
      if (!r.ok) return null;
      return r.json().catch(function () { return null; });
    }).then(function (j) {
      if (inflightToken === myToken) { inflight = null; inflightToken = ''; }
      var data = (j && j.ok && j.me) ? j : null;
      if (!data) return null;
      if (getToken() !== myToken) return null;
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), token: myToken, data: data })); } catch (e) {}
      renderMe(data);
      return data;
    }).catch(function () { if (inflightToken === myToken) { inflight = null; inflightToken = ''; } return null; });
    return inflight;
  }

  function houName(nowSec, w) {
    var span = Math.max(1, w.e - w.s);
    var ratio = (nowSec - w.s) / span;
    if (ratio < 0 || ratio >= 1) return '';
    var idx = ratio < 1 / 3 ? 0 : (ratio < 2 / 3 ? 1 : 2);
    return ['初候', '二候', '三候'][idx];
  }

  function renderTerm() {
    var list = window.GY_WORLD_TERMS;
    if (!Array.isArray(list)) return;
    var nowSec = Date.now() / 1000, w = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].s <= nowSec && nowSec < list[i].e) { w = list[i]; break; }
    }
    if (!w) return;
    var termEl = document.getElementById('wbTerm');
    var stEl = document.getElementById('wbStation');
    if (termEl) {
      var h = houName(nowSec, w);
      termEl.textContent = w.t + (h ? ' · ' + h : '');
      termEl.setAttribute('href', '/shiling/' + w.slug + '/');
    }
    if (stEl && w.sn) {
      stEl.textContent = '当值驿站 · ' + w.sn + ' →';
      stEl.setAttribute('href', '/yizhan/#map/' + w.si);
    }
  }

  function renderMe(j) {
    var el = document.getElementById('wbMe');
    if (!el || !j || !j.me) return;
    var me = j.me;
    el.textContent = '';
    if (!me.joined || !me.alias) {
      var la = document.createElement('a');
      la.href = '/yizhan/';
      la.textContent = '去驿站取个别号落户 →';
      el.appendChild(la);
      return;
    }
    var b = document.createElement('b');
    b.textContent = me.alias;
    el.appendChild(b);
    el.appendChild(document.createTextNode(' · '));
    var c = document.createElement('span');
    c.textContent = '铜钱 ' + me.coins + ' · 仓里 ' + me.stockCount + ' 件';
    el.appendChild(c);
    el.appendChild(document.createTextNode(' · '));
    var u = document.createElement('a');
    var onYizhan = false;
    try { onYizhan = (location.pathname || '').indexOf('/yizhan') === 0; } catch (e) {}
    if (onYizhan && !(me.unread > 0)) {
      u.href = '/guiyunju/';
      u.textContent = '回小院看看 →';
    } else {
      u.href = '/yizhan/#letters/box';
      u.textContent = me.unread > 0 ? ('未读信 ' + me.unread + ' 封 →') : '去驿站 →';
      if (me.unread > 0) u.className = 'wb-unread-on';
    }
    el.appendChild(u);
  }

  function boot() {
    renderTerm();
    if (getToken()) fetchSummary(false);
  }

  window.GYWorld = { refresh: fetchSummary, getToken: getToken, apiUrl: apiUrl, baseUrl: (function () { var h = ''; try { h = location.hostname || ''; } catch (e) {} return (h === 'www.guiyun.org' || h === 'guiyun.org') ? 'https://guiyunji.pages.dev' : ''; })() };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
