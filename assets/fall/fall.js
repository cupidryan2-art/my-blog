/* Fall '26 look (/fall/): mode and 中/EN switches, the post graph and the cumulative-posts curve.
   Data comes from the post cards already in the page (data-url, data-title, data-date, data-ch, data-cat),
   so nothing is embedded as a script string. The page stays readable when this file fails to load. */
(function () {
  'use strict';
  var root = document.documentElement;
  var NS = 'http://www.w3.org/2000/svg';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(name, attrs, parent) {
    var node = document.createElementNS(NS, name);
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }
  function isEn() { return root.classList.contains('fl-en'); }

  /* ---------- light / dark: the same sessionStorage key ("mode") as the default look ---------- */
  var darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function effectiveMode() {
    var m = root.getAttribute('data-mode');
    if (m === 'dark' || m === 'light') return m;
    return darkQuery && darkQuery.matches ? 'dark' : 'light';
  }
  var modeBtn = document.getElementById('flMode');
  function labelMode() {
    if (!modeBtn) return;
    var dark = effectiveMode() === 'dark';
    modeBtn.setAttribute('aria-label', isEn() ? (dark ? 'Switch to light mode' : 'Switch to dark mode') : (dark ? '切换到浅色模式' : '切换到深色模式'));
  }
  if (modeBtn) {
    modeBtn.addEventListener('click', function () {
      var next = effectiveMode() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-mode', next);
      try { sessionStorage.setItem('mode', next); } catch (e) { /* storage blocked: this page only */ }
      labelMode();
    });
  }

  /* ---------- 中 / EN: the same localStorage key ("qlog-lang") as the default look ---------- */
  var langBtn = document.getElementById('flLang');
  function labelLang() {
    if (langBtn) langBtn.setAttribute('aria-label', isEn() ? '切换到中文' : 'Switch to English');
    labelMode();
  }
  if (langBtn) {
    langBtn.addEventListener('click', function () {
      var en = !isEn();
      root.classList.toggle('fl-en', en);
      root.lang = en ? 'en' : 'zh-CN';
      try { localStorage.setItem('qlog-lang', en ? 'en' : 'zh'); } catch (e) { /* this page only */ }
      labelLang();
      document.dispatchEvent(new CustomEvent('fl:lang'));
    });
  }
  labelLang();

  /* ---------- data from the cards ---------- */
  var cards = Array.prototype.slice.call(document.querySelectorAll('.fl-card[data-url]'));
  var posts = cards.map(function (c) {
    return {
      url: c.getAttribute('data-url'),
      title: c.getAttribute('data-title'),
      date: c.getAttribute('data-date'),
      ch: Number(c.getAttribute('data-ch')),
      cat: c.getAttribute('data-cat'),
      catEn: c.getAttribute('data-cat-en')
    };
  }).filter(function (p) { return p.url && p.date; });
  posts.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });

  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; }
  function pad(n) { return n < 10 ? '0' + n : String(n); }

  /* ---------- cumulative posts curve ---------- */
  var curve = document.getElementById('flCurve');
  if (curve && posts.length) {
    var W = 260, H = 96, t0 = Date.parse(posts[0].date), t1 = Math.max(Date.now(), Date.parse(posts[posts.length - 1].date) + 1);
    var x = function (t) { return 2 + (W - 4) * (t - t0) / (t1 - t0); };
    var y = function (n) { return H - 4 - (H - 10) * n / posts.length; };
    for (var g = 1; g < 4; g++) el('line', { 'class': 'fl-curve-grid', x1: 0, x2: W, y1: (H / 4) * g, y2: (H / 4) * g }, curve);
    var d = 'M' + x(t0).toFixed(1) + ' ' + y(0).toFixed(1);
    posts.forEach(function (p, i) {
      var px = x(Date.parse(p.date)).toFixed(1);
      d += ' L' + px + ' ' + y(i).toFixed(1) + ' L' + px + ' ' + y(i + 1).toFixed(1);
    });
    d += ' L' + x(t1).toFixed(1) + ' ' + y(posts.length).toFixed(1);
    el('path', { 'class': 'fl-curve-area', d: d + ' L' + x(t1).toFixed(1) + ' ' + H + ' L' + x(t0).toFixed(1) + ' ' + H + ' Z' }, curve);
    el('path', { 'class': 'fl-curve-line', d: d }, curve);
  }

  /* ---------- the graph: Qlog at the centre, a hub per chapter, a node per post ---------- */
  var svg = document.getElementById('flGraph');
  if (!svg || !posts.length) return;
  /* Phones get a taller canvas with larger type, so labels stay readable at 375px */
  var narrow = svg.getBoundingClientRect().width < 600;
  var VW = narrow ? 600 : 1000, VH = narrow ? 660 : 700, CX = VW / 2, CY = VH / 2, S = narrow ? 14 : 10;
  if (narrow) { svg.setAttribute('viewBox', '0 0 ' + VW + ' ' + VH); svg.classList.add('is-narrow'); svg.style.aspectRatio = VW + ' / ' + VH; }
  var defs = el('defs', {}, svg);
  var pat = el('pattern', { id: 'flDots', width: 25, height: 25, patternUnits: 'userSpaceOnUse' }, defs);
  el('circle', { 'class': 'fl-g-grid', cx: 1.5, cy: 1.5, r: 1.1 }, pat);
  el('rect', { x: 0, y: 0, width: VW, height: VH, fill: 'url(#flDots)', opacity: 0.55 }, svg);

  var chapters = {};
  posts.forEach(function (p) { (chapters[p.ch] = chapters[p.ch] || { ch: p.ch, cat: p.cat, catEn: p.catEn, posts: [] }).posts.push(p); });
  var list = Object.keys(chapters).map(function (k) { return chapters[k]; }).sort(function (a, b) { return a.ch - b.ch; });
  var edges = el('g', {}, svg), thread = el('g', {}, svg), hubs = el('g', {}, svg), nodes = el('g', {}, svg);
  var latest = posts[posts.length - 1];
  var step = 0;
  function appear(node) { if (!reduce) { node.setAttribute('class', (node.getAttribute('class') || '') + ' fl-g-in'); node.style.animationDelay = (step++ * 35) + 'ms'; } return node; }

  list.forEach(function (c, i) {
    var a = -Math.PI / 2 + (i / list.length) * Math.PI * 2 + 0.35;
    var rx = list.length === 1 ? 0 : (narrow ? 165 : 300), ry = list.length === 1 ? 0 : (narrow ? 220 : 205);
    c.x = CX + Math.cos(a) * rx; c.y = CY + Math.sin(a) * ry; c.a = a;
    el('path', { 'class': 'fl-g-spoke', d: 'M' + CX + ' ' + CY + ' L' + c.x.toFixed(1) + ' ' + c.y.toFixed(1) }, edges);
    var n = c.posts.length, spread = Math.min(150, 70 + n * 9) * (narrow ? 0.8 : 1);
    c.posts.forEach(function (p, j) {
      var ang = a + j * 2.39996 + hash(p.url) * 0.6;
      var r = 58 + spread * Math.sqrt((j + 0.6) / Math.max(n, 1)) * 0.9;
      p.x = Math.max(24, Math.min(VW - 24, c.x + Math.cos(ang) * r * (narrow ? 1 : 1.25)));
      p.y = Math.max(24, Math.min(VH - 24, c.y + Math.sin(ang) * r));
      var dx = p.x - CX, dy = p.y - CY, dist = Math.sqrt(dx * dx + dy * dy) || 1;
      if (dist < 70) { p.x = CX + dx / dist * 70; p.y = CY + dy / dist * 70; }
      el('path', { 'class': 'fl-g-edge', d: 'M' + c.x.toFixed(1) + ' ' + c.y.toFixed(1) + ' L' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) }, edges);
    });
  });

  /* The order of writing: a dotted thread from the first post to the latest */
  el('path', { 'class': 'fl-g-thread', d: posts.map(function (p, i) { return (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ') }, thread);

  var core = el('g', { transform: 'translate(' + CX + ' ' + CY + ')' }, hubs);
  var coreIn = appear(el('g', {}, core));
  el('circle', { 'class': 'fl-g-core', r: narrow ? 9 : 7 }, coreIn);
  el('text', { 'class': 'fl-g-core-label', x: 0, y: -18, 'text-anchor': 'middle' }, coreIn).textContent = 'QLOG';

  list.forEach(function (c) {
    var hub = el('g', { transform: 'translate(' + c.x.toFixed(1) + ' ' + c.y.toFixed(1) + ')' }, hubs);
    var inner = appear(el('g', { 'class': 'fl-g-hub' }, hub));
    var label = pad(c.ch) + ' ';
    var zh = el('text', { x: 0, y: narrow ? 7 : 5, 'text-anchor': 'middle' }, inner);
    var tz = el('tspan', { 'class': 'zh' }, zh); tz.textContent = label + c.cat;
    var te = el('tspan', { 'class': 'en' }, zh); te.textContent = label + c.catEn.toUpperCase();
    var cnt = el('tspan', { 'class': 'fl-g-count', dx: 8 }, zh); cnt.textContent = '(' + c.posts.length + ')';
    c.box = el('rect', { y: narrow ? -19 : -14, height: narrow ? 38 : 28, rx: 3 });
    inner.insertBefore(c.box, zh);
    c.label = zh;
  });
  function sizeHubs() {
    list.forEach(function (c) {
      var w = 0;
      try { w = c.label.getComputedTextLength(); } catch (e) { w = 0; }
      if (!w) w = 120;
      c.box.setAttribute('x', (-(w / 2) - 12).toFixed(1));
      c.box.setAttribute('width', (w + 24).toFixed(1));
    });
  }
  sizeHubs();
  document.addEventListener('fl:lang', sizeHubs);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(sizeHubs);

  var tip = el('g', { 'class': 'fl-g-tip', visibility: 'hidden', 'pointer-events': 'none' });
  var tipBox = el('rect', { rx: 3, height: narrow ? 66 : 48 }, tip);
  var tipTitle = el('text', { x: 12, y: narrow ? 29 : 21 }, tip);
  var tipDate = el('text', { 'class': 'fl-g-tip-date', x: 12, y: narrow ? 52 : 38 }, tip);

  function show(p, node) {
    tipTitle.textContent = p.title;
    tipDate.textContent = p.date.replace(/-/g, '.') + ' · ' + (isEn() ? p.catEn : p.cat);
    tip.setAttribute('visibility', 'visible');
    var w = 160;
    try { w = Math.max(tipTitle.getComputedTextLength(), tipDate.getComputedTextLength()) + 24; } catch (e) { /* keep default */ }
    tipBox.setAttribute('width', w.toFixed(1));
    var tx = Math.max(8, Math.min(VW - w - 8, p.x - w / 2));
    var ty = p.y > 100 ? p.y - (narrow ? 84 : 64) : p.y + 16;
    tip.setAttribute('transform', 'translate(' + tx.toFixed(1) + ' ' + ty.toFixed(1) + ')');
    if (node) node.classList.add('is-hot');
  }
  function hide(node) { tip.setAttribute('visibility', 'hidden'); if (node) node.classList.remove('is-hot'); }

  var nodeByUrl = {};
  posts.forEach(function (p) {
    var link = el('a', { href: p.url, tabindex: '-1' }, nodes);
    var pos = el('g', { transform: 'translate(' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + ')' }, link);
    var node = appear(el('g', { 'class': 'fl-g-node' + (p === latest ? ' is-new' : '') }, pos));
    el('circle', { r: 16, fill: 'transparent' }, node);
    if (p === latest && !reduce) el('rect', { 'class': 'fl-g-ring', x: -S / 2, y: -S / 2, width: S, height: S }, node);
    el('rect', { x: -S / 2, y: -S / 2, width: S, height: S }, node);
    link.addEventListener('mouseenter', function () { show(p, node); });
    link.addEventListener('mouseleave', function () { hide(node); });
    link.addEventListener('touchstart', function () { show(p, node); }, { passive: true });
    nodeByUrl[p.url] = { p: p, node: node };
  });
  svg.appendChild(tip);

  /* Hovering a card lights its node, so the list and the graph read as one */
  cards.forEach(function (card) {
    var hit = nodeByUrl[card.getAttribute('data-url')];
    if (!hit) return;
    card.addEventListener('mouseenter', function () { show(hit.p, hit.node); });
    card.addEventListener('mouseleave', function () { hide(hit.node); });
  });

  /* ---------- the contents list marks the chapter in view ---------- */
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.fl-toc a[data-ch]'));
  if ('IntersectionObserver' in window && tocLinks.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var id = e.target.id;
        tocLinks.forEach(function (a) {
          var on = a.getAttribute('href') === '#' + id;
          a.classList.toggle('is-current', on);
          if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    document.querySelectorAll('.fl-ch').forEach(function (s) { io.observe(s); });
  }
})();
