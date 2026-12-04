/* Fall '26 reading page (/fall/read/?p=<slug>, _layouts/fall/read.html).
   Clones the post named by ?p= out of its <template>, sets the page in the post's chapter colour and draws its stage:
     - the post node in the middle, a hub per section (h1–h4), a node per paragraph / figure / formula / list,
       the chapter hub with the chapter's other posts, and the previous / next posts on a thread;
     - on load the nodes burst out of the post node, then breathe; hover shows the text, drag springs back,
       a click jumps to that paragraph (or opens that post / chapter);
     - on scroll the hero window opens to the whole screen; while reading, the node of the paragraph in view glows,
       the reading path behind it lights up and a wire reaches from the node to the paragraph.
   Colours come from the CSS variables in _includes/fall/style.html. Without ?p= the page stays a shelf. */
(function () {
  'use strict';
  var root = document.documentElement;
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var TAU = Math.PI * 2;
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeIO(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function easeBack(t) { var c = 1.4; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
  function isEn() { return root.classList.contains('fl-en'); }
  function seeded(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function toArr(l) { return Array.prototype.slice.call(l); }
  function dec(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function snip(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; }

  /* ---------- palette (from CSS) ---------- */
  function parseColor(s) {
    s = String(s || '').trim();
    if (s.charAt(0) === '#') {
      if (s.length === 4) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
      return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16), 1];
    }
    var m = s.match(/[\d.]+/g) || [0, 0, 0];
    return [+m[0], +m[1], +m[2], m[3] != null ? +m[3] : 1];
  }
  function rgba(c, a) { return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + (a == null ? c[3] : a) + ')'; }
  function mixc(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), 1]; }
  var P = {};
  function readPalette() {
    var cs = getComputedStyle(root);
    var v = function (n) { return parseColor(cs.getPropertyValue(n)); };
    P.ch = [v('--fl-c1'), v('--fl-c2'), v('--fl-c3'), v('--fl-c4'), v('--fl-c5')];
    P.panel = v('--fl-panel'); P.hub = v('--fl-hub'); P.frag = v('--fl-frag'); P.teal = v('--fl-teal');
    P.spark = v('--fl-spark'); P.on = v('--fl-on'); P.ink = v('--fl-ink');
    P.mono = cs.getPropertyValue('--fl-mono').trim() || 'monospace';
    P.zh = cs.getPropertyValue('--fl-zh-display').trim() || 'sans-serif';
  }
  readPalette();

  /* ---------- the post ---------- */
  var reader = document.getElementById('flReader');
  var tpls = toArr(document.querySelectorAll('template.fl-post-tpl'));
  var want = null;
  try { want = new URLSearchParams(window.location.search).get('p'); } catch (e) { want = null; }
  function byKey(k) { return tpls.filter(function (t) { var tk = t.getAttribute('data-key'); return k && (tk === k || dec(tk) === k || tk === dec(k)); })[0]; }
  var tpl = want ? byKey(want) : null;
  var chIdx = tpl ? Math.max(0, Number(tpl.getAttribute('data-ch')) - 1) : 0;
  function pageColor() { return P.ch[chIdx % 5]; }
  function applyPage() { var c = pageColor(); root.style.setProperty('--fl-page', 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'); }

  /* ---------- switches: same storage keys as the default look ("mode", "qlog-lang") ---------- */
  function effectiveMode() {
    var m = root.getAttribute('data-mode');
    if (m === 'dark' || m === 'light') return m;
    return darkQuery && darkQuery.matches ? 'dark' : 'light';
  }
  var modeBtn = document.getElementById('flMode');
  var langBtn = document.getElementById('flLang');
  function labelButtons() {
    var dark = effectiveMode() === 'dark';
    if (modeBtn) modeBtn.setAttribute('aria-label', isEn() ? (dark ? 'Switch to light mode' : 'Switch to dark mode') : (dark ? '切换到浅色模式' : '切换到深色模式'));
    if (langBtn) langBtn.setAttribute('aria-label', isEn() ? '切换到中文' : 'Switch to English');
  }
  function recolour() { root.style.removeProperty('--fl-page'); readPalette(); if (tpl) applyPage(); labelButtons(); }
  if (modeBtn) modeBtn.addEventListener('click', function () {
    var next = effectiveMode() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-mode', next);
    try { sessionStorage.setItem('mode', next); } catch (e) { /* storage blocked: this page only */ }
    recolour();
  });
  if (langBtn) langBtn.addEventListener('click', function () {
    var en = !isEn();
    root.classList.toggle('fl-en', en);
    root.lang = en ? 'en' : 'zh-CN';
    try { localStorage.setItem('qlog-lang', en ? 'en' : 'zh'); } catch (e) { /* this page only */ }
    labelButtons();
  });
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', recolour);
  labelButtons();
  window.addEventListener('pageshow', function (e) { if (e.persisted) root.classList.remove('fl-leaving'); });

  if (!tpl || !reader || !('content' in tpl)) { root.classList.remove('fl-want'); return; }

  reader.innerHTML = '';
  reader.appendChild(document.importNode(tpl.content, true));
  root.classList.add('fl-has-post');
  applyPage();
  var postTitle = tpl.getAttribute('data-title') || '';
  document.title = postTitle + ' | Fall ’26 · Qlog Editions';

  /* Links to posts open their Fall reading page */
  var readOf = {};
  tpls.forEach(function (t) { try { readOf[new URL(t.getAttribute('data-url'), window.location.href).pathname] = t.getAttribute('data-read'); } catch (e) { /* skip */ } });
  var prose = reader.querySelector('.fl-prose');
  toArr(prose.querySelectorAll('a[href]')).forEach(function (a) {
    var u; try { u = new URL(a.getAttribute('href'), window.location.href); } catch (e) { return; }
    if (u.origin === window.location.origin && readOf[u.pathname]) { a.setAttribute('href', readOf[u.pathname] + u.hash); return; }
    if (u.origin !== window.location.origin) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); }
  });

  /* Pictures stand on their own as numbered figures, with the alt text as caption */
  var figN = 0;
  toArr(prose.querySelectorAll('img')).forEach(function (img) {
    var host = img.closest('a') && img.closest('a').parentNode === img.parentNode ? img.closest('a') : img;
    var p = host.parentNode;
    if (!p || p.tagName !== 'P') return;
    figN++;
    var fig = document.createElement('figure'); fig.className = 'fl-fig';
    img.setAttribute('decoding', 'async');
    fig.appendChild(host);
    var alt = img.getAttribute('alt');
    if (alt) {
      var cap = document.createElement('figcaption'); cap.className = 'mono';
      var b = document.createElement('b'); b.textContent = (isEn() ? 'Fig. ' : '图 ') + (figN < 10 ? '0' : '') + figN;
      cap.appendChild(b); cap.appendChild(document.createTextNode(alt)); fig.appendChild(cap);
    }
    p.parentNode.insertBefore(fig, p.nextSibling);
    if (!p.textContent.trim() && !p.querySelector('img, iframe, video')) p.parentNode.removeChild(p);
  });

  /* Blocks of the text: sections and their paragraphs, in reading order */
  var blocks = [], secs = [], leaves = [];
  toArr(prose.children).forEach(function (el) {
    var tag = el.tagName;
    if (/^H[1-4]$/.test(tag)) {
      if (!el.id) el.id = 'fl-sec-' + (secs.length + 1);
      var s = { el: el, kind: 'sec', text: el.textContent.trim(), leaves: [] };
      secs.push(s); blocks.push(s); return;
    }
    if (tag === 'HR' || tag === 'SCRIPT' || tag === 'STYLE') return;
    var text = el.textContent.trim();
    if (!text && !el.querySelector('img, iframe, video, table')) return;
    var kind = tag === 'FIGURE' ? 'img' : tag === 'BLOCKQUOTE' ? 'quote' : (tag === 'UL' || tag === 'OL') ? 'list'
      : tag === 'TABLE' ? 'table' : (tag === 'PRE' || el.querySelector('pre')) ? 'code'
      : /^(\$\$|\\\[)/.test(text) ? 'math' : 'para';
    var b = { el: el, kind: kind, text: kind === 'img' ? (el.querySelector('figcaption') ? el.querySelector('figcaption').textContent : '') : text, sec: secs[secs.length - 1] || null };
    b.i = leaves.length; leaves.push(b); blocks.push(b);
    if (b.sec) b.sec.leaves.push(b);
    el.setAttribute('data-n', (b.i + 1 < 10 ? '0' : '') + (b.i + 1));
  });
  var lead = leaves.filter(function (b) { return b.kind === 'para' && /^[㐀-鿿A-Za-z]/.test(b.text); })[0];
  if (lead && lead.i < 3) lead.el.classList.add('fl-lead');

  /* Contents of this post (two or more sections) */
  var toc = reader.querySelector('.fl-post-toc');
  if (toc && secs.length >= 2) {
    var ol = toc.querySelector('ol');
    secs.forEach(function (s, i) {
      var li = document.createElement('li'), a = document.createElement('a');
      a.href = '#' + s.el.id; a.setAttribute('data-sec', String(i));
      a.appendChild(document.createTextNode(snip(s.text, 28)));
      var dot = document.createElement('span'); dot.className = 'fl-toc-dot'; dot.setAttribute('aria-hidden', 'true'); a.appendChild(dot);
      li.appendChild(a); ol.appendChild(li); s.link = a;
    });
    toc.hidden = false;
  }

  /* Formulas: the same MathJax build and settings as the default look, only for posts with math: true */
  if (tpl.getAttribute('data-math') === 'true') {
    var cfg = reader.getAttribute('data-mathjax-config'), src = reader.getAttribute('data-mathjax');
    if (cfg && src) {
      var s1 = document.createElement('script'); s1.src = cfg;
      s1.onload = function () { var s2 = document.createElement('script'); s2.src = src; s2.async = true; s2.id = 'MathJax-script'; document.head.appendChild(s2); };
      document.head.appendChild(s1);
    }
  }

  /* Smooth in-page jumps that land below the bar */
  function jumpTo(el) { if (el) el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: el.tagName && /^H/.test(el.tagName) ? 'start' : 'center' }); }
  var start = reader.querySelector('[data-fl-start]');
  if (start) start.addEventListener('click', function (e) { e.preventDefault(); jumpTo(leaves[0] ? leaves[0].el : prose); });

  /* ---------- the stage ---------- */
  var stage = document.getElementById('flStage');
  var hero = document.getElementById('fl-post-hero');
  var win = document.getElementById('flWindow');
  var titleEl = document.getElementById('fl-post-title');
  var progress = document.getElementById('flProgress');
  var ctx = stage && stage.getContext ? stage.getContext('2d') : null;
  if (!ctx || !hero || !win) { if (titleEl) titleEl.classList.add('is-lit'); return; }
  var rand = seeded(7 + postTitle.length * 131 + leaves.length);

  var nodes = [], edges = [];
  function addNode(o) { o.x = 0; o.y = 0; o.vx = 0; o.vy = 0; o.ph = rand() * TAU; o.deg = 0; nodes.push(o); return o; }
  function addEdge(a, b, len, k, kind) { a.deg++; b.deg++; edges.push({ a: a, b: b, len: len, k: k, kind: kind }); }
  var post = addNode({ type: 'post', s: 1400, born: 0, fixedHome: true, glyph: tpl.getAttribute('data-glyph') || '·', title: postTitle });
  var R = 150 + Math.min(14, secs.length) * 14;
  secs.forEach(function (s, i) {
    var a = -Math.PI / 2 + 0.35 + i * TAU / Math.max(1, secs.length);
    s.node = addNode({ type: 'sec', s: 1100, ax: Math.cos(a) * R, ay: Math.sin(a) * R * 0.82, born: 160 + i * 70, block: s, parent: post });
    addEdge(post, s.node, R, 0.04, 'spoke');
  });
  leaves.forEach(function (b) {
    var par = b.sec ? b.sec.node : post;
    b.node = addNode({ type: 'leaf', kind: b.kind, s: b.kind === 'para' ? 70 : 120, block: b, parent: par, born: 420 + b.i * Math.min(40, 1400 / Math.max(1, leaves.length)) + rand() * 160 });
    addEdge(par, b.node, (b.sec ? 36 : 70) + rand() * (b.sec ? 46 : 120), 0.08, 'frag');
  });
  /* Reading path through the paragraphs */
  leaves.forEach(function (b, i) { if (i) edges.push({ a: leaves[i - 1].node, b: b.node, len: 0, k: 0, kind: 'path', i: i }); });
  /* The chapter and its other posts */
  var hubAng = Math.PI * 0.78, hubR = R + 250;
  var hub = addNode({ type: 'hub', s: 1600, ax: Math.cos(hubAng) * hubR, ay: Math.sin(hubAng) * hubR * 0.8, born: 260, zh: tpl.getAttribute('data-chzh'), en: tpl.getAttribute('data-chen'), parent: post });
  addEdge(post, hub, hubR, 0.02, 'core');
  var key = tpl.getAttribute('data-key');
  var others = tpls.filter(function (t) { return t !== tpl && t.getAttribute('data-ch') === tpl.getAttribute('data-ch'); }).slice(0, 12);
  var sibOf = {};
  function sibNode(t, parent, born) {
    var k = t.getAttribute('data-key');
    if (sibOf[k]) return sibOf[k];
    var n = addNode({ type: 'sib', s: 360, born: born, parent: parent, read: t.getAttribute('data-read'), title: t.getAttribute('data-title'), glyph: t.getAttribute('data-glyph') || '·' });
    sibOf[k] = n; return n;
  }
  others.forEach(function (t, i) { var n = sibNode(t, hub, 700 + i * 60); addEdge(hub, n, 70 + rand() * 90, 0.06, 'spoke'); });
  [['prev', -1], ['next', 1]].forEach(function (pn) {
    var t = byKey(tpl.getAttribute('data-' + pn[0]));
    if (!t || t === tpl) return;
    var fresh = !sibOf[t.getAttribute('data-key')];
    var n = sibNode(t, post, 900);
    if (fresh) { var a = pn[1] < 0 ? Math.PI * 0.12 : -Math.PI * 0.2; n.ax = Math.cos(a) * (R + 230); n.ay = Math.sin(a) * (R + 160); }
    n.rel = pn[0];
    edges.push({ a: post, b: n, len: 0, k: 0, kind: 'thread' });
  });
  var N = nodes.length;
  stage.setAttribute('data-nodes', String(N));

  function tick(alpha, useHome) {
    var i, j, a, b, dx, dy, d2, f;
    for (i = 0; i < N; i++) {
      a = nodes[i];
      for (j = i + 1; j < N; j++) {
        b = nodes[j]; dx = a.x - b.x; dy = a.y - b.y; d2 = dx * dx + dy * dy;
        if (d2 > 160000) continue;
        if (d2 < 1) { dx = rand() - 0.5; dy = rand() - 0.5; d2 = 1; }
        f = alpha / d2;
        a.vx += dx * b.s * f; a.vy += dy * b.s * f;
        b.vx -= dx * a.s * f; b.vy -= dy * a.s * f;
      }
    }
    edges.forEach(function (e) {
      if (!e.k) return;
      dx = e.b.x - e.a.x; dy = e.b.y - e.a.y; var l = Math.sqrt(dx * dx + dy * dy) || 1;
      var k = (l - e.len) / l * alpha * e.k * 6, bias = e.a.deg / (e.a.deg + e.b.deg);
      e.b.vx -= dx * k * bias; e.b.vy -= dy * k * bias;
      e.a.vx += dx * k * (1 - bias); e.a.vy += dy * k * (1 - bias);
    });
    for (i = 0; i < N; i++) {
      a = nodes[i];
      if (a.ax != null) { a.vx += (a.ax - a.x) * 0.08 * alpha; a.vy += (a.ay - a.y) * 0.08 * alpha; }
      if (useHome && a.hx != null) { a.vx += (a.hx - a.x) * 0.03; a.vy += (a.hy - a.y) * 0.03; }
      if (a.fixedHome || a.fixed) { a.vx = a.vy = 0; if (a.fixed) { a.x = a.fx; a.y = a.fy; } continue; }
      a.vx *= 0.58; a.vy *= 0.58; a.x += a.vx; a.y += a.vy;
    }
  }
  nodes.forEach(function (n) {
    if (n.ax != null) { n.x = n.ax; n.y = n.ay; }
    else if (n.parent) { n.x = n.parent.x + (rand() - 0.5) * 40; n.y = n.parent.y + (rand() - 0.5) * 40; }
  });
  for (var it = 0, al = 1; it < 320; it++, al *= 0.985) tick(Math.max(al, 0.02), false);
  var B = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  nodes.forEach(function (n) { n.hx = n.x; n.hy = n.y; B.x0 = Math.min(B.x0, n.x); B.y0 = Math.min(B.y0, n.y); B.x1 = Math.max(B.x1, n.x); B.y1 = Math.max(B.y1, n.y); });
  var BW = B.x1 - B.x0 + 90, BH = B.y1 - B.y0 + 90, BX = (B.x0 + B.x1) / 2, BY = (B.y0 + B.y1) / 2;
  var INTRO = reduce ? 0 : 2600;
  var simAlpha = 0, introSettled = false;

  /* ---------- camera, scroll ---------- */
  var vw = 0, vh = 0, dpr = 1, barH = 52;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    vw = window.innerWidth; vh = window.innerHeight;
    stage.width = Math.round(vw * dpr); stage.height = Math.round(vh * dpr);
    var bar = document.querySelector('.fl-bar'); barH = bar ? bar.getBoundingClientRect().height : 52;
  }
  resize();
  window.addEventListener('resize', resize);
  function rectOf(el) { var r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
  function fitCam(r, zoom, cx, cy) { var k = Math.min(r.w / BW, r.h / BH) * (zoom || 1); return { x: cx == null ? BX : cx, y: cy == null ? BY : cy, k: k, sx: r.x + r.w / 2, sy: r.y + r.h / 2 }; }
  function mixCam(a, b, t) { return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), k: Math.exp(lerp(Math.log(a.k), Math.log(b.k), t)), sx: lerp(a.sx, b.sx, t), sy: lerp(a.sy, b.sy, t) }; }
  /* While reading: on a wide screen the graph keeps to the margin right of the text, as a map that follows along;
     on a narrow one it sits dimmed behind the text and centres the paragraph being read. */
  function readCam() {
    var cb = leaves[state.cur] ? leaves[state.cur].node : post;
    var pr = prose.getBoundingClientRect(), side = { x: pr.right + 36, y: barH + 24, w: vw - pr.right - 60, h: vh - barH - 48 };
    state.side = side.w >= 230;
    if (state.side) return fitCam(side, 1.25, lerp(BX, cb.hx, 0.5), lerp(BY, cb.hy, 0.5));
    return fitCam({ x: 0, y: barH, w: vw, h: vh - barH }, 1.7, cb.hx, cb.hy);
  }
  var cam = null, state = { open: 0, e: 0, cur: -1, side: true, panel: { x: 0, y: 0, w: 0, h: 0 } };
  function measure() {
    var hr = hero.getBoundingClientRect();
    var open = clamp(-hr.top / Math.max(1, hr.height * 0.82), 0, 1);
    state.open = open; state.e = easeIO(open);
    var line = vh * 0.42, cur = -1;
    for (var i = 0; i < leaves.length; i++) { var r = leaves[i].el.getBoundingClientRect(); if (r.top <= line) cur = i; else break; }
    if (cur === -1 && open >= 1 && leaves.length) cur = 0;
    setCurrent(cur);
    var wr = rectOf(win), e = state.e;
    state.panel = { x: lerp(wr.x, 0, e), y: lerp(wr.y, 0, e), w: lerp(wr.w, vw, e), h: lerp(wr.h, vh, e) };
    var pr = prose.getBoundingClientRect(), total = Math.max(1, pr.height - vh * 0.5);
    if (progress) progress.style.transform = 'scaleX(' + clamp((vh * 0.5 - pr.top) / total, 0, 1).toFixed(4) + ')';
    return open <= 0 ? fitCam(wr, 1.02) : mixCam(fitCam(wr, 1.02), readCam(), e);
  }
  var wires = [];
  function setCurrent(cur) {
    if (cur === state.cur) return;
    var old = leaves[state.cur];
    if (old) old.el.classList.remove('is-current');
    state.cur = cur;
    var b = leaves[cur];
    if (!b) return;
    b.el.classList.add('is-current');
    if (state.open >= 1 && state.side && !reduce) wires.push({ b: b, start: performance.now() });
    secs.forEach(function (s) { if (s.link) { var on = b.sec === s; s.link.classList.toggle('is-current', on); if (on) s.link.setAttribute('aria-current', 'true'); else s.link.removeAttribute('aria-current'); } });
  }

  /* ---------- interaction ---------- */
  var hover = null, drag = null, leaving = null;
  function toScreen(n) { return { x: (n.x - cam.x) * cam.k + cam.sx, y: (n.y - cam.y) * cam.k + cam.sy }; }
  function toWorld(x, y) { return { x: (x - cam.sx) / cam.k + cam.x, y: (y - cam.sy) / cam.k + cam.y }; }
  function interactive() { return state.open < 1 || state.side; }
  function inPanel(x, y) { var r = state.panel; return state.open >= 1 || (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); }
  function hit(x, y) {
    if (!cam || !interactive() || !inPanel(x, y)) return null;
    var best = null, bd = 1e9;
    for (var i = 0; i < N; i++) {
      var n = nodes[i]; if (!n.vis || n.alpha < 0.3) continue;
      var s = toScreen(n), dx = s.x - x, dy = s.y - y, d = Math.sqrt(dx * dx + dy * dy);
      var rad = n.type === 'leaf' ? 8 : n.type === 'post' ? 22 : 14, score = d - (n.type === 'leaf' ? 0 : 5);
      if (d < rad && score < bd) { bd = score; best = n; }
    }
    return best;
  }
  function leave(url, n) {
    if (reduce || !n) { window.location.href = url; return; }
    leaving = { node: n, url: url, start: performance.now() };
    root.classList.add('fl-leaving');
  }
  function openNode(n) {
    if (!n) return;
    if (n.type === 'leaf' || n.type === 'sec') { jumpTo(n.block.el); return; }
    if (n.type === 'post') { jumpTo(leaves[0] ? leaves[0].el : prose); return; }
    if (n.type === 'hub') { var a = reader.querySelector('.fl-post-kicker a'); if (a) leave(a.href, n); return; }
    if (n.type === 'sib' && n.read) leave(n.read, n);
  }
  stage.addEventListener('pointermove', function (ev) {
    if (drag) {
      if (drag.touch) return;
      var w = toWorld(ev.clientX, ev.clientY); drag.node.fx = w.x; drag.node.fy = w.y;
      drag.moved += Math.abs(ev.movementX || 0) + Math.abs(ev.movementY || 0); simAlpha = Math.max(simAlpha, 0.3); return;
    }
    hover = hit(ev.clientX, ev.clientY);
    stage.style.cursor = hover ? (hover.type === 'leaf' ? 'pointer' : 'grab') : '';
  });
  stage.addEventListener('pointerleave', function () { if (!drag) { hover = null; stage.style.cursor = ''; } });
  stage.addEventListener('pointerdown', function (ev) {
    var n = hit(ev.clientX, ev.clientY);
    if (!n) return;
    if (ev.pointerType === 'touch') { drag = { node: n, moved: 0, touch: true }; hover = n; return; }
    ev.preventDefault();
    var w = toWorld(ev.clientX, ev.clientY);
    if (n.type !== 'post') { n.fixed = true; n.fx = w.x; n.fy = w.y; }
    drag = { node: n, moved: 0 };
    try { stage.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    stage.style.cursor = 'grabbing'; hover = n; simAlpha = Math.max(simAlpha, 0.3);
  });
  function endDrag(cancelled) {
    if (!drag) return;
    var d = drag; drag = null; d.node.fixed = false;
    stage.style.cursor = hover ? 'grab' : '';
    if (!cancelled && d.moved < 6) openNode(d.node);
  }
  stage.addEventListener('pointerup', function () { endDrag(false); });
  stage.addEventListener('pointercancel', function () { endDrag(true); });
  /* Pager cards and post links leave through the graph too */
  toArr(reader.querySelectorAll('.fl-pager-card, .fl-post-links a, .fl-post-kicker a')).forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      var n = a.rel === 'prev' ? nodes.filter(function (q) { return q.rel === 'prev'; })[0] : a.rel === 'next' ? nodes.filter(function (q) { return q.rel === 'next'; })[0] : hub;
      leave(a.href, n || post);
    });
  });
  /* Test hook: where the post's nodes are on screen right now */
  window.QlogFallRead = {
    nodes: N, blocks: leaves.length, sections: secs.length,
    current: function () { return state.cur; },
    nodeAt: function (what) {
      var n = what === 'post' ? post : what === 'hub' ? hub : typeof what === 'number' ? (leaves[what] && leaves[what].node) : nodes.filter(function (q) { return q.rel === what; })[0];
      if (!n || !cam) return null; var s = toScreen(n); return { x: s.x, y: s.y };
    }
  };

  /* ---------- the title: wired from the post node, then filled ---------- */
  var titleSignal = null;
  function sampleTitle() {
    var tn = titleEl.firstChild; if (!tn || tn.nodeType !== 3) return [];
    var cs = getComputedStyle(titleEl), fs = parseFloat(cs.fontSize), tr = titleEl.getBoundingClientRect();
    var w = Math.ceil(tr.width), h = Math.ceil(tr.height);
    if (w < 4 || h < 4) return [];
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'); x.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; x.fillStyle = '#fff'; x.textBaseline = 'middle';
    var range = document.createRange(), text = tn.textContent;
    for (var i = 0; i < text.length; i++) {
      if (!text.charAt(i).trim()) continue;
      range.setStart(tn, i); range.setEnd(tn, i + 1);
      var r = range.getBoundingClientRect(); if (!r.width) continue;
      var m = x.measureText(text.charAt(i));
      x.setTransform(m.width ? r.width / m.width : 1, 0, 0, 1, r.left - tr.left, 0);
      x.fillText(text.charAt(i), 0, r.top - tr.top + r.height / 2);
      x.setTransform(1, 0, 0, 1, 0, 0);
    }
    var data = x.getImageData(0, 0, w, h).data, pts = [], step = Math.max(3, Math.round(fs / 14));
    for (var yy = 0; yy < h; yy += step) for (var xx = 0; xx < w; xx += step) if (data[(yy * w + xx) * 4 + 3] > 150) pts.push([xx, yy]);
    for (var k = pts.length - 1; k > 0; k--) { var j = Math.floor(rand() * (k + 1)), tmp = pts[k]; pts[k] = pts[j]; pts[j] = tmp; }
    pts = pts.slice(0, 150); pts.sort(function (a, b) { return a[0] - b[0]; });
    return pts;
  }
  function lightTitle() { if (titleEl) titleEl.classList.add('is-lit'); }
  if (reduce || !titleEl) lightTitle();
  else {
    var fire = function () {
      var pts = []; try { pts = sampleTitle(); } catch (e) { pts = []; }
      if (!pts.length) { lightTitle(); return; }
      titleSignal = { pts: pts, start: performance.now() };
      setTimeout(lightTitle, 1250);
    };
    var later = function () { setTimeout(fire, 900); };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(later, later); else later();
    setTimeout(lightTitle, 6000);
  }

  /* ---------- drawing ---------- */
  var t0 = performance.now(), last = t0, frames = 0, placed = [];
  function label(x, y, text, strong, alpha) {
    ctx.font = (strong ? '500 ' : '400 ') + '11px ' + P.mono;
    var w = ctx.measureText(text).width;
    var lx = clamp(x + 12, 4, vw - w - 14), ly = clamp(y - 9, barH + 4, vh - 22);
    var box = [lx - 6, ly - 4, w + 12, 20];
    var clash = placed.some(function (b) { return box[0] < b[0] + b[2] && b[0] < box[0] + box[2] && box[1] < b[1] + b[3] && b[1] < box[1] + box[3]; });
    if (clash && !strong) return;
    placed.push(box);
    ctx.fillStyle = strong ? rgba(pageColor(), 0.97 * alpha) : rgba(P.panel, 0.72 * alpha);
    ctx.fillRect(lx - 5, ly - 3, w + 10, 18);
    if (strong) { ctx.strokeStyle = rgba(P.on, 0.5 * alpha); ctx.strokeRect(lx - 5.5, ly - 3.5, w + 11, 19); }
    ctx.fillStyle = rgba(P.on, (strong ? 1 : 0.8) * alpha); ctx.textBaseline = 'top'; ctx.fillText(text, lx, ly);
  }
  function nodeText(n) {
    if (n.type === 'leaf') return snip(n.block.text, 26) || (isEn() ? 'Figure' : '图');
    if (n.type === 'sec') return snip(n.block.text, 22) + '  ' + n.block.leaves.length;
    if (n.type === 'hub') return (isEn() ? n.en : n.zh) + '  ' + (others.length + 1);
    if (n.type === 'sib') return (n.rel === 'prev' ? (isEn() ? '← Previous · ' : '← 上一篇 · ') : n.rel === 'next' ? (isEn() ? 'Next → · ' : '下一篇 → · ') : '') + n.title;
    return n.title;
  }
  function frame(now) {
    var dt = Math.min(64, now - last); last = now; frames++;
    var t = now - t0;
    var target = measure();
    if (leaving) {
      var u = clamp((now - leaving.start) / 420, 0, 1), ln = leaving.node;
      target = { x: lerp(target.x, ln.x, easeOut(u)), y: lerp(target.y, ln.y, easeOut(u)), k: target.k * (1 + 3 * easeIO(u)), sx: target.sx, sy: target.sy };
      if (u >= 1 && !leaving.gone) { leaving.gone = true; window.location.href = leaving.url; }
    }
    cam = cam && !reduce ? mixCam(cam, target, leaving ? 0.25 : state.open < 1 ? 0.5 : 0.07) : target;

    if (t <= INTRO) {
      nodes.forEach(function (n) {
        var p = clamp((t - n.born) / 900, 0, 1); n.grow = p; n.vis = p > 0;
        var par = n.parent, e = easeBack(p);
        if (!par) { n.x = n.hx; n.y = n.hy; return; }
        n.x = par.x + (n.hx - par.hx) * e; n.y = par.y + (n.hy - par.hy) * e;
      });
    } else {
      if (!introSettled) { introSettled = true; nodes.forEach(function (n) { n.grow = 1; n.vis = true; n.x = n.hx; n.y = n.hy; }); }
      if (drag || simAlpha > 0.004) { tick(Math.max(simAlpha, 0.02), true); simAlpha *= 0.97; }
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var page = pageColor();
    ctx.fillStyle = rgba(page, 1); ctx.fillRect(0, 0, vw, vh);
    var PR = state.panel, e = state.e;
    ctx.save();
    if (e < 1) { ctx.fillStyle = rgba(mixc(P.panel, page, e), 1); ctx.fillRect(PR.x, PR.y, PR.w, PR.h); ctx.beginPath(); ctx.rect(PR.x, PR.y, PR.w, PR.h); ctx.clip(); }
    if (PR.y + PR.h > 0 && PR.y < vh) drawGraph(t);
    ctx.restore();
    drawWires(now);
    drawTitleSignal(now);
    if (leaving) { ctx.fillStyle = rgba(P.panel, 0.85 * clamp((now - leaving.start) / 420, 0, 1)); ctx.fillRect(0, 0, vw, vh); }
    stage.setAttribute('data-frames', String(frames));
    requestAnimationFrame(frame);
  }

  function drawGraph(t) {
    var e = state.e, dim = state.side ? 1 : lerp(1, 0.22, e);
    var z = clamp(cam.k / Math.min(vw / BW, vh / BH), 0.6, 2.4), zf = clamp(Math.sqrt(z), 0.85, 1.5);
    var hot = hover, cur = state.cur, i, n, s;
    for (i = 0; i < N; i++) {
      n = nodes[i];
      n.alpha = (n.vis ? 1 : 0) * dim * (n.type === 'sib' || n.type === 'hub' ? lerp(1, 0.55, e) : 1);
      var br = reduce || (drag && n === drag.node) || n.type === 'post' ? 0 : 1.5;
      s = toScreen(n); n.sx = s.x + Math.sin(t / 1500 + n.ph) * br; n.sy = s.y + Math.cos(t / 1700 + n.ph) * br;
    }
    var curNode = leaves[cur] ? leaves[cur].node : null;
    var spot = curNode ? 1 : 0.5 + 0.5 * Math.sin(((t % 3200) / 3200) * Math.PI);
    ctx.lineWidth = 1;
    edges.forEach(function (ed) {
      var a = ed.a, b = ed.b; if (!a.vis || !b.vis) return;
      var al = Math.min(a.alpha, b.alpha); if (al < 0.02) return;
      if (ed.kind === 'path') {
        var done = cur >= ed.i;
        ctx.setLineDash(done ? [] : [1, 5]); ctx.lineCap = 'round';
        ctx.strokeStyle = done ? rgba(P.teal, 0.75 * al) : rgba(P.on, 0.16 * al); ctx.lineWidth = done ? 1.4 : 1;
        ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'butt'; ctx.lineWidth = 1; return;
      }
      if (ed.kind === 'thread') { ctx.setLineDash([1, 6]); ctx.lineCap = 'round'; ctx.strokeStyle = rgba(P.spark, 0.6 * al); ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'butt'; return; }
      if (ed.kind === 'core') { ctx.setLineDash([2, 5]); ctx.strokeStyle = rgba(P.on, 0.2 * al); ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke(); ctx.setLineDash([]); return; }
      var related = hot && (a === hot || b === hot);
      var lit = curNode && (b === curNode || (curNode.block.sec && b.block === curNode.block.sec));
      var col = lit ? mixc(P.hub, P.teal, spot) : P.hub;
      var g = ctx.createLinearGradient(a.sx, a.sy, b.sx, b.sy);
      g.addColorStop(0, rgba(col, (ed.kind === 'spoke' ? 0.85 : 0.7) * al)); g.addColorStop(1, rgba(col, 0.22 * al));
      ctx.strokeStyle = related ? rgba(P.on, 0.9 * al) : g;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    });
    /* glow on the paragraph being read (or a slow pulse on the post before reading) */
    var gl = curNode || post;
    if (gl.vis) {
      ctx.globalCompositeOperation = 'lighter';
      var gr = 40 * zf, gg = ctx.createRadialGradient(gl.sx, gl.sy, 0, gl.sx, gl.sy, gr);
      gg.addColorStop(0, rgba(P.teal, 0.5 * spot * gl.alpha)); gg.addColorStop(1, rgba(P.teal, 0));
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(gl.sx, gl.sy, gr, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    for (i = 0; i < N; i++) {
      n = nodes[i]; if (!n.vis || n.alpha < 0.02) continue;
      var a = n.alpha, g2 = easeOut(n.grow == null ? 1 : n.grow);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (n.type === 'leaf') {
        var isCur = n === curNode, read = curNode && n.block.i < cur, rr = (isCur || n === hot ? 3.4 : 1.9) * zf * g2;
        var col2 = isCur ? P.teal : read ? P.on : P.frag;
        if (n.kind === 'para') { ctx.fillStyle = rgba(col2, (read || isCur ? 1 : 0.85) * a); ctx.beginPath(); ctx.arc(n.sx, n.sy, rr, 0, TAU); ctx.fill(); }
        else if (n.kind === 'img') { var q = 9 * zf * g2 * (isCur ? 1.4 : 1); ctx.fillStyle = rgba(P.panel, 0.9 * a); ctx.fillRect(n.sx - q / 2, n.sy - q / 2, q, q); ctx.strokeStyle = rgba(col2, a); ctx.strokeRect(n.sx - q / 2 + 0.5, n.sy - q / 2 + 0.5, q - 1, q - 1); ctx.beginPath(); ctx.moveTo(n.sx - q / 2 + 2, n.sy + q / 2 - 2); ctx.lineTo(n.sx, n.sy); ctx.lineTo(n.sx + q / 2 - 2, n.sy + q / 2 - 2); ctx.stroke(); }
        else { ctx.fillStyle = rgba(col2, a); ctx.font = Math.round(11 * zf * g2 * (isCur ? 1.3 : 1)) + 'px ' + P.mono; ctx.fillText(n.kind === 'math' ? '∑' : n.kind === 'quote' ? '“' : n.kind === 'list' ? '≡' : n.kind === 'code' ? '<>' : '▦', n.sx, n.sy); }
      } else if (n.type === 'sec') {
        var hs = 8 * zf, on = curNode && curNode.block.sec === n.block;
        ctx.fillStyle = rgba(on ? mixc(P.hub, P.teal, spot) : P.hub, a); ctx.fillRect(n.sx - hs / 2, n.sy - hs / 2, hs, hs);
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'; ctx.font = '500 ' + Math.round(11 * zf) + 'px ' + P.mono; ctx.fillStyle = rgba(P.on, a);
        var nm = snip(n.block.text, 14); ctx.fillText(nm, n.sx + 9, n.sy - 6);
        var nw = ctx.measureText(nm).width; ctx.font = Math.round(8 * zf) + 'px ' + P.mono; ctx.fillStyle = rgba(P.on, 0.65 * a); ctx.fillText(String(n.block.leaves.length), n.sx + 12 + nw, n.sy - 12 * zf);
      } else if (n.type === 'post' || n.type === 'sib') {
        var big = n.type === 'post' ? 1 + 2.4 * (1 - g2) : 1, sz = (n.type === 'post' ? 30 : 14) * zf * big * (n === hot ? 1.3 : 1);
        ctx.fillStyle = rgba(P.panel, 0.94 * a); ctx.fillRect(n.sx - sz / 2, n.sy - sz / 2, sz, sz);
        ctx.strokeStyle = rgba(n.type === 'post' ? P.spark : n.rel ? P.spark : P.on, 0.95 * a); ctx.strokeRect(n.sx - sz / 2 + 0.5, n.sy - sz / 2 + 0.5, sz - 1, sz - 1);
        ctx.fillStyle = rgba(P.on, a); ctx.font = Math.round(sz * 0.62) + 'px ' + P.zh; ctx.fillText(n.glyph, n.sx, n.sy + sz * 0.04);
        if (n.type === 'post' && !reduce) { var pr = (t % 2600) / 2600; ctx.strokeStyle = rgba(P.spark, (1 - pr) * 0.75 * a); ctx.strokeRect(n.sx - sz / 2 - pr * 18, n.sy - sz / 2 - pr * 18, sz + pr * 36, sz + pr * 36); }
      } else if (n.type === 'hub') {
        var hh = 7 * zf;
        ctx.fillStyle = rgba(P.hub, a); ctx.fillRect(n.sx - hh / 2, n.sy - hh / 2, hh, hh);
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'; ctx.font = '500 ' + Math.round(11 * zf) + 'px ' + P.mono; ctx.fillStyle = rgba(P.on, a);
        ctx.fillText('№ ' + tpl.getAttribute('data-ch') + ' ' + (isEn() ? n.en : n.zh), n.sx + 9, n.sy - 6);
      }
    }
    ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    if (hot && hot.vis && interactive()) {
      placed = [];
      var rel = hot.type === 'sec' ? hot.block.leaves.map(function (b) { return b.node; }).slice(0, 6)
        : hot.type === 'hub' ? nodes.filter(function (q) { return q.parent === hub; })
        : hot.type === 'leaf' ? [leaves[hot.block.i - 1], leaves[hot.block.i + 1]].filter(Boolean).map(function (b) { return b.node; }) : [];
      var txt = nodeText(hot);
      ctx.font = '500 11px ' + P.mono;
      var hw = ctx.measureText(txt).width;
      placed.push([clamp(hot.sx + 12, 4, vw - hw - 14) - 6, clamp(hot.sy - 9, barH + 4, vh - 22) - 4, hw + 12, 20]);
      rel.forEach(function (q) { if (q.vis) label(q.sx, q.sy, nodeText(q), false, 0.9); });
      placed.shift();
      label(hot.sx, hot.sy, txt, true, 1);
    }
  }
  /* A wire from the node of the paragraph being read to the paragraph itself */
  function drawWires(now) {
    if (!wires.length) return;
    ctx.lineWidth = 1;
    wires = wires.filter(function (w) {
      var t = now - w.start; if (t > 1500) return false;
      var n = w.b.node, r = w.b.el.getBoundingClientRect();
      var tx = r.right + 10, ty = clamp(r.top + 14, barH + 6, vh - 6), u = easeOut(clamp(t / 420, 0, 1)), f = clamp(1 - (t - 700) / 800, 0, 1);
      var mx = lerp(n.sx, tx, u), my = lerp(n.sy, ty, u);
      ctx.strokeStyle = rgba(P.teal, 0.8 * f); ctx.beginPath(); ctx.moveTo(n.sx, n.sy); ctx.lineTo(mx, my); ctx.stroke();
      ctx.fillStyle = rgba(P.teal, f); ctx.fillRect(mx - 2, my - 2, 4, 4);
      return true;
    });
  }
  function drawTitleSignal(now) {
    if (!titleSignal) return;
    var t = now - titleSignal.start; if (t > 2100) { titleSignal = null; return; }
    var r = titleEl.getBoundingClientRect(), n = titleSignal.pts.length;
    var hx = post.sx != null ? post.sx : vw * 0.7, hy = post.sy != null ? post.sy : vh * 0.5;
    ctx.lineWidth = 1;
    titleSignal.pts.forEach(function (p, i) {
      var d = (i / n) * 650, u = clamp((t - d) / 520, 0, 1); if (u <= 0) return;
      var px = r.left + p[0], py = r.top + p[1], e = easeOut(u), fw = clamp(1 - (t - d - 520) / 700, 0, 1);
      if (fw > 0) { ctx.strokeStyle = rgba(P.on, 0.2 * fw); ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(lerp(hx, px, e), lerp(hy, py, e)); ctx.stroke(); }
      var dotA = u >= 1 ? clamp(1 - (t - 1250) / 600, 0, 1) : 0;
      if (dotA > 0) { ctx.fillStyle = rgba(P.on, 0.95 * dotA); ctx.fillRect(px - 1.2, py - 1.2, 2.4, 2.4); }
    });
  }
  requestAnimationFrame(frame);
})();
