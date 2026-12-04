/* Qlog — Summer Night style (/summer/): mode, language, bar, section rail, topic filter and the reader.
   Mode uses Chirpy's contract (sessionStorage "mode" + html[data-mode]); language uses the classic site's
   localStorage "qlog-lang". Everything degrades to a readable static page without this file. */
(function () {
  'use strict';
  var root = document.documentElement;
  var store = {
    get: function (s, k) { try { return window[s].getItem(k); } catch (e) { return null; } },
    set: function (s, k, v) { try { if (v === null) window[s].removeItem(k); else window[s].setItem(k, v); } catch (e) { /* private mode */ } }
  };

  /* ---------- mode: same three states as Chirpy (system / light / dark) ---------- */
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  function flipMode() {
    if (root.hasAttribute('data-mode')) {
      root.removeAttribute('data-mode'); store.set('sessionStorage', 'mode', null);
    } else {
      var next = media.matches ? 'light' : 'dark';
      root.setAttribute('data-mode', next); store.set('sessionStorage', 'mode', next);
    }
  }
  var modeBtn = document.getElementById('sumMode');
  if (modeBtn) modeBtn.addEventListener('click', flipMode);

  /* ---------- language: swap [data-en] text and [data-en-label] names ---------- */
  function applyLang(en) {
    root.classList.toggle('sum-en', en);
    root.lang = en ? 'en' : 'zh-CN';
    document.querySelectorAll('[data-en]').forEach(function (el) {
      if (!el.hasAttribute('data-zh')) el.setAttribute('data-zh', el.textContent);
      el.textContent = en ? el.getAttribute('data-en') : el.getAttribute('data-zh');
    });
    document.querySelectorAll('[data-en-label]').forEach(function (el) {
      if (!el.hasAttribute('data-zh-label')) el.setAttribute('data-zh-label', el.getAttribute('aria-label') || '');
      el.setAttribute('aria-label', en ? el.getAttribute('data-en-label') : el.getAttribute('data-zh-label'));
    });
    updateFilterText();
  }
  var langBtn = document.getElementById('sumLang');
  if (langBtn) langBtn.addEventListener('click', function () {
    var en = !root.classList.contains('sum-en');
    store.set('localStorage', 'qlog-lang', en ? 'en' : 'zh');
    applyLang(en);
  });

  /* ---------- bar: frosted once the page leaves the top ---------- */
  var hero = document.querySelector('.sum-hero');
  function onScroll() {
    root.classList.toggle('sum-scrolled', window.scrollY > 12);
    if (hero) root.classList.toggle('sum-past-hero', hero.getBoundingClientRect().bottom < window.innerHeight * 0.4);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);

  /* ---------- section rail: marks the section in view ---------- */
  var railLinks = Array.prototype.slice.call(document.querySelectorAll('#sumRail a[href^="#"]'));
  var sections = railLinks.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
  function spy() {
    var line = window.innerHeight * 0.35, current = -1;
    sections.forEach(function (s, i) { if (s && s.getBoundingClientRect().top <= line) current = i; });
    railLinks.forEach(function (a, i) {
      if (i === current) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    var on = railLinks[current];
    var list = on && on.closest('ol');
    if (on && list && list.scrollWidth > list.clientWidth) {
      var l = on.offsetLeft - list.offsetLeft, r = l + on.offsetWidth;
      if (l < list.scrollLeft || r > list.scrollLeft + list.clientWidth) list.scrollLeft = l - 16;
    }
  }
  if (railLinks.length) { window.addEventListener('scroll', spy, { passive: true }); window.addEventListener('resize', spy); }

  /* ---------- topics filter the "All posts" list ---------- */
  var rows = Array.prototype.slice.call(document.querySelectorAll('.sum-row'));
  var topics = Array.prototype.slice.call(document.querySelectorAll('.sum-topic[data-filter]'));
  var clearBtn = document.getElementById('sumFilterClear');
  var filterText = document.getElementById('sumFilterText');
  var activeTopic = null;
  function updateFilterText() {
    if (!filterText) return;
    var en = root.classList.contains('sum-en');
    var shown = rows.filter(function (r) { return !r.hidden; }).length;
    var text = activeTopic
      ? (en ? shown + ' in “' + activeTopic + '”' : '「' + activeTopic + '」共 ' + shown + ' 篇')
      : (en ? rows.length + ' posts' : '共 ' + rows.length + ' 篇');
    filterText.textContent = text;
    filterText.setAttribute('data-zh', activeTopic ? '「' + activeTopic + '」共 ' + shown + ' 篇' : '共 ' + rows.length + ' 篇');
    filterText.setAttribute('data-en', activeTopic ? shown + ' in “' + activeTopic + '”' : rows.length + ' posts');
  }
  function setTopic(name) {
    activeTopic = name;
    topics.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-filter') === name)); });
    rows.forEach(function (r) { r.hidden = !!name && r.getAttribute('data-cats').indexOf('|' + name + '|') === -1; });
    if (clearBtn) clearBtn.hidden = !name;
    updateFilterText();
  }
  topics.forEach(function (b) {
    b.addEventListener('click', function () {
      var name = b.getAttribute('data-filter');
      setTopic(activeTopic === name ? null : name);
      if (activeTopic) {
        var all = document.getElementById('all');
        if (all) all.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      }
    });
  });
  if (clearBtn) clearBtn.addEventListener('click', function () { setTopic(null); });

  /* ---------- reader: show the post named by the hash ---------- */
  var articles = Array.prototype.slice.call(document.querySelectorAll('.sum-article'));
  var baseTitle = document.title;
  var mathLoaded = false;
  function loadMath() {
    if (mathLoaded) return;
    mathLoaded = true;
    window.MathJax = {
      tex: { inlineMath: [['$', '$'], ['\\(', '\\)']], displayMath: [['$$', '$$'], ['\\[', '\\]']], tags: 'ams' },
      startup: { typeset: true }
    };
    var s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-chtml.js';
    s.async = true;
    document.head.appendChild(s);
  }
  function showFromHash(scroll) {
    if (!articles.length) return;
    var id = decodeURIComponent(location.hash.slice(1));
    var target = id ? document.getElementById(id) : null;
    var article = target ? target.closest('.sum-article') : null;
    if (!article) { article = articles[0]; target = null; }
    articles.forEach(function (a) { a.classList.toggle('is-current', a === article); });
    document.title = article.getAttribute('data-title') + ' · ' + baseTitle;
    if (article.hasAttribute('data-math')) loadMath();
    else if (mathLoaded && window.MathJax && window.MathJax.typesetPromise) window.MathJax.typesetPromise([article]).catch(function () {});
    if (scroll) {
      if (target && target !== article) target.scrollIntoView();
      else window.scrollTo(0, 0);
    }
  }
  if (articles.length) {
    root.classList.add('sum-ready');
    showFromHash(true);
    window.addEventListener('hashchange', function () { showFromHash(true); });
  }

  root.classList.add('sum-ready');
  if (root.classList.contains('sum-en')) applyLang(true);
  onScroll();
  spy();
})();
