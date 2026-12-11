/**
 * 归云集 — 主题脚本
 * 页头滚动、移动端菜单、夜读模式切换、返回顶部、目录高亮。
 */
document.addEventListener('DOMContentLoaded', function () {
  initHeaderScroll();
  initMobileMenu();
  initThemeToggle();
  initSearchShortcut();
  initSmoothScroll();
  initBackToTop();
  initTocHighlight();
});

/* ── 页头滚动阴影与收起 ── */
function initHeaderScroll() {
  var header = document.getElementById('siteHead');
  if (!header) return;
  var nav = document.getElementById('siteNav');
  var lastY = window.scrollY;
  var ticking = false;

  function update() {
    var y = window.scrollY;
    header.classList.toggle('is-scrolled', y > 8);
    var menuOpen = nav && nav.classList.contains('is-open');
    var focused = header.contains(document.activeElement);
    if (menuOpen || focused || y < 120) {
      header.classList.remove('is-hidden');
    } else if (y > lastY + 4) {
      header.classList.add('is-hidden');
    } else if (y < lastY - 4) {
      header.classList.remove('is-hidden');
    }
    lastY = y;
    ticking = false;
  }

  update();
  window.addEventListener('scroll', function () {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(update);
    }
  }, { passive: true });
}

/* ── 移动端菜单 ── */
function initMobileMenu() {
  var toggle = document.getElementById('navToggle');
  var nav = document.getElementById('siteNav');
  if (!toggle || !nav) return;

  function setOpen(open) {
    nav.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
  }

  toggle.addEventListener('click', function (e) {
    e.stopPropagation();
    setOpen(!nav.classList.contains('is-open'));
  });

  nav.addEventListener('click', function (e) {
    if (e.target.closest('a')) setOpen(false);
  });

  document.addEventListener('click', function (e) {
    if (nav.classList.contains('is-open') &&
        !nav.contains(e.target) && !toggle.contains(e.target)) {
      setOpen(false);
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && nav.classList.contains('is-open')) {
      setOpen(false);
      toggle.focus();
    }
  });

  window.addEventListener('resize', function () {
    if (window.innerWidth > 960 && nav.classList.contains('is-open')) setOpen(false);
  });
}

/* ── 夜读模式 ── */
function initThemeToggle() {
  var btn = document.getElementById('themeBtn');
  if (!btn) return;
  var meta = document.getElementById('themeColor');

  function apply(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    if (meta) meta.setAttribute('content', theme === 'night' ? '#1a1917' : '#f5f0e5');
    btn.setAttribute('aria-pressed', theme === 'night' ? 'true' : 'false');
    btn.setAttribute('title', theme === 'night' ? '切换为宣纸（日间）' : '切换为夜读（夜间）');
  }

  apply(document.documentElement.getAttribute('data-theme') || 'paper');

  btn.addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'night' ? 'paper' : 'night';
    apply(next);
    try { localStorage.setItem('gy-theme', next); } catch (e) {}
  });

  /* 用户没手动选过时，跟随系统 */
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var onChange = function (e) {
      var saved = null;
      try { saved = localStorage.getItem('gy-theme'); } catch (err) {}
      if (saved !== 'night' && saved !== 'paper') apply(e.matches ? 'night' : 'paper');
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
}

/* ── 全站「/」聚焦搜索框（搜索页有自己的处理） ── */
function initSearchShortcut() {
  var form = document.querySelector('.search');
  var input = form && form.querySelector('input[type="search"]');
  if (!input) return;
  if (window.location.pathname.indexOf('/search/') === 0) return;

  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    var el = document.activeElement;
    var tag = el ? el.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el && el.isContentEditable)) return;
    if (window.getComputedStyle(form).display === 'none') return;
    e.preventDefault();
    input.focus();
  });
}

/* ── 站内锚点平滑滚动 ── */
function initSmoothScroll() {
  document.querySelectorAll('a[href^="#"]').forEach(function (link) {
    link.addEventListener('click', function (e) {
      var href = this.getAttribute('href');
      if (!href || href === '#') return;
      var target = document.querySelector(href);
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

/* ── 返回顶部 ── */
function initBackToTop() {
  var btn = document.createElement('button');
  btn.className = 'back-to-top';
  btn.setAttribute('aria-label', '返回顶部');
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 15l-6-6-6 6"/></svg>';
  document.body.appendChild(btn);

  window.addEventListener('scroll', function () {
    btn.classList.toggle('visible', window.scrollY > 480);
  }, { passive: true });

  btn.addEventListener('click', function () {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

/* ── 文章页目录随阅读位置高亮 ── */
function initTocHighlight() {
  var toc = document.querySelector('.toc-list');
  if (!toc) return;
  var links = Array.prototype.slice.call(toc.querySelectorAll('a[href^="#"]'));
  if (!links.length) return;
  var heads = links.map(function (a) {
    return document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1)));
  }).filter(Boolean);
  if (!heads.length) return;

  function update() {
    var y = window.scrollY + 140;
    var active = heads[0];
    heads.forEach(function (h) { if (h.offsetTop <= y) active = h; });
    links.forEach(function (a) {
      a.classList.toggle('is-active',
        a.getAttribute('href').slice(1) === decodeURIComponent(active.id));
    });
  }
  update();
  window.addEventListener('scroll', update, { passive: true });
}
