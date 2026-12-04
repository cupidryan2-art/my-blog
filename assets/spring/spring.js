/* Spring edition (/spring/ and its post pages): mode and language switches, the bar, the chapter dock,
   and on a post the reading line and in-edition links.
   The painted canvas lives in spring-scene.js; it hears about a mode change through "sp:mode". No dependencies. */
(function () {
  'use strict';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var $ = function (id) { return document.getElementById(id); };

  function store(kind, key, value) {
    try { window[kind].setItem(key, value); } catch (e) { /* storage blocked: the switch still works for this page */ }
  }

  /* ---- Light / dark: same sessionStorage key as Chirpy's toggle ---- */
  function currentMode() {
    var m = root.getAttribute('data-mode');
    if (m === 'light' || m === 'dark') return m;
    return media && media.matches ? 'dark' : 'light';
  }
  var modeBtn = $('spMode');
  if (modeBtn) {
    modeBtn.addEventListener('click', function () {
      var next = currentMode() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-mode', next);
      store('sessionStorage', 'mode', next);
      document.dispatchEvent(new Event('sp:mode'));
    });
  }

  /* ---- 中 / EN: same localStorage key as the default blog ---- */
  function lang() { return root.classList.contains('sp-en') ? 'en' : 'zh'; }
  function applyLang(to) {
    var en = to === 'en';
    root.lang = en ? 'en' : 'zh-CN';
    root.classList.toggle('sp-en', en);
    document.querySelectorAll('[data-en]').forEach(function (el) {
      if (el.dataset.zh === undefined) el.dataset.zh = el.textContent;
      el.textContent = en ? el.dataset.en : el.dataset.zh;
    });
    document.querySelectorAll('[data-en-label]').forEach(function (el) {
      if (el.dataset.zhLabel === undefined) el.dataset.zhLabel = el.getAttribute('aria-label') || '';
      el.setAttribute('aria-label', en ? el.dataset.enLabel : el.dataset.zhLabel);
    });
    dock.relabel();
  }
  var langBtn = $('spLang');
  if (langBtn) {
    langBtn.addEventListener('click', function () {
      var to = lang() === 'en' ? 'zh' : 'en';
      store('localStorage', 'qlog-lang', to);
      applyLang(to);
    });
  }

  /* ---- Chapter dock ---- */
  var dock = (function () {
    var nav = $('spDock'), btn = $('spDockBtn'), list = $('spDockList'), label = $('spDockLabel');
    var hero = $('top');
    var marks = [].slice.call(document.querySelectorAll('[data-spring-chapter], #archive'));
    var current = null;
    if (!nav || !btn || !list || !label) return { update: function () {}, relabel: function () {} };

    function nameOf(section) {
      if (!section) return lang() === 'en' ? 'Cover' : '封面';
      if (section.id === 'archive') return lang() === 'en' ? 'Index' : '索引';
      return lang() === 'en' ? section.dataset.enName : section.dataset.zh;
    }
    function relabel() {
      label.textContent = nameOf(current);
      var id = current ? current.id : 'top';
      list.querySelectorAll('a').forEach(function (a) {
        if (a.getAttribute('href') === '#' + id) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
    }
    function open(yes, focusFirst) {
      list.hidden = !yes;
      btn.setAttribute('aria-expanded', yes ? 'true' : 'false');
      if (yes && focusFirst) { var a = list.querySelector('a[aria-current]') || list.querySelector('a'); if (a) a.focus(); }
    }
    btn.addEventListener('click', function (e) { open(list.hidden, e.detail === 0); });
    list.addEventListener('click', function (e) { if (e.target.closest('a')) open(false); });
    document.addEventListener('click', function (e) { if (!list.hidden && !nav.contains(e.target)) open(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !list.hidden) { open(false); btn.focus(); }
    });
    function update() {
      var line = window.innerHeight * 0.4, found = null;
      for (var i = 0; i < marks.length; i++) if (marks[i].getBoundingClientRect().top <= line) found = marks[i];
      if (found !== current) { current = found; relabel(); }
      var onHero = hero && hero.getBoundingClientRect().bottom > window.innerHeight * 0.55;
      var hide = onHero && list.hidden && !nav.contains(document.activeElement);
      nav.classList.toggle('is-away', !!hide);
    }
    return { update: update, relabel: relabel };
  })();

  /* ---- Top bar: clear over the still cover, frosted as soon as the page moves; the cover's own lines fade as they leave ---- */
  var bar = $('spBar'), heroFoot = document.querySelector('.sp-hero-foot');
  function updateBar() {
    if (bar) bar.classList.toggle('is-solid', window.scrollY > 24);
    if (heroFoot) {
      var fade = 1 - window.scrollY / (window.innerHeight * 0.45);
      heroFoot.style.opacity = fade >= 1 ? '' : String(Math.max(0, fade));
    }
  }

  /* ---- A post: a thin line across the top fills as the text is read; links to other posts stay in this edition ---- */
  var prose = $('spProse'), progress = $('spProgress');
  function updateProgress() {
    if (!prose || !progress) return;
    var r = prose.getBoundingClientRect(), span = r.height - window.innerHeight * 0.6;
    var done = span > 0 ? (window.innerHeight * 0.4 - r.top) / span : (r.top < window.innerHeight * 0.4 ? 1 : 0);
    progress.style.setProperty('--sp-read', String(Math.max(0, Math.min(1, done))));
  }
  (function () {
    var main = $('spMain'), base = main && main.getAttribute('data-sp-root');
    if (!prose || !base) return;
    prose.querySelectorAll('a[href]').forEach(function (a) {
      var u;
      try { u = new URL(a.getAttribute('href'), window.location.href); } catch (e) { return; }
      if (u.origin === window.location.origin && u.pathname.indexOf(base + 'posts/') === 0) {
        u.pathname = base + 'spring/' + u.pathname.slice(base.length);
        a.setAttribute('href', u.pathname + u.search + u.hash);
      }
    });
  })();

  /* ---- Wiring ---- */
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () { ticking = false; updateBar(); dock.update(); updateProgress(); });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  if (lang() === 'en') applyLang('en');
  updateBar(); dock.update(); updateProgress();
  root.classList.add('sp-ready');
})();
