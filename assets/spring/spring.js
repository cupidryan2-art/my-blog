/* Spring edition (/spring/): mode and language switches, the bar, the chapter dock,
   the hero's grain field and the arch that flattens as the page scrolls. No dependencies. */
(function () {
  'use strict';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var still = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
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
      grain.recolor();
    });
  }
  if (media && media.addEventListener) media.addEventListener('change', function () { grain.recolor(); });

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

  /* ---- Top bar: clear over the hero, frosted after it ---- */
  var bar = $('spBar'), heroEl = $('top');
  function updateBar() {
    if (!bar) return;
    var limit = heroEl ? heroEl.offsetHeight - bar.offsetHeight : 40;
    bar.classList.toggle('is-solid', window.scrollY > Math.max(8, limit));
  }

  /* ---- Arch: the title flattens as the hero scrolls away ---- */
  var arc = document.getElementById('spArcTop');
  function updateArch() {
    if (!arc || still.matches || !heroEl) return;
    var p = Math.min(1, Math.max(0, window.scrollY / Math.max(1, heroEl.offsetHeight)));
    var y = Math.round(-10 + p * 210);
    arc.setAttribute('d', 'M 90 250 Q 500 ' + y + ' 910 250');
  }

  /* ---- Grain field: drifting specks over the hero sky ---- */
  var grain = (function () {
    var canvas = $('spGrain');
    if (!canvas || !canvas.getContext) return { recolor: function () {}, resize: function () {} };
    var ctx = canvas.getContext('2d'), dots = [], colors = [], size = 1, w = 0, h = 0, ratio = 1, running = false, visible = true, raf = 0;
    function readColors() {
      var cs = getComputedStyle(root);
      colors = ['--sp-grain-a', '--sp-grain-b', '--sp-grain-c'].map(function (v) { return cs.getPropertyValue(v).trim() || '128, 128, 128'; });
      size = parseFloat(cs.getPropertyValue('--sp-grain-size')) || 1;
    }
    function seed() {
      var rect = canvas.getBoundingClientRect();
      ratio = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(1, Math.round(rect.width)); h = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      var n = Math.min(2600, Math.round(w * h / 520));
      dots = [];
      for (var i = 0; i < n; i++) {
        // denser towards the middle band, like mist over a field
        var y = h * (0.15 + 0.85 * Math.pow(Math.random(), 0.9));
        dots.push({
          x: Math.random() * w, y: y,
          r: Math.random() < 0.08 ? 1.6 : 0.9,
          c: Math.random() < 0.45 ? 0 : (y > h * 0.62 ? 1 : 2),
          a: 0.15 + Math.random() * 0.55, t: Math.random() * Math.PI * 2,
          v: 0.06 + Math.random() * 0.22
        });
      }
    }
    function draw(time) {
      ctx.clearRect(0, 0, w, h);
      var k = time / 1000;
      for (var i = 0; i < dots.length; i++) {
        var d = dots[i];
        var alpha = still.matches ? d.a : d.a * (0.55 + 0.45 * Math.sin(k * 1.4 + d.t));
        ctx.fillStyle = 'rgba(' + colors[d.c] + ',' + alpha.toFixed(3) + ')';
        ctx.fillRect(d.x, d.y, d.r * size, d.r * size);
        if (!still.matches) {
          d.y -= d.v; d.x += Math.sin(k * 0.6 + d.t) * 0.12;
          if (d.y < h * 0.08) { d.y = h; d.x = Math.random() * w; }
        }
      }
    }
    function loop(time) {
      draw(time);
      raf = (running && visible && !still.matches) ? requestAnimationFrame(loop) : 0;
    }
    function kick() { if (!raf) raf = requestAnimationFrame(loop); }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; if (visible) kick(); }).observe(canvas);
    }
    document.addEventListener('visibilitychange', function () { running = !document.hidden; if (running) kick(); });
    readColors(); seed(); running = true; kick();
    return {
      recolor: function () { readColors(); kick(); },
      resize: function () { seed(); kick(); }
    };
  })();

  /* ---- Wiring ---- */
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () { ticking = false; updateBar(); dock.update(); updateArch(); });
  }
  var lastW = window.innerWidth, lastH = window.innerHeight;
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', function () {
    // phones fire resize when the URL bar slides; reseed the grain only on real size changes
    if (Math.abs(window.innerWidth - lastW) > 1 || Math.abs(window.innerHeight - lastH) > 120) {
      lastW = window.innerWidth; lastH = window.innerHeight; grain.resize();
    }
    onScroll();
  });
  if (lang() === 'en') applyLang('en');
  updateBar(); dock.update(); updateArch();
  root.classList.add('sp-ready');
})();
