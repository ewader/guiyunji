/**
 * 归云集 — 站内检索
 * 索引由 layouts/index.searchindex.json 生成，落在 /search-index.json。
 * 纯前端匹配：不做分词，按空白切词，各词须全部命中（AND），按字段加权排序。
 */
(function () {
  'use strict';

  var wrap = document.getElementById('searchWrap');
  if (!wrap) return;

  var form = document.getElementById('searchForm');
  var input = document.getElementById('searchInput');
  var clearBtn = document.getElementById('searchClear');
  var meta = document.getElementById('searchMeta');
  var box = document.getElementById('searchResults');
  var suggest = document.getElementById('searchSuggest');

  var indexURL = wrap.getAttribute('data-index') || '/search-index.json';
  var MAX_RESULTS = 60;
  var docs = null;
  var loading = false;
  var timer = null;

  /* ── 索引载入 ── */
  function load() {
    if (docs || loading) return;
    loading = true;
    setMeta('索引载入中……');

    fetch(indexURL, { credentials: 'same-origin' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        docs = data.map(prepare).filter(Boolean);
        loading = false;
        run();
      })
      .catch(function () {
        loading = false;
        setMeta('索引载入失败，请刷新页面重试');
      });
  }

  function prepare(raw) {
    if (!raw || !raw.title) return null;
    var text = raw.text || '';
    var tags = Array.isArray(raw.tags) ? raw.tags.join(' ') : '';
    var cat = raw.cat || '';
    return {
      title: raw.title,
      url: raw.url,
      date: raw.date || '',
      dateISO: (raw.date || '').replace(/\./g, '-'),
      cat: cat,
      text: text,
      titleLow: raw.title.toLowerCase(),
      catLow: cat.toLowerCase(),
      tagsLow: tags.toLowerCase(),
      textLow: text.toLowerCase(),
      hay: (raw.title + ' ' + cat + ' ' + tags + ' ' + text).toLowerCase()
    };
  }

  /* ── 匹配与打分 ── */
  function search(query) {
    var terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];

    var hits = [];
    var q = query.toLowerCase();

    for (var i = 0; i < docs.length; i++) {
      var d = docs[i];
      var score = 0;
      var matchedAll = true;

      for (var t = 0; t < terms.length; t++) {
        var term = terms[t];
        if (d.hay.indexOf(term) < 0) {
          matchedAll = false;
          break;
        }
        if (d.titleLow.indexOf(term) >= 0) score += 12;
        if (d.tagsLow.indexOf(term) >= 0) score += 6;
        if (d.catLow.indexOf(term) >= 0) score += 4;
        var count = d.textLow.split(term).length - 1;
        score += Math.min(count, 8);
      }

      if (!matchedAll) continue;
      if (terms.length > 1 && d.titleLow.indexOf(q) >= 0) score += 20;
      hits.push({ doc: d, score: score });
    }

    hits.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.doc.date < b.doc.date ? 1 : -1;
    });

    return hits.slice(0, MAX_RESULTS);
  }

  /* ── 渲染 ── */
  function render(hits, query) {
    var terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    box.innerHTML = '';

    if (!hits.length) {
      var empty = document.createElement('p');
      empty.className = 'search-empty';
      empty.innerHTML =
        '卷中未见与 <strong>' + esc(query) + '</strong> 相关的篇章。<br>' +
        '换个字词试试，或从<a href="../categories/">分类卷目</a>逐卷翻看。';
      box.appendChild(empty);
      setMeta('没有匹配结果');
      return;
    }

    var frag = document.createDocumentFragment();
    hits.forEach(function (hit) {
      var d = hit.doc;
      var a = document.createElement('a');
      a.className = 'archive-item';
      a.href = d.url;
      a.innerHTML =
        '<div class="archive-index">' +
        (d.date
          ? '<time datetime="' + esc(d.dateISO) + '">' + esc(d.date) + '</time>'
          : '') +
        (d.cat
          ? '<span class="dot" aria-hidden="true">·</span><span>' + esc(d.cat) + '</span>'
          : '') +
        '</div>' +
        '<h2 class="archive-title">' + mark(d.title, terms) + '</h2>' +
        '<p class="archive-excerpt">' + mark(excerpt(d.text, terms), terms) + '</p>';
      frag.appendChild(a);
    });
    box.appendChild(frag);

    setMeta(
      '找到 ' + hits.length + ' 篇' +
      (hits.length === MAX_RESULTS ? '（仅显示前 ' + MAX_RESULTS + ' 篇，可加词缩小范围）' : '')
    );
  }

  function excerpt(text, terms) {
    if (!text) return '';
    var low = text.toLowerCase();
    var pos = -1;
    for (var i = 0; i < terms.length; i++) {
      var p = low.indexOf(terms[i]);
      if (p >= 0 && (pos < 0 || p < pos)) pos = p;
    }
    if (pos < 0) return text.slice(0, 96) + (text.length > 96 ? '…' : '');
    var start = Math.max(0, pos - 30);
    var end = Math.min(text.length, pos + 90);
    return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  }

  function esc(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function mark(str, terms) {
    var out = esc(str);
    if (!terms.length) return out;
    var pat = terms
      .map(function (t) {
        return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .sort(function (a, b) {
        return b.length - a.length;
      })
      .join('|');
    if (!pat) return out;
    return out.replace(new RegExp('(' + pat + ')', 'gi'), '<mark>$1</mark>');
  }

  function setMeta(text) {
    meta.textContent = text;
    meta.hidden = !text;
  }

  /* ── 交互 ── */
  function run() {
    var query = input.value.trim();
    clearBtn.hidden = !input.value;
    if (suggest) suggest.hidden = !!query;
    syncURL(query);

    if (!docs) {
      if (query) load();
      return;
    }
    if (!query) {
      box.innerHTML = '';
      setMeta('');
      return;
    }
    render(search(query), query);
  }

  function syncURL(query) {
    if (!window.history || !window.history.replaceState) return;
    var url = window.location.pathname + (query ? '?q=' + encodeURIComponent(query) : '');
    window.history.replaceState(null, '', url);
  }

  function schedule() {
    window.clearTimeout(timer);
    timer = window.setTimeout(run, 110);
  }

  input.addEventListener('input', schedule);

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      input.value = '';
      run();
    }
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    run();
  });

  clearBtn.addEventListener('click', function () {
    input.value = '';
    run();
    input.focus();
  });

  if (suggest) {
    suggest.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-q]') : null;
      if (!btn) return;
      input.value = btn.getAttribute('data-q');
      run();
      input.focus();
    });
  }

  /* 「/」聚焦搜索框（不在输入态时） */
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    var el = document.activeElement;
    var tag = el ? el.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (el && el.isContentEditable)) return;
    e.preventDefault();
    input.focus();
  });

  /* ── 启动：优先带 ?q= 进入 ── */
  var initial = '';
  try {
    initial = new URLSearchParams(window.location.search).get('q') || '';
  } catch (err) {
    initial = '';
  }

  if (initial) {
    input.value = initial;
  } else if (window.innerWidth > 720) {
    input.focus();
  }

  load();
})();
