(function () {
  'use strict';
  /* Liquid glass (LIQUID GLASS and TOP NAVIGATION in _sass/custom-style.scss).
     One WebGL2 context, off screen, renders every glass "surface" and copies the result into that
     surface's own 2D canvas, which sits under the surface's content (z-index -1).
       - A lens surface (the top bar's tabs, the phone drawer's tabs, the GitHub / X / mode buttons) is
         a row of plain items on one dim platter (CSS). A single glass lens sits on the current item,
         or on the one being pressed, and slides from item to item, like a tab bar's selection.
       - A group surface (the hero index) holds several buttons plus a liquid droplet that appears on
         the hovered button, flows to the next one as the pointer moves and fuses with the buttons it
         touches (smooth-min of their distance fields).
       - A solo surface is one button.
     Per pixel: the union distance field of the buttons' capsules, its gradient (central differences),
     a circular-arc convex bevel that bends the view inwards (strongest at the rim) plus a slight overall
     magnification, R/G/B bent by 1.12/1.00/0.88, an environment term from the 3D bevel normal,
     Schlick Fresnel rims lit from the upper left and (weaker) the lower right, a highlight that follows
     the pointer, and a soft shadow offset downwards. No backdrop blur.
     "Behind" is rebuilt from what the page shows there: the hero's footage (or poster) under its veil,
     else the nearest opaque background colour, then (lens surfaces) the translucent layers above it:
     the bar's tint and the platter.
     Interaction: hover swells the button, the pointer pulls it a little and lights the glass where it
     is, press squashes it; all on springs. Reduced motion keeps the lighting and drops the movement.
     Without WebGL2 nothing here runs and the CSS buttons stay. */
  var handoffClass = function () { document.documentElement.classList.remove('qlog-lens-handoff'); };
  if (!window.WebGL2RenderingContext || !window.matchMedia || !window.requestAnimationFrame) { handoffClass(); return; }

  var MAX = 16;
  var root = document.documentElement;
  var wide = window.matchMedia('(min-width: 850px)');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var hero = document.querySelector('.qlog-hero');
  var video = document.querySelector('.qlog-hero-video');

  var GROUPS = [
    // #sidebar is the top bar from 850px and Chirpy's slide-in drawer below it. The tabs share one
    // platter; the lens rests on the current page's tab and follows a press (sticky: it stays on the
    // tab that was clicked while the next page loads).
    { host: '#sidebar ul.nav', margin: 8, items: 'a.nav-link', lens: true, sticky: true, chrome: true },
    // GitHub, X and the mode toggle share a platter too; the lens shows only while one is pressed.
    { host: '#sidebar .sidebar-bottom', margin: 8, items: '#mode-toggle, .sidebar-social-icon', lens: true, chrome: true },
    { host: '.qlog-index ol', margin: 18, items: 'a', drop: 'a' }
  ];
  var SOLO = '.btn-hero, .share-btn, .about-link-btn, .link-btn, .fp-back, .fp-controls button, ' +
    '.pagination .page-link, #back-to-top, #sidebar-trigger, #search-trigger';
  var INK = '.btn-primary-hero, .pagination .page-item.active .page-link';
  var SOLO_MARGIN = 16;
  var HANDOFF = 'qlog-lens';   // sessionStorage: where the nav lens was when the page was left

  var VERT = '#version 300 es\nin vec2 aPos;\nvoid main() { gl_Position = vec4(aPos, 0.0, 1.0); }\n';
  var FRAG = [
    '#version 300 es',
    'precision highp float;',
    'uniform vec2 uRes;',               // this surface, device px
    'uniform float uDpr;',
    'uniform vec2 uOrigin;',            // surface top-left, viewport CSS px
    'uniform int uCount;',
    'uniform vec4 uRect[' + MAX + '];',  // x, y, w, h: CSS px, surface-relative, y down
    'uniform vec4 uState[' + MAX + '];', // hover, active, ink, press (0..1)
    'uniform vec4 uDrop;',
    'uniform float uDropOn;',
    'uniform float uDropK;',            // fusing radius: wide while the droplet travels, tight at rest
    'uniform vec3 uPointer;',           // x, y (surface CSS px), strength
    'uniform vec3 uBg;',
    'uniform vec3 uBase;',              // what lies behind outside the hero
    'uniform vec4 uOver;',              // a tint over the backdrop (the bar), straight alpha
    'uniform vec3 uTint;',
    'uniform float uTintMix;',
    'uniform vec3 uRim;',
    'uniform vec3 uInk;',
    'uniform vec4 uShadow;',
    'uniform int uHero;',
    'uniform vec2 uHeroY;',             // hero top, height: viewport CSS px
    'uniform vec2 uHeroX;',             // hero left, width
    'uniform int uMedia;',
    'uniform sampler2D uTex;',
    'uniform vec4 uMediaBox;',          // footage as drawn (object-fit: cover), viewport CSS px
    'uniform float uMediaAlpha;',
    'out vec4 outColor;',

    'float sdCapsule(vec2 p, vec4 r) {',
    '  vec2 b = r.zw * 0.5;',
    '  float rad = min(b.x, b.y);',
    '  vec2 q = abs(p - r.xy - b) - b + rad;',
    '  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;',
    '}',
    'float smin(float a, float b, float k) {',
    '  float h = max(k - abs(a - b), 0.0) / k;',
    '  return min(a, b) - h * h * k * 0.25;',
    '}',
    // Union of the buttons; the droplet fuses with whatever it touches.
    'float field(vec2 p) {',
    '  float d = 1e5;',
    '  for (int i = 0; i < ' + MAX + '; i++) { if (i >= uCount) break; d = min(d, sdCapsule(p, uRect[i])); }',
    '  if (uDropOn > 0.02) d = smin(d, sdCapsule(p, uDrop), uDropK * uDropOn);',
    '  return d;',
    '}',
    // .qlog-hero-shade's vertical wash: alpha of --bg over the footage.
    'float veil(float t) {',
    '  t = clamp(t, 0.0, 1.0);',
    '  if (t < 0.30) return mix(0.62, 0.18, t / 0.30);',
    '  if (t < 0.62) return mix(0.18, 0.22, (t - 0.30) / 0.32);',
    '  return mix(0.22, 1.0, (t - 0.62) / 0.38);',
    '}',
    'vec3 behind(vec2 s) {',
    '  vec3 c = uBase;',
    '  if (uHero == 1 && s.y >= uHeroY.x && s.y < uHeroY.x + uHeroY.y && s.x >= uHeroX.x && s.x < uHeroX.x + uHeroX.y) {',
    '    c = uBg;',
    '    if (uMedia == 1) c = mix(c, texture(uTex, clamp((s - uMediaBox.xy) / uMediaBox.zw, 0.0, 1.0)).rgb, uMediaAlpha);',
    '    c = mix(c, uBg, veil((s.y - uHeroY.x) / uHeroY.y));',
    '  }',
    '  return mix(c, uOver.rgb, uOver.a);',
    '}',

    'void main() {',
    '  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;',
    '  float d = field(p);',
    '  float ds = field(p - vec2(0.0, 4.0));',
    '  vec4 col = vec4(uShadow.rgb, 1.0) * uShadow.a * (1.0 - smoothstep(-6.0, 13.0, ds));',
    '  if (d < 1.0) {',
    // Nearest button: its centre, size and state drive the lens.
    '    int k = 0; float best = 1e5;',
    '    for (int i = 0; i < ' + MAX + '; i++) { if (i >= uCount) break; float di = sdCapsule(p, uRect[i]); if (di < best) { best = di; k = i; } }',
    '    vec4 r = uRect[k];',
    '    vec4 st = uState[k];',
    '    if (uDropOn > 0.02 && sdCapsule(p, uDrop) < best) { r = uDrop; st = vec4(max(st.x, uDropOn), st.y, st.z, st.w); }',
    '    float H = min(r.z, r.w) * 0.5;',
    // A wide difference step rounds off the crease where a long pill's flat side meets its end cap.
    '    float e = max(0.5, H * 0.18);',
    '    vec2 g = vec2(field(p + vec2(e, 0.0)) - field(p - vec2(e, 0.0)), field(p + vec2(0.0, e)) - field(p - vec2(0.0, e)));',
    '    float gLen = length(g);',
    '    g = gLen > 1e-4 ? g / gLen : vec2(0.0);',
    // Convex bevel: t = 0 on the flat top, 1 at the rim; the view bends inwards by (1 - cos).
    '    float t = 1.0 - clamp(-d / (H * (0.95 - 0.25 * st.w)), 0.0, 1.0);',
    '    float cosT = sqrt(max(1.0 - t * t, 0.0));',
    '    float bend = 1.0 - cosT;',
    '    vec2 off = -g * bend * H * (1.25 + 0.35 * st.x - 0.4 * st.w);',
    '    vec2 c = r.xy + r.zw * 0.5;',
    '    vec2 s = c + (p - c) * (0.84 - 0.05 * st.x + 0.08 * st.w) + uOrigin;',
    '    vec3 glass = vec3(behind(s + off * 1.12).r, behind(s + off).g, behind(s + off * 0.88).b);',
    // Environment: the upper bevel catches the sky, the lower bevel sinks a little.
    '    vec3 n = vec3(g * t, cosT);',
    '    glass += uRim * 0.20 * max(-n.y, 0.0);',
    '    glass *= 1.0 - 0.16 * max(n.y, 0.0);',
    '    glass = mix(glass, uTint, uTintMix + 0.08 * st.x + 0.12 * st.y);',
    '    glass = mix(glass, uInk, 0.86 * st.z);',
    // Fresnel rims (Schlick), from two directions, plus the pointer as a moving light.
    '    float F = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);',
    '    vec2 L = normalize(vec2(-0.55, -0.85));',
    '    vec2 toP = uPointer.xy - p;',
    '    float pd = length(toP);',
    '    vec2 Lp = pd > 1e-3 ? toP / pd : vec2(0.0);',
    '    float rim = 0.35 + 1.25 * max(dot(g, L), 0.0) + 0.6 * max(dot(g, -L), 0.0) + 1.4 * uPointer.z * max(dot(g, Lp), 0.0);',
    '    glass += uRim * F * rim;',
    '    glass += uRim * uPointer.z * 0.20 * exp(-pd * pd / (H * H * 3.0)) * (1.0 - 0.5 * st.z);',
    '    float cover = clamp(0.5 - d * uDpr, 0.0, 1.0);',
    '    col = mix(col, vec4(min(glass, 1.0), 1.0), cover);',
    '  }',
    '  outColor = col;',
    '}'
  ].join('\n');

  var glCanvas = document.createElement('canvas');
  var gl = null, prog = null, tex = null, u = {};
  var probe = document.createElement('span');
  probe.hidden = true;
  probe.setAttribute('aria-hidden', 'true');
  var surfaces = [], byItem = new Map();
  var poster = null, uploaded = null, uploadedTime = -1;
  var raf = 0, until = 0, palette = null;

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }

  function setup() {
    gl = glCanvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return false;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    } catch (err) {
      if (window.console) console.warn('qlog-glass: shader failed, keeping the flat buttons.', err);
      gl = null;
      return false;
    }
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    ['uRes', 'uDpr', 'uOrigin', 'uCount', 'uRect', 'uState', 'uDrop', 'uDropOn', 'uDropK', 'uPointer', 'uBg', 'uBase', 'uOver',
      'uTint', 'uTintMix', 'uRim', 'uInk', 'uShadow', 'uHero', 'uHeroY', 'uHeroX', 'uMedia', 'uTex', 'uMediaBox', 'uMediaAlpha'].forEach(function (name) {
      u[name] = gl.getUniformLocation(prog, name);
    });
    tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(u.uTex, 0);
    uploaded = null;
    uploadedTime = -1;
    return true;
  }

  /* CSS colour (custom properties, color-mix) to [r, g, b, a] in 0..1. */
  function color(value) {
    probe.style.color = value;
    var str = getComputedStyle(probe).color;
    var n = (str.match(/-?[\d.]+(?:e-?\d+)?/g) || []).map(Number);
    if (/^color\(srgb/.test(str)) return [n[0] || 0, n[1] || 0, n[2] || 0, n.length > 3 ? n[3] : 1];
    return [(n[0] || 0) / 255, (n[1] || 0) / 255, (n[2] || 0) / 255, n.length > 3 ? n[3] : 1];
  }

  function readPalette() {
    palette = {
      bg: color('var(--bg)'), tint: color('var(--qlog-glass-tint)'), rim: color('var(--qlog-glass-rim)'),
      ink: color('var(--text-1)'), shadow: color('var(--qlog-glass-shadow)'),
      // The nav lens has its own colour (in dark mode a tinted glass rather than white).
      lensTint: color('var(--qlog-lens-tint)'), lensRim: color('var(--qlog-lens-rim)'),
      lensMix: parseFloat(getComputedStyle(root).getPropertyValue('--qlog-lens-mix')) || 0.1
    };
  }

  /* The first solid background at or above el (a solo button: above it): what the glass sits on. */
  function baseOf(el, self) {
    for (var node = self ? el : el.parentElement; node && node !== root; node = node.parentElement) {
      var c = color(getComputedStyle(node).backgroundColor);
      if (c[3] > 0.5) return c;
    }
    return palette.bg;
  }

  /* What a lens surface sits on: the first opaque background at or above el (body and html count
     as the page colour), and the translucent layers above that (the bar's tint, the platter)
     composited into one straight-alpha colour. opaque says something solid hides the hero. */
  function stackOf(el) {
    var layers = [], base = null;
    for (var node = el; node && node !== root && node !== document.body; node = node.parentElement) {
      var c = color(getComputedStyle(node).backgroundColor);
      if (c[3] > 0.97) { base = c; break; }
      if (c[3] > 0.003) layers.push(c);
    }
    var over = [0, 0, 0, 0];
    for (var i = layers.length - 1; i >= 0; i--) {   // outermost first, the platter last (on top)
      var l = layers[i], a = l[3] + over[3] * (1 - l[3]);
      over = [0, 1, 2].map(function (j) { return (l[j] * l[3] + over[j] * over[3] * (1 - l[3])) / a; }).concat(a);
    }
    return { base: base || palette.bg, over: over, opaque: !!base };
  }

  function media() {
    if (!video) return null;
    if (video.readyState >= 2 && video.videoWidth) return { el: video, w: video.videoWidth, h: video.videoHeight };
    if (video.poster && video.classList.contains('is-playing')) {
      if (!poster || poster.dataset.src !== video.poster) {
        poster = new Image();
        poster.dataset.src = video.poster;
        poster.onload = function () { dirtyHero(); };
        poster.src = video.poster;
      }
      if (poster.complete && poster.naturalWidth) return { el: poster, w: poster.naturalWidth, h: poster.naturalHeight };
    }
    return null;
  }

  /* ---------- Springs: hover swell, pointer pull, press squash, velocity stretch ---------- */
  function itemState(el) {
    var st = byItem.get(el);
    if (!st) {
      st = { el: el, hover: 0, press: 0, wantHover: 0, wantPress: 0, x: 0, y: 0, vx: 0, vy: 0, s: 1, vs: 0, px: 0, py: 0, pull: [0, 0] };
      byItem.set(el, st);
    }
    return st;
  }

  function stepItem(st) {
    var moving = false;
    var ease = reduce.matches ? 1 : 0.2;
    st.hover += (st.wantHover - st.hover) * ease;
    st.press += (st.wantPress - st.press) * (reduce.matches ? 1 : 0.35);
    if (Math.abs(st.wantHover - st.hover) < 0.005) st.hover = st.wantHover; else moving = true;
    if (Math.abs(st.wantPress - st.press) < 0.005) st.press = st.wantPress; else moving = true;
    if (reduce.matches || st.surface && st.surface.def.lens) {   // on a platter only the lens moves
      if (st.el.style.transform) st.el.style.transform = '';
      return moving;
    }
    var swell = st.surface && st.surface.def.drop ? 0.02 : 0.045;   // in a group the droplet does most of the swelling
    var ts = 1 + swell * st.wantHover - 0.07 * st.wantPress;
    var tx = st.wantHover ? st.pull[0] : 0, ty = st.wantHover ? st.pull[1] : 0;
    // Springs with a little overshoot, like a drop of liquid settling (kept gentle).
    st.vs = st.vs * 0.5 + (ts - st.s) * 0.2; st.s += st.vs;
    st.vx = st.vx * 0.5 + (tx - st.x) * 0.16; st.x += st.vx;
    st.vy = st.vy * 0.5 + (ty - st.y) * 0.16; st.y += st.vy;
    var still = Math.abs(ts - st.s) < 0.001 && Math.abs(st.vs) < 0.001 && Math.abs(tx - st.x) < 0.05 && Math.abs(ty - st.y) < 0.05 && Math.abs(st.vx) < 0.05 && Math.abs(st.vy) < 0.05;
    if (still) { st.s = ts; st.x = tx; st.y = ty; st.vs = st.vx = st.vy = 0; } else moving = true;
    var stretch = Math.min(Math.abs(st.vx) * 0.008, 0.03);
    var sx = st.s * (1 + stretch), sy = st.s * (1 - stretch * 0.6);
    var identity = st.s === 1 && st.x === 0 && st.y === 0 && !stretch;
    st.el.style.transform = identity ? '' : 'translate(' + st.x.toFixed(2) + 'px,' + st.y.toFixed(2) + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
    return moving;
  }

  /* ---------- Surfaces ---------- */
  function makeCanvas(host, margin) {
    var c = document.createElement('canvas');
    c.className = 'qlog-glass-canvas';
    c.setAttribute('aria-hidden', 'true');
    c.style.inset = (-margin) + 'px';
    c.style.width = 'calc(100% + ' + (2 * margin) + 'px)';
    c.style.height = 'calc(100% + ' + (2 * margin) + 'px)';
    c.dataset.frames = '0';
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.style.isolation = 'isolate';
    host.prepend(c);
    return c;
  }

  function addSurface(def, host, items) {
    var sf = {
      host: host, def: def, canvas: makeCanvas(host, def.margin), ctx: null, items: items,
      visible: true, dirty: true, glassed: false, pointer: [0, 0, 0], wantPointer: 0,
      drop: def.drop || def.lens ? { x: 0, y: 0, w: 0, h: 0, vx: 0, vy: 0, vw: 0, vh: 0, on: 0, press: 0, target: null } : null,
      chosen: null
    };
    sf.ctx = sf.canvas.getContext('2d');
    surfaces.push(sf);
    items.forEach(function (el) { itemState(el).surface = sf; });
    if (window.IntersectionObserver) io.observe(host);
    host.addEventListener('pointermove', function (e) { onMove(sf, e); });
    var touch = function () { sf.dirty = true; kick(); };
    host.addEventListener('pointerleave', function () { sf.wantPointer = 0; items.forEach(function (el) { var st = itemState(el); st.wantHover = 0; st.wantPress = 0; }); if (sf.drop) sf.drop.target = null; touch(); });
    host.addEventListener('pointerdown', function (e) { var el = itemAt(sf, e.target); if (el) { itemState(el).wantPress = 1; touch(); } });
    ['pointerup', 'pointercancel'].forEach(function (type) { host.addEventListener(type, function () { items.forEach(function (el) { itemState(el).wantPress = 0; }); touch(); }); });
    if (def.sticky) host.addEventListener('click', function (e) { var el = itemAt(sf, e.target); if (el && !e.defaultPrevented) { sf.chosen = el; touch(); } });
    host.addEventListener('focusin', function (e) { var el = itemAt(sf, e.target); if (el && el.matches(':focus-visible')) { itemState(el).wantHover = 1; if (sf.drop) sf.drop.target = el; touch(); } });
    host.addEventListener('focusout', function (e) { var el = itemAt(sf, e.target); if (el) { itemState(el).wantHover = 0; if (sf.drop && sf.drop.target === el) sf.drop.target = null; touch(); } });
    return sf;
  }

  function itemAt(sf, node) {
    for (var i = 0; i < sf.items.length; i++) if (sf.items[i] === node || sf.items[i].contains(node)) return sf.items[i];
    return null;
  }

  function onMove(sf, e) {
    var el = itemAt(sf, e.target);
    sf.items.forEach(function (it) { if (it !== el) itemState(it).wantHover = 0; });
    if (el && e.pointerType !== 'touch') {
      var st = itemState(el), r = el.getBoundingClientRect();
      st.wantHover = 1;
      var dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      st.pull = [Math.max(-3, Math.min(3, dx * 0.1)), Math.max(-2, Math.min(2, dy * 0.12))];
      if (sf.drop) sf.drop.target = el;
    } else if (sf.drop) {
      sf.drop.target = null;
    }
    var cr = sf.canvas.getBoundingClientRect();
    var sx = sf.canvas.offsetWidth / (cr.width || 1), sy = sf.canvas.offsetHeight / (cr.height || 1);
    sf.pointer[0] = (e.clientX - cr.left) * sx;
    sf.pointer[1] = (e.clientY - cr.top) * sy;
    sf.wantPointer = e.pointerType === 'touch' ? 0 : 1;
    sf.dirty = true;
    kick();
  }

  /* The droplet appears on the button the pointer enters (never from somewhere else along the row),
     flows from button to button as the pointer moves on, and melts away where it is when the pointer
     leaves. */
  /* A lens surface's lens: on the item being pressed, else the one just clicked (sticky), else the
     keyboard-focused one, else the current page's tab; none of these and it melts away. */
  function lensTarget(sf) {
    var pick = null;
    sf.items.forEach(function (el) { if (!pick && itemState(el).wantPress) pick = el; });
    if (!pick && sf.chosen && sf.host.contains(sf.chosen)) pick = sf.chosen;
    sf.items.forEach(function (el) { if (!pick && el === document.activeElement && el.matches(':focus-visible')) pick = el; });
    sf.items.forEach(function (el) { if (!pick && el.closest('.nav-item.active')) pick = el; });
    return pick;
  }

  function stepDrop(sf, rects) {
    var d = sf.drop;
    var target = sf.def.lens ? lensTarget(sf) : d.target && d.target.matches(sf.def.drop) ? d.target : null;
    var r = target && rects.get(target);
    var wantPress = target ? itemState(target).press : 0;
    d.press += (wantPress - d.press) * (reduce.matches ? 1 : 0.3);
    if (Math.abs(wantPress - d.press) < 0.005) d.press = wantPress;
    if (!r) {
      d.on += (0 - d.on) * (reduce.matches ? 1 : 0.22);
      if (d.on < 0.02) d.on = 0;
      return d.on > 0;
    }
    if (d.on < 0.02 || reduce.matches) { d.x = r[0]; d.y = r[1]; d.w = r[2]; d.h = r[3]; d.vx = d.vy = d.vw = d.vh = 0; }
    // The nav lens flows slowly (about half a second, barely any overshoot) so a tab change reads as
    // liquid moving while the next page loads; the droplet stays quick. Steps are per 60 Hz frame,
    // scaled by the real frame time so 120 Hz screens are not twice as fast.
    var damp = sf.def.lens ? 0.68 : 0.52, pull = sf.def.lens ? 0.034 : 0.15;
    var n = Math.max(0.25, Math.min(3, (sf.dt || 16.7) / 16.7)), dn = Math.pow(damp, n);
    d.vx = d.vx * dn + (r[0] - d.x) * pull * n; d.x += d.vx * n;
    d.vy = d.vy * dn + (r[1] - d.y) * pull * n; d.y += d.vy * n;
    d.vw = d.vw * dn + (r[2] - d.w) * pull * n; d.w += d.vw * n;
    d.vh = d.vh * dn + (r[3] - d.h) * pull * n; d.h += d.vh * n;
    var travelling = Math.abs(r[0] - d.x) > 0.3 || Math.abs(r[1] - d.y) > 0.3 || Math.abs(r[2] - d.w) > 0.3 || Math.abs(r[3] - d.h) > 0.3 ||
      Math.abs(d.vx) > 0.05 || Math.abs(d.vy) > 0.05;
    if (!travelling) { d.x = r[0]; d.y = r[1]; d.w = r[2]; d.h = r[3]; d.vx = d.vy = d.vw = d.vh = 0; }
    d.on += (1 - d.on) * (reduce.matches ? 1 : 0.2);
    if (d.on > 0.99) d.on = 1;
    return travelling || d.on < 1 || d.press !== wantPress;
  }

  function render(sf) {
    var cv = sf.canvas;
    var cw = cv.offsetWidth, ch = cv.offsetHeight;
    if (cw < 1 || ch < 1) return false;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(cw * dpr), h = Math.round(ch * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (glCanvas.width < w || glCanvas.height < h) {
      glCanvas.width = Math.max(glCanvas.width, w);
      glCanvas.height = Math.max(glCanvas.height, h);
    }
    var cr = cv.getBoundingClientRect();
    var scale = cw / (cr.width || 1);   // undo the host's own transform (solo buttons scale)

    var rects = new Map(), count = 0, moving = false;
    var R = new Float32Array(MAX * 4), S = new Float32Array(MAX * 4);
    sf.items.forEach(function (el) {
      if (count >= MAX || !sf.host.contains(el)) return;
      var st = itemState(el);
      if (stepItem(st)) moving = true;
      var x, y, iw, ih;
      if (el === sf.host) {   // solo: the button itself, in its own (untransformed) layout box
        x = sf.def.margin - el.clientLeft; y = sf.def.margin - el.clientTop; iw = el.offsetWidth; ih = el.offsetHeight;
      } else {
        var r = el.getBoundingClientRect();
        x = (r.left - cr.left) * scale; y = (r.top - cr.top) * scale; iw = r.width * scale; ih = r.height * scale;
      }
      if (iw < 1 || ih < 1) return;
      rects.set(el, [x, y, iw, ih]);
      if (sf.def.lens) return;   // only the lens is glass; the items are plain text on the platter
      R.set([x, y, iw, ih], count * 4);
      S.set([st.hover, el.closest('.nav-item.active') ? 1 : 0, el.matches(INK) ? 1 : 0, st.press], count * 4);
      count++;
    });
    if (sf.drop && stepDrop(sf, rects)) moving = true;
    if (sf.def.lens) S.set([0, 1, 0, sf.drop.press], 0);   // the lens: lit like a selected tab, squashed by a press
    sf.pointer[2] += (sf.wantPointer - sf.pointer[2]) * (reduce.matches ? 1 : 0.18);
    if (Math.abs(sf.wantPointer - sf.pointer[2]) > 0.01) moving = true; else sf.pointer[2] = sf.wantPointer;

    var p = palette;
    var stack = sf.def.lens ? stackOf(sf.host) : null;
    var base = stack ? stack.base : baseOf(sf.host, false);
    var over = stack ? stack.over : [0, 0, 0, 0];
    gl.viewport(0, 0, w, h);
    gl.uniform2f(u.uRes, w, h);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform2f(u.uOrigin, cr.left, cr.top);
    gl.uniform1i(u.uCount, count);
    gl.uniform4fv(u.uRect, R);
    gl.uniform4fv(u.uState, S);
    var d = sf.drop;
    var stretch = d ? Math.min(Math.abs(d.vx) * (sf.def.lens ? 1.6 : 0.7), 6) : 0;
    var grow = d && sf.def.lens ? d.press * 2 : 0;   // a pressed lens swells a little, like a picked-up knob
    gl.uniform4f(u.uDrop, d ? d.x - stretch / 2 - grow : 0, d ? d.y + stretch * 0.08 - grow : 0, d ? d.w + stretch + grow * 2 : 0, d ? d.h - stretch * 0.16 + grow * 2 : 0);
    gl.uniform1f(u.uDropOn, d ? d.on : 0);
    gl.uniform1f(u.uDropK, d ? 5 + Math.min(Math.abs(d.vx) * 1.5, 5) : 1);
    gl.uniform3f(u.uPointer, sf.pointer[0], sf.pointer[1], sf.pointer[2]);
    gl.uniform3f(u.uBg, p.bg[0], p.bg[1], p.bg[2]);
    gl.uniform3f(u.uBase, base[0], base[1], base[2]);
    gl.uniform4f(u.uOver, over[0], over[1], over[2], over[3]);
    var tint = sf.def.lens ? p.lensTint : p.tint, rim = sf.def.lens ? p.lensRim : p.rim;
    gl.uniform3f(u.uTint, tint[0], tint[1], tint[2]);
    gl.uniform1f(u.uTintMix, sf.def.lens ? p.lensMix : 0.1);
    gl.uniform3f(u.uRim, rim[0], rim[1], rim[2]);
    gl.uniform3f(u.uInk, p.ink[0], p.ink[1], p.ink[2]);
    gl.uniform4f(u.uShadow, p.shadow[0], p.shadow[1], p.shadow[2], p.shadow[3]);

    var live = false, m = null;
    var hr = hero && hero.getBoundingClientRect();
    var overHero = !!hr && !(stack && stack.opaque) && hr.top < cr.bottom && hr.bottom > cr.top && hr.left < cr.right && hr.right > cr.left;
    gl.uniform1i(u.uHero, overHero ? 1 : 0);
    if (overHero) {
      gl.uniform2f(u.uHeroY, hr.top, Math.max(hr.height, 1));
      gl.uniform2f(u.uHeroX, hr.left, Math.max(hr.width, 1));
      m = media();
    }
    if (m) {
      var vr = video.getBoundingClientRect();
      var k = Math.max(vr.width / m.w, vr.height / m.h), mw = m.w * k, mh = m.h * k;
      gl.uniform4f(u.uMediaBox, vr.left + (vr.width - mw) / 2, vr.top + (vr.height - mh) / 2, mw, mh);
      gl.uniform1f(u.uMediaAlpha, parseFloat(getComputedStyle(video).opacity) || 0);
      var time = m.el === video ? video.currentTime : -2;
      if (uploaded !== m.el || uploadedTime !== time) {
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, m.el);
          uploaded = m.el;
          uploadedTime = time;
        } catch (_) { m = null; /* not decodable yet: the page colours stand in */ }
      }
      live = !!m && m.el === video && !video.paused;
    }
    gl.uniform1i(u.uMedia, m ? 1 : 0);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    sf.ctx.clearRect(0, 0, w, h);
    sf.ctx.drawImage(glCanvas, 0, glCanvas.height - h, w, h, 0, 0, w, h);
    cv.dataset.frames = String(Number(cv.dataset.frames) + 1);
    if (!sf.glassed) { sf.glassed = true; sf.host.classList.add('qlog-glassed'); if (sf.def.sticky) handoffClass(); }
    sf.dirty = false;
    // The bar rides over the page as it scrolls; anything over the playing clip follows its frames.
    return moving || live || (!!sf.def.chrome && overHero);
  }

  function enabled(sf) { return !sf.def.when || sf.def.when(); }

  function frame(now) {
    raf = 0;
    if (!gl || gl.isContextLost() || document.hidden) return;
    var again = false;
    surfaces.forEach(function (sf) {
      var on = enabled(sf);
      sf.canvas.hidden = !on;
      if (!on) { if (sf.glassed) { sf.glassed = false; sf.host.classList.remove('qlog-glassed'); sf.dirty = true; } return; }
      if (!sf.visible || !(sf.dirty || now < until || sf.busy)) { sf.last = 0; return; }
      sf.dt = sf.last ? now - sf.last : 16.7;
      sf.last = now;
      sf.busy = render(sf);
      if (sf.busy) again = true;
    });
    if (again || now < until) raf = requestAnimationFrame(frame);
  }

  function kick(ms) {
    if (ms) until = Math.max(until, performance.now() + ms);
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function dirtyAll(ms) { surfaces.forEach(function (sf) { sf.dirty = true; }); kick(ms); }
  function dirtyHero() { surfaces.forEach(function (sf) { if (sf.def.chrome || hero && hero.contains(sf.host)) sf.dirty = true; }); kick(); }
  function dirtyBar(ms) { surfaces.forEach(function (sf) { if (sf.def.chrome) sf.dirty = true; }); kick(ms); }

  var io = window.IntersectionObserver ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      surfaces.forEach(function (sf) { if (sf.host === en.target) { sf.visible = en.isIntersecting; if (sf.visible) sf.dirty = true; } });
    });
    kick();
  }, { rootMargin: '160px' }) : null;

  document.body.append(probe);
  if (!setup()) { probe.remove(); handoffClass(); return; }
  readPalette();

  GROUPS.forEach(function (def) {
    var host = document.querySelector(def.host);
    if (!host) return;
    var items = [].slice.call(host.querySelectorAll(def.items));
    if (items.length) addSurface(def, host, items);
  });
  var grouped = new Set();
  surfaces.forEach(function (sf) { sf.items.forEach(function (el) { grouped.add(el); }); });
  [].forEach.call(document.querySelectorAll(SOLO), function (el) {
    if (grouped.has(el) || el.closest('#sidebar')) return;
    addSurface({ margin: SOLO_MARGIN }, el, [el]);
  });
  root.classList.add('qlog-glass');

  /* Hand-off: a tab click starts the lens flowing; if the next page loads before it arrives, the new
     page picks it up where it was and lets it finish there (same layout only: wide screens, same
     width). Saved on pagehide, read once. */
  var navLens = surfaces.filter(function (sf) { return sf.def.sticky; })[0];
  if (navLens) {
    try {
      var saved = JSON.parse(sessionStorage.getItem(HANDOFF) || 'null');
      sessionStorage.removeItem(HANDOFF);
      if (saved && Date.now() - saved.t < 8000 && wide.matches && Math.abs(saved.vw - window.innerWidth) < 2 && !reduce.matches) {
        var dd = navLens.drop;
        ['x', 'y', 'w', 'h', 'vx', 'vy'].forEach(function (k) { dd[k] = Number(saved[k]) || 0; });
        dd.on = 1;
      }
    } catch (_) { /* storage blocked: the lens simply starts on this page's tab */ }
    window.addEventListener('pagehide', function () {
      var dd = navLens.drop;
      if (!navLens.chosen || !dd.on || !wide.matches) return;
      try {
        sessionStorage.setItem(HANDOFF, JSON.stringify({ x: dd.x, y: dd.y, w: dd.w, h: dd.h, vx: dd.vx, vy: dd.vy, vw: window.innerWidth, t: Date.now() }));
      } catch (_) { /* optional */ }
    });
  }
  if (!navLens || !wide.matches) handoffClass();

  glCanvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
    surfaces.forEach(function (sf) { sf.glassed = false; sf.host.classList.remove('qlog-glassed'); });
  });
  glCanvas.addEventListener('webglcontextrestored', function () { if (setup()) dirtyAll(); });

  var listen = function (mq, fn) { if (mq.addEventListener) mq.addEventListener('change', fn); else mq.addListener(fn); };
  var retheme = function () { readPalette(); dirtyAll(700); };
  listen(wide, function () { dirtyAll(300); });
  listen(reduce, function () { dirtyAll(); });
  listen(window.matchMedia('(prefers-color-scheme: dark)'), retheme);
  new MutationObserver(function (list) {
    if (list.some(function (r) { return r.attributeName === 'data-mode'; })) retheme(); else dirtyBar(500);
  }).observe(root, { attributes: true, attributeFilter: ['data-mode', 'class'] });
  window.addEventListener('scroll', function () { dirtyBar(500); }, { passive: true });
  window.addEventListener('resize', function () { dirtyAll(300); });
  var sidebar = document.getElementById('sidebar');
  if (sidebar) {
    sidebar.addEventListener('transitionrun', function () { dirtyBar(700); });
    sidebar.addEventListener('transitionend', function () { dirtyBar(60); });
  }
  // Back from the page cache: the lens returns to this page's tab.
  window.addEventListener('pageshow', function (e) { if (e.persisted) { surfaces.forEach(function (sf) { sf.chosen = null; }); dirtyAll(); } });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) dirtyAll(); });
  if (video) ['playing', 'loadeddata', 'seeked'].forEach(function (type) { video.addEventListener(type, dirtyHero); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { dirtyAll(); });
  kick(300);
})();
