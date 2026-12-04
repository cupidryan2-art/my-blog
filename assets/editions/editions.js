(function () {
  'use strict';
  /* Editions look (/editions/): scroll-driven pieces of the page.
     - Hero progress p (0 → 1 over the tall .ed-hero): sets --p for CSS (and assets/editions/hero.js reads the
       same p), fades the title card, then flies the card's chapter list into the left rail (FLIP between the
       two lists), then shows the statement line.
     - Bar and rail text switch between cream (over paintings) and ink (over paper).
     - The rail marks the chapter in view; openers drift slowly (parallax); cards and lists fade in.
     prefers-reduced-motion: the hero is one screen, nothing flies, drifts or fades in. */
  var root = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var wide = window.matchMedia('(min-width: 1024px)');
  var hero = document.querySelector('.ed-hero');
  var card = document.getElementById('edCard');
  var rail = document.getElementById('edRail');
  var bar = document.getElementById('edBar');
  var railNav = rail && rail.querySelector('.ed-rail-nav');
  var cardItems = card ? [].slice.call(card.querySelectorAll('.ed-card-index li')) : [];
  var cardList = card && card.querySelector('.ed-card-index');
  var railItems = rail ? [].slice.call(rail.querySelectorAll('.ed-rail-nav li')) : [];
  var darks = [].slice.call(document.querySelectorAll('.ed-hero, .ed-opener, .ed-foot'));
  var arts = [].slice.call(document.querySelectorAll('.ed-chapter .ed-opener-art img'));
  var statement = hero && hero.querySelector('.ed-statement');

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function ease(a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }

  /* ---------- Hero ---------- */
  var base = [];      // each card item's untransformed offset inside the hero stage
  function measure() {
    if (!hero) return;
    cardItems.forEach(function (li) { li.style.transform = ''; });
    var stage = hero.querySelector('.ed-hero-stage').getBoundingClientRect();
    base = cardItems.map(function (li) {
      var r = li.getBoundingClientRect();
      return { left: r.left - stage.left, top: r.top - stage.top, h: r.height };
    });
  }

  function heroProgress() {
    if (!hero) return 1;
    var span = hero.offsetHeight - window.innerHeight;
    return span > 0 ? clamp(-hero.getBoundingClientRect().top / span, 0, 1) : 1;
  }

  function heroFrame() {
    if (!hero) return;
    var still = reduce.matches;
    var p = still ? 0 : heroProgress();
    hero.style.setProperty('--p', p.toFixed(4));
    if (card) card.style.setProperty('--fade', (1 - ease(0.08, 0.26, p)).toFixed(3));
    var fly = ease(0.12, 0.46, p);
    var railIn;
    if (!still && wide.matches && base.length === cardItems.length && railItems.length === cardItems.length) {
      var stageTop = hero.querySelector('.ed-hero-stage').getBoundingClientRect().top;
      cardItems.forEach(function (li, i) {
        var a = base[i], r = railItems[i].getBoundingClientRect();
        var s = r.height / (a.h || 1);
        var dx = (r.left - a.left) * fly, dy = (r.top - (stageTop + a.top)) * fly;
        li.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) scale(' + (1 + (s - 1) * fly).toFixed(4) + ')';
      });
      railIn = ease(0.85, 1, fly);
      if (cardList) cardList.style.opacity = (1 - railIn).toFixed(3);
    } else {
      cardItems.forEach(function (li) { li.style.transform = ''; });
      railIn = still ? 1 : ease(0.32, 0.46, p);
      if (cardList) cardList.style.opacity = still ? '' : (1 - ease(0.08, 0.26, p)).toFixed(3);
    }
    document.body.style.setProperty('--rail-in', railIn.toFixed(3));
    document.body.style.setProperty('--rail-vis', railIn > 0.01 ? 'visible' : 'hidden');
    if (statement) statement.style.setProperty('--st', (ease(0.55, 0.72, p) * (1 - ease(0.93, 1, p))).toFixed(3));
  }

  /* ---------- Bar / rail tone, current chapter, parallax ---------- */
  function darkAt(y) {
    for (var i = 0; i < darks.length; i++) {
      var r = darks[i].getBoundingClientRect();
      if (r.top <= y && r.bottom > y) return true;
    }
    return false;
  }

  function tone() {
    if (bar) root.classList.toggle('ed-over-paper', !darkAt(bar.offsetHeight + 40));
    if (railNav) {
      var r = railNav.getBoundingClientRect();
      root.classList.toggle('ed-rail-paper', !darkAt(r.top + r.height / 2));
    }
  }

  function parallax() {
    if (reduce.matches) return;
    var vh = window.innerHeight;
    arts.forEach(function (img) {
      var r = img.parentNode.getBoundingClientRect();
      if (r.bottom < -vh * 0.2 || r.top > vh * 1.2) return;
      var d = (r.top + r.height / 2 - vh / 2) * -0.12;
      img.style.setProperty('--para', d.toFixed(1) + 'px');
    });
  }

  var ticking = false;
  function frame() { ticking = false; heroFrame(); tone(); parallax(); }
  function request() { if (!ticking) { ticking = true; window.requestAnimationFrame(frame); } }

  // The rail's link for the chapter in view (home page only; a post page marks its own chapter in the HTML).
  var chapters = [].slice.call(document.querySelectorAll('.ed-chapter[data-chapter]'));
  if (chapters.length && 'IntersectionObserver' in window) {
    var links = [].slice.call(document.querySelectorAll('.ed-rail-nav a[data-chapter]'));
    var mark = function (id) {
      links.forEach(function (a) {
        if (a.getAttribute('data-chapter') === id) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
    };
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) mark(e.target.getAttribute('data-chapter')); });
      // Back up in the hero: no chapter is current.
      if (hero && hero.getBoundingClientRect().bottom > window.innerHeight * 0.5) mark(null);
    }, { rootMargin: '-45% 0px -50% 0px' });
    chapters.forEach(function (c) { spy.observe(c); });
  }

  // Cards and list rows fade in once.
  if (!reduce.matches && 'IntersectionObserver' in window) {
    var items = [].slice.call(document.querySelectorAll('.ed-post, .ed-list li, .ed-places li, .ed-about > div, .ed-stat'));
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('ed-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    items.forEach(function (el) { el.classList.add('ed-reveal'); io.observe(el); });
  }

  function relayout() { measure(); request(); }
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', relayout);
  document.addEventListener('qlog:lang', relayout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);
  if (wide.addEventListener) { wide.addEventListener('change', relayout); reduce.addEventListener('change', relayout); }
  relayout();
})();
