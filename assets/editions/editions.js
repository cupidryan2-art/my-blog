(function () {
  'use strict';
  /* Editions look (/editions/): everything on the page that moves with scroll.
     One damped scroll position (sy trails window.scrollY) drives it all, so motion eases instead of
     stepping with the wheel:
     - hero progress p → window.qlogEditions.p (assets/editions/hero.js draws from it), --p / --fade on the
       hero, and the card's chapter list flying into the left rail;
     - each chapter opener's --q (0 as it enters at the bottom, 1 as it leaves at the top): CSS moves the
       sky, the title and the figure at different speeds, so the figure passes in front of the title;
     - bar and rail switch between cream (over night) and ink (over paper); the rail marks the chapter.
     Also: construction lines around the card, lead lines revealed word by word, sparkles in the night
     sky, rows fading in. With prefers-reduced-motion nothing here moves (html has no .ed-motion). */
  var root = document.documentElement;
  var motion = root.classList.contains('ed-motion');
  var wide = window.matchMedia('(min-width: 1024px)');
  var hero = document.querySelector('.ed-hero');
  var stage = hero && hero.querySelector('.ed-hero-stage');
  var card = document.getElementById('edCard');
  var guides = document.getElementById('edGuides');
  var rail = document.getElementById('edRail');
  var bar = document.getElementById('edBar');
  var railNav = rail && rail.querySelector('.ed-rail-nav');
  var cardList = card && card.querySelector('.ed-card-index');
  var cardItems = card ? [].slice.call(card.querySelectorAll('.ed-card-index li')) : [];
  var railItems = rail ? [].slice.call(rail.querySelectorAll('.ed-rail-nav li')) : [];
  var openers = [].slice.call(document.querySelectorAll('[data-opener]'));
  var darks = [].slice.call(document.querySelectorAll('.ed-hero, .ed-opener, .ed-foot'));
  var shared = window.qlogEditions = { p: 0 };

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function ease(a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
  function pageTop(el) { return el.getBoundingClientRect().top + window.scrollY; }

  /* ---------- Layout numbers (measured once per resize, not per frame) ---------- */
  var vh = window.innerHeight, heroSpan = 0, base = [], railPos = [], tops = [];
  function measure() {
    vh = window.innerHeight;
    cardItems.forEach(function (li) { li.style.transform = ''; });
    fitTitles();
    if (hero) {
      heroSpan = Math.max(0, hero.offsetHeight - vh);
      var s = stage.getBoundingClientRect();
      base = cardItems.map(function (li) { var r = li.getBoundingClientRect(); return { left: r.left - s.left, top: r.top - s.top, h: r.height }; });
      railPos = railItems.map(function (li) { var r = li.getBoundingClientRect(); return { left: r.left, top: r.top, h: r.height }; });
      layGuides(s);
    }
    tops = openers.map(function (el) { return { top: pageTop(el), h: el.offsetHeight }; });
  }

  // Construction lines: through the card's four edges, across the whole stage, plus its two diagonals.
  function layGuides(s) {
    if (!guides || !card) return;
    var c = card.getBoundingClientRect(), W = s.width, H = s.height;
    var l = c.left - s.left, r = c.right - s.left, t = c.top - s.top, b = c.bottom - s.top;
    guides.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var slope = (b - t) / (r - l);
    var set = function (el, x1, y1, x2, y2) { el.setAttribute('x1', x1); el.setAttribute('y1', y1); el.setAttribute('x2', x2); el.setAttribute('y2', y2); };
    [].forEach.call(guides.querySelectorAll('line'), function (el) {
      switch (el.getAttribute('data-edge')) {
        case 'left': set(el, l, 0, l, H); break;
        case 'right': set(el, r, H, r, 0); break;
        case 'top': set(el, 0, t, W, t); break;
        case 'bottom': set(el, W, b, 0, b); break;
        case 'diag-a': set(el, 0, t - l * slope, W, t + (W - l) * slope); break;
        default: set(el, W, t - (W - r) * slope, 0, t + r * slope);
      }
    });
  }

  // Chapter titles are as big as the column allows: a long word ("Mathematics") is scaled down to fit.
  var titles = [].slice.call(document.querySelectorAll('.ed-opener-title:not(.ed-opener-title-long)'));
  function fitTitles() {
    titles.forEach(function (el) {
      el.style.fontSize = '';
      var range = document.createRange();
      range.selectNodeContents(el);
      var w = range.getBoundingClientRect().width, avail = el.clientWidth;
      if (w > avail && w > 0) el.style.fontSize = (parseFloat(window.getComputedStyle(el).fontSize) * avail / w * 0.97).toFixed(1) + 'px';
    });
  }

  /* ---------- Per frame ---------- */
  var sy = window.scrollY, raf = 0;
  function darkAt(y) {
    for (var i = 0; i < darks.length; i++) { var r = darks[i].getBoundingClientRect(); if (r.top <= y && r.bottom > y) return true; }
    return false;
  }
  function frame() {
    raf = 0;
    var target = window.scrollY;
    sy = motion ? sy + (target - sy) * 0.11 : target;
    if (Math.abs(target - sy) < 0.4) sy = target;

    if (hero) {
      var p = motion && heroSpan ? clamp(sy / heroSpan, 0, 1) : 0;
      shared.p = p;
      hero.style.setProperty('--p', p.toFixed(4));
      hero.style.setProperty('--fade', (1 - ease(0.05, 0.2, p)).toFixed(3));
      var fly = ease(0.07, 0.34, p), railIn = 1;
      if (motion && wide.matches && base.length === railItems.length && base.length) {
        cardItems.forEach(function (li, i) {
          var a = base[i], r = railPos[i], s = r.h / (a.h || 1);
          li.style.transform = 'translate3d(' + ((r.left - a.left) * fly).toFixed(1) + 'px,' + ((r.top - a.top) * fly).toFixed(1) + 'px,0) scale(' + (1 + (s - 1) * fly).toFixed(4) + ')';
        });
        railIn = ease(0.9, 1, fly);
        if (cardList) cardList.style.opacity = (1 - railIn).toFixed(3);
      } else if (motion) {
        railIn = ease(0.2, 0.34, p);
        if (cardList) cardList.style.opacity = (1 - ease(0.05, 0.2, p)).toFixed(3);
      }
      document.body.style.setProperty('--rail-in', railIn.toFixed(3));
      document.body.style.setProperty('--rail-vis', railIn > 0.01 ? 'visible' : 'hidden');
    }

    if (motion) {
      for (var i = 0; i < openers.length; i++) {
        var o = tops[i], q = (sy + vh - o.top) / (vh + o.h);
        if (q > -0.1 && q < 1.1) openers[i].style.setProperty('--q', clamp(q, 0, 1).toFixed(4));
      }
    }

    if (bar) root.classList.toggle('ed-over-paper', !darkAt(bar.offsetHeight + 40));
    if (railNav) { var rr = railNav.getBoundingClientRect(); root.classList.toggle('ed-rail-paper', !darkAt(rr.top + rr.height / 2)); }
    if (sy !== target) request();
  }
  function request() { if (!raf) raf = window.requestAnimationFrame(frame); }

  /* ---------- Chapter in view → the rail ---------- */
  var chapters = [].slice.call(document.querySelectorAll('.ed-chapter[data-chapter]'));
  if (chapters.length && 'IntersectionObserver' in window) {
    var links = [].slice.call(document.querySelectorAll('.ed-rail-nav a[data-chapter]'));
    var mark = function (id) {
      links.forEach(function (a) { if (a.getAttribute('data-chapter') === id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    };
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) mark(e.target.getAttribute('data-chapter')); });
      if (hero && window.scrollY < heroSpan * 0.8) mark(null);
    }, { rootMargin: '-45% 0px -50% 0px' });
    chapters.forEach(function (c) { spy.observe(c); });
  }

  /* ---------- Lead lines: one span per word (per character in Chinese), revealed in turn ---------- */
  function split(el) {
    var text = el.textContent, cjk = /[㐀-鿿]/.test(text);
    var parts = cjk ? Array.from(text) : text.split(/(\s+)/);
    el.setAttribute('aria-label', text);
    el.textContent = '';
    var n = 0;
    parts.forEach(function (part) {
      if (!part) return;
      if (/^\s+$/.test(part)) { el.appendChild(document.createTextNode(part)); return; }
      var w = document.createElement('span'), inner = document.createElement('span');
      w.className = 'ed-w'; w.setAttribute('aria-hidden', 'true');
      inner.textContent = part; inner.style.transitionDelay = (n * (cjk ? 32 : 55)) + 'ms';
      if (n === 0) w.classList.add('ed-w-first');
      w.appendChild(inner); el.appendChild(w); n++;
    });
  }
  var leads = [].slice.call(document.querySelectorAll('.ed-opener-lead'));
  function splitAll() { if (motion) leads.forEach(split); }
  splitAll();

  /* ---------- Things that appear once: leads, rows ---------- */
  if (motion && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('ed-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -12% 0px' });
    [].forEach.call(document.querySelectorAll('.ed-opener-lead, .ed-opener-no, .ed-plate, .ed-places li, .ed-about > div, .ed-stat, .ed-actions'), function (el, i) {
      if (!el.classList.contains('ed-opener-lead')) { el.classList.add('ed-reveal'); el.style.setProperty('--d', (i % 6) * 60 + 'ms'); }
      io.observe(el);
    });
  }

  /* ---------- Night sky: scattered dots (one element, many shadows) and four-point sparkles ---------- */
  openers.forEach(function (op, k) {
    var sky = op.querySelector('.ed-op-stars');
    if (!sky) return;
    var rnd = function (i, n) { var x = Math.sin((k + 1) * 97.13 + i * 31.7 + n * 13.37) * 43758.5453; return x - Math.floor(x); };
    var dots = document.createElement('i'), sh = [];
    for (var d = 0; d < 110; d++) {
      var big = rnd(d, 8) > 0.86;
      sh.push((rnd(d, 6) * 100).toFixed(2) + 'vw ' + (rnd(d, 7) * 150).toFixed(2) + 'vh 0 ' + (big ? '0.6px' : '0') + ' rgba(244,240,228,' + (0.25 + rnd(d, 9) * 0.6).toFixed(2) + ')');
    }
    dots.className = 'ed-dots'; dots.style.boxShadow = sh.join(',');
    sky.appendChild(dots);
    if (!motion) return;
    for (var i = 0; i < 14; i++) {
      var s = document.createElement('i');
      s.className = 'ed-spark';
      s.style.cssText = 'left:' + (rnd(i, 1) * 100).toFixed(1) + '%;top:' + (rnd(i, 2) * 92).toFixed(1) + '%;--s:' + (0.5 + rnd(i, 3) * 1.3).toFixed(2) + ';animation-delay:-' + (rnd(i, 4) * 6).toFixed(2) + 's;animation-duration:' + (2.6 + rnd(i, 5) * 4).toFixed(2) + 's';
      sky.appendChild(s);
    }
  });

  /* ---------- Card: hovering a chapter lights another pair of construction lines ---------- */
  if (guides && card) {
    guides.setAttribute('data-active', '1');
    cardItems.forEach(function (li) {
      var a = li.querySelector('a'), g = a && a.getAttribute('data-guide');
      if (!g) return;
      var on = function () { guides.setAttribute('data-active', g); }, off = function () { guides.setAttribute('data-active', '1'); };
      a.addEventListener('pointerenter', on); a.addEventListener('focus', on);
      a.addEventListener('pointerleave', off); a.addEventListener('blur', off);
    });
  }
  window.requestAnimationFrame(function () { root.classList.add('ed-ready'); });

  function relayout() { measure(); request(); }
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', relayout);
  document.addEventListener('qlog:lang', function () { splitAll(); leads.forEach(function (l) { l.classList.add('ed-in'); }); relayout(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);
  window.addEventListener('load', relayout);
  if (wide.addEventListener) wide.addEventListener('change', relayout);
  relayout();
})();
