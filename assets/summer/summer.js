/* Qlog — Summer Night style (/summer/).
   - Mode: Chirpy's contract (sessionStorage "mode" + html[data-mode]); language: the classic site's localStorage "qlog-lang".
   - Motion (skipped with prefers-reduced-motion): the light-written wordmark intro, scroll-driven hero/statement,
     letter-by-letter variable-font morphs, 3D tilt-ins, pointer parallax and glare, reveals and counters.
   Everything degrades to a readable static page without this file: every custom property defaults to the still state. */
(function () {
  'use strict';
  var root = document.documentElement;
  var reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var motion = !reduce;
  var finePointer = !!(window.matchMedia && matchMedia('(pointer: fine)').matches);
  var store = {
    get: function (s, k) { try { return window[s].getItem(k); } catch (e) { return null; } },
    set: function (s, k, v) { try { if (v === null) window[s].removeItem(k); else window[s].setItem(k, v); } catch (e) { /* private mode */ } }
  };
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };
  if (motion) root.classList.add('sum-motion');

  /* ---------- mode: same three states as Chirpy (system / light / dark) ---------- */
  var media = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  var modeBtn = document.getElementById('sumMode');
  if (modeBtn) modeBtn.addEventListener('click', function () {
    if (root.hasAttribute('data-mode')) {
      root.removeAttribute('data-mode'); store.set('sessionStorage', 'mode', null);
    } else {
      var next = media.matches ? 'light' : 'dark';
      root.setAttribute('data-mode', next); store.set('sessionStorage', 'mode', next);
    }
  });

  /* ---------- language: swap [data-en] text and [data-en-label] names ---------- */
  function applyLang(en) {
    root.classList.toggle('sum-en', en);
    root.lang = en ? 'en' : 'zh-CN';
    $$('[data-en]').forEach(function (el) {
      if (!el.hasAttribute('data-zh')) el.setAttribute('data-zh', el.textContent);
      el.textContent = en ? el.getAttribute('data-en') : el.getAttribute('data-zh');
    });
    $$('[data-en-label]').forEach(function (el) {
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

  /* ---------- split text into letters (words stay unbroken; each CJK character may break) ---------- */
  var CJK = /[⺀-鿿豈-﫿＀-￯　-〿]/;
  function split(el) {
    var text = el.textContent.trim();
    var heading = /^H[1-6]$/.test(el.tagName);
    if (heading && !el.hasAttribute('aria-label')) el.setAttribute('aria-label', text);
    el.textContent = '';
    var letters = [];
    text.split(/(\s+)/).forEach(function (chunk) {
      if (!chunk) return;
      if (/^\s+$/.test(chunk)) { el.appendChild(document.createTextNode(' ')); return; }
      var groups = CJK.test(chunk) ? chunk.match(/[⺀-鿿豈-﫿＀-￯　-〿]|[^⺀-鿿豈-﫿＀-￯　-〿]+/g) : [chunk];
      groups.forEach(function (g) {
        var w = document.createElement('span');
        w.className = 'sum-m-w';
        if (heading) w.setAttribute('aria-hidden', 'true');
        Array.from(g).forEach(function (ch) {
          var l = document.createElement('span');
          l.className = 'sum-m-l';
          l.textContent = ch;
          l.style.setProperty('--i', letters.length);
          w.appendChild(l);
          letters.push(l);
        });
        el.appendChild(w);
      });
    });
    return letters;
  }

  /* Letter morph: each letter springs up from wide and flat to its tall final shape, staggered along the line.
     Letters keep their final font; only transform and opacity move, so the GPU composites every frame
     (no text re-shaping, re-layout or repaint of the extruded glyphs). */
  function morph(m, p) {
    p = Math.round(p * 1000) / 1000;
    if (m.p === p) return;
    m.p = p;
    m.el.classList.toggle('sum-morphing', p > 0 && p < 1);
    var n = m.letters.length;
    m.letters.forEach(function (l, i) {
      var lp = clamp((p - (n > 1 ? i / (n - 1) : 0) * 0.5) / 0.5, 0, 1);
      if (lp >= 1) { l.style.transform = ''; l.style.opacity = ''; return; }
      var e = easeOut(lp), r = 1 - e;
      l.style.transform = 'translate3d(0,' + (r * 0.3).toFixed(3) + 'em,0) skewX(' + (r * -14).toFixed(2) + 'deg) scale(' + (1 + r * 0.75).toFixed(3) + ',' + (0.2 + e * 0.8).toFixed(3) + ')';
      l.style.opacity = Math.min(1, lp * 1.8).toFixed(3);
    });
  }
  var morphs = motion ? $$('[data-morph]').map(function (el) { return { el: el, kind: el.getAttribute('data-morph'), letters: split(el), p: -1 }; }) : [];
  var reader = $$('.sum-article');
  if (motion) reader.forEach(function (a) { var t = a.querySelector('.sum-article-title'); if (t) split(t); });
  if (motion) $$('.sum-about-title').forEach(split);

  /* ---------- scroll-driven scene ---------- */
  var hero = document.querySelector('.sum-hero');
  var statement = document.querySelector('.sum-statement');
  var tilts = motion ? $$('[data-tilt], [data-plane]').map(function (el) { return { el: el, p: -1 }; }) : [];
  var progressBar = document.querySelector('.sum-progress');
  var last = { hp: -1, sp: -1, rp: -1 };

  function setVar(el, name, v, key) {
    if (last[key] === v) return;
    last[key] = v;
    el.style.setProperty(name, v);
  }
  /* Scroll-driven effects follow an eased copy of the scroll position (sy), so a mouse wheel's 100px notches
     become a continuous glide instead of steps. Native scrolling itself is untouched. */
  var sy = window.scrollY, lastT = 0;
  function easeScroll(now) {
    var y = window.scrollY;
    if (!motion || Math.abs(y - sy) > window.innerHeight * 2.5) { sy = y; return false; }
    var dt = lastT ? Math.min(64, now - lastT) : 16.7;
    lastT = now;
    sy += (y - sy) * (1 - Math.pow(0.84, dt / 16.7));
    if (Math.abs(y - sy) < 0.4) { sy = y; return false; }
    return true;
  }
  var statementLines = morphs.filter(function (m) { return m.kind === 'statement'; });
  var headMorphs = morphs.filter(function (m) { return m.kind !== 'statement'; });
  function update() {
    var vh = window.innerHeight, y = window.scrollY, lag = y - sy;
    /* reads first … */
    var hb = hero && hero.getBoundingClientRect(), heroH = hero ? hero.offsetHeight : 1;
    var sr = motion && statement ? statement.getBoundingClientRect() : null;
    var heads = headMorphs.map(function (m) { return m.p === 1 && m.done ? null : m.el.getBoundingClientRect().top + lag; });
    var tiltTops = tilts.map(function (t) { return t.el.getBoundingClientRect().top + lag; });
    var max = progressBar ? document.documentElement.scrollHeight - vh : 0;
    /* … then writes (transforms, opacity and custom properties only) */
    root.classList.toggle('sum-scrolled', y > 12);
    if (hero) {
      root.classList.toggle('sum-past-hero', hb.bottom < vh * 0.4);
      if (motion) setVar(hero, '--hp', clamp(sy / (heroH * 0.85), 0, 1).toFixed(4), 'hp');
      if (y > 8 && root.classList.contains('sum-intro')) { root.classList.remove('sum-intro', 'sum-intro-go'); if (introWait) introWait.splice(0).forEach(function (f) { f(); }); }
    }
    if (sr) {
      var sp = clamp(-(sr.top + lag) / Math.max(1, sr.height - vh), 0, 1);
      setVar(statement, '--sp', sp.toFixed(4), 'sp');
      statementLines.forEach(function (m, line) { morph(m, clamp(sp * 2.1 - line * 0.3, 0, 1)); });
    }
    headMorphs.forEach(function (m, i) {
      if (heads[i] === null) return;
      morph(m, clamp((vh - heads[i]) / (vh * 0.55), 0, 1));
      if (m.p === 1 && heads[i] < -vh) m.done = true;
    });
    tilts.forEach(function (t, i) {
      var p = easeOut(clamp((vh - tiltTops[i]) / (vh * 0.62), 0, 1));
      if (Math.abs(p - t.p) < 0.0005) return;
      t.p = p;
      t.el.style.setProperty('--tp', p.toFixed(4));
    });
    if (progressBar) setVar(progressBar, '--rp', (max > 0 ? clamp(sy / max, 0, 1) : 0).toFixed(4), 'rp');
    spy();
  }

  /* ---------- pointer: hero parallax/tilt, page spotlight, card tilt + glare ---------- */
  var ptr = { tx: 0, ty: 0, x: 0, y: 0 };
  var spot = document.querySelector('.sum-spot');
  function easePointer() {
    if (!hero) return false;
    ptr.x += (ptr.tx - ptr.x) * 0.08;
    ptr.y += (ptr.ty - ptr.y) * 0.08;
    hero.style.setProperty('--mx', ptr.x.toFixed(4));
    hero.style.setProperty('--my', ptr.y.toFixed(4));
    return Math.abs(ptr.tx - ptr.x) > 0.001 || Math.abs(ptr.ty - ptr.y) > 0.001;
  }
  if (motion && finePointer) {
    window.addEventListener('pointermove', function (e) {
      ptr.tx = clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
      ptr.ty = clamp((e.clientY / window.innerHeight) * 2 - 1, -1, 1);
      if (spot) { spot.style.setProperty('--sx', e.clientX + 'px'); spot.style.setProperty('--sy', e.clientY + 'px'); }
      request();
    }, { passive: true });
    $$('.sum-feature-link').forEach(function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        card.style.setProperty('--rx', ((0.5 - y) * 10).toFixed(2));
        card.style.setProperty('--ry', ((x - 0.5) * 12).toFixed(2));
        card.style.setProperty('--gx', (x * 100).toFixed(1) + '%');
        card.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
      });
      card.addEventListener('pointerleave', function () { card.style.setProperty('--rx', 0); card.style.setProperty('--ry', 0); });
    });
  }

  var ticking = false;
  function frame(now) {
    ticking = false;
    var gliding = easeScroll(now);
    update();
    var pointing = motion && finePointer && easePointer();
    if (gliding || pointing) request();
  }
  function request() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', request);

  var introWait = [];
  /* ---------- intro: start once the script font is ready (or after 1.2 s) ---------- */
  if (root.classList.contains('sum-intro')) {
    if (!hero || !motion) root.classList.remove('sum-intro');
    else {
      var go = function () {
        if (root.classList.contains('sum-intro-go') || !root.classList.contains('sum-intro')) return;
        root.classList.add('sum-intro-go');
        introWait.splice(0).forEach(function (f) { setTimeout(f, 2300); });
        setTimeout(function () { root.classList.remove('sum-intro', 'sum-intro-go'); }, 4400);
      };
      if (document.fonts && document.fonts.load) {
        Promise.race([document.fonts.load('250px "Mr Dafoe"'), new Promise(function (r) { setTimeout(r, 1200); })]).then(go, go);
      } else go();
    }
  }

  /* ---------- reveals and counters ---------- */
  function countUp(el) {
    var target = parseInt(el.getAttribute('data-count'), 10);
    if (!(target > 0)) return;
    el.textContent = '0';
    var run = function () {
      var t0 = Date.now();
      var timer = setInterval(function () {
        var k = clamp((Date.now() - t0) / 1200, 0, 1);
        el.textContent = String(Math.round(target * easeOut(k)));
        if (k >= 1) clearInterval(timer);
      }, 40);
    };
    /* hero counters run with the intro's kicker; elsewhere at once */
    if (el.closest('.sum-hero') && root.classList.contains('sum-intro')) {
      if (root.classList.contains('sum-intro-go')) setTimeout(run, 2300); else introWait.push(run);
    } else run();
  }
  if (motion && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        if (en.target.hasAttribute('data-count')) countUp(en.target);
        else en.target.classList.add('is-in');
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    $$('[data-reveal], [data-count]').forEach(function (el) { io.observe(el); });
  } else {
    $$('[data-reveal]').forEach(function (el) { el.classList.add('is-in'); });
  }

  /* ---------- section rail: marks the section in view ---------- */
  var railLinks = $$('#sumRail a[href^="#"]');
  var sections = railLinks.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
  function spy() {
    if (!railLinks.length) return;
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

  /* ---------- topics filter the "All posts" list ---------- */
  var rows = $$('.sum-row');
  var topics = $$('.sum-topic[data-filter]');
  var clearBtn = document.getElementById('sumFilterClear');
  var filterText = document.getElementById('sumFilterText');
  var activeTopic = null;
  function updateFilterText() {
    if (!filterText) return;
    var en = root.classList.contains('sum-en');
    var shown = rows.filter(function (r) { return !r.hidden; }).length;
    var zh = activeTopic ? '「' + activeTopic + '」共 ' + shown + ' 篇' : '共 ' + rows.length + ' 篇';
    var enText = activeTopic ? shown + ' in “' + activeTopic + '”' : rows.length + ' posts';
    filterText.textContent = en ? enText : zh;
    filterText.setAttribute('data-zh', zh);
    filterText.setAttribute('data-en', enText);
  }
  function setTopic(name) {
    activeTopic = name;
    topics.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-filter') === name)); });
    rows.forEach(function (r) {
      r.hidden = !!name && r.getAttribute('data-cats').indexOf('|' + name + '|') === -1;
      if (!r.hidden) r.classList.add('is-in');
    });
    if (clearBtn) clearBtn.hidden = !name;
    updateFilterText();
  }
  topics.forEach(function (b) {
    b.addEventListener('click', function () {
      var name = b.getAttribute('data-filter');
      setTopic(activeTopic === name ? null : name);
      var all = document.getElementById('all');
      if (activeTopic && all) all.scrollIntoView({ behavior: motion ? 'smooth' : 'auto', block: 'start' });
    });
  });
  if (clearBtn) clearBtn.addEventListener('click', function () { setTopic(null); });

  /* ---------- reader: show the post named by the hash ---------- */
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
    var id = decodeURIComponent(location.hash.slice(1));
    var target = id ? document.getElementById(id) : null;
    var article = target ? target.closest('.sum-article') : null;
    if (!article) { article = reader[0]; target = null; }
    reader.forEach(function (a) { a.classList.toggle('is-current', a === article); });
    document.title = article.getAttribute('data-title') + ' · ' + baseTitle;
    if (article.hasAttribute('data-math')) loadMath();
    if (scroll) {
      if (target && target !== article) target.scrollIntoView();
      else window.scrollTo(0, 0);
    }
    request();
  }
  if (reader.length) {
    root.classList.add('sum-ready');
    showFromHash(true);
    window.addEventListener('hashchange', function () { showFromHash(true); });
  }

  root.classList.add('sum-ready');
  if (root.classList.contains('sum-en')) applyLang(true);
  update();
})();
