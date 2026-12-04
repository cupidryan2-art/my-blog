/* Spring edition: the living canvas behind the cover, the chapter covers and each post's opening.
   One fixed WebGL2 canvas. Every scene is a painting taken apart into tens of thousands of dabs
   (position + depth + colour) over a soft underpainting; the dabs drift and shimmer, shift with depth,
   the pointer leaves a wake in them like a hand through water, and scrolling from one cover to the next
   pulls them into streaks while they re-form as the next painting. On the home cover a ring of lettering
   turns inside the scene and is hidden by whatever stands in front of it.
   Scenes: "meadow", "dawn", "night" are drawn by code; "photo" samples an image (data-sp-src).
   Kept smooth on purpose: the paintings are made off the main thread (a worker), each lives in its own
   GPU buffer so changing scene uploads nothing, dabs are instanced quads (a streak costs its own area,
   not a square of its length), and everything driven by scroll or pointer eases towards its target.
   Without WebGL2 nothing here runs and the CSS fallback (gradient + arched title) stays. */
(function () {
  'use strict';
  var root = document.documentElement;
  var canvas = document.getElementById('spCanvas');
  var wins = [].slice.call(document.querySelectorAll('[data-sp-scene]'));
  if (!canvas || !wins.length) { root.classList.remove('sp-gl'); return; }
  var gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  if (!gl) { root.classList.remove('sp-gl'); return; }
  var still = window.matchMedia('(prefers-reduced-motion: reduce)');
  var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  var TAU = Math.PI * 2;

  function isDark() {
    var m = root.getAttribute('data-mode');
    if (m === 'dark') return true;
    if (m === 'light') return false;
    return darkQuery.matches;
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  /* ---------- the painters ----------
     kit() is self-contained (it reads nothing outside itself): its source is handed to a worker, and it is
     only called here if a worker cannot start. It returns build(kind, n, aspect, dark, photo) ->
     { data: n * 7 floats (u, v, depth, r, g, b, size), back: the underpainting, 64 x 40 RGBA }. */
  function kit() {
  /* ---------- small maths ---------- */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(x, y) { var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); }
  function vnoise(x, y) {
    var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    var a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y) { return (vnoise(x, y) * 0.5 + vnoise(x * 2.03, y * 2.03) * 0.25 + vnoise(x * 4.1, y * 4.1) * 0.125 + vnoise(x * 8.2, y * 8.2) * 0.0625) / 0.9375; }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function hex(h) { return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]; }
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function mul3(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
  function pal(list) { return list.map(hex); }

  /* ---------- scene painters: fill pos (u, v, depth), col, size ---------- */
  // u spans [-A, A] (A = viewport aspect), v spans [-1, 1], depth 0 = nearest, 1 = farthest.
  function Brush(n) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n);
  }
  Brush.prototype.dab = function (u, v, d, c, s) {
    var i = this.i; if (i >= this.n) return;
    this.pos[i * 3] = u; this.pos[i * 3 + 1] = v; this.pos[i * 3 + 2] = clamp(d, 0.02, 0.98);
    this.col[i * 3] = clamp(c[0], 0, 1); this.col[i * 3 + 1] = clamp(c[1], 0, 1); this.col[i * 3 + 2] = clamp(c[2], 0, 1);
    this.size[i] = s; this.i = i + 1;
  };

  // A tree: a leaning trunk, a few boughs, and airy clumps of leaf and blossom at their ends.
  function tree(B, R, count, x, y0, h, s, d, P, bloom) {
    var seed = R() * 10, k, j, boughs = [], clumps = [], nBough = 3 + Math.floor(R() * 3);
    function trunkX(t) { return x + (0.06 * Math.sin(t * 2.2 + seed) + 0.03 * (t - 0.5)) * s; }
    for (j = 0; j < nBough; j++) {
      var t0 = 0.42 + R() * 0.45, dir = (j % 2 ? 1 : -1) * (0.5 + R() * 0.6), len = (0.12 + R() * 0.16) * s;
      boughs.push([trunkX(t0), y0 + t0 * h, dir * len, len * (0.5 + R() * 0.5)]);
      clumps.push([trunkX(t0) + dir * len, y0 + t0 * h + len * 0.7, (0.06 + R() * 0.07) * s]);
      clumps.push([trunkX(t0) + dir * len * 0.55, y0 + t0 * h + len * 0.5, (0.045 + R() * 0.05) * s]);
    }
    for (j = 0; j < 4; j++) clumps.push([trunkX(1) + (R() - 0.5) * 0.2 * s, y0 + h * (0.86 + R() * 0.2), (0.06 + R() * 0.08) * s]);
    for (j = 0; j < 5; j++) { var tt = 0.3 + R() * 0.6; clumps.push([trunkX(tt) + (R() - 0.5) * 0.09 * s, y0 + tt * h, (0.03 + R() * 0.035) * s]); }
    for (k = 0; k < count; k++) {
      var pick = R();
      if (pick < 0.2) {
        var t = Math.pow(R(), 0.85), w = 0.03 * (1 - t * 0.62) * s, side = R();
        B.dab(trunkX(t) + (side - 0.5) * 2 * w, y0 + t * h, d + (R() - 0.5) * 0.02,
          side > 0.72 ? P.trunk[1] : (R() < 0.22 ? P.trunk[2] : P.trunk[0]), 2.6);
      } else if (pick < 0.27) {
        var bo = boughs[Math.floor(R() * nBough)], tb = R();
        B.dab(bo[0] + bo[2] * tb + (R() - 0.5) * 0.008, bo[1] + bo[3] * tb * tb + (R() - 0.5) * 0.008, d + (R() - 0.5) * 0.03, R() < 0.3 ? P.trunk[1] : P.trunk[0], 2.2);
      } else {
        var c0 = clumps[Math.floor(R() * clumps.length)];
        var loose = R() < 0.14 ? 2.1 : 1;
        var gx = (R() + R() + R() - 1.5) * loose, gy = (R() + R() + R() - 1.5) * loose;
        var lit = clamp(0.5 + gx * 0.3 + gy * 0.5 + (R() - 0.5) * 0.6, 0, 1);
        var c = lit > 0.64 ? P.leaf[2] : lit > 0.3 ? P.leaf[1] : P.leaf[0], size = 2.5;
        if (R() < bloom) { c = P.bloom[Math.floor(R() * P.bloom.length)]; size = 2.9; }
        B.dab(c0[0] + gx * c0[2] * 1.25, c0[1] + gy * c0[2] * 0.9, d + (R() - 0.5) * 0.08, mul3(c, 0.8 + R() * 0.32), size);
      }
    }
  }

  function paintMeadow(B, A, dark) {
    var R = rng(20260321), n = B.n, W = A * 1.12, k, u, v, c;
    var P = dark ? {
      sky: pal(['#262040', '#5a4c80', '#9d86c4']), glow: pal(['#e9b4e4', '#fff0fb']), far: pal(['#35463f', '#4d4868']),
      grass: pal(['#0d2412', '#1d5a22', '#44902f', '#8ccb4f']), flower: pal(['#f6b9e0', '#ffffff', '#f3e37c', '#c98be0']),
      trunk: pal(['#17231a', '#4c5a3c', '#2f5a2a']), leaf: pal(['#245c27', '#4b9a3b', '#94cf5e']), bloom: pal(['#f4b8de', '#ffffff', '#e08fcb']),
      mote: pal(['#ffffff', '#f9cfee', '#d9f2b4']), floor: 0.5
    } : {
      sky: pal(['#8f7fcf', '#b9a6e6', '#e9d3f0']), glow: pal(['#ffd9ee', '#fffaf2']), far: pal(['#7fa58f', '#9d90c6']),
      grass: pal(['#2c6b2a', '#4d9a3c', '#83c257', '#c9e58c']), flower: pal(['#ff9fd0', '#ffffff', '#ffe36e', '#b98ce8']),
      trunk: pal(['#3e332f', '#7a6a55', '#4f7a3e']), leaf: pal(['#3a8636', '#68b04b', '#aadb6c']), bloom: pal(['#ffc4e4', '#ffffff', '#f48cc4']),
      mote: pal(['#ffe4f4', '#ffc9e6', '#e9f7b8']), floor: 0.8
    };
    function hill(x) { return -0.3 + 0.1 * Math.sin(x * 1.3 + 0.6) + 0.045 * Math.sin(x * 3.1 + 2.0); }
    // sky
    var nSky = Math.floor(n * 0.27);
    for (k = 0; k < nSky; k++) {
      u = (R() * 2 - 1) * W; var h0 = hill(u) - 0.06; v = h0 + R() * (1.08 - h0);
      var cloud = fbm(u * 1.1 + 3, v * 1.9 + 7);
      var gx = (u - 0.3 * A) / (0.62 * A), gy = (v - 0.48) / 0.5, glow = Math.exp(-(gx * gx + gy * gy));
      c = mix3(P.sky[0], P.sky[1], smooth(0.25, 0.7, cloud));
      c = mix3(c, P.sky[2], smooth(0.5, 0.85, cloud) * 0.7);
      c = mix3(c, P.glow[0], clamp(glow * (0.55 + cloud * 0.7), 0, 1));
      c = mix3(c, P.glow[1], Math.pow(glow, 2.2) * smooth(0.3, 0.75, cloud));
      c = mul3(c, 1 - 0.38 * smooth(0.45, 1.05, Math.abs(u) / A) - (dark ? 0.12 : 0.04) * smooth(0.5, 1, v));
      B.dab(u, v, 0.86 + R() * 0.12, c, 4.0);
    }
    // far tree line
    var nFar = Math.floor(n * 0.07);
    for (k = 0; k < nFar; k++) {
      u = (R() * 2 - 1) * W; var top = 0.07 + 0.2 * Math.pow(fbm(u * 2.4 + 11, 0.5), 1.5);
      B.dab(u, hill(u) - 0.04 + R() * top, 0.74 + R() * 0.07, mix3(P.far[0], P.far[1], R()), 3.2);
    }
    // meadow
    var nGround = Math.floor(n * 0.26);
    for (k = 0; k < nGround; k++) {
      u = (R() * 2 - 1) * W; var t = Math.pow(R(), 0.8); v = -1.06 + t * (hill(u) + 1.06);
      var shade = fbm(u * 2.1 + 5, v * 4.2 + 2);
      var px = (u - 0.42 * A) / (0.55 * A), py = (v + 0.5) / 0.26, patch = Math.exp(-(px * px + py * py));
      c = mix3(P.grass[0], P.grass[1], smooth(0.2, 0.6, shade));
      c = mix3(c, P.grass[2], clamp(patch * 0.85 + smooth(0.55, 0.8, shade) * 0.5, 0, 1));
      if (shade > 0.7 || R() < patch * 0.2) c = mix3(c, P.grass[3], 0.7);
      c = mul3(c, P.floor + (1 - P.floor) * t + patch * 0.25);
      var size = 3.0 + (1 - t) * 0.8;
      if (R() < 0.06) { c = P.flower[Math.floor(R() * P.flower.length)]; size = 3.8; }
      B.dab(u, v, 0.06 + t * 0.66, c, size);
    }
    // trees, nearer ones rooted lower
    // x (in aspects), depth, height, girth, share of blossom
    var spots = A > 0.78
      ? [[-0.86, 0.2, 1.75, 1.45, 0.1], [-0.56, 0.64, 1.0, 0.8, 0.55], [-0.27, 0.42, 1.35, 1.05, 0.14], [0.06, 0.3, 1.6, 1.3, 0.3],
         [0.27, 0.68, 0.95, 0.72, 0.12], [0.55, 0.56, 1.2, 0.95, 0.6], [0.9, 0.22, 1.8, 1.5, 0.16]]
      : [[-0.9, 0.24, 1.7, 1.0, 0.14], [-0.28, 0.64, 1.05, 0.66, 0.55], [0.34, 0.33, 1.55, 0.9, 0.3], [0.95, 0.58, 1.2, 0.7, 0.15]];
    var nTrees = Math.floor(n * 0.37), weight = 0;
    spots.forEach(function (sp) { weight += sp[3]; });
    spots.forEach(function (sp) {
      var x = sp[0] * A, d = sp[1];
      tree(B, R, Math.floor(nTrees * sp[3] / weight), x, hill(x) - 0.02 - (0.5 - d) * 0.55, sp[2], sp[3], d, P, sp[4]);
    });
    // drifting pollen
    while (B.i < n) B.dab((R() * 2 - 1) * W, -0.7 + R() * 1.6, 0.08 + R() * 0.75, P.mote[Math.floor(R() * 3)], R() < 0.15 ? 3.0 : 1.7);
  }

  function paintDawn(B, A, dark) {
    var R = rng(4107), n = B.n, W = A * 1.12, k, u, v, c;
    var P = dark ? {
      sky: pal(['#231c44', '#5a356b', '#b65f6a', '#f0a868']), sun: pal(['#ffd7a0', '#fff6dc']),
      ridge: pal(['#4a2f5c', '#2f2146', '#170f29']), grass: pal(['#120c1f', '#2a1c3a', '#c98a5a']), leaf: pal(['#120d20', '#241838', '#f0b27a'])
    } : {
      sky: pal(['#b9b4ea', '#e6bfe0', '#f9c9b8', '#ffe2b0']), sun: pal(['#fff0c8', '#ffffff']),
      ridge: pal(['#b79fd6', '#8f7fc0', '#5f5796']), grass: pal(['#4b4a86', '#6f66a8', '#ffcf9a']), leaf: pal(['#3b3a72', '#5d589a', '#ffd9a8'])
    };
    var sx = 0.28 * A, sy = -0.12;
    function ridge(j, x) { return [-0.02, -0.22, -0.46][j] + [0.2, 0.16, 0.12][j] * (fbm(x * [0.9, 1.4, 2.0][j] + j * 9.3, j * 3.1) - 0.5) * 2; }
    var nSky = Math.floor(n * 0.42);
    for (k = 0; k < nSky; k++) {
      u = (R() * 2 - 1) * W; v = -0.3 + R() * 1.38;
      var band = fbm(u * 0.7 + 2, v * 5.5 + 4), t = smooth(-0.25, 0.95, v + (band - 0.5) * 0.25);
      c = t < 0.33 ? mix3(P.sky[3], P.sky[2], t / 0.33) : t < 0.66 ? mix3(P.sky[2], P.sky[1], (t - 0.33) / 0.33) : mix3(P.sky[1], P.sky[0], (t - 0.66) / 0.34);
      var dx = (u - sx) / 0.2, dy = (v - sy) / 0.2, r2 = dx * dx + dy * dy;
      c = mix3(c, P.sun[0], Math.exp(-r2 * 0.22) * 0.75);
      if (r2 < 1) c = mix3(P.sun[0], P.sun[1], 1 - r2);
      c = mix3(c, P.sun[1], smooth(0.62, 0.9, band) * 0.25);
      B.dab(u, v, 0.86 + R() * 0.12, c, 3.6);
    }
    var nRidge = Math.floor(n * 0.36);
    for (k = 0; k < nRidge; k++) {
      var j = Math.floor(R() * 3); u = (R() * 2 - 1) * W;
      var top = ridge(j, u), bottom = j < 2 ? ridge(j + 1, u) - 0.04 : -1.06; v = bottom + Math.pow(R(), 0.7) * (top - bottom);
      var rim = Math.exp(-(top - v) * 26) * Math.exp(-Math.pow((u - sx) / (0.7 * A), 2));
      c = mix3(P.ridge[j], P.ridge[Math.min(2, j + 1)], smooth(0, 0.35, top - v));
      c = mix3(c, P.sun[0], rim * 0.75);
      B.dab(u, v, [0.72, 0.5, 0.26][j] + R() * 0.08, mul3(c, 0.85 + R() * 0.3), 3.0 + j * 0.3);
    }
    // a single tree on the middle ridge, lit from behind
    var tx = -0.36 * A, ty = ridge(1, tx) - 0.03, nTree = Math.floor(n * 0.13);
    for (k = 0; k < nTree; k++) {
      if (R() < 0.2) { var t2 = R(); B.dab(tx + 0.03 * Math.sin(t2 * 2.4) + (R() - 0.5) * 0.03 * (1 - t2 * 0.5), ty + t2 * 0.42, 0.47, P.leaf[0], 2.6); continue; }
      var gx = (R() + R() + R() - 1.5), gy = (R() + R() + R() - 1.5);
      var edge = Math.sqrt(gx * gx + gy * gy), lit = smooth(0.55, 1.1, edge) * smooth(-0.6, 0.6, gx);
      c = lit > 0.35 && R() < 0.6 ? P.leaf[2] : (R() < 0.5 ? P.leaf[0] : P.leaf[1]);
      B.dab(tx + gx * 0.3, ty + 0.5 + gy * 0.24, 0.46 + (R() - 0.5) * 0.06, c, 2.7);
    }
    // grass tips and seed heads in front
    while (B.i < n) {
      u = (R() * 2 - 1) * W; v = -1.05 + Math.pow(R(), 1.6) * 0.5;
      B.dab(u, v, 0.05 + R() * 0.18, R() < 0.12 ? P.grass[2] : mix3(P.grass[0], P.grass[1], R()), 3.2);
    }
  }

  function paintNight(B, A, dark) {
    var R = rng(977), n = B.n, W = A * 1.12, k, u, v, c;
    var P = dark ? {
      sky: pal(['#070b1f', '#12204a', '#1f4a5c']), milk: pal(['#5a6fb0', '#c9d4ff']), star: pal(['#ffffff', '#ffe9b0', '#bcd4ff']),
      line: pal(['#f2d58a']), field: pal(['#07140f', '#12382a', '#2f7a4c', '#a7dfa0']), moon: pal(['#f4f1d8', '#ffffff'])
    } : {
      sky: pal(['#9fb4ea', '#c6d6f5', '#e7f0f4']), milk: pal(['#e3e9fb', '#ffffff']), star: pal(['#ffffff', '#fff3c4', '#ffffff']),
      line: pal(['#4f63b4']), field: pal(['#2f6b4a', '#4f9a62', '#8cc97c', '#e2f3b6']), moon: pal(['#fffdf0', '#ffffff'])
    };
    function horizon(x) { return -0.24 + 0.07 * Math.sin(x * 1.1 + 1.0) + 0.03 * Math.sin(x * 2.7); }
    var mx = -0.5 * A, my = 0.56;
    var nSky = Math.floor(n * 0.4);
    for (k = 0; k < nSky; k++) {
      u = (R() * 2 - 1) * W; var h0 = horizon(u) - 0.05; v = h0 + R() * (1.08 - h0);
      var band = fbm((u * 0.8 + v * 0.9) * 1.6 + 5, (v * 0.8 - u * 0.9) * 5 + 1);
      var along = Math.exp(-Math.pow((v - 0.25 - u * 0.35) / 0.3, 2));
      c = mix3(P.sky[2], P.sky[1], smooth(-0.25, 0.3, v));
      c = mix3(c, P.sky[0], smooth(0.2, 1.0, v));
      c = mix3(c, P.milk[0], along * smooth(0.35, 0.7, band) * 0.75);
      c = mix3(c, P.milk[1], along * smooth(0.68, 0.9, band) * 0.6);
      var dx = (u - mx) / 0.11, dy = (v - my) / 0.11, r2 = dx * dx + dy * dy;
      c = mix3(c, P.moon[0], Math.exp(-r2 * 0.35) * 0.5);
      if (r2 < 1) c = mix3(P.moon[0], P.moon[1], 1 - r2);
      B.dab(u, v, 0.88 + R() * 0.1, c, 3.6);
    }
    // stars
    var nStar = Math.floor(n * 0.07);
    for (k = 0; k < nStar; k++) {
      u = (R() * 2 - 1) * W; v = horizon(u) + 0.04 + R() * 1.0;
      B.dab(u, v, 0.8 + R() * 0.05, P.star[Math.floor(R() * 3)], R() < 0.12 ? 3.6 : 1.8);
    }
    // constellations: straight runs of dabs between a few fixed stars (a nod to the notes in this chapter)
    var pts = [[-0.1, 0.72], [0.18, 0.86], [0.42, 0.62], [0.2, 0.42], [-0.06, 0.5], [0.62, 0.8], [0.8, 0.5], [-0.72, 0.2], [-0.5, 0.05], [-0.3, 0.24]];
    var segs = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [2, 5], [5, 6], [7, 8], [8, 9], [9, 7], [3, 9]];
    var nLine = Math.floor(n * 0.05);
    for (k = 0; k < nLine; k++) {
      var s = segs[Math.floor(R() * segs.length)], a = pts[s[0]], b = pts[s[1]], t = R();
      if (R() < 0.18) t = R() < 0.5 ? 0 : 1;
      B.dab((a[0] + (b[0] - a[0]) * t) * A + (R() - 0.5) * (t === 0 || t === 1 ? 0.03 : 0.006), a[1] + (b[1] - a[1]) * t + (R() - 0.5) * (t === 0 || t === 1 ? 0.03 : 0.006),
        0.78, P.line[0], t === 0 || t === 1 ? 3.2 : 1.6);
    }
    // field: furrows running to a vanishing point on the horizon
    var vx = 0.15 * A;
    while (B.i < n) {
      var t3 = Math.pow(R(), 0.75); u = (R() * 2 - 1) * W; var hz = horizon(u); v = -1.06 + t3 * (hz + 1.06);
      var spread = (u - vx) / Math.max(0.06, 1 - t3 * 0.94);
      var furrow = 0.5 + 0.5 * Math.sin(spread * 9.0);
      var sheen = Math.exp(-Math.pow((u - mx * 0.4) / (0.5 * A), 2)) * t3;
      c = mix3(P.field[0], P.field[1], smooth(0.2, 0.8, furrow));
      c = mix3(c, P.field[2], smooth(0.75, 1, furrow) * (0.35 + sheen * 0.6));
      if (R() < 0.03 + sheen * 0.05) c = P.field[3];
      B.dab(u, v, 0.06 + t3 * 0.68, mul3(c, 0.8 + R() * 0.35), 3.0 + (1 - t3) * 0.8);
    }
  }

  function paintPhoto(B, A, dark, image) {
    var R = rng(31337), n = B.n, W = A * 1.12, k;
    var iw = image.w, ih = image.h, data = image.data, ia = iw / ih;
    // cover-fit the photo over the scene
    var sx = ia > A ? A / ia : 1, sy = ia > A ? 1 : ia / A;
    for (k = 0; k < n; k++) {
      var u = (R() * 2 - 1) * W, v = (R() * 2 - 1) * 1.06;
      var ix = clamp((u / A * 0.5 * sx + 0.5), 0, 0.999), iy = clamp((0.5 - v * 0.5 * sy), 0, 0.999);
      var o = (Math.floor(iy * ih) * iw + Math.floor(ix * iw)) * 4;
      var c = [data[o] / 255, data[o + 1] / 255, data[o + 2] / 255];
      var lum = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
      if (!dark) c = mix3(mul3(c, 1.18), [1, 0.97, 0.94], 0.16);
      c = mul3(c, 0.84 + R() * 0.32);
      var d = clamp(0.1 + 0.78 * (v * 0.5 + 0.5) + (lum - 0.4) * 0.14, 0.04, 0.96);
      B.dab(u, v, d, c, 3.1 + (1 - d) * 0.9);
    }
  }

  /* ---------- soft underpainting from the dabs themselves ---------- */
  var BW = 64, BH = 40;
  function underpaint(B, A) {
    var acc = new Float32Array(BW * BH * 4), i, x, y, o, pass;
    for (i = 0; i < B.n; i++) {
      x = Math.floor((B.pos[i * 3] / A * 0.5 + 0.5) * BW); y = Math.floor((B.pos[i * 3 + 1] * 0.5 + 0.5) * BH);
      if (x < 0 || x >= BW || y < 0 || y >= BH) continue;
      o = (y * BW + x) * 4; var w = 0.3 + B.pos[i * 3 + 2];   // far dabs set the ground tone
      acc[o] += B.col[i * 3] * w; acc[o + 1] += B.col[i * 3 + 1] * w; acc[o + 2] += B.col[i * 3 + 2] * w; acc[o + 3] += w;
    }
    var img = new Float32Array(BW * BH * 3), have = new Uint8Array(BW * BH);
    for (i = 0; i < BW * BH; i++) if (acc[i * 4 + 3] > 0) { have[i] = 1; img[i * 3] = acc[i * 4] / acc[i * 4 + 3]; img[i * 3 + 1] = acc[i * 4 + 1] / acc[i * 4 + 3]; img[i * 3 + 2] = acc[i * 4 + 2] / acc[i * 4 + 3]; }
    for (pass = 0; pass < 3; pass++) {
      var out = new Float32Array(BW * BH * 3);
      for (y = 0; y < BH; y++) for (x = 0; x < BW; x++) {
        var r = 0, g = 0, b = 0, cnt = 0;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var xx = clamp(x + dx, 0, BW - 1), yy = clamp(y + dy, 0, BH - 1), j = yy * BW + xx;
          if (!have[j]) continue;
          r += img[j * 3]; g += img[j * 3 + 1]; b += img[j * 3 + 2]; cnt++;
        }
        o = (y * BW + x) * 3;
        if (cnt) { out[o] = r / cnt; out[o + 1] = g / cnt; out[o + 2] = b / cnt; }
      }
      for (i = 0; i < BW * BH; i++) if (out[i * 3] + out[i * 3 + 1] + out[i * 3 + 2] > 0) have[i] = 1;
      img = out;
    }
    var bytes = new Uint8Array(BW * BH * 4);
    for (i = 0; i < BW * BH; i++) { bytes[i * 4] = img[i * 3] * 255; bytes[i * 4 + 1] = img[i * 3 + 1] * 255; bytes[i * 4 + 2] = img[i * 3 + 2] * 255; bytes[i * 4 + 3] = 255; }
    return bytes;
  }
  // The same shuffle for every painting of a given size: dab k of one scene still becomes dab k of the next,
  // and any leading share of the dabs is an even sample of the whole picture (used to thin the streaks).
  var order = null;
  function shuffle(n) {
    if (order && order.length === n) return order;
    var R = rng(n * 31 + 7), k, j, t; order = new Uint32Array(n);
    for (k = 0; k < n; k++) order[k] = k;
    for (k = n - 1; k > 0; k--) { j = Math.floor(R() * (k + 1)); t = order[k]; order[k] = order[j]; order[j] = t; }
    return order;
  }
  return function build(kind, n, A, dark, photo) {
    var B = new Brush(n);
    if (kind === 'photo' && photo) paintPhoto(B, A, dark, photo);
    else if (kind === 'night') paintNight(B, A, dark);
    else if (kind === 'meadow') paintMeadow(B, A, dark);
    else paintDawn(B, A, dark);   // also stands in for a photo that has not arrived yet
    var to = shuffle(n), data = new Float32Array(n * 7);
    for (var k = 0; k < n; k++) {
      var o = to[k] * 7;
      data[o] = B.pos[k * 3]; data[o + 1] = B.pos[k * 3 + 1]; data[o + 2] = B.pos[k * 3 + 2];
      data[o + 3] = B.col[k * 3]; data[o + 4] = B.col[k * 3 + 1]; data[o + 5] = B.col[k * 3 + 2]; data[o + 6] = B.size[k];
    }
    return { data: data, back: underpaint(B, A) };
  };
  }
  var BW = 64, BH = 40;   // size of the underpainting kit() returns

  /* ---------- GL plumbing ---------- */
  function shader(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  }
  function program(vs, fs, attribs) {
    var p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    attribs.forEach(function (name, i) { gl.bindAttribLocation(p, i, name); });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    var u = {}, count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < count; i++) { var info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p: p, u: u };
  }
  var HEAD = '#version 300 es\nprecision highp float;\n';
  // One instance per dab: a small rounded quad. Between two random states it glides (no popping).
  var DABS_VS = HEAD + [
    'in vec2 aCorner; in vec3 aPosA; in vec3 aColA; in float aSizeA; in vec3 aPosB; in vec3 aColB; in float aSizeB; in vec4 aRnd;',
    'uniform float uTime, uMix, uStreak, uIntro, uAspect, uPx, uLive, uCut, uInvN;',
    'uniform vec2 uPar, uRes; uniform sampler2D uFlow;',
    'out vec3 vCol; out float vAlpha; out vec2 vAt; out vec2 vHalf;',
    'float hash(float n) { return fract(sin(n) * 43758.5453); }',
    'void main() {',
    '  float m = clamp((uMix - aRnd.x * 0.35) / 0.65, 0.0, 1.0); m = m * m * (3.0 - 2.0 * m);',
    '  vec3 p = mix(aPosA, aPosB, m); vec3 c = mix(aColA, aColB, m); float sz = mix(aSizeA, aSizeB, m);',
    '  float d = p.z, near = 1.0 - d;',
    '  float ph = uTime * (0.5 + aRnd.x * 1.1) + aRnd.y * 10.0, tk = floor(ph), fr = fract(ph); fr = fr * fr * (3.0 - 2.0 * fr);',
    '  vec2 j0 = vec2(hash(tk + aRnd.z * 91.7), hash(tk * 1.3 + aRnd.w * 57.1));',
    '  vec2 j1 = vec2(hash(tk + 1.0 + aRnd.z * 91.7), hash((tk + 1.0) * 1.3 + aRnd.w * 57.1));',
    '  float w0 = hash(tk * 0.7 + aRnd.x * 13.0), w1 = hash((tk + 1.0) * 0.7 + aRnd.x * 13.0);',
    '  float l0 = hash(tk + aRnd.y * 7.0), l1 = hash(tk + 1.0 + aRnd.y * 7.0);',
    '  p.xy += (mix(j0, j1, fr) - 0.5) * (0.006 + 0.016 * near) * uLive;',
    '  p.x += sin(uTime * 0.7 + p.y * 3.0 + aRnd.x * 6.2832) * 0.006 * near * uLive;',
    '  p.xy += uPar * (0.5 - d) * 0.14;',
    '  float it = clamp((uIntro - aRnd.y * 0.62) / 0.38, 0.0, 1.0); it = it * it * (3.0 - 2.0 * it);',
    '  p.xy += (aRnd.zw - 0.5) * vec2(0.5, 0.9) * (1.0 - it) * (1.0 - it);',
    '  float s = uStreak, span = uAspect * 1.14;',
    '  p.x += s * s * (0.15 + aRnd.z * 1.5) * uAspect * 1.3;',
    '  p.y += s * s * (aRnd.w - 0.5) * 0.12;',
    '  p.x = mod(p.x + span, span * 2.0) - span;',
    '  vec2 f = texture(uFlow, vec2(p.x / uAspect, p.y) * 0.5 + 0.5).xy;',
    '  p.xy += f * (0.55 + 0.75 * near);',
    '  float keep = 1.0 - smoothstep(uCut - 0.07, uCut, (float(gl_InstanceID) + 0.5) * uInvN);',
    '  float h = sz * uPx * (0.72 + 0.56 * mix(w0, w1, fr));',
    '  vHalf = vec2(h * (1.0 + s * 18.0), h) * 0.5; vAt = aCorner * vHalf;',
    '  vec2 at = vec2(p.x / uAspect, p.y) + aCorner * vHalf * 2.0 / uRes;',
    '  gl_Position = keep > 0.0 ? vec4(at, d * 2.0 - 1.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);',
    '  float edge = 1.0 - 0.22 * smoothstep(0.55, 1.25, length(vec2(p.x / uAspect, p.y)));',
    '  vCol = c * edge * (0.86 + 0.28 * mix(l0, l1, fr)); vAlpha = it * (1.0 - 0.5 * s) * keep;',
    '}'].join('\n');
  var DABS_FS = HEAD + [
    'in vec3 vCol; in float vAlpha; in vec2 vAt; in vec2 vHalf; out vec4 o;',
    'void main() {',
    '  float r = vHalf.y * 0.5;',
    '  if (length(max(abs(vAt) - (vHalf - r), 0.0)) > r) discard;',
    '  o = vec4(vCol, vAlpha);',
    '}'].join('\n');
  var BACK_VS = HEAD + 'in vec2 aXY; out vec2 vUv; void main() { vUv = aXY * 0.5 + 0.5; gl_Position = vec4(aXY, 0.0, 1.0); }';
  var BACK_FS = HEAD + [
    'in vec2 vUv; out vec4 o; uniform sampler2D uA, uB, uFlow; uniform float uMix, uStreak, uIntro, uDim; uniform vec3 uBase;',
    'vec3 at(vec2 uv) { return mix(texture(uA, uv).rgb, texture(uB, uv).rgb, uMix); }',
    'void main() {',
    '  vec2 uv = vUv - texture(uFlow, vUv).xy * vec2(0.3, 0.5);',
    '  float w = uStreak * 0.16;',
    '  vec3 c = (at(uv) * 2.0 + at(uv + vec2(w, 0.0)) + at(uv - vec2(w, 0.0)) + at(uv + vec2(w * 2.0, 0.0)) + at(uv - vec2(w * 2.0, 0.0))) / 6.0;',
    '  o = vec4(mix(uBase, c * uDim, uIntro), 1.0);',
    '}'].join('\n');
  var RING_VS = HEAD + [
    'in vec2 aRing;   // angle, height (-0.5..0.5)',
    'uniform float uAngle, uTilt, uRoll, uRadius, uHeight, uAspect, uDepth; uniform vec2 uCenter, uPar; uniform sampler2D uFlow;',
    'out vec2 vUv; out float vFront;',
    'void main() {',
    '  float th = aRing.x + uAngle;',
    '  vec3 p = vec3(sin(th) * uRadius, aRing.y * uHeight, cos(th) * uRadius);',
    '  float ct = cos(uTilt), st = sin(uTilt); p = vec3(p.x, p.y * ct + p.z * st, p.z * ct - p.y * st);',
    '  float cr = cos(uRoll), sr = sin(uRoll); p = vec3(p.x * cr - p.y * sr, p.x * sr + p.y * cr, p.z);',
    '  float cam = uRadius * 3.4, k = cam / (cam - p.z);',
    '  vec2 xy = uCenter + p.xy * k;',
    '  float d = uDepth - p.z / uRadius * 0.1;',
    '  xy += uPar * (0.5 - d) * 0.14;',
    '  xy += texture(uFlow, vec2(xy.x / uAspect, xy.y) * 0.5 + 0.5).xy * 0.9;',
    '  vUv = vec2(aRing.x / 6.28318530718, aRing.y + 0.5); vFront = p.z;',
    '  gl_Position = vec4(xy.x / uAspect, xy.y, d * 2.0 - 1.0, 1.0);',
    '}'].join('\n');
  var RING_FS = HEAD + [
    'in vec2 vUv; in float vFront; out vec4 o; uniform sampler2D uText; uniform vec3 uInk; uniform float uAlpha;',
    'void main() {',
    '  float a = texture(uText, vUv).a * uAlpha * (vFront > 0.0 ? 1.0 : 0.82);',
    '  if (a < 0.02) discard;',
    '  o = vec4(uInk, a);',
    '}'].join('\n');

  var progDabs, progBack, progRing;
  try {
    progDabs = program(DABS_VS, DABS_FS, ['aCorner', 'aPosA', 'aColA', 'aSizeA', 'aPosB', 'aColB', 'aSizeB', 'aRnd']);
    progBack = program(BACK_VS, BACK_FS, ['aXY']);
    progRing = program(RING_VS, RING_FS, ['aRing']);
  } catch (e) { root.classList.remove('sp-gl'); return; }

  function tex(filter, wrap) {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  var flowTex = tex(gl.LINEAR, gl.CLAMP_TO_EDGE), textTex = tex(gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
  var dabsVao = gl.createVertexArray(), backVao = gl.createVertexArray(), ringVao = gl.createVertexArray();

  gl.bindVertexArray(backVao);
  var tri = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tri);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindVertexArray(dabsVao);
  var quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  var SEG = 160, ringData = new Float32Array((SEG + 1) * 4), ri;
  for (ri = 0; ri <= SEG; ri++) { ringData[ri * 4] = ri / SEG * TAU; ringData[ri * 4 + 1] = -0.5; ringData[ri * 4 + 2] = ri / SEG * TAU; ringData[ri * 4 + 3] = 0.5; }
  gl.bindVertexArray(ringVao);
  var ringBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ringBuf); gl.bufferData(gl.ARRAY_BUFFER, ringData, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  /* ---------- the lettering on the ring (only where the canvas asks for it: data-ring="Word|词") ---------- */
  // The strip is 8 times as long as it is high, so the ring's height is 2*PI*radius / 8.
  var ringWords = (canvas.getAttribute('data-ring') || '').split('|').filter(Boolean), hasRing = ringWords.length > 0;
  var TEXT_W = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)), TEXT_H = TEXT_W / 8;
  function drawText() {
    if (!hasRing) return;
    var c = document.createElement('canvas'); c.width = TEXT_W; c.height = TEXT_H;
    var g = c.getContext('2d'); if (!g) return;
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    var slot = TEXT_W / ringWords.length;
    ringWords.forEach(function (word, i) {
      var cjk = /[㐀-鿿]/.test(word);
      var px = TEXT_H * (cjk ? 0.6 : 0.7);
      g.font = (cjk ? '400 ' : 'italic 400 ') + px + 'px ' + (cjk ? '"Ma Shan Zheng", "LXGW WenKai TC", "STKaiti", "KaiTi", cursive' : '"Instrument Serif", "Iowan Old Style", Georgia, serif');
      var w = g.measureText(word).width, max = slot * (cjk ? 0.5 : 0.84);
      if (w > max) { px *= max / w; g.font = g.font.replace(/[\d.]+px/, px + 'px'); }
      g.fillText(word, slot * (i + 0.5), TEXT_H * (cjk ? 0.71 : 0.68));
    });
    gl.bindTexture(gl.TEXTURE_2D, textTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    kick();
  }

  /* ---------- the wake the pointer leaves: a small flow field, stepped at a fixed rate ---------- */
  var GW = 48, GH = 30, flow = new Float32Array(GW * GH * 2), flowTmp = new Float32Array(GW * GH * 2), flowEnergy = 0, flowDirty = true, flowClock = 0;
  var FLOW_MAX = 0.15, FLOW_STEP = 1 / 60, FLOW_KEEP = Math.exp(-FLOW_STEP / 0.75);
  gl.bindTexture(gl.TEXTURE_2D, flowTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, GW, GH, 0, gl.RG, gl.FLOAT, flow);
  function splat(u, v, du, dv) {
    // u, v in clip space (-1..1); du, dv in scene units
    var gx = (u * 0.5 + 0.5) * GW, gy = (v * 0.5 + 0.5) * GH, rad = 5.5, turn = (Math.abs(du) + Math.abs(dv)) * 0.2;
    var x0 = Math.max(0, Math.floor(gx - rad * 2)), x1 = Math.min(GW - 1, Math.ceil(gx + rad * 2));
    var y0 = Math.max(0, Math.floor(gy - rad * 2)), y1 = Math.min(GH - 1, Math.ceil(gy + rad * 2));
    for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
      var dx = x + 0.5 - gx, dy = y + 0.5 - gy, w = Math.exp(-(dx * dx + dy * dy) / (rad * rad)) * 0.5;
      var o = (y * GW + x) * 2;
      // push along the stroke, plus a turn around it so the paint curls
      flow[o] = clamp(flow[o] + (du - dy * turn) * w, -FLOW_MAX, FLOW_MAX);
      flow[o + 1] = clamp(flow[o + 1] + (dv + dx * turn) * w, -FLOW_MAX, FLOW_MAX);
    }
    flowEnergy = 1;
  }
  function stepFlow(dt) {
    if (flowEnergy < 0.0004) { if (flowDirty) { flow.fill(0); uploadFlow(); flowDirty = false; } flowClock = 0; return; }
    flowClock = Math.min(flowClock + dt, FLOW_STEP * 3);
    var stepped = false, e = flowEnergy, x, y, o;
    while (flowClock >= FLOW_STEP) {
      flowClock -= FLOW_STEP; stepped = true; e = 0;
      for (y = 0; y < GH; y++) for (x = 0; x < GW; x++) {
        o = (y * GW + x) * 2;
        var l = (y * GW + Math.max(0, x - 1)) * 2, r = (y * GW + Math.min(GW - 1, x + 1)) * 2, u = (Math.max(0, y - 1) * GW + x) * 2, d = (Math.min(GH - 1, y + 1) * GW + x) * 2;
        var fx = (flow[o] * 0.72 + (flow[l] + flow[r] + flow[u] + flow[d]) * 0.07) * FLOW_KEEP;
        var fy = (flow[o + 1] * 0.72 + (flow[l + 1] + flow[r + 1] + flow[u + 1] + flow[d + 1]) * 0.07) * FLOW_KEEP;
        flowTmp[o] = fx; flowTmp[o + 1] = fy; e = Math.max(e, Math.abs(fx), Math.abs(fy));
      }
      var swap = flow; flow = flowTmp; flowTmp = swap;
    }
    flowEnergy = e;
    if (stepped || flowEnergy === 1) { flowDirty = true; uploadFlow(); }
  }
  function uploadFlow() {
    gl.bindTexture(gl.TEXTURE_2D, flowTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GW, GH, gl.RG, gl.FLOAT, flow);
  }

  /* ---------- paintings: made in a worker, kept on the GPU one buffer each ----------
     A "set" is every scene painted for one size and one mode. The set on screen (cur) stays up while the
     next one (nxt) is being painted, so a resize or a light/dark switch never blanks or stalls the canvas. */
  var N = 0, aspect = 1, cw = 0, ch = 0, quality = 1, photos = {}, cur = null, nxt = null, genCount = 0, held = [-1, -1], slotTex = [null, null];
  var worker = null, paintHere = null;
  try {
    var workerSrc = 'var build=(' + kit.toString() + ')();onmessage=function(e){var m=e.data,r=build(m.kind,m.n,m.aspect,m.dark,m.photo);' +
      'postMessage({gen:m.gen,i:m.i,ver:m.ver,data:r.data,back:r.back},[r.data.buffer,r.back.buffer]);};';
    worker = new Worker(URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' })));
    worker.onmessage = function (e) { install(e.data); };
    worker.onerror = function () { worker = null; [cur, nxt].forEach(function (set) { if (set) wins.forEach(function (el, i) { if (!set.scenes[i]) ask(set, i); }); }); };
  } catch (e) { worker = null; }

  function ask(set, i) {
    var el = wins[i], kind = el.getAttribute('data-sp-scene');
    var photo = kind === 'photo' ? photos[el.getAttribute('data-sp-src')] : null;
    var m = { gen: set.gen, i: i, ver: photo ? 2 : 1, kind: kind, n: set.n, aspect: set.aspect, dark: set.dark, photo: photo || null };
    if (worker) { worker.postMessage(m); return; }
    setTimeout(function () {
      if (!paintHere) paintHere = kit();
      var r = paintHere(m.kind, m.n, m.aspect, m.dark, m.photo);
      install({ gen: m.gen, i: m.i, ver: m.ver, data: r.data, back: r.back });
    }, 0);
  }
  function install(m) {
    var set = cur && cur.gen === m.gen ? cur : nxt && nxt.gen === m.gen ? nxt : null;
    if (!set) return;   // painted for a size or mode that has since changed
    var old = set.scenes[m.i];
    if (old && old.ver > m.ver) return;
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW);
    var t = tex(gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, BW, BH, 0, gl.RGBA, gl.UNSIGNED_BYTE, m.back);
    set.scenes[m.i] = { buf: buf, tex: t, ver: m.ver };
    if (old) { gl.deleteBuffer(old.buf); gl.deleteTexture(old.tex); }
    if (set === cur) { if (held[0] === m.i) held[0] = -1; if (held[1] === m.i) held[1] = -1; }
    kick();
  }
  function dispose(set) {
    set.scenes.forEach(function (s) { if (s) { gl.deleteBuffer(s.buf); gl.deleteTexture(s.tex); } });
    gl.deleteBuffer(set.rnd);
  }
  // Start painting every scene for the current size and mode, the ones in view first.
  function plan() {
    if (!N) return;
    if (nxt) dispose(nxt);
    var a = 7, k, rnd = new Float32Array(N * 4);
    for (k = 0; k < N * 4; k++) { a = (Math.imul(a, 1664525) + 1013904223) | 0; rnd[k] = (a >>> 8) / 16777216; }
    nxt = { gen: ++genCount, n: N, aspect: aspect, dark: isDark(), scenes: [], rnd: gl.createBuffer() };
    gl.bindBuffer(gl.ARRAY_BUFFER, nxt.rnd); gl.bufferData(gl.ARRAY_BUFFER, rnd, gl.STATIC_DRAW);
    var here = view.x, list = wins.map(function (el, i) { return i; }).sort(function (p, q) { return Math.abs(p - here) - Math.abs(q - here); });
    var set = nxt; list.forEach(function (i) { ask(set, i); });
  }
  function adopt() {
    if (cur) dispose(cur);
    cur = nxt; nxt = null; held = [-1, -1];
    gl.bindVertexArray(dabsVao); gl.bindBuffer(gl.ARRAY_BUFFER, cur.rnd);
    gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(7, 1);
    gl.bindVertexArray(null);
  }
  // Point one of the two blended slots at a scene: only attribute pointers change, nothing is uploaded.
  function hold(slot, i) {
    if (held[slot] === i) return;
    var s = cur.scenes[i], base = 1 + slot * 3;
    gl.bindVertexArray(dabsVao); gl.bindBuffer(gl.ARRAY_BUFFER, s.buf);
    gl.enableVertexAttribArray(base); gl.vertexAttribPointer(base, 3, gl.FLOAT, false, 28, 0); gl.vertexAttribDivisor(base, 1);
    gl.enableVertexAttribArray(base + 1); gl.vertexAttribPointer(base + 1, 3, gl.FLOAT, false, 28, 12); gl.vertexAttribDivisor(base + 1, 1);
    gl.enableVertexAttribArray(base + 2); gl.vertexAttribPointer(base + 2, 1, gl.FLOAT, false, 28, 24); gl.vertexAttribDivisor(base + 2, 1);
    gl.bindVertexArray(null);
    held[slot] = i; slotTex[slot] = s.tex;
  }
  function loadPhotos() {
    wins.forEach(function (el) {
      var src = el.getAttribute('data-sp-src');
      if (el.getAttribute('data-sp-scene') !== 'photo' || !src || photos[src] !== undefined) return;
      photos[src] = null;
      var img = new Image();
      img.onload = function () {
        try {
          // a painting needs little of a photo: sample it small, whatever size it came in
          var k = Math.min(1, 384 / Math.max(1, img.naturalWidth)), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
          var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
          photos[src] = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
        } catch (e) { return; }
        [cur, nxt].forEach(function (set) { if (set) wins.forEach(function (w, j) { if (w.getAttribute('data-sp-src') === src) ask(set, j); }); });
      };
      img.src = src;
    });
  }

  var sizeTimer = 0;
  function resize() {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    var ratio = Math.min(window.devicePixelRatio || 1, w * h > 1600000 ? 1.25 : 1.75) * quality;
    var pw = Math.round(w * ratio), ph = Math.round(h * ratio);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; gl.viewport(0, 0, pw, ph); }
    if (Math.abs(w - cw) <= 1 && Math.abs(h - ch) <= 1) return;
    cw = w; ch = h; aspect = w / h;
    N = Math.round(clamp(w * h / 10.5, 26000, 120000));
    // the painting on screen stretches to the new shape at once; a fresh one follows when the size settles
    clearTimeout(sizeTimer);
    if (!cur && !nxt) plan(); else sizeTimer = setTimeout(plan, 160);
  }

  /* ---------- which paintings are in view ---------- */
  // view.x: a position along the list of windows (1.4 = four tenths of the way from the second to the third);
  // view.leave: how far the only window in view has slid out of it.
  var view = { x: 0, leave: 0, any: true };
  function measure() {
    var vh = window.innerHeight, best = -1, second = -1, q1 = 0, q2 = 0;
    for (var i = 0; i < wins.length; i++) {
      var r = wins[i].getBoundingClientRect();
      var q = (Math.min(r.bottom, vh) - Math.max(r.top, 0)) / Math.max(1, Math.min(r.height, vh));
      if (q > q1) { second = best; q2 = q1; best = i; q1 = q; } else if (q > q2) { second = i; q2 = q; }
    }
    view.any = q1 > 0.002;
    if (!view.any) return;
    if (q2 <= 0.002) { view.x = best; view.leave = Math.pow(clamp(1 - q1, 0, 1), 1.25) * 0.9; }
    else {
      var t = q2 / (q1 + q2), lo = Math.min(best, second), hi = Math.max(best, second);
      view.x = lo + (best === lo ? t : 1 - t) * (hi - lo); view.leave = 0;
    }
  }

  /* ---------- frame ---------- */
  var raf = 0, start = 0, last = 0, introAt = -1, stateKey = '', slow = 0;
  var cam = { x: 0, leave: 0, fresh: true };                       // view, eased
  var pointer = { tx: 0, ty: 0, px: 0, py: 0, wx: 0, wy: 0, has: false, fresh: true };
  var scroll = { y: window.pageYOffset || 0, v: 0 };               // v: viewport heights per second, eased
  function ease(dt, rate) { return 1 - Math.exp(-dt * rate); }
  function set(prog, name, kind, a, b, c) { var loc = prog.u[name]; if (loc == null) return; if (kind === 1) gl.uniform1f(loc, a); else if (kind === 2) gl.uniform2f(loc, a, b); else if (kind === 3) gl.uniform3f(loc, a, b, c); else gl.uniform1i(loc, a); }
  function ready(i) { return !!(cur && cur.scenes[i]); }
  function frame(now) {
    raf = 0;
    if (!start) start = now;
    var gap = last ? now - last : 16, t = (now - start) / 1000, dt = Math.min(0.05, gap / 1000); last = now;
    resize(); measure();
    if (!view.any || !N) { cam.fresh = true; return; }
    if (cam.fresh) { scroll.y = window.pageYOffset || 0; scroll.v = 0; }
    var lastWin = wins.length - 1;
    if (nxt && nxt.scenes[Math.floor(view.x)] && nxt.scenes[Math.min(lastWin, Math.ceil(view.x))]) adopt();
    if (!cur) return;   // the first painting is still on its way; install() calls back
    var moving = still.matches ? 0 : 1;

    // ease the view towards where the page is, so wheel steps and jumps glide instead of snapping
    if (cam.fresh || !moving) { cam.x = view.x; cam.leave = view.leave; cam.fresh = false; }
    else {
      cam.x += (view.x - cam.x) * ease(dt, 9); cam.leave += (view.leave - cam.leave) * ease(dt, 9);
      if (Math.abs(view.x - cam.x) < 0.002) cam.x = view.x;
    }
    var a = clamp(Math.floor(cam.x + 0.0001), 0, lastWin), frac = clamp(cam.x - a, 0, 1), b = frac > 0.002 ? Math.min(lastWin, a + 1) : a;
    if (b === a) frac = 0;
    // a scene that is not painted yet is stood in for by its neighbour
    if (!ready(a) && ready(b)) { a = b; frac = 0; } else if (!ready(b) && ready(a)) { b = a; frac = 0; }
    if (!ready(a)) { for (var j = 0; j <= lastWin; j++) if (ready(j)) { a = b = j; frac = 0; break; } }
    if (!ready(a)) return;
    var mixv = smooth(0.28, 0.72, frac), streak = Math.max(Math.pow(Math.sin(Math.PI * frac), 1.8), cam.leave);
    var hero = a === 0 ? 1 - mixv : 0;
    // slots: keep whatever is already bound where it is
    if (held[0] === a || held[1] === b) { hold(0, a); hold(1, b); }
    else if (held[1] === a || held[0] === b) { hold(1, a); hold(0, b); mixv = 1 - mixv; }
    else { hold(0, a); hold(1, b); }
    if (stateKey !== a + ',' + b) { stateKey = a + ',' + b; canvas.setAttribute('data-sp-state', stateKey); }   // which paintings are up (read by the smoke test)

    if (introAt < 0) introAt = t;
    var intro = moving ? clamp((t - introAt) / 2.4, 0, 1) : 1;

    // pointer: parallax follows slowly; the wake follows the eased pointer, so it trails like water
    pointer.px += (pointer.tx - pointer.px) * ease(dt, 3.5); pointer.py += (pointer.ty - pointer.py) * ease(dt, 3.5);
    if (pointer.has && moving) {
      if (pointer.fresh) { pointer.wx = pointer.tx; pointer.wy = pointer.ty; pointer.fresh = false; }
      var nx = pointer.wx + (pointer.tx - pointer.wx) * ease(dt, 14), ny = pointer.wy + (pointer.ty - pointer.wy) * ease(dt, 14);
      var du = (nx - pointer.wx) * aspect, dv = ny - pointer.wy;
      if (Math.abs(du) + Math.abs(dv) > 0.0004) splat(nx, ny, clamp(du, -0.09, 0.09), clamp(dv, -0.09, 0.09));
      pointer.wx = nx; pointer.wy = ny;
    }
    stepFlow(dt);
    // scrolling leans the near dabs against the far ones for a moment
    var y = window.pageYOffset || 0, vy = clamp((y - scroll.y) / Math.max(1, ch) / Math.max(dt, 0.004), -3, 3); scroll.y = y;
    scroll.v += (vy - scroll.v) * ease(dt, 7);
    var parX = pointer.px * 0.55 + Math.sin(t * 0.17) * 0.45 * moving, parY = pointer.py * 0.35 + Math.cos(t * 0.13) * 0.25 * moving + scroll.v * 0.3 * moving;
    var dark = cur.dark;

    gl.disable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(progBack.p); gl.bindVertexArray(backVao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, slotTex[0]);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, slotTex[1]);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, flowTex);
    set(progBack, 'uA', 0, 0); set(progBack, 'uB', 0, 1); set(progBack, 'uFlow', 0, 2);
    set(progBack, 'uMix', 1, mixv); set(progBack, 'uStreak', 1, streak); set(progBack, 'uIntro', 1, smooth(0, 0.7, intro));
    set(progBack, 'uDim', 1, dark ? 0.9 : 0.97);
    if (dark) set(progBack, 'uBase', 3, 0.055, 0.055, 0.06); else set(progBack, 'uBase', 3, 0.957, 0.945, 0.918);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // the longer the streaks, the fewer dabs they need: draw a leading share and fade its last few
    var share = (1 - 0.8 * smooth(0.04, 0.55, streak)) * 1.08, count = Math.min(cur.n, Math.ceil(cur.n * share));
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(progDabs.p); gl.bindVertexArray(dabsVao);
    set(progDabs, 'uFlow', 0, 2);
    set(progDabs, 'uTime', 1, t); set(progDabs, 'uMix', 1, mixv); set(progDabs, 'uStreak', 1, streak); set(progDabs, 'uIntro', 1, intro);
    set(progDabs, 'uAspect', 1, cur.aspect); set(progDabs, 'uPx', 1, canvas.height / 800 * (ch < 560 ? 1.25 : 1)); set(progDabs, 'uLive', 1, moving);
    set(progDabs, 'uCut', 1, share); set(progDabs, 'uInvN', 1, 1 / cur.n);
    set(progDabs, 'uPar', 2, parX, parY); set(progDabs, 'uRes', 2, canvas.width, canvas.height);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);

    var ringAlpha = hasRing ? hero * Math.pow(1 - streak, 1.6) * smooth(0.55, 1, intro) : 0;
    if (ringAlpha > 0.01) {
      gl.depthMask(false);
      gl.useProgram(progRing.p); gl.bindVertexArray(ringVao);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, textTex);
      var radius = Math.min(0.56, aspect * 0.7);
      set(progRing, 'uText', 0, 3); set(progRing, 'uFlow', 0, 2);
      // -PI/2 puts the first word square to the viewer
      set(progRing, 'uAngle', 1, moving ? -1.15 - t * 0.2 : -1.5);
      set(progRing, 'uTilt', 1, 0.27); set(progRing, 'uRoll', 1, -0.06);
      set(progRing, 'uRadius', 1, radius); set(progRing, 'uHeight', 1, TAU * radius / 8);
      set(progRing, 'uAspect', 1, aspect); set(progRing, 'uDepth', 1, 0.5);
      set(progRing, 'uCenter', 2, 0, aspect < 0.78 ? 0.16 : 0.12); set(progRing, 'uPar', 2, parX, parY);
      set(progRing, 'uAlpha', 1, ringAlpha);
      if (dark) set(progRing, 'uInk', 3, 1, 1, 1); else set(progRing, 'uInk', 3, 0.1, 0.09, 0.15);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, (SEG + 1) * 2);
      gl.depthMask(true);
    }
    gl.bindVertexArray(null);

    // if this machine keeps missing frames, paint at a lower resolution rather than stutter
    if (moving && gap < 250) {
      slow = gap > 24 ? slow + 1 : Math.max(0, slow - 0.25);
      if (slow > 24 && quality > 0.6) { quality = Math.max(0.6, quality * 0.85); slow = 0; }
    }
    if (moving && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  /* ---------- events ---------- */
  window.addEventListener('scroll', kick, { passive: true });
  window.addEventListener('resize', kick);
  document.addEventListener('visibilitychange', function () { last = 0; if (!document.hidden) kick(); });
  document.addEventListener('sp:mode', function () { plan(); kick(); });
  if (darkQuery.addEventListener) darkQuery.addEventListener('change', function () { plan(); kick(); });
  if (still.addEventListener) still.addEventListener('change', kick);
  window.addEventListener('pointermove', function (e) {
    if (!cw) return;
    pointer.tx = e.clientX / cw * 2 - 1; pointer.ty = 1 - e.clientY / ch * 2; pointer.has = true;
  }, { passive: true });
  root.addEventListener('pointerleave', function () { pointer.has = false; pointer.fresh = true; });
  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); if (raf) cancelAnimationFrame(raf); raf = 0; root.classList.remove('sp-gl'); });
  canvas.addEventListener('webglcontextrestored', function () { window.location.reload(); });

  if (isDark()) gl.clearColor(0.055, 0.055, 0.06, 1); else gl.clearColor(0.957, 0.945, 0.918, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  root.classList.add('sp-gl');
  loadPhotos();
  drawText();
  if (hasRing && document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load('italic 400 120px "Instrument Serif"', 'Springtime'), document.fonts.load('400 120px "Ma Shan Zheng"', ringWords.join(''))])
      .then(drawText, function () { /* fallback faces stay on the ring */ });
  }
  kick();
})();
