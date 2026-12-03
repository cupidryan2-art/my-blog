(function () {
  'use strict';
  /* Liquid glass for the buttons in the desktop top bar (TOP NAVIGATION in _sass/custom-style.scss).
     One WebGL2 canvas sits under the bar's content. For every button it evaluates a rounded-capsule
     signed distance field, takes the edge gradient from it, and bends the view inwards along that
     gradient like a convex lens: the pixel at p shows what lies behind the bar a little closer to the
     button's centre, most strongly at the rim. R, G and B are bent by 1.12, 1.00 and 0.88 of that
     offset. Two Fresnel rims (light from the upper left and a weaker bounce from the lower right) and a
     soft shadow offset downwards finish it. No backdrop blur is used for the buttons.
     "Behind" is rebuilt in the shader from what the page actually shows there: the home hero's footage
     (or its poster), the hero's veil (.qlog-hero-shade's vertical wash) and the bar's own background
     colour. Elsewhere the bar sits on a flat colour, so only the rims, tint and shadow show.
     Without WebGL2 (or below 850px, where Chirpy's own bar is used) nothing changes: the CSS outlines
     stay. Colours come from --qlog-glass-tint / --qlog-glass-rim / --qlog-glass-shadow and --bg. */
  var sidebar = document.getElementById('sidebar');
  if (!sidebar || !window.matchMedia || !window.WebGL2RenderingContext) return;

  var MAX = 16;
  var TARGETS = 'ul.nav a.nav-link, .qlog-nav-search search, .sidebar-bottom #mode-toggle, .sidebar-bottom .sidebar-social-icon';
  var root = document.documentElement;
  var wide = window.matchMedia('(min-width: 850px)');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var hero = document.querySelector('.qlog-hero');
  var video = document.querySelector('.qlog-hero-video');

  var VERT = '#version 300 es\n' +
    'in vec2 aPos;\n' +
    'void main() { gl_Position = vec4(aPos, 0.0, 1.0); }\n';

  var FRAG = '#version 300 es\n' +
    'precision highp float;\n' +
    'uniform vec2 uRes;\n' +          // canvas size in device px
    'uniform float uDpr;\n' +
    'uniform vec2 uOrigin;\n' +       // canvas top-left in viewport CSS px
    'uniform int uCount;\n' +
    'uniform vec4 uRect[' + MAX + '];\n' +   // button boxes: x, y, w, h in CSS px, canvas-relative, y down
    'uniform vec2 uState[' + MAX + '];\n' +  // hover/focus 0..1, active 0/1
    'uniform vec3 uBg;\n' +
    'uniform vec4 uBar;\n' +          // the bar's own background (straight alpha)
    'uniform vec3 uTint;\n' +
    'uniform vec3 uRim;\n' +
    'uniform vec4 uShadow;\n' +
    'uniform int uHero;\n' +
    'uniform vec2 uHeroY;\n' +        // hero top and height, viewport CSS px
    'uniform int uMedia;\n' +
    'uniform sampler2D uTex;\n' +
    'uniform vec4 uMediaBox;\n' +     // where the footage is drawn (object-fit: cover), viewport CSS px
    'uniform float uMediaAlpha;\n' +
    'out vec4 outColor;\n' +

    // Signed distance to a capsule-cornered box (corner radius = half the short side).
    'float sdCapsule(vec2 p, vec4 r) {\n' +
    '  vec2 b = r.zw * 0.5;\n' +
    '  float rad = min(b.x, b.y);\n' +
    '  vec2 q = abs(p - r.xy - b) - b + rad;\n' +
    '  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;\n' +
    '}\n' +

    // .qlog-hero-shade's vertical wash: alpha of --bg over the footage, by position down the hero.
    'float veil(float t) {\n' +
    '  t = clamp(t, 0.0, 1.0);\n' +
    '  if (t < 0.30) return mix(0.62, 0.18, t / 0.30);\n' +
    '  if (t < 0.62) return mix(0.18, 0.22, (t - 0.30) / 0.32);\n' +
    '  return mix(0.22, 1.0, (t - 0.62) / 0.38);\n' +
    '}\n' +

    // What the page shows behind the bar at viewport point s.
    'vec3 behind(vec2 s) {\n' +
    '  vec3 c = uBg;\n' +
    '  if (uHero == 1 && s.y >= uHeroY.x && s.y < uHeroY.x + uHeroY.y) {\n' +
    '    if (uMedia == 1) c = mix(c, texture(uTex, clamp((s - uMediaBox.xy) / uMediaBox.zw, 0.0, 1.0)).rgb, uMediaAlpha);\n' +
    '    c = mix(c, uBg, veil((s.y - uHeroY.x) / uHeroY.y));\n' +
    '  }\n' +
    '  return mix(c, uBar.rgb, uBar.a);\n' +
    '}\n' +

    'void main() {\n' +
    '  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;\n' +
    '  vec2 shadowShift = vec2(0.0, 3.0);\n' +
    '  float d = 1e5, ds = 1e5;\n' +
    '  int k = -1;\n' +
    '  for (int i = 0; i < ' + MAX + '; i++) {\n' +
    '    if (i >= uCount) break;\n' +
    '    float di = sdCapsule(p, uRect[i]);\n' +
    '    if (di < d) { d = di; k = i; }\n' +
    '    ds = min(ds, sdCapsule(p - shadowShift, uRect[i]));\n' +
    '  }\n' +
    // Soft shadow, offset downwards; the glass covers the part under it.
    '  vec4 col = vec4(uShadow.rgb, 1.0) * uShadow.a * (1.0 - smoothstep(-5.0, 9.0, ds));\n' +
    '  if (k >= 0 && d < 1.0) {\n' +
    '    vec4 r = uRect[k];\n' +
    '    vec2 st = uState[k];\n' +
    // Edge gradient of the distance field (central differences): the outward surface direction.
    '    float e = 0.5;\n' +
    '    vec2 g = vec2(sdCapsule(p + vec2(e, 0.0), r) - sdCapsule(p - vec2(e, 0.0), r),\n' +
    '                  sdCapsule(p + vec2(0.0, e), r) - sdCapsule(p - vec2(0.0, e), r));\n' +
    '    float gLen = length(g);\n' +
    '    g = gLen > 1e-4 ? g / gLen : vec2(0.0);\n' +
    // Convex lens: a circular-arc bevel; t = 0 on the flat top, 1 at the rim.
    '    float half_ = min(r.z, r.w) * 0.5;\n' +
    '    float t = 1.0 - clamp(-d / (half_ * 0.9), 0.0, 1.0);\n' +
    '    float cosT = sqrt(max(1.0 - t * t, 0.0));\n' +
    '    float bend = 1.0 - cosT;\n' +
    '    vec2 off = -g * bend * half_ * (0.62 + 0.22 * st.x);\n' +
    '    vec2 c = r.xy + r.zw * 0.5;\n' +
    '    vec2 s = c + (p - c) * (0.93 - 0.03 * st.x) + uOrigin;\n' +   // a touch of magnification overall
    '    vec3 glass = vec3(behind(s + off * 1.12).r, behind(s + off).g, behind(s + off * 0.88).b);\n' +
    '    glass = mix(glass, uTint, 0.06 + 0.07 * st.x + 0.09 * st.y);\n' +
    // Fresnel (Schlick) on the bevel, lit from the upper left with a weaker bounce from the lower right.
    '    float F = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);\n' +
    '    vec2 L = normalize(vec2(-0.55, -0.85));\n' +
    '    glass += uRim * F * (0.3 + 1.1 * max(dot(g, L), 0.0) + 0.55 * max(dot(g, -L), 0.0));\n' +
    '    float cover = clamp(0.5 - d * uDpr, 0.0, 1.0);\n' +
    '    col = mix(col, vec4(min(glass, 1.0), 1.0), cover);\n' +
    '  }\n' +
    '  outColor = col;\n' +
    '}\n';

  var canvas = document.createElement('canvas');
  canvas.className = 'qlog-glass-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.frames = '0';
  var probe = document.createElement('span');
  probe.hidden = true;
  var gl = null, prog = null, tex = null, u = {};
  var poster = null, uploaded = null, uploadedTime = -1;
  var states = new WeakMap();
  var until = 0, raf = 0, ready = false;

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function setup() {
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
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
    ['uRes', 'uDpr', 'uOrigin', 'uCount', 'uRect', 'uState', 'uBg', 'uBar', 'uTint', 'uRim', 'uShadow',
      'uHero', 'uHeroY', 'uMedia', 'uTex', 'uMediaBox', 'uMediaAlpha'].forEach(function (name) {
      u[name] = gl.getUniformLocation(prog, name);
    });
    tex = gl.createTexture();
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

  /* Resolve a CSS colour (custom properties, color-mix) to [r, g, b, a] in 0..1. */
  function color(value) {
    probe.style.color = value;
    var str = getComputedStyle(probe).color;
    var n = (str.match(/-?[\d.]+(?:e-?\d+)?/g) || []).map(Number);
    if (/^color\(srgb/.test(str)) return [n[0] || 0, n[1] || 0, n[2] || 0, n.length > 3 ? n[3] : 1];
    return [(n[0] || 0) / 255, (n[1] || 0) / 255, (n[2] || 0) / 255, n.length > 3 ? n[3] : 1];
  }

  /* The picture behind the hero: the playing clip, else the poster while it stands in for it. */
  function media() {
    if (!video) return null;
    if (video.readyState >= 2 && video.videoWidth) return { el: video, w: video.videoWidth, h: video.videoHeight };
    if (video.poster && video.classList.contains('is-playing')) {
      if (!poster || poster.dataset.src !== video.poster) {
        poster = new Image();
        poster.dataset.src = video.poster;
        poster.onload = function () { kick(0); };
        poster.src = video.poster;
      }
      if (poster.complete && poster.naturalWidth) return { el: poster, w: poster.naturalWidth, h: poster.naturalHeight };
    }
    return null;
  }

  function draw() {
    var box = canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(1, Math.round(box.width * dpr)), h = Math.max(1, Math.round(box.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);

    var rects = new Float32Array(MAX * 4), st = new Float32Array(MAX * 2), count = 0, moving = false;
    var els = sidebar.querySelectorAll(TARGETS);
    for (var i = 0; i < els.length && count < MAX; i++) {
      var el = els[i], r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      var want = el.matches(':hover') || el.matches(':focus-visible') || el.matches(':focus-within') ? 1 : 0;
      var cur = states.has(el) ? states.get(el) : want;
      cur = reduce.matches ? want : cur + (want - cur) * 0.22;
      if (Math.abs(want - cur) < 0.01) cur = want; else moving = true;
      states.set(el, cur);
      rects.set([r.left - box.left, r.top - box.top, r.width, r.height], count * 4);
      st.set([cur, el.closest('.nav-item.active') ? 1 : 0], count * 2);
      count++;
    }

    var bg = color('var(--bg)'), bar = color(getComputedStyle(sidebar).backgroundColor);
    var tint = color('var(--qlog-glass-tint)'), rim = color('var(--qlog-glass-rim)'), shadow = color('var(--qlog-glass-shadow)');
    gl.uniform2f(u.uRes, w, h);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform2f(u.uOrigin, box.left, box.top);
    gl.uniform1i(u.uCount, count);
    gl.uniform4fv(u.uRect, rects);
    gl.uniform2fv(u.uState, st);
    gl.uniform3f(u.uBg, bg[0], bg[1], bg[2]);
    gl.uniform4f(u.uBar, bar[0], bar[1], bar[2], bar[3]);
    gl.uniform3f(u.uTint, tint[0], tint[1], tint[2]);
    gl.uniform3f(u.uRim, rim[0], rim[1], rim[2]);
    gl.uniform4f(u.uShadow, shadow[0], shadow[1], shadow[2], shadow[3]);

    var underBar = false, m = null;
    if (hero) {
      var hr = hero.getBoundingClientRect();
      underBar = hr.top < box.bottom && hr.bottom > box.top;
      gl.uniform1i(u.uHero, underBar ? 1 : 0);
      gl.uniform2f(u.uHeroY, hr.top, Math.max(hr.height, 1));
      if (underBar) m = media();
    } else {
      gl.uniform1i(u.uHero, 0);
    }
    if (m) {
      // object-fit: cover, centred, inside the video's (transformed) box.
      var vr = video.getBoundingClientRect();
      var scale = Math.max(vr.width / m.w, vr.height / m.h);
      var mw = m.w * scale, mh = m.h * scale;
      gl.uniform4f(u.uMediaBox, vr.left + (vr.width - mw) / 2, vr.top + (vr.height - mh) / 2, mw, mh);
      gl.uniform1f(u.uMediaAlpha, parseFloat(getComputedStyle(video).opacity) || 0);
      var time = m.el === video ? video.currentTime : -2;
      if (uploaded !== m.el || uploadedTime !== time) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, m.el);
          uploaded = m.el;
          uploadedTime = time;
        } catch (_) { m = null; /* not decodable yet: the bar colours stand in */ }
      }
    }
    gl.uniform1i(u.uMedia, m ? 1 : 0);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.dataset.frames = String(Number(canvas.dataset.frames) + 1);
    if (!ready) { ready = true; root.classList.add('qlog-glass'); }
    // Keep drawing while the footage moves under the bar or a button is still easing.
    return moving || (underBar && m && m.el === video && !video.paused);
  }

  function frame(now) {
    raf = 0;
    if (!gl || gl.isContextLost() || !wide.matches || document.hidden) return;
    var again = draw();
    if (again || now < until) raf = requestAnimationFrame(frame);
  }

  function kick(ms) {
    until = Math.max(until, performance.now() + (ms || 0));
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function place() {
    if (wide.matches && gl) {
      canvas.hidden = false;
      if (ready) root.classList.add('qlog-glass');
      kick(300);
    } else {
      canvas.hidden = true;
      root.classList.remove('qlog-glass');
    }
  }

  sidebar.prepend(canvas);
  sidebar.append(probe);
  if (!setup()) { canvas.remove(); probe.remove(); return; }

  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
    ready = false;
    root.classList.remove('qlog-glass');
  });
  canvas.addEventListener('webglcontextrestored', function () { if (setup()) kick(0); });

  var listen = function (mq, fn) { if (mq.addEventListener) mq.addEventListener('change', fn); else mq.addListener(fn); };
  listen(wide, place);
  listen(reduce, function () { kick(0); });
  listen(window.matchMedia('(prefers-color-scheme: dark)'), function () { kick(600); });
  new MutationObserver(function () { kick(600); }).observe(root, { attributes: true, attributeFilter: ['data-mode', 'class'] });
  window.addEventListener('scroll', function () { kick(500); }, { passive: true });
  window.addEventListener('resize', function () { kick(300); });
  ['pointerover', 'pointerout', 'focusin', 'focusout'].forEach(function (type) { sidebar.addEventListener(type, function () { kick(150); }); });
  sidebar.addEventListener('transitionrun', function () { kick(700); });
  sidebar.addEventListener('transitionend', function () { kick(60); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) kick(0); });
  if (video) ['playing', 'loadeddata', 'seeked'].forEach(function (type) { video.addEventListener(type, function () { kick(0); }); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { kick(0); });
  place();
})();
