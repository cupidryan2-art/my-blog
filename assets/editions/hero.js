(function () {
  'use strict';
  /* Editions hero, drawn in WebGL2 on .ed-hero-fx (the <img>s in .ed-hero-art are the textures, and what
     shows without WebGL or with reduced motion).
     Layers, back to front: the landscape; a vinyl record; the Muse on the left, both arms held out; Apollo
     on the right, holding a laurel wreath out to her; a paper plane.
     The two reach for each other in an arch over the title card (beside it when the window is too low for
     that). Each layer has its own depth: it drifts with the pointer, floats and sways on its own, and moves
     with scroll progress p (window.qlogEditions.p, damped by assets/editions/editions.js).
       p 0 → .46   the two come down and together until her fingertips are inside the wreath; the record
                   tumbles over and the plane flies up and through the wreath
       p .34 → .66 a spark where they meet (uniform F)
       p .47 → 1   from the spark the picture turns into a white-line engraving, and behind that front a
                   night sky with twinkling stars opens until it fills the screen. */
  var hero = document.querySelector('.ed-hero');
  var art = hero && hero.querySelector('.ed-hero-art');
  var canvas = art && art.querySelector('.ed-hero-fx');
  if (!canvas) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var imgs = ['ground', 'left', 'right', 'record', 'plane'].map(function (k) { return art.querySelector('.ed-hero-' + k); });
  var card = hero.querySelector('.ed-card');
  if (imgs.indexOf(null) >= 0) return;
  var gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return;
  var root = document.documentElement;

  var VS = '#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  var FS = [
    '#version 300 es',
    'precision highp float;',
    'out vec4 o;',
    'uniform sampler2D T0,T1,T2,T3,T4;',
    'uniform vec2 R,I0,F;uniform vec4 G,A,B,C,E;uniform vec3 Rot,Cr;uniform float P,Tm,D,Ea;',
    'float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
    ' return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}',
    'float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n2(p);p*=2.03;a*=.5;}return s;}',
    'float L(vec3 c){return dot(c,vec3(.299,.587,.114));}',
    // A sprite: rect r = centre, size; turned by a. The mip level is set by hand (textureLod), because
    // comp() is also called from inside branches, where automatic derivatives are undefined.
    'vec4 spr(sampler2D t,vec2 p,vec4 r,float a){',
    ' vec2 d=p-r.xy;float c=cos(a),s=sin(a);d=vec2(c*d.x+s*d.y,-s*d.x+c*d.y);',
    ' vec2 uv=d/r.zw+.5;',
    ' float m=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);',
    ' return textureLod(t,uv,max(0.,log2(float(textureSize(t,0).y)/r.w)))*m;}',
    // The record: a disc seen at an angle. Cr = spin about its own axis, roll of the ellipse, tilt (1 = face on).
    'vec4 disc(vec2 p){',
    ' vec2 d=p-C.xy;float c=cos(Cr.y),s=sin(Cr.y);d=vec2(c*d.x+s*d.y,-s*d.x+c*d.y);',
    ' d.y/=Cr.z;',
    ' c=cos(Cr.x);s=sin(Cr.x);d=vec2(c*d.x+s*d.y,-s*d.x+c*d.y);',
    ' vec2 uv=d/C.zw+.5;',
    ' float m=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);',
    ' return textureLod(T3,uv,max(0.,log2(float(textureSize(T3,0).y)/C.w)-.5*log2(Cr.z)))*m;}',
    'vec3 comp(vec2 p){',
    ' float s=max(R.x/I0.x,R.y/I0.y)*G.z;vec2 size=I0*s;',
    ' vec2 uv=(p-(R-size)*vec2(.5,.42)-G.xy)/size;',
    ' vec3 c=texture(T0,clamp(uv,0.,1.)).rgb;',
    ' c*=1.-.3*disc(p-vec2(0.,.05*C.w)).a;',
    ' vec4 r=disc(p);c=r.rgb+c*(1.-r.a);',
    ' vec4 a=spr(T1,p,A,Rot.x);c=a.rgb+c*(1.-a.a);',
    ' vec4 b=spr(T2,p,B,Rot.y);c=b.rgb+c*(1.-b.a);',
    ' vec4 e=spr(T4,p,E,Rot.z)*Ea;c=e.rgb+c*(1.-e.a);',
    ' return c;}',
    'float stars(vec2 p,float cell,float dens){',
    ' vec2 id=floor(p/cell);float h=h1(id);if(h<dens)return 0.;',
    ' vec2 c=(id+.2+.6*vec2(h1(id+3.1),h1(id+7.7)))*cell;vec2 d=p-c;',
    ' float tw=.5+.5*sin(Tm*(.7+h*2.8)+h*60.);',
    ' float core=smoothstep(1.7*D,0.,length(d));',
    ' float fl=h>.985?(exp(-abs(d.x)/(1.1*D))*exp(-abs(d.y)/(16.*D))+exp(-abs(d.y)/(1.1*D))*exp(-abs(d.x)/(16.*D))):0.;',
    ' return (core+fl)*tw;}',
    'void main(){',
    ' vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);',
    ' vec3 col=comp(p);',
    ' float mr=length(max(F,R-F));',
    ' vec2 q=p-F;float dist=length(q);',
    ' float s=smoothstep(.47,.97,P);',
    ' float dn=dist/mr+(fbm(p/R.y*3.2+vec2(2.,7.))-.5)*.42;',
    ' float r2=s*2.2, r1=s*2.2-.55;',
    ' float inE=s>0.?smoothstep(r2+.05,r2-.05,dn):0.;',
    ' float inS=s>0.?smoothstep(r1+.04,r1-.04,dn):0.;',
    ' if(inE>0.){',
    '  float e=1.6*D;',
    '  float gx=L(comp(p+vec2(e,0.)))-L(comp(p-vec2(e,0.)));',
    '  float gy=L(comp(p+vec2(0.,e)))-L(comp(p-vec2(0.,e)));',
    '  float ed=clamp(length(vec2(gx,gy))*5.5,0.,1.);',
    '  vec3 engr=vec3(.03,.035,.05)+vec3(.86,.88,.92)*ed+col*.12;',
    '  col=mix(col,engr,inE);}',
    ' if(inS>0.){',
    '  vec3 night=vec3(.027,.031,.05)+vec3(.05,.06,.11)*pow(fbm(p/R.y*2.+Tm*.01),2.)*1.6;',
    '  float st=stars(p,24.*D,.93)+stars(p+11.*D,58.*D,.88)*.9;',
    '  col=mix(col,night+vec3(st),inS);}',
    ' float edge=s>0.&&s<1.?smoothstep(.07,0.,abs(dn-r1)):0.;',
    ' col+=vec3(1.,.96,.88)*(stars(p+5.*D,8.*D,.8)*edge*1.7+edge*.16);',
    ' float fl=smoothstep(.34,.47,P)*(1.-smoothstep(.5,.66,P));',
    ' float rr=min(R.x,R.y)*(.012+.07*fl);',
    ' float glow=exp(-dist*dist/(rr*rr))*1.6+exp(-dist/(rr*2.4))*.5;',
    ' float rays=(exp(-abs(q.y)/(1.5*D))*exp(-abs(q.x)/(rr*3.))+exp(-abs(q.x)/(1.5*D))*exp(-abs(q.y)/(rr*3.)));',
    ' col+=vec3(1.,.97,.9)*(glow+rays)*fl;',
    ' col+=(h1(p+fract(Tm)*71.)-.5)*.022;',
    ' o=vec4(col,1.);}'
  ].join('\n');

  function shader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  var prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (err) { if (window.console) console.warn('Editions hero: WebGL shader failed, showing the still picture.', err); return; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  var U = {};
  ['T0', 'T1', 'T2', 'T3', 'T4', 'R', 'I0', 'F', 'G', 'A', 'B', 'C', 'E', 'Rot', 'Cr', 'P', 'Tm', 'D', 'Ea'].forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });

  var ready = false, visible = true, raf = 0, t0 = 0, dpr = 1, frame = 0;
  var box = { l: 0, r: 0, t: 0, b: 0 };                          // the title card, in canvas pixels
  // Where the hands are inside the cut-outs, as fractions of the picture: the tip of her far hand; the
  // left edge of his wreath; the middle of the wreath's opening.
  var TIP = { u: 0.997, v: 0.148 }, RIM = { u: 0.016, v: 0.073 }, RING = { u: 0.142, v: 0.073 };
  var PLANE_DIR = -0.367;                                        // the way the plane's nose points in its picture
  var ptr = { x: 0, y: 0, tx: 0, ty: 0 };

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    measure();
  }
  function measure() {
    var cr = canvas.getBoundingClientRect(), W = canvas.width, H = canvas.height;
    if (!card || !cr.width || !cr.height) { box.l = 0.5 * W - 172 * dpr; box.r = 0.5 * W + 172 * dpr; box.t = 0.25 * H; box.b = 0.79 * H; return; }
    var k = card.getBoundingClientRect(), sx = W / cr.width, sy = H / cr.height;
    box.l = (k.left - cr.left) * sx; box.r = (k.right - cr.left) * sx;
    box.t = (k.top - cr.top) * sy; box.b = (k.bottom - cr.top) * sy;
  }
  function ease(a, b, x) { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }

  function draw(now) {
    raf = 0;
    if (!ready) return;
    if (!t0) t0 = now;
    var t = (now - t0) / 1000;
    var shared = window.qlogEditions;
    var p = shared ? shared.p : 0;
    if (Math.round(canvas.clientWidth * dpr) !== canvas.width || Math.round(canvas.clientHeight * dpr) !== canvas.height) size();
    var W = canvas.width, H = canvas.height;
    ptr.x += (ptr.tx - ptr.x) * 0.06; ptr.y += (ptr.ty - ptr.y) * 0.06;
    if (++frame % 30 === 0) measure();                           // the card grows when its fonts arrive
    var intro = 1 - Math.pow(1 - Math.min(1, t / 1.9), 3);      // the figures fly in on load
    var late = 1 - Math.pow(1 - Math.min(1, Math.max(0, t - 0.5) / 2.2), 3);
    var c = ease(0, 0.46, p);                                    // …and come together on scroll
    var arA = imgs[1].naturalWidth / imgs[1].naturalHeight, arB = imgs[2].naturalWidth / imgs[2].naturalHeight;
    var wide = W / H >= 0.9, grow = 1 + c * 0.1;
    var hF = (wide ? 0.78 : 0.44) * H, wA = hF * arA, wB = hF * arB;
    var below = Math.max(0, H - box.b);

    // At rest: her fingertips and his wreath on one line, almost touching above the card…
    var yT = box.t - 0.09 * hF, gap = 0.028 * hF, tipX = 0.5 * W - gap, rimX = 0.5 * W + gap;
    if (yT - TIP.v * hF < 0.02 * H) {                            // …or, with no room above it, on either side.
      yT = box.t + 0.15 * (box.b - box.t); tipX = box.l - 8 * dpr; rimX = box.r + 6 * dpr;
    }
    var ax0 = tipX - (TIP.u - 0.5) * wA, ay0 = yT + (0.5 - TIP.v) * hF;
    var bx0 = rimX + (0.5 - RIM.u) * wB, by0 = yT + (0.5 - RIM.v) * hF;
    if (wide) { ax0 = Math.max(ax0, 0.2 * wA); bx0 = Math.min(bx0, W - 0.2 * wB); }
    // Met: her fingertips in the middle of the wreath, at M — where the spark opens.
    var mx = 0.5 * W, my = (wide ? 0.38 : 0.34) * H;
    var ax1 = mx - (TIP.u - 0.5) * wA * 1.1, ay1 = my + (0.5 - TIP.v) * hF * 1.1;
    var bx1 = mx + (0.5 - RING.u) * wB * 1.1, by1 = my + (0.5 - RING.v) * hF * 1.1;
    var off = (1 - intro) * 0.7 * W;
    var ax = ax0 + (ax1 - ax0) * c - off + ptr.x * 22 * dpr;
    var ay = ay0 + (ay1 - ay0) * c + Math.sin(t * 0.7) * 0.008 * H + ptr.y * 14 * dpr;
    var bx = bx0 + (bx1 - bx0) * c + off + ptr.x * 30 * dpr;
    var by = by0 + (by1 - by0) * c + Math.sin(t * 0.6 + 2) * 0.008 * H + ptr.y * 19 * dpr;

    // The record: turning under her feet; it tumbles over as the two come together.
    var rd = (wide ? 0.3 : 0.22) * H;
    var rx0 = wide ? Math.max(0.5 * rd, ax0 - 0.04 * wA) : 0.7 * W;
    var ry0 = wide ? Math.min(ay0 + 0.5 * hF + 0.02 * H, 0.93 * H) : Math.min(box.b + below * 0.52, 0.93 * H);
    var rx = rx0 + (mx - 0.02 * W - rx0) * c + ptr.x * 40 * dpr;
    var ry = ry0 + (my + 0.34 * H - ry0) * c + Math.sin(t * 0.8 + 1) * 0.006 * H + ptr.y * 24 * dpr + (1 - intro) * 0.6 * H;
    var tilt = 0.08 + 0.92 * Math.abs(Math.sin(0.38 + c * Math.PI * 1.25));
    rd *= 1 + c * 0.25;

    // The paper plane: waiting at the side, then up in an arc and through the wreath.
    var pw = (wide ? 0.13 : 0.1) * H, ph = pw * imgs[4].naturalHeight / imgs[4].naturalWidth;
    var px0 = wide ? Math.max(0.07 * W, ax0 - 0.66 * wA) : 0.2 * W, py0 = wide ? yT + 0.22 * H : Math.min(box.b + below * 0.5, 0.93 * H);
    var qx = (px0 + mx) / 2, qy = Math.min(py0, my) - 0.16 * H;   // the arc's control point
    var u = c, v = 1 - u;
    var px = v * v * px0 + 2 * v * u * qx + u * u * mx, py = v * v * py0 + 2 * v * u * qy + u * u * my;
    var dir = Math.atan2(v * (qy - py0) + u * (my - qy), v * (qx - px0) + u * (mx - qx));
    var turn = ease(0, 0.3, c); dir = -0.5 * (1 - turn) + dir * turn;   // waiting: nose a little up
    var shrink = 1 - 0.62 * ease(0.55, 1, c);
    px += ptr.x * 46 * dpr * v - (1 - late) * 0.6 * W; py += (Math.sin(t * 0.9 + 0.5) * 0.01 * H + ptr.y * 28 * dpr) * v + (1 - late) * 0.12 * H;

    gl.uniform2f(U.R, W, H);
    gl.uniform2f(U.I0, imgs[0].naturalWidth, imgs[0].naturalHeight);
    gl.uniform4f(U.G, -ptr.x * 9 * dpr, -ptr.y * 6 * dpr - p * 0.03 * H, 1.06 + p * 0.08, 0);
    gl.uniform4f(U.A, ax, ay, wA * grow, hF * grow);
    gl.uniform4f(U.B, bx, by, wB * grow, hF * grow);
    gl.uniform4f(U.C, rx, ry, rd, rd);
    gl.uniform3f(U.Cr, t * 1.1, -0.12 + 0.9 * c, tilt);
    gl.uniform4f(U.E, px, py, pw * shrink, ph * shrink);
    gl.uniform1f(U.Ea, 1 - ease(0.86, 1, c));
    gl.uniform3f(U.Rot, Math.sin(t * 0.5) * 0.016 * (1 - c), Math.sin(t * 0.45 + 1) * 0.014 * (1 - c), dir - PLANE_DIR + Math.sin(t * 1.3) * 0.05 * v);
    gl.uniform2f(U.F, mx, my);
    gl.uniform1f(U.P, p);
    gl.uniform1f(U.Tm, t);
    gl.uniform1f(U.D, dpr);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!root.classList.contains('ed-gl')) root.classList.add('ed-gl');
    if (visible) raf = window.requestAnimationFrame(draw);       // the figures float even when nothing scrolls
  }
  function kick() { if (!raf && ready && visible) raf = window.requestAnimationFrame(draw); }

  function texture(unit, img, sprite) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, sprite);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, sprite ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    if (sprite) gl.generateMipmap(gl.TEXTURE_2D);
  }

  Promise.all(imgs.map(function (img) {
    return img.complete && img.naturalWidth ? img.decode().catch(function () {}) : new Promise(function (res, rej) { img.addEventListener('load', res, { once: true }); img.addEventListener('error', rej, { once: true }); });
  })).then(function () {
    imgs.forEach(function (img, i) { texture(i, img, i > 0); gl.uniform1i(U['T' + i], i); });
    ready = true; size(); kick();
  }).catch(function () { /* a picture failed to load: the still fallback stays */ });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; kick(); }).observe(hero);
  }
  document.addEventListener('visibilitychange', function () { visible = !document.hidden; kick(); });
  window.addEventListener('resize', function () { size(); kick(); });
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    ptr.tx = e.clientX / window.innerWidth * 2 - 1; ptr.ty = e.clientY / window.innerHeight * 2 - 1;
  }, { passive: true });
  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); ready = false; root.classList.remove('ed-gl'); });
})();
