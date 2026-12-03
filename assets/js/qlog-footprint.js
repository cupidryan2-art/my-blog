(function () {
  'use strict';
  var T = window.qlogT || function (zh) { return zh; };   // assets/js/qlog-lang.js
  var dataElement = document.getElementById('fpData');
  var status = document.getElementById('fpStatus');
  var svg = document.querySelector('#fpMapWrap svg');
  var geometry = window.QlogMapGeometry;
  var byId = new Map();
  var MIN_W = 100;
  var DATE = /^\d{4}(-(0[1-9]|1[0-2]))?$/;   // a year, or year-month when the month is known
  var MARKER_PX = 0.8;   // on-screen pixels per SVG unit of marker radius (lived r=6, visited r=5)
  function imageURL(src) {
    if (typeof src !== 'string' || !/^\/assets\/img\/[\w\u0080-￿./-]+$/.test(src) || src.includes('..')) throw new Error('Invalid image path');
    return dataElement.dataset.baseurl + src;
  }
  try {
    var places = JSON.parse(dataElement.dataset.places);
    if (!Array.isArray(places) || !places.length) throw new Error('No places');
    places.forEach(function (place) {
      if (!place || !/^[a-z0-9-]+$/.test(place.id) || byId.has(place.id) || typeof place.name !== 'string' || !DATE.test(place.date) || !['lived', 'visited'].includes(place.type)) throw new Error('Invalid place');
      if (place.visits === undefined || place.visits === null) place.visits = [];
      if (!Array.isArray(place.visits) || !place.visits.every(function (v) { return DATE.test(v); })) throw new Error('Invalid visits');
      if (place.content === undefined || place.content === null) place.content = [];
      if (!Array.isArray(place.content)) throw new Error('Invalid content');
      place.content.forEach(function (block) {
        if (block.type === 'text' && typeof block.value === 'string') return;
        if (block.type === 'image' && (!block.caption || typeof block.caption === 'string')) { imageURL(block.src); return; }
        throw new Error('Invalid content block');
      });
      byId.set(place.id, place);
    });
    var ids = Array.from(svg.querySelectorAll('.fp-pin'), function (pin) { return pin.dataset.id; });
    if (ids.length !== byId.size || new Set(ids).size !== ids.length || ids.some(function (id) { return !byId.has(id); })) throw new Error('Map/data mismatch');
  } catch (error) {
    status.hidden = false; status.textContent = T('足迹暂时无法载入，请稍后刷新重试。', 'The footprints could not be loaded; please refresh in a moment.');
    console.error('Qlog footprint data could not be loaded:', error.message); return;
  }
  svg.id = 'fpSvgMap';
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.removeAttribute('height');
  svg.setAttribute('role', 'group'); svg.setAttribute('aria-label', T('足迹地图，可通过下方年记选择所有地点', 'Footprint map; every place can also be chosen from the years below'));
  var NS = svg.namespaceURI;
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var tooltip = document.getElementById('fpTooltip');
  var wrap = document.getElementById('fpMapWrap');
  var mapView = document.getElementById('fpMapView');
  var detail = document.getElementById('fpDetail');
  var detailInner = document.getElementById('fpDetailInner');
  var placeList = document.getElementById('fpPlaces');
  var clusterLayer = document.createElementNS(NS, 'g');
  clusterLayer.id = 'fpClusters';
  svg.append(clusterLayer);
  var vb = Object.assign({}, geometry.WORLD);
  var markers = [];
  var active = null, returnFocus = null, returnScroll = 0, flight = 0;

  function unitsPerPixel() {
    var width = svg.clientWidth || 1, height = svg.clientHeight || 1;
    return Math.max(vb.w / width, vb.h / height);
  }
  function text(tag, value, className) {
    var el = document.createElement(tag); el.textContent = value;
    if (className) el.className = className;
    return el;
  }
  function dates(place) { return [place.date].concat(place.visits).join(T('、', ', ')); }
  function kind(place) { return place.type === 'lived' ? T('长居', 'lived') : T('到访', 'visited'); }
  function label(place) { return place.name + T('，', ', ') + dates(place) + T('，', ', ') + kind(place); }
  function point(clientX, clientY, matrix) {
    var p = svg.createSVGPoint(); p.x = clientX; p.y = clientY;
    return p.matrixTransform(matrix || svg.getScreenCTM().inverse());
  }
  function showTooltip(x, y, value) {
    var p = svg.createSVGPoint(); p.x = x; p.y = y;
    var screen = p.matrixTransform(svg.getScreenCTM());
    /* Layout offsets convert screen coordinates to the positioned wrapper without a bounding rectangle. */
    var left = 0, top = 0;
    for (var el = wrap; el; el = el.offsetParent) { left += el.offsetLeft; top += el.offsetTop; }
    tooltip.textContent = value;
    tooltip.hidden = false;
    var sx = screen.x + window.scrollX - left;
    tooltip.style.left = Math.max(tooltip.offsetWidth / 2 + 5, Math.min(wrap.clientWidth - tooltip.offsetWidth / 2 - 5, sx)) + 'px';
    tooltip.style.top = (screen.y + window.scrollY - top) + 'px';
  }
  function scaleAround(el, x, y, s) { el.setAttribute('transform', 'translate(' + x + ' ' + y + ') scale(' + s + ') translate(' + -x + ' ' + -y + ')'); }

  /* Markers keep their SVG radius (lived 6, visited 5) and are counter-scaled so their on-screen size never changes with zoom. */
  svg.querySelectorAll('.fp-pin').forEach(function (pin) {
    var place = byId.get(pin.dataset.id);
    var x = Number(pin.getAttribute('cx')), y = Number(pin.getAttribute('cy'));
    var group = document.createElementNS(NS, 'g');
    group.classList.add('fp-marker'); group.setAttribute('role', 'button'); group.setAttribute('tabindex', '0');
    group.setAttribute('aria-label', label(place) + (place.content.length ? T('，可阅读游记', ', with a travel note') : ''));
    group.dataset.id = place.id;
    pin.setAttribute('r', place.type === 'lived' ? '6' : '5');
    var hit = document.createElementNS(NS, 'circle');
    hit.setAttribute('cx', x); hit.setAttribute('cy', y); hit.setAttribute('r', '14'); hit.classList.add('fp-hit');
    var pulse = hit.cloneNode(); pulse.setAttribute('r', '11'); pulse.setAttribute('class', 'fp-pulse');
    pin.before(group); group.append(hit, pulse);
    if (place.type === 'lived') { var halo = hit.cloneNode(); halo.setAttribute('r', '9'); halo.setAttribute('class', 'fp-marker-halo'); group.append(halo); }
    group.append(pin);
    var marker = { place: place, el: group, x: x, y: y };
    markers.push(marker);
    function tip() { showTooltip(x, y, place.name + ' · ' + dates(place) + (place.content.length ? T(' · 点击阅读', ' · click to read') : '')); }
    group.addEventListener('mouseenter', tip); group.addEventListener('focus', tip);
    group.addEventListener('mouseleave', function () { if (active !== marker) tooltip.hidden = true; });
    group.addEventListener('blur', function () { tooltip.hidden = true; });
    function choose() { if (place.content.length) openDetail(place.id, group); else highlight(marker); }
    group.addEventListener('click', function () { if (!moved) choose(); });
    group.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
  });
  var byMarkerId = new Map(markers.map(function (m) { return [m.place.id, m]; }));

  function badgeRadius(n) { return 10 + Math.min(6, n / 2); }
  /* Agglomerative: keep merging the closest pair of items (markers or clusters) whose on-screen discs would
     touch, so neither markers nor numbered badges ever overlap. Disabled at maximum zoom. */
  function cluster(upp) {
    markers.forEach(function (m) { m.cluster = null; });
    if (vb.w <= MIN_W + 0.01) return [];
    var items = markers.map(function (m) { return { members: [m], x: m.x, y: m.y }; });
    function radius(item) { return item.members.length > 1 ? badgeRadius(item.members.length) : 7; }
    for (;;) {
      var best = null, bestGap = 0;
      for (var i = 0; i < items.length; i++) {
        for (var j = i + 1; j < items.length; j++) {
          var gap = radius(items[i]) + radius(items[j]) + 4 - Math.hypot(items[i].x - items[j].x, items[i].y - items[j].y) / upp;
          if (gap > bestGap) { bestGap = gap; best = [i, j]; }
        }
      }
      if (!best) break;
      var a = items[best[0]], b = items[best[1]], n = a.members.length + b.members.length;
      items[best[0]] = { members: a.members.concat(b.members), x: (a.x * a.members.length + b.x * b.members.length) / n, y: (a.y * a.members.length + b.y * b.members.length) / n };
      items.splice(best[1], 1);
    }
    var groups = items.filter(function (item) { return item.members.length > 1; });
    groups.forEach(function (g) { g.members.forEach(function (m) { m.cluster = g; }); });
    return groups;
  }
  function render() {
    var upp = unitsPerPixel(), s = upp * MARKER_PX;
    var groups = cluster(upp);
    markers.forEach(function (m) {
      scaleAround(m.el, m.x, m.y, s);
      m.el.style.display = m.cluster ? 'none' : '';
    });
    clusterLayer.replaceChildren();
    groups.forEach(function (g) {
      var x = g.x, y = g.y;
      var names = g.members.map(function (m) { return m.place.name; });
      var el = document.createElementNS(NS, 'g');
      el.classList.add('fp-cluster'); el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0');
      el.setAttribute('aria-label', g.members.length + T(' 处足迹：', ' places: ') + names.join(T('、', ', ')) + T('，按回车放大', '; press Enter to zoom in'));
      if (g.members.some(function (m) { return m.place.type === 'lived'; })) el.classList.add('fp-cluster-lived');
      var circle = document.createElementNS(NS, 'circle');
      circle.setAttribute('cx', x); circle.setAttribute('cy', y); circle.setAttribute('r', String(badgeRadius(g.members.length)));
      var count = document.createElementNS(NS, 'text');
      count.setAttribute('x', x); count.setAttribute('y', y); count.textContent = String(g.members.length);
      el.append(circle, count);
      scaleAround(el, x, y, upp);
      var summary = names.slice(0, 4).join(T('、', ', ')) + (names.length > 4 ? T(' 等 ' + names.length + ' 处', ' and ' + (names.length - 4) + ' more') : '');
      el.addEventListener('mouseenter', function () { showTooltip(x, y, summary); });
      el.addEventListener('focus', function () { showTooltip(x, y, summary); });
      el.addEventListener('mouseleave', function () { tooltip.hidden = true; });
      el.addEventListener('blur', function () { tooltip.hidden = true; });
      function expand() { expandCluster(g, x, y); }
      el.addEventListener('click', function () { if (!moved) expand(); });
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); expand(); } });
      clusterLayer.append(el);
    });
  }
  function apply(box) {
    vb = geometry.constrain(box);
    svg.setAttribute('viewBox', [vb.x, vb.y, vb.w, vb.h].join(' '));
    document.getElementById('fpZoomIn').disabled = vb.w <= MIN_W;
    document.getElementById('fpZoomOut').disabled = vb.w >= 960;
    render();
    if (active && !active.cluster && active.el.style.display !== 'none') showTooltip(active.x, active.y, active.place.name + ' · ' + dates(active.place));
    else tooltip.hidden = true;
  }
  /* Animates the viewBox; reduced-motion users jump straight to the target. */
  function flyTo(box, done) {
    var target = geometry.constrain(box);
    cancelAnimationFrame(flight);
    if (reducedMotion.matches) { apply(target); if (done) done(); return; }
    var from = Object.assign({}, vb), start = performance.now();
    function step(now) {
      var t = Math.min(1, (now - start) / 450), k = 1 - Math.pow(1 - t, 3);
      apply({ x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k, w: from.w + (target.w - from.w) * k, h: from.h + (target.h - from.h) * k });
      if (t < 1) flight = requestAnimationFrame(step); else if (done) done();
    }
    flight = requestAnimationFrame(step);
  }
  function boxAround(x, y, w) { var ratio = vb.h / vb.w; return { x: x - w / 2, y: y - w * ratio / 2, w: w, h: w * ratio }; }
  function expandCluster(g, x, y) {
    var xs = g.members.map(function (m) { return m.x; }), ys = g.members.map(function (m) { return m.y; });
    var span = Math.max(Math.max.apply(null, xs) - Math.min.apply(null, xs), (Math.max.apply(null, ys) - Math.min.apply(null, ys)) * vb.w / vb.h);
    var w = Math.max(MIN_W, Math.min(span * 2.2, vb.w * 0.5));
    flyTo(boxAround((Math.max.apply(null, xs) + Math.min.apply(null, xs)) / 2, (Math.max.apply(null, ys) + Math.min.apply(null, ys)) / 2, w));
  }
  function highlight(marker) {
    if (active) active.el.classList.remove('is-active');
    active = marker;
    marker.el.classList.add('is-active');
    showTooltip(marker.x, marker.y, marker.place.name + ' · ' + dates(marker.place));
  }
  /* List entries locate their place on the map: zoom until it stands on its own, then highlight it. */
  function locate(id) {
    var marker = byMarkerId.get(id); if (!marker) return;
    var w = Math.min(vb.w, 140);
    var test = geometry.constrain(boxAround(marker.x, marker.y, w));
    var saved = vb; vb = test;
    var crowded = cluster(unitsPerPixel()).some(function (g) { return g.members.includes(marker); });
    vb = saved;
    if (crowded) w = MIN_W;
    wrap.scrollIntoView({ block: 'center', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    flyTo(boxAround(marker.x, marker.y, w), function () {
      highlight(marker);
      marker.el.focus({ preventScroll: true });
    });
  }
  function openDetail(id, trigger) {
    var place = byId.get(id); if (!place || !place.content.length) return;
    returnFocus = trigger; returnScroll = window.scrollY;
    var heading = text('h2', place.name); heading.tabIndex = -1;
    var meta = text('p', dates(place) + ' · ' + kind(place), 'fp-detail-meta');
    detailInner.replaceChildren(heading, meta);
    place.content.forEach(function (block) {
      if (block.type === 'text') detailInner.append(text('p', block.value, 'fp-detail-text'));
      else {
        var figure = document.createElement('figure');
        var img = document.createElement('img');
        img.src = imageURL(block.src); img.alt = block.caption || place.name; img.loading = 'lazy';
        figure.append(img);
        if (block.caption) figure.append(text('figcaption', block.caption));
        detailInner.append(figure);
      }
    });
    tooltip.hidden = true; mapView.hidden = true; placeList.hidden = true; detail.hidden = false;
    heading.focus({ preventScroll: true }); detail.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  document.getElementById('fpBack').addEventListener('click', function () {
    detail.hidden = true; mapView.hidden = false; placeList.hidden = false;
    apply(vb);
    if (returnFocus) returnFocus.focus({ preventScroll: true });
    window.scrollTo({ top: returnScroll, behavior: 'instant' });
  });
  document.querySelectorAll('.fp-place').forEach(function (button) {
    button.addEventListener('click', function () { locate(button.dataset.id); });
  });
  document.querySelectorAll('.fp-read').forEach(function (button) {
    button.addEventListener('click', function () { openDetail(button.dataset.id, button); });
  });
  function clearHighlight() { if (active) active.el.classList.remove('is-active'); active = null; tooltip.hidden = true; }
  document.getElementById('fpZoomIn').addEventListener('click', function () { apply(geometry.zoom(vb, 1 / 1.35)); });
  document.getElementById('fpZoomOut').addEventListener('click', function () { apply(geometry.zoom(vb, 1.35)); });
  document.getElementById('fpViewAsia').addEventListener('click', function () { flyTo(geometry.ASIA); });
  document.getElementById('fpViewWorld').addEventListener('click', function () { flyTo(geometry.WORLD); });
  document.getElementById('fpReset').addEventListener('click', function () { clearHighlight(); cancelAnimationFrame(flight); apply(geometry.WORLD); });
  svg.addEventListener('wheel', function (e) {
    if (!e.deltaY) return;
    e.preventDefault(); cancelAnimationFrame(flight); apply(geometry.zoom(vb, e.deltaY > 0 ? 1.15 : 1 / 1.15, point(e.clientX, e.clientY)));
  }, { passive: false });
  var moved = false;
  var pointers = new Map(), gesture = null;
  function centroid(points) { return { x: points.reduce(function (s, p) { return s + p.x; }, 0) / points.length, y: points.reduce(function (s, p) { return s + p.y; }, 0) / points.length }; }
  function distance(points) { return points.length < 2 ? 0 : Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y); }
  function beginGesture() {
    var points = Array.from(pointers.values()), center = centroid(points);
    gesture = { box: Object.assign({}, vb), center: center, distance: distance(points), matrix: svg.getScreenCTM().inverse() };
  }
  svg.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelAnimationFrame(flight);
    if (!pointers.size) moved = false;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size > 1) moved = true;
    beginGesture();
  });
  window.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    var points = Array.from(pointers.values()), center = centroid(points);
    if (!moved && Math.hypot(center.x - gesture.center.x, center.y - gesture.center.y) < 4) return;
    moved = true;
    var start = point(gesture.center.x, gesture.center.y, gesture.matrix);
    var current = point(center.x, center.y, gesture.matrix);
    var factor = points.length > 1 && gesture.distance > 1 ? gesture.distance / Math.max(distance(points), 1) : 1;
    var zoomed = geometry.zoom(gesture.box, factor, start);
    var actual = zoomed.w / gesture.box.w;
    zoomed.x -= (current.x - start.x) * actual; zoomed.y -= (current.y - start.y) * actual;
    apply(zoomed);
  });
  function endPointer(e) { pointers.delete(e.pointerId); if (pointers.size) beginGesture(); else gesture = null; }
  window.addEventListener('pointerup', endPointer); window.addEventListener('pointercancel', endPointer);
  window.addEventListener('blur', function () { pointers.clear(); gesture = null; });
  /* Marker size and clustering depend on the rendered width, so re-render when the map is resized. */
  if (window.ResizeObserver) new ResizeObserver(function () { if (!mapView.hidden) render(); }).observe(svg);
  apply(vb);
})();
