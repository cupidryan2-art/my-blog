(function () {
  'use strict';
  /* Editions hero: as the reader scrolls through .ed-hero, the painting dissolves in blotches into a silvery
     engraving negative (edges + inverted tone + diagonal hatching) under a sky of twinkling stars, with
     sparks along the dissolving edge. Scroll progress p is the same as in assets/editions/editions.js.
     The canvas replaces the <img> only once it has drawn (html.ed-gl); without WebGL2, or with reduced
     motion, the CSS filter fallback in assets/editions/editions.scss is what shows. */
  var hero = document.querySelector('.ed-hero');
  var img = hero && hero.querySelector('.ed-hero-img');
  var canvas = hero && hero.querySelector('.ed-hero-fx');
  if (!img || !canvas) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' });
  if (!gl) return;
  var root = document.documentElement;

  var VS = '#version 300 es\nin vec2 a;out vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}';
  var FS = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 v;out vec4 o;',
    'uniform sampler2D T;uniform vec2 R;uniform vec2 I;uniform vec2 F;uniform float P;uniform float Tm;uniform float D;',
    'float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
    ' return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}',
    'float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n2(p);p*=2.03;a*=.5;}return s;}',
    'float L(vec3 c){return dot(c,vec3(.299,.587,.114));}',
    'vec2 cover(vec2 frag){',
    ' float s=max(R.x/I.x,R.y/I.y)*(1.04+P*.06);',
    ' vec2 size=I*s; vec2 off=(R-size)*F;',
    ' vec2 uv=(frag-off)/size; return vec2(uv.x,1.-uv.y);}',
    'float lum(vec2 uv){return L(texture(T,uv).rgb);}',
    'float stars(vec2 frag,float cell,float dens){',
    ' vec2 id=floor(frag/cell);float h=h1(id);if(h<dens)return 0.;',
    ' vec2 c=(id+.2+.6*vec2(h1(id+3.1),h1(id+7.7)))*cell;vec2 d=frag-c;',
    ' float tw=.55+.45*sin(Tm*(.8+h*2.6)+h*60.);',
    ' float core=smoothstep(1.8*D,0.,length(d));',
    ' float flare=h>.992?(exp(-abs(d.x)/(1.2*D))*exp(-abs(d.y)/(14.*D))+exp(-abs(d.y)/(1.2*D))*exp(-abs(d.x)/(14.*D)))*.9:0.;',
    ' return (core+flare)*tw;}',
    'void main(){',
    ' vec2 frag=v*R;',
    ' vec2 uv=cover(frag);',
    ' vec3 col=texture(T,uv).rgb;',
    ' vec2 px=1.4/I;',
    ' float tl=lum(uv+vec2(-px.x,px.y)),t=lum(uv+vec2(0,px.y)),tr=lum(uv+px);',
    ' float l=lum(uv-vec2(px.x,0)),r=lum(uv+vec2(px.x,0));',
    ' float bl=lum(uv-px),b=lum(uv-vec2(0,px.y)),br=lum(uv+vec2(px.x,-px.y));',
    ' float gx=-tl-2.*l-bl+tr+2.*r+br, gy=-tl-2.*t-tr+bl+2.*b+br;',
    ' float e=clamp(length(vec2(gx,gy))*1.6,0.,1.);',
    ' float neg=1.-L(col);',
    ' float hatch=.5+.5*sin((uv.x*.7+uv.y)*I.y*.55);',
    ' float tone=pow(neg,2.4)*mix(.78,1.,hatch);',
    ' vec3 silver=vec3(.84,.86,.9);',
    ' vec3 engr=vec3(.035,.04,.055)+silver*(e*.95+tone*.5);',
    ' engr+=(h1(frag+fract(Tm)*91.)-.5)*.05;',
    ' float dark=1.-clamp(L(engr)*1.6,0.,1.);',
    ' float sky=stars(frag,26.*D,.94)*dark+stars(frag+13.*D,61.*D,.9)*.8;',
    ' float n=fbm(uv*vec2(3.,4.5)+vec2(1.7,.3));',
    ' float th=P*1.35-.18;',
    ' float m=smoothstep(n-.06,n+.06,th);',
    ' float edge=smoothstep(.09,0.,abs(th-n))*step(.001,P)*(1.-step(.999,P));',
    ' float sparks=stars(frag+7.*D,9.*D,.82)*edge*1.6;',
    ' vec3 outc=mix(col,engr+vec3(sky),m);',
    ' outc+=vec3(1.,.95,.86)*(sparks+edge*.18);',
    ' outc*=mix(1.,.82,P);',
    ' o=vec4(outc,1.);',
    '}'
  ].join('\n');

  function shader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { throw new Error(gl.getShaderInfoLog(s)); }
    return s;
  }
  var prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (err) { return; }   // the CSS fallback stays
  gl.useProgram(prog);
  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  var U = {};
  ['T', 'R', 'I', 'F', 'P', 'Tm', 'D'].forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });

  // Focus: the CSS object-position of the <img>, as fractions.
  var focus = (img.style.getPropertyValue('--focus') || '50% 30%').trim().split(/\s+/).map(function (s) { return (parseFloat(s) || 50) / 100; });

  var tex = null, ready = false, visible = true, raf = 0, t0 = performance.now(), dpr = 1;

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
  }

  function progress() {
    var span = hero.offsetHeight - window.innerHeight;
    return span > 0 ? Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / span)) : 1;
  }

  function draw() {
    raf = 0;
    if (!ready) return;
    var p = progress();
    gl.uniform2f(U.R, canvas.width, canvas.height);
    gl.uniform2f(U.I, img.naturalWidth, img.naturalHeight);
    gl.uniform2f(U.F, focus[0], 1 - focus[1]);
    gl.uniform1f(U.P, p);
    gl.uniform1f(U.Tm, (performance.now() - t0) / 1000);
    gl.uniform1f(U.D, dpr);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!root.classList.contains('ed-gl')) root.classList.add('ed-gl');
    // Keep twinkling while the stars are out and the hero is on screen.
    if (visible && p > 0.02 && p < 1) raf = window.requestAnimationFrame(draw);
  }
  function kick() { if (!raf && ready && visible) raf = window.requestAnimationFrame(draw); }

  function upload() {
    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.uniform1i(U.T, 0);
    ready = true;
    size();
    kick();
  }

  if (img.complete && img.naturalWidth) upload();
  else img.addEventListener('load', upload, { once: true });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; kick(); }).observe(hero);
  }
  window.addEventListener('scroll', kick, { passive: true });
  window.addEventListener('resize', function () { size(); kick(); });
  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); ready = false; root.classList.remove('ed-gl'); });
})();
