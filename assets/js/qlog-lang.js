(function () {
  'use strict';
  /* 中 / EN switch for the site's labels and headings (not the writing itself).
     - Templates this repo owns carry the English inline: data-en="…" swaps the element's text,
       data-en-aria-label / data-en-title / data-en-placeholder swap those attributes.
     - Chirpy's own chrome (tabs, breadcrumb, side panels, footer, search) is matched by exact text
       through DICT / ATTR below, only inside CHROME.
     - window.qlogT(zh, en) lets other scripts (the footprint map) pick the right string.
     The choice is kept in localStorage; _includes/metadata-hook.html applies it to <html> before the
     first paint and hides the page until this script has swapped the text (with a timeout fallback).
     The toggle is #qlogLang in _includes/social-links.html (the top-right icon group). */
  var root = document.documentElement;
  var KEY = 'qlog-lang';
  var lang = 'zh';
  try { if (localStorage.getItem(KEY) === 'en') lang = 'en'; } catch (_) { /* storage blocked: Chinese */ }

  var CHROME = '#sidebar, #topbar-wrapper, #panel-wrapper, footer, #search-result-wrapper';
  var DICT = {
    '首页': 'Home', '分类': 'Categories', '标签': 'Tags', '归档': 'Archives', '关于': 'About',
    '友链': 'Links', '足迹': 'Footprints', '文章': 'Post', '取消': 'Cancel',
    '最近更新': 'Recently Updated', '热门标签': 'Trending Tags', '文章内容': 'Contents',
    '搜索结果为空': 'No results found.', '保留部分权利。': 'Some rights reserved.',
    '本站采用': 'Using the', '主题': 'theme', '更多风格': 'More styles', 'Qlog 画册': 'Qlog Editions'
  };
  var ATTR = {
    '搜索...': 'Search...', '搜索': 'Search',
    'GitHub（在新窗口打开）': 'GitHub (opens in a new window)', 'X（在新窗口打开）': 'X (opens in a new window)',
    '正文字号': 'Text size', '首页目录': 'Home index', '文章分页': 'Post pages', '文章目录': 'Contents',
    '分享到 X（在新窗口打开）': 'Share on X (opens in a new window)',
    '分享到 WhatsApp（在新窗口打开）': 'Share on WhatsApp (opens in a new window)',
    '分享到 Telegram（在新窗口打开）': 'Share on Telegram (opens in a new window)',
    '复制文章链接': 'Copy link',
    'GitHub 留言申请友链（在新窗口打开）': 'Request a link on GitHub (opens in a new window)',
    '足迹游记': 'Footprints', '地图图例': 'Map legend', '地图视角': 'Map view', '放大地图': 'Zoom in',
    '缩小地图': 'Zoom out', '聚焦亚洲': 'Focus on Asia', '世界全图': 'Whole world', '重置地图': 'Reset map',
    '地点游记': 'Travel note'
  };
  var ATTRS = ['aria-label', 'title', 'placeholder'];
  var original = new WeakMap();

  window.qlogT = function (zh, en) { return lang === 'en' ? en : zh; };

  function swapText(el) {
    if (!el.hasAttribute('data-zh')) el.setAttribute('data-zh', el.textContent);
    el.textContent = lang === 'en' ? el.getAttribute('data-en') : el.getAttribute('data-zh');
  }

  function swapAttrs(el) {
    ATTRS.forEach(function (a) {
      var own = el.getAttribute('data-en-' + a), keep = 'data-zh-' + a, v = el.getAttribute(a);
      if (lang === 'en') {
        var en = own || (v && ATTR[v]);
        if (en && v !== en) { if (!el.hasAttribute(keep)) el.setAttribute(keep, v || ''); el.setAttribute(a, en); }
      } else if (el.hasAttribute(keep)) {
        el.setAttribute(a, el.getAttribute(keep));
        el.removeAttribute(keep);
      }
    });
  }

  function chrome(scope) {
    var w = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      var n = w.currentNode, key = n.nodeValue.trim();
      if (lang === 'en') {
        if (!original.has(n) && DICT[key]) { original.set(n, n.nodeValue); n.nodeValue = n.nodeValue.replace(key, DICT[key]); }
      } else if (original.has(n)) {
        n.nodeValue = original.get(n);
        original.delete(n);
      }
    }
  }

  function title() {
    var parts = document.title.split(' | ');
    if (!root.dataset.titleZh) root.dataset.titleZh = document.title;
    if (lang === 'en' && DICT[parts[0]]) { parts[0] = DICT[parts[0]]; document.title = parts.join(' | '); }
    else if (lang === 'zh') document.title = root.dataset.titleZh;
  }

  function toggleButton() {
    var btn = document.getElementById('qlogLang');
    if (!btn) return;
    var glyph = btn.querySelector('.qlog-lang-glyph');
    if (glyph) glyph.textContent = lang === 'en' ? '中' : 'EN';
    btn.setAttribute('aria-label', lang === 'en' ? '切换到中文' : 'Switch to English');
    btn.setAttribute('lang', lang === 'en' ? 'zh-CN' : 'en');
  }

  function apply() {
    root.lang = lang === 'en' ? 'en' : 'zh-CN';
    root.classList.toggle('qlog-en', lang === 'en');
    document.querySelectorAll('[data-en]').forEach(swapText);
    document.querySelectorAll('[aria-label], [title], [placeholder]').forEach(swapAttrs);
    document.querySelectorAll(CHROME).forEach(chrome);
    title();
    toggleButton();
    root.classList.remove('qlog-lang-pending');
  }

  apply();

  var btn = document.getElementById('qlogLang');
  if (btn) btn.addEventListener('click', function () {
    lang = lang === 'en' ? 'zh' : 'en';
    try { localStorage.setItem(KEY, lang); } catch (_) { /* this page only */ }
    apply();
    // Text widths changed: let layout-bound effects (the glass lens) measure again.
    window.dispatchEvent(new Event('resize'));
    document.dispatchEvent(new CustomEvent('qlog:lang', { detail: lang }));
  });

  // Search results arrive later.
  var results = document.getElementById('search-results');
  if (results && window.MutationObserver) new MutationObserver(function () { if (lang === 'en') chrome(results); }).observe(results, { childList: true, subtree: true });
})();
