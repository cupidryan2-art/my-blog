/* Fall '26 look (/fall/). One fixed canvas (#flStage) draws the stage behind the page:
     - the post graph: QLOG → a hub per chapter → its posts → each post's paragraphs (data-frags on the cards);
       it explodes out of the centre on load, breathes, can be hovered (labels), dragged (springs back) and clicked;
     - on scroll the hero window opens to the full screen, the camera flies to each chapter's hub and the page takes
       the chapter's colour; chapter titles are wired up from their hub before they fill in.
   Small canvases in the hero rail are live widgets (cumulative curve, word stream, time spiral).
   Colours come from the CSS variables in _includes/fall/style.html. Everything degrades to a static page. */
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
  var rand = seeded(20261);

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
  if (modeBtn) modeBtn.addEventListener('click', function () {
    var next = effectiveMode() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-mode', next);
    try { sessionStorage.setItem('mode', next); } catch (e) { /* storage blocked: this page only */ }
    readPalette(); labelButtons(); widgetsRedraw();
  });
  if (langBtn) langBtn.addEventListener('click', function () {
    var en = !isEn();
    root.classList.toggle('fl-en', en);
    root.lang = en ? 'en' : 'zh-CN';
    try { localStorage.setItem('qlog-lang', en ? 'en' : 'zh'); } catch (e) { /* this page only */ }
    labelButtons();
  });
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', function () { readPalette(); labelButtons(); widgetsRedraw(); });
  labelButtons();

  /* ---------- data from the page ---------- */
  var cards = Array.prototype.slice.call(document.querySelectorAll('.fl-card[data-url]'));
  var sections = Array.prototype.slice.call(document.querySelectorAll('.fl-ch'));
  var chapters = sections.map(function (s, i) {
    var t = s.querySelector('.fl-ch-title');
    return { i: i, el: s, title: t, zh: (t.querySelector('.zh') || t).textContent.trim(), en: (t.querySelector('.en') || t).textContent.trim(), count: 0 };
  });
  var posts = cards.map(function (c) {
    var frags = [];
    try { frags = JSON.parse(c.getAttribute('data-frags') || '[]'); } catch (e) { frags = []; }
    return { el: c, url: c.getAttribute('data-url'), read: c.getAttribute('data-read'), title: c.getAttribute('data-title'), date: c.getAttribute('data-date'),
      ch: Number(c.getAttribute('data-ch')) - 1, glyph: c.getAttribute('data-glyph') || '·', frags: frags };
  }).filter(function (p) { return p.url && chapters[p.ch]; });
  var latest = posts.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0];

  /* ---------- widgets ---------- */
  var widgets = [];
  function widgetsRedraw() { widgets.forEach(function (w) { w.dirty = true; }); }
  function setupWidget(canvas, draw) {
    var w = { canvas: canvas, ctx: canvas.getContext('2d'), draw: draw, on: false, t0: 0, dirty: true, w: 0, h: 0 };
    widgets.push(w);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { es.forEach(function (e) { w.on = e.isIntersecting; if (w.on && !w.t0) w.t0 = performance.now(); }); }).observe(canvas);
    else { w.on = true; w.t0 = performance.now(); }
  }
  function sizeWidget(w) {
    var r = w.canvas.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    if (r.width < 2 || r.height < 2) return false;
    if (w.w !== r.width || w.h !== r.height) { w.w = r.width; w.h = r.height; w.canvas.width = Math.round(r.width * d); w.canvas.height = Math.round(r.height * d); }
    w.ctx.setTransform(d, 0, 0, d, 0, 0);
    return true;
  }
  var byDate = posts.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var dayMs = 86400000;
  var t0 = byDate.length ? Date.parse(byDate[0].date) : Date.now(), tNow = Date.now();
  Array.prototype.forEach.call(document.querySelectorAll('.fl-widget-canvas'), function (canvas) {
    var kind = canvas.getAttribute('data-widget');
    if (kind === 'curve') setupWidget(canvas, function (x, w, h, t) {
      var pad = 10, n = byDate.length || 1;
      var X = function (d) { return pad + (w - pad * 2) * (d - t0) / Math.max(1, tNow - t0); };
      var Y = function (i) { return h - 8 - (h - 22) * i / n; };
      x.strokeStyle = rgba(P.on, 0.18); x.setLineDash([1, 4]); x.lineWidth = 1;
      for (var g = 1; g < 4; g++) { x.beginPath(); x.moveTo(pad, 8 + (h - 16) * g / 4); x.lineTo(w - pad, 8 + (h - 16) * g / 4); x.stroke(); }
      x.setLineDash([]);
      var pts = [[X(t0), Y(0)]];
      byDate.forEach(function (p, i) { var px = X(Date.parse(p.date)); pts.push([px, Y(i)], [px, Y(i + 1)]); });
      pts.push([X(tNow), Y(n)]);
      var grow = reduce ? 1 : clamp(t / 1800, 0, 1), upto = pts[0][0] + (pts[pts.length - 1][0] - pts[0][0]) * easeOut(grow);
      x.beginPath(); x.moveTo(pts[0][0], h);
      pts.forEach(function (q) { if (q[0] <= upto) x.lineTo(q[0], q[1]); });
      x.lineTo(upto, h); x.closePath();
      var gr = x.createLinearGradient(0, 8, 0, h); gr.addColorStop(0, rgba(P.hub, 0.55)); gr.addColorStop(1, rgba(P.hub, 0.02));
      x.fillStyle = gr; x.fill();
      x.beginPath(); var lastPt = pts[0];
      pts.forEach(function (q, i) { if (q[0] <= upto) { if (i) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); lastPt = q; } });
      x.strokeStyle = rgba(P.on, 0.95); x.lineWidth = 1.4; x.stroke();
      if (grow >= 1) {
        var k = reduce ? pts.length - 1 : Math.floor(((t - 1800) / 90) % pts.length);
        var q = pts[clamp(k, 0, pts.length - 1)];
        x.fillStyle = rgba(P.teal, 0.25); x.beginPath(); x.arc(q[0], q[1], 7, 0, TAU); x.fill();
        x.fillStyle = rgba(P.teal, 1); x.beginPath(); x.arc(q[0], q[1], 2.4, 0, TAU); x.fill();
      } else { x.fillStyle = rgba(P.on, 1); x.beginPath(); x.arc(lastPt[0], lastPt[1], 2.4, 0, TAU); x.fill(); }
    });
    if (kind === 'stream') {
      var chars = (posts.map(function (p) { return p.glyph + p.frags.join(''); }).join('').replace(/[\s.,，。、…:：;；!！?？“”"'（）()《》<>\-—]/g, '') || 'Qlog').split('');
      var parts = [];
      for (var i = 0; i < 70; i++) parts.push({ x: rand(), y: rand(), lane: Math.floor(rand() * 4), v: 0.0012 + rand() * 0.0022, c: chars[Math.floor(rand() * chars.length)] });
      setupWidget(canvas, function (x, w, h, t, dt) {
        var gate = w * 0.5;
        x.strokeStyle = rgba(P.on, 0.5); x.lineWidth = 1; x.beginPath(); x.moveTo(gate, 6); x.lineTo(gate, h - 6); x.stroke();
        var glow = x.createLinearGradient(gate - 14, 0, gate + 14, 0); glow.addColorStop(0, rgba(P.hub, 0)); glow.addColorStop(0.5, rgba(P.hub, 0.35)); glow.addColorStop(1, rgba(P.hub, 0));
        x.fillStyle = glow; x.fillRect(gate - 14, 4, 28, h - 8);
        for (var L = 0; L < 4; L++) { var ly = h * (0.2 + L * 0.2); x.strokeStyle = rgba(P.on, 0.12); x.beginPath(); x.moveTo(gate + 4, ly); x.lineTo(w - 6, ly); x.stroke(); }
        x.font = '9px ' + P.zh; x.textAlign = 'center'; x.textBaseline = 'middle';
        parts.forEach(function (p) {
          if (!reduce) { p.x += p.v * dt * 0.06; if (p.x > 1.02) { p.x = -0.02; p.y = rand(); p.c = chars[Math.floor(rand() * chars.length)]; } }
          var px = p.x * w, laneY = h * (0.2 + p.lane * 0.2), u = clamp((px - gate) / (w * 0.22), 0, 1);
          var py = lerp(6 + p.y * (h - 12), laneY, easeIO(u));
          if (px < gate) { x.fillStyle = rgba(P.on, 0.35 + 0.5 * clamp(px / gate, 0, 1)); x.fillText(p.c, px, py); }
          else { x.strokeStyle = rgba(P.on, 0.55); x.beginPath(); x.moveTo(px - 8, py); x.lineTo(px, py); x.stroke(); x.fillStyle = rgba(P.on, 0.95); x.fillRect(px - 1, py - 1, 2, 2); }
        });
      });
    }
    if (kind === 'spiral') setupWidget(canvas, function (x, w, h, t) {
      var cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 6;
      var y0 = byDate.length ? new Date(byDate[0].date).getFullYear() : 2022, y1 = new Date().getFullYear(), years = Math.max(1, y1 - y0 + 1);
      var rad = function (yr) { return R * (0.28 + 0.72 * (yr - y0 + 0.5) / years); };
      var ang = function (d) { var dd = new Date(d), s0 = Date.UTC(dd.getFullYear(), 0, 1); return -Math.PI / 2 + TAU * (dd - s0) / (365.25 * dayMs); };
      x.lineWidth = 1;
      for (var yr = y0; yr <= y1; yr++) { x.strokeStyle = rgba(P.on, 0.14); x.setLineDash([1, 3]); x.beginPath(); x.arc(cx, cy, rad(yr), 0, TAU); x.stroke(); }
      x.setLineDash([]);
      var sweep = reduce ? 0 : (t / 6000) * TAU;
      var sg = x.createConicGradient ? x.createConicGradient(sweep - Math.PI / 2 - 0.9, cx, cy) : null;
      if (sg) { sg.addColorStop(0, rgba(P.teal, 0)); sg.addColorStop(0.14, rgba(P.teal, 0.28)); sg.addColorStop(0.145, rgba(P.teal, 0)); sg.addColorStop(1, rgba(P.teal, 0)); x.fillStyle = sg; x.beginPath(); x.arc(cx, cy, R, 0, TAU); x.fill(); }
      byDate.forEach(function (p) {
        var d = Date.parse(p.date), a = ang(d), r = rad(new Date(d).getFullYear());
        var px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
        x.fillStyle = rgba(p === latest ? P.spark : P.on, 0.95); x.fillRect(px - 2, py - 2, 4, 4);
      });
      var na = ang(tNow), nr = rad(y1);
      x.strokeStyle = rgba(P.spark, 0.9); x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(na) * nr, cy + Math.sin(na) * nr); x.stroke();
      x.fillStyle = rgba(P.on, 0.9); x.beginPath(); x.arc(cx, cy, 1.6, 0, TAU); x.fill();
    });
  });

  /* ---------- the stage ---------- */
  var stage = document.getElementById('flStage');
  var hero = document.getElementById('fl-hero');
  var win = document.getElementById('flWindow');
  var ctx = stage && stage.getContext ? stage.getContext('2d') : null;
  if (!ctx || !hero || !win || !posts.length) { startWidgetsOnly(); return; }

  var nodes = [], edges = [];
  function addNode(o) { o.x = 0; o.y = 0; o.vx = 0; o.vy = 0; o.ph = rand() * TAU; o.deg = 0; nodes.push(o); return o; }
  function addEdge(a, b, len, k, kind) { a.deg++; b.deg++; edges.push({ a: a, b: b, len: len, k: k, kind: kind }); }
  var core = addNode({ type: 'core', s: 500, born: 0 });
  /* The biggest chapter sits beside the centre; the others ring around it */
  chapters.forEach(function (c, i) {
    var a = -Math.PI / 2 + 0.7 + (i - 1) * TAU / Math.max(1, chapters.length - 1);
    var ax = i === 0 ? -150 : Math.cos(a) * 430, ay = i === 0 ? 10 : Math.sin(a) * 300;
    c.node = addNode({ type: 'hub', ch: i, s: 2400, ax: ax, ay: ay, born: 120 + i * 90, chap: c });
    addEdge(core, c.node, Math.sqrt(ax * ax + ay * ay), 0.02, 'core');
  });
  posts.forEach(function (p, j) {
    var hub = chapters[p.ch].node; chapters[p.ch].count++;
    p.node = addNode({ type: 'post', ch: p.ch, post: p, s: 420, parent: hub, born: 380 + j * 45 + rand() * 200 });
    addEdge(hub, p.node, 110 + rand() * 130, 0.06, 'spoke');
    p.frags.forEach(function (text) {
      var f = addNode({ type: 'frag', ch: p.ch, post: p, text: text, s: 46, parent: p.node, born: 760 + rand() * 1100 });
      addEdge(p.node, f, 28 + rand() * 56, 0.08, 'frag');
      if (rand() < 0.6) edges.push({ a: hub, b: f, len: 0, k: 0, kind: 'ray' });
    });
  });
  /* The order of writing: a thread from the first post to the latest */
  byDate.forEach(function (p, i) { if (i) edges.push({ a: byDate[i - 1].node, b: p.node, len: 0, k: 0, kind: 'thread' }); });
  var N = nodes.length;
  stage.setAttribute('data-nodes', String(N));

  /* Settle the layout once (d3-style many-body + springs + hub anchors), so the intro can fly to it */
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
      var k = (l - e.len) / l * alpha * e.k * 6;
      var bias = e.a.deg / (e.a.deg + e.b.deg);
      e.b.vx -= dx * k * bias; e.b.vy -= dy * k * bias;
      e.a.vx += dx * k * (1 - bias); e.a.vy += dy * k * (1 - bias);
    });
    for (i = 0; i < N; i++) {
      a = nodes[i];
      if (a.type === 'hub') { a.vx += (a.ax - a.x) * 0.08 * alpha; a.vy += (a.ay - a.y) * 0.08 * alpha; }
      if (useHome && a.hx != null) { a.vx += (a.hx - a.x) * 0.03; a.vy += (a.hy - a.y) * 0.03; }
      if (a.type === 'core' || a.fixed) { a.vx = a.vy = 0; if (a.fixed) { a.x = a.fx; a.y = a.fy; } continue; }
      a.vx *= 0.58; a.vy *= 0.58; a.x += a.vx; a.y += a.vy;
    }
  }
  nodes.forEach(function (n) {
    if (n.type === 'hub') { n.x = n.ax; n.y = n.ay; }
    else if (n.type === 'post') { n.x = n.parent.ax + (rand() - 0.5) * 60; n.y = n.parent.ay + (rand() - 0.5) * 60; }
    else if (n.type === 'frag') { n.x = n.parent.x + (rand() - 0.5) * 20; n.y = n.parent.y + (rand() - 0.5) * 20; }
  });
  for (var it = 0, al = 1; it < 340; it++, al *= 0.985) tick(Math.max(al, 0.02), false);
  var B = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  nodes.forEach(function (n) { n.hx = n.x; n.hy = n.y; B.x0 = Math.min(B.x0, n.x); B.y0 = Math.min(B.y0, n.y); B.x1 = Math.max(B.x1, n.x); B.y1 = Math.max(B.y1, n.y); });
  var BW = B.x1 - B.x0 + 60, BH = B.y1 - B.y0 + 60, BX = (B.x0 + B.x1) / 2, BY = (B.y0 + B.y1) / 2;
  var INTRO = reduce ? 0 : 2900;
  var simAlpha = 0, introSettled = false;

  /* ---------- camera, scroll and colour ---------- */
  var vw = 0, vh = 0, dpr = 1;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    vw = window.innerWidth; vh = window.innerHeight;
    stage.width = Math.round(vw * dpr); stage.height = Math.round(vh * dpr);
  }
  resize();
  window.addEventListener('resize', function () { resize(); widgetsRedraw(); });

  function fitCam(r, zoom) { var k = Math.min(r.w / BW, r.h / BH) * (zoom || 1); return { x: BX, y: BY, k: k, sx: r.x + r.w / 2, sy: r.y + r.h / 2 }; }
  function focusCam(i) {
    var hub = chapters[clamp(i, 0, chapters.length - 1)].node, wide = vw >= 1024;
    var base = Math.min(vw / BW, vh / BH);
    return { x: hub.hx, y: hub.hy, k: base * (wide ? 2.1 : 1.7), sx: vw * (wide ? 0.68 : 0.5), sy: vh * (wide ? 0.46 : 0.42) };
  }
  function mixCam(a, b, t) { return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), k: Math.exp(lerp(Math.log(a.k), Math.log(b.k), t)), sx: lerp(a.sx, b.sx, t), sy: lerp(a.sy, b.sy, t) }; }
  var cam = null, state = { open: 0, cur: 0, next: 0, tt: 0, e: 0, page: P.ch[0], panel: { x: 0, y: 0, w: 0, h: 0 } };
  function rectOf(el) { var r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
  function measure() {
    var hr = hero.getBoundingClientRect();
    var open = clamp(-hr.top / Math.max(1, hr.height * 0.82), 0, 1);
    var cur = 0, tt = 0, line = vh * 0.5;
    for (var i = 0; i < chapters.length; i++) if (chapters[i].el.getBoundingClientRect().top <= line) cur = i;
    var nx = chapters[cur + 1];
    if (nx) tt = clamp(1 - (nx.el.getBoundingClientRect().top - vh * 0.18) / (vh * 0.6), 0, 1);
    state.open = open; state.cur = cur; state.next = nx ? cur + 1 : cur; state.tt = tt;
    var wr = rectOf(win), e = easeIO(open);
    state.panel = { x: lerp(wr.x, 0, e), y: lerp(wr.y, 0, e), w: lerp(wr.w, vw, e), h: lerp(wr.h, vh, e) };
    state.e = e;
    var target = open < 1 ? mixCam(fitCam(wr, 1.12), focusCam(0), e) : mixCam(focusCam(cur), focusCam(state.next), easeIO(tt));
    state.page = open < 1 ? P.ch[0] : mixc(P.ch[cur % 5], P.ch[state.next % 5], easeIO(tt));
    return target;
  }
  var lastPage = '';
  function applyPage() {
    var s = 'rgb(' + Math.round(state.page[0]) + ',' + Math.round(state.page[1]) + ',' + Math.round(state.page[2]) + ')';
    if (s !== lastPage) { lastPage = s; root.style.setProperty('--fl-page', s); }
  }

  /* ---------- interaction ---------- */
  var hover = null, cardHover = null, drag = null;
  function toScreen(n) { return { x: (n.x - cam.x) * cam.k + cam.sx, y: (n.y - cam.y) * cam.k + cam.sy }; }
  function toWorld(x, y) { return { x: (x - cam.sx) / cam.k + cam.x, y: (y - cam.sy) / cam.k + cam.y }; }
  function inPanel(x, y) { var r = state.panel; return state.open >= 1 || (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); }
  function hit(x, y) {
    if (!cam || !inPanel(x, y)) return null;
    var best = null, bd = 1e9;
    for (var i = 0; i < N; i++) {
      var n = nodes[i]; if (n.type === 'core' || !n.vis || n.alpha < 0.3) continue;
      var s = toScreen(n), dx = s.x - x, dy = s.y - y, d = Math.sqrt(dx * dx + dy * dy);
      var rad = n.type === 'frag' ? 7 : 13, score = d - (n.type === 'frag' ? 0 : 5);
      if (d < rad && score < bd) { bd = score; best = n; }
    }
    return best;
  }
  function openNode(n) {
    if (!n) return;
    if (n.type === 'hub') { chapters[n.ch].el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); return; }
    if (n.post) leave(n.post.read || n.post.url, n.type === 'frag' ? n.parent : n);
  }
  /* Opening a post: the camera dives into its node while the page fades, then the Fall reading page loads */
  var leaving = null;
  function leave(url, n) {
    if (reduce || !n || !cam) { window.location.href = url; return; }
    leaving = { node: n, url: url, start: performance.now() };
    root.classList.add('fl-leaving');
  }
  window.addEventListener('pageshow', function (e) { if (e.persisted) { leaving = null; root.classList.remove('fl-leaving'); } });
  stage.addEventListener('pointermove', function (ev) {
    if (drag) {
      if (drag.touch) return;
      var w = toWorld(ev.clientX, ev.clientY); drag.node.fx = w.x; drag.node.fy = w.y;
      drag.moved += Math.abs(ev.movementX || 0) + Math.abs(ev.movementY || 0); simAlpha = Math.max(simAlpha, 0.3); return;
    }
    hover = hit(ev.clientX, ev.clientY);
    stage.style.cursor = hover ? (hover.type === 'frag' ? 'pointer' : 'grab') : '';
  });
  stage.addEventListener('pointerleave', function () { if (!drag) { hover = null; stage.style.cursor = ''; } });
  stage.addEventListener('pointerdown', function (ev) {
    var n = hit(ev.clientX, ev.clientY);
    if (!n) return;
    if (ev.pointerType === 'touch') { drag = { node: n, moved: 0, touch: true }; hover = n; return; }
    ev.preventDefault();
    var w = toWorld(ev.clientX, ev.clientY);
    n.fixed = true; n.fx = w.x; n.fy = w.y; drag = { node: n, moved: 0 };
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
  posts.forEach(function (p) {
    var link = p.el.querySelector('.fl-card-title a');
    if (link) link.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault(); leave(link.href, p.node);
    });
    p.el.addEventListener('mouseenter', function () { cardHover = p.node; });
    p.el.addEventListener('mouseleave', function () { if (cardHover === p.node) cardHover = null; });
  });
  /* Test hook: where a post's node is on screen right now */
  window.QlogFall = { nodes: N, nodeAt: function (url) { var p = posts.filter(function (q) { return q.url === url; })[0]; if (!p || !cam) return null; var s = toScreen(p.node); return { x: s.x, y: s.y }; } };

  /* ---------- chapter titles: wired from their hub, then filled ---------- */
  var signals = [];
  function samplePoints(title) {
    var span = isEn() ? title.querySelector('.en') : title.querySelector('.zh');
    if (!span) return [];
    var r = span.getBoundingClientRect(), cs = getComputedStyle(span), tr = title.getBoundingClientRect();
    var w = Math.ceil(r.width), h = Math.ceil(tr.height), fs = parseFloat(cs.fontSize);
    if (w < 4 || h < 4 || h > fs * 1.6) return [];
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d');
    x.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    try { x.letterSpacing = cs.letterSpacing; } catch (e) { /* older canvas */ }
    var text = span.textContent.trim(), m = x.measureText(text);
    var asc = m.fontBoundingBoxAscent || fs * 0.8, desc = m.fontBoundingBoxDescent || fs * 0.22;
    x.setTransform(m.width ? w / m.width : 1, 0, 0, 1, 0, 0);
    x.fillStyle = '#fff'; x.fillText(text, 0, (h - (asc + desc)) / 2 + asc);
    var data = x.getImageData(0, 0, w, h).data, pts = [], step = Math.max(3, Math.round(fs / 16));
    for (var yy = 0; yy < h; yy += step) for (var xx = 0; xx < w; xx += step) if (data[(yy * w + xx) * 4 + 3] > 150) pts.push([xx + r.left - tr.left, yy]);
    for (var i = pts.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), tmp = pts[i]; pts[i] = pts[j]; pts[j] = tmp; }
    pts = pts.slice(0, 120);
    pts.sort(function (a, b) { return a[0] - b[0]; });
    return pts;
  }
  function light(title) { title.classList.add('is-lit'); }
  if ('IntersectionObserver' in window) {
    var tio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        var t = e.target; tio.unobserve(t);
        if (reduce) { light(t); return; }
        var ch = chapters.filter(function (c) { return c.title === t; })[0];
        var pts = samplePoints(t);
        if (!pts.length) { light(t); return; }
        signals.push({ title: t, ch: ch, pts: pts, start: performance.now() });
        setTimeout(function () { light(t); }, 1250);
      });
    }, { threshold: 0.6 });
    chapters.forEach(function (c) { tio.observe(c.title); });
  } else chapters.forEach(function (c) { light(c.title); });

  /* ---------- contents: the chapter in view ---------- */
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.fl-toc a[data-ch]'));
  var lastCur = -2;
  function markToc() {
    var cur = state.open < 0.5 ? -1 : state.cur;
    if (cur === lastCur) return; lastCur = cur;
    tocLinks.forEach(function (a, i) { var on = i === cur; a.classList.toggle('is-current', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  }

  /* ---------- drawing ---------- */
  var start = performance.now(), last = start, frames = 0;
  var placed = [];
  function label(x, y, text, strong, alpha) {
    ctx.font = (strong ? '500 ' : '400 ') + '11px ' + P.mono;
    var w = ctx.measureText(text).width;
    var lx = clamp(x + 10, 4, vw - w - 14), ly = clamp(y - 9, 4, vh - 22);
    var box = [lx - 6, ly - 4, w + 12, 20];
    var clash = placed.some(function (b) { return box[0] < b[0] + b[2] && b[0] < box[0] + box[2] && box[1] < b[1] + b[3] && b[1] < box[1] + box[3]; });
    if (clash && !strong) return;
    placed.push(box);
    ctx.fillStyle = strong ? rgba(P.ch[0], 0.96 * alpha) : rgba(P.panel, 0.7 * alpha);
    ctx.fillRect(lx - 5, ly - 3, w + 10, 18);
    if (strong) { ctx.strokeStyle = rgba(P.on, 0.5 * alpha); ctx.strokeRect(lx - 5.5, ly - 3.5, w + 11, 19); }
    ctx.fillStyle = rgba(P.on, (strong ? 1 : 0.78) * alpha); ctx.textBaseline = 'top'; ctx.fillText(text, lx, ly);
  }
  function frame(now) {
    var dt = Math.min(64, now - last); last = now; frames++;
    var t = now - start;
    var target = measure();
    if (leaving) {
      var u = clamp((now - leaving.start) / 420, 0, 1), ln = leaving.node;
      target = { x: lerp(target.x, ln.x, easeOut(u)), y: lerp(target.y, ln.y, easeOut(u)), k: target.k * (1 + 3 * easeIO(u)), sx: target.sx, sy: target.sy };
      if (u >= 1 && !leaving.gone) { leaving.gone = true; window.location.href = leaving.url; }
    }
    cam = cam && !reduce ? mixCam(cam, target, leaving ? 0.25 : state.open < 1 ? 0.5 : 0.09) : target;
    applyPage(); markToc();

    /* intro: nodes fly out of their parents; then a light live simulation for dragging */
    if (t <= INTRO) {
      nodes.forEach(function (n) {
        var p = clamp((t - n.born) / 950, 0, 1); n.grow = p; n.vis = p > 0;
        var par = n.parent || core, e = easeBack(p);
        var root0 = !n.parent;
        var px = root0 ? 0 : par.x, py = root0 ? 0 : par.y, phx = root0 ? 0 : par.hx, phy = root0 ? 0 : par.hy;
        n.x = px + (n.hx - phx) * e; n.y = py + (n.hy - phy) * e;
      });
    } else {
      if (!introSettled) { introSettled = true; nodes.forEach(function (n) { n.grow = 1; n.vis = true; n.x = n.hx; n.y = n.hy; }); }
      if (drag || simAlpha > 0.004) { tick(Math.max(simAlpha, 0.02), true); simAlpha *= 0.97; }
    }
    var hot = hover || cardHover;
    var focusHub = hot ? hot.ch : (state.open >= 1 ? state.cur : Math.floor(t / 3400) % chapters.length);
    var spot = state.open >= 1 || hot ? 1 : 0.5 + 0.5 * Math.sin(((t % 3400) / 3400) * Math.PI);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = rgba(state.page, 1); ctx.fillRect(0, 0, vw, vh);
    var R = state.panel, e = state.e;
    ctx.save();
    if (e < 1) { ctx.fillStyle = rgba(mixc(P.panel, state.page, e), 1); ctx.fillRect(R.x, R.y, R.w, R.h); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip(); }
    if (R.y + R.h > 0 && R.y < vh) drawGraph(t, focusHub, spot, hot);
    ctx.restore();
    drawSignals(now);
    if (leaving) { ctx.fillStyle = rgba(P.panel, 0.85 * clamp((now - leaving.start) / 420, 0, 1)); ctx.fillRect(0, 0, vw, vh); }
    stage.setAttribute('data-frames', String(frames));

    widgets.forEach(function (w) {
      if (!w.on && !w.dirty) return;
      if (reduce && !w.dirty) return;
      if (!sizeWidget(w)) return;
      w.ctx.clearRect(0, 0, w.w, w.h);
      w.draw(w.ctx, w.w, w.h, w.t0 ? now - w.t0 : 0, dt);
      w.dirty = false;
    });
    requestAnimationFrame(frame);
  }

  function drawGraph(t, focusHub, spot, hot) {
    var cur = state.cur, nx = state.next, tt = state.tt, fade = state.e;
    var z = clamp(cam.k / Math.min(vw / BW, vh / BH), 0.6, 2.2), zf = clamp(Math.sqrt(z), 0.8, 1.5);
    var i, n, s;
    for (i = 0; i < N; i++) {
      n = nodes[i];
      var w = n.type === 'core' ? 0.6 : (n.ch === cur ? 1 - tt : 0) + (n.ch === nx && nx !== cur ? tt : 0);
      n.alpha = lerp(1, 0.14 + 0.86 * w, fade) * (n.vis ? 1 : 0);
      var br = reduce || n.type === 'core' || (drag && n === drag.node) ? 0 : 1.6;
      s = toScreen(n); n.sx = s.x + Math.sin(t / 1500 + n.ph) * br; n.sy = s.y + Math.cos(t / 1700 + n.ph) * br;
    }
    ctx.lineWidth = 1;
    /* edges */
    edges.forEach(function (ed) {
      var a = ed.a, b = ed.b; if (!a.vis || !b.vis) return;
      var al = Math.min(a.alpha, b.alpha); if (al < 0.02) return;
      if (ed.kind === 'thread') {
        ctx.setLineDash([1, 6]); ctx.lineCap = 'round'; ctx.strokeStyle = rgba(P.spark, 0.45 * al); ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'butt'; return;
      }
      if (ed.kind === 'core') {
        ctx.setLineDash([2, 5]); ctx.strokeStyle = rgba(P.on, 0.16 * al); ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke(); ctx.setLineDash([]); return;
      }
      var related = hot && (b === hot || a === hot || (hot.post && b.post === hot.post && ed.kind === 'frag'));
      var col = b.ch === focusHub ? mixc(P.hub, P.teal, spot) : P.hub;
      if (ed.kind === 'spoke' || ed.kind === 'ray') {
        var g = ctx.createLinearGradient(a.sx, a.sy, b.sx, b.sy);
        var base = ed.kind === 'ray' ? 0.3 : 0.85;
        g.addColorStop(0, rgba(col, base * al)); g.addColorStop(1, rgba(col, (ed.kind === 'ray' ? 0.04 : 0.25) * al));
        ctx.strokeStyle = related ? rgba(P.on, 0.9 * al) : g;
      } else ctx.strokeStyle = related ? rgba(P.on, 0.7 * al) : rgba(P.frag, 0.3 * al);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    });
    /* glow on the spotlight hub */
    var fh = chapters[focusHub] && chapters[focusHub].node;
    if (fh && fh.vis) {
      ctx.globalCompositeOperation = 'lighter';
      var gg = ctx.createRadialGradient(fh.sx, fh.sy, 0, fh.sx, fh.sy, 46 * zf);
      gg.addColorStop(0, rgba(P.teal, 0.45 * spot * fh.alpha)); gg.addColorStop(1, rgba(P.teal, 0));
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(fh.sx, fh.sy, 46 * zf, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    /* nodes */
    for (i = 0; i < N; i++) {
      n = nodes[i]; if (!n.vis || n.alpha < 0.02) continue;
      var a = n.alpha, g2 = easeOut(n.grow == null ? 1 : n.grow);
      if (n.type === 'frag') {
        ctx.fillStyle = rgba(n === hot ? P.on : P.frag, (n === hot ? 1 : 0.85) * a);
        ctx.beginPath(); ctx.arc(n.sx, n.sy, (n === hot ? 3.2 : 1.7) * zf * g2, 0, TAU); ctx.fill();
      } else if (n.type === 'post') {
        var big = 1 + 2.2 * (1 - g2), sz = 14 * zf * big * (n === hot ? 1.35 : 1);
        ctx.fillStyle = rgba(P.panel, 0.92 * a); ctx.fillRect(n.sx - sz / 2, n.sy - sz / 2, sz, sz);
        ctx.strokeStyle = rgba(n.post === latest ? P.spark : P.on, 0.95 * a); ctx.strokeRect(n.sx - sz / 2 + 0.5, n.sy - sz / 2 + 0.5, sz - 1, sz - 1);
        ctx.fillStyle = rgba(P.on, a); ctx.font = Math.round(sz * 0.62) + 'px ' + P.zh; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(n.post.glyph, n.sx, n.sy + sz * 0.04); ctx.textAlign = 'start';
        if (n.post === latest && !reduce) {
          var pr = (t % 2400) / 2400; ctx.strokeStyle = rgba(P.spark, (1 - pr) * 0.8 * a); ctx.strokeRect(n.sx - sz / 2 - pr * 14, n.sy - sz / 2 - pr * 14, sz + pr * 28, sz + pr * 28);
        }
      } else if (n.type === 'hub') {
        var hs = 7 * zf;
        ctx.fillStyle = rgba(n.ch === focusHub ? mixc(P.hub, P.teal, spot) : P.hub, a); ctx.fillRect(n.sx - hs / 2, n.sy - hs / 2, hs, hs);
        ctx.font = '500 ' + Math.round(11 * zf) + 'px ' + P.mono; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = rgba(P.on, a);
        var name = isEn() ? n.chap.en : n.chap.zh; ctx.fillText(name, n.sx + 9, n.sy - 6);
        var nw = ctx.measureText(name).width; ctx.font = Math.round(8 * zf) + 'px ' + P.mono; ctx.fillStyle = rgba(P.on, 0.65 * a);
        ctx.fillText(String(n.chap.count), n.sx + 12 + nw, n.sy - 12 * zf);
      } else {
        ctx.strokeStyle = rgba(P.on, 0.75 * a); ctx.beginPath(); ctx.arc(n.sx, n.sy, 4.5, 0, TAU); ctx.stroke();
      }
    }
    /* labels: the node under the pointer, and the nodes related to it */
    if (hot && hot.vis) {
      placed = [];
      var rel = [];
      if (hot.type === 'hub') rel = posts.filter(function (p) { return p.ch === hot.ch; }).map(function (p) { return p.node; });
      else if (hot.type === 'post') rel = nodes.filter(function (q) { return q.parent === hot; });
      else if (hot.type === 'frag') rel = [hot.parent].concat(nodes.filter(function (q) { return q.parent === hot.parent && q !== hot; }).slice(0, 6));
      var txt = hot.type === 'hub' ? (isEn() ? hot.chap.en : hot.chap.zh) + '  ' + hot.chap.count : hot.type === 'post' ? hot.post.title : hot.text;
      ctx.font = '500 11px ' + P.mono;
      var hw = ctx.measureText(txt).width, hx = clamp(hot.sx + 10, 4, vw - hw - 14), hy = clamp(hot.sy - 9, 4, vh - 22);
      placed.push([hx - 6, hy - 4, hw + 12, 20]);
      rel.forEach(function (q) { if (q.vis) label(q.sx, q.sy, q.type === 'post' ? q.post.title : q.text, false, 0.9); });
      placed.shift();
      label(hot.sx, hot.sy, txt, true, 1);
    }
  }
  function drawSignals(now) {
    if (!signals.length) return;
    ctx.lineWidth = 1;
    signals = signals.filter(function (sg) {
      var t = now - sg.start; if (t > 2000) return false;
      var r = sg.title.getBoundingClientRect(), hub = sg.ch && sg.ch.node;
      var hx = hub && hub.sx != null ? hub.sx : vw * 0.7, hy = hub && hub.sy != null ? hub.sy : vh * 0.4;
      var n = sg.pts.length;
      sg.pts.forEach(function (p, i) {
        var d = (i / n) * 650, u = clamp((t - d) / 520, 0, 1); if (u <= 0) return;
        var px = r.left + p[0], py = r.top + p[1], e = easeOut(u);
        var fadeW = clamp(1 - (t - d - 520) / 700, 0, 1);
        if (fadeW > 0) { ctx.strokeStyle = rgba(P.on, 0.22 * fadeW); ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(lerp(hx, px, e), lerp(hy, py, e)); ctx.stroke(); }
        var dotA = u >= 1 ? clamp(1 - (t - 1250) / 600, 0, 1) : 0;
        if (dotA > 0) { ctx.fillStyle = rgba(P.on, 0.95 * dotA); ctx.fillRect(px - 1.2, py - 1.2, 2.4, 2.4); }
      });
      return true;
    });
  }

  function startWidgetsOnly() {
    function loop(now) {
      widgets.forEach(function (w) { if ((w.on || w.dirty) && sizeWidget(w)) { w.ctx.clearRect(0, 0, w.w, w.h); w.draw(w.ctx, w.w, w.h, w.t0 ? now - w.t0 : 0, 16); w.dirty = false; } });
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(frame);
})();
