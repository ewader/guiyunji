/**
 * 归云集 · 阅读量与点赞（前端）
 * 数据来自 /api/metrics（Pages Functions + D1）。脚本失败时整块隐藏，不留残影。
 */
(function () {
  var box = document.getElementById('articleMetrics');
  if (!box) return;

  var path = box.getAttribute('data-path') || '';
  if (!path) return;

  var viewNum = box.querySelector('[data-views]');
  var likeBtn = box.querySelector('[data-like]');
  var likeNum = box.querySelector('[data-likes]');

  var KEY_LIKED = 'gy-liked:' + path;
  var KEY_SEEN = 'gy-seen';

  var lastViews = -1;

  function paint(views, likes, liked) {
    // 单调保护：GET 与 POST 并发，晚到的旧值不许把数字往回改
    if (typeof views === 'number' && viewNum) {
      if (views >= lastViews) { lastViews = views; viewNum.textContent = views; }
    }
    if (typeof likes === 'number' && likeNum) likeNum.textContent = likes;
    if (liked) setLiked(true);
    box.classList.add('is-ready');
  }

  function setLiked(on) {
    likeBtn.classList.toggle('is-liked', on);
    likeBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    likeBtn.setAttribute('aria-label', on ? '已赞，感谢' : '为这篇文章点一赞');
  }

  function api(url, opt) {
    return fetch(url, opt).then(function (r) { return r.json(); });
  }

  /* 与服务端同一口径用 UTC 日期，否则 UTC+8 的清晨会漏记一次阅读 */
  function todayStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function readSeen() {
    try { return JSON.parse(localStorage.getItem(KEY_SEEN) || '{}') || {}; }
    catch (e) { return {}; }
  }

  function markSeen() {
    try {
      var s = readSeen();
      s[todayStr() + '|' + path] = 1;
      var keys = Object.keys(s);
      if (keys.length > 60) {
        var keep = {};
        keys.slice(-40).forEach(function (k) { keep[k] = 1; });
        s = keep;
      }
      localStorage.setItem(KEY_SEEN, JSON.stringify(s));
    } catch (e) { /* 隐私模式下写不了就算了 */ }
  }

  function hasLikedLocally() {
    try { return localStorage.getItem(KEY_LIKED) === '1'; } catch (e) { return false; }
  }

  /* ── 1. 先读现成数字 ── */
  api('/api/metrics?path=' + encodeURIComponent(path))
    .then(function (d) {
      if (!d || !d.ok) return;
      paint(d.views, d.likes, d.liked || hasLikedLocally());
    })
    .catch(function () { /* 拿不到就不显示，块保持隐藏 */ });

  /* ── 2. 记一次阅读（当天同一篇只报一次，服务端还会按访客去重） ── */
  (function countView() {
    var key = todayStr() + '|' + path;
    if (readSeen()[key]) return;
    api('/api/metrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: path, action: 'view' })
    })
      .then(function (d) {
        if (!d || !d.ok) return;
        markSeen();
        paint(d.views, d.likes, d.liked);
      })
      .catch(function () {});
  })();

  /* ── 3. 点赞 ── */
  likeBtn.addEventListener('click', function () {
    if (likeBtn.classList.contains('is-liked') || likeBtn.disabled) return;
    likeBtn.disabled = true;
    api('/api/metrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: path, action: 'like' })
    })
      .then(function (d) {
        if (!d || !d.ok) throw new Error('fail');
        setLiked(true);
        try { localStorage.setItem(KEY_LIKED, '1'); } catch (e) {}
        paint(d.views, d.likes, true);
        box.classList.remove('is-popping');
        void box.offsetWidth;
        box.classList.add('is-popping');
      })
      .catch(function () { likeBtn.disabled = false; });
  });
})();
