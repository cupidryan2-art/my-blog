/* Flowcharts in the four other looks (winter, spring, summer, fall).
   The default look draws ```mermaid blocks through Chirpy; these looks print the post's raw kramdown output,
   where such a block is <pre><code class="language-mermaid">. This script draws it in place, with the same
   mermaid build the default look uses (its address comes from the data-lib attribute of this script tag).
   - A block is drawn when it scrolls near the window, so posts that are still hidden (summer, fall) cost nothing.
   - The <pre> stays the same element (other scripts may hold on to it); only its content becomes the drawing.
   - Light or dark follows the text colour around the block, and is redrawn when the page switches.
   - If the library cannot load or the source has an error, the source text stays readable as it was. */
(function () {
  'use strict';
  var tag = document.currentScript;
  var lib = tag && tag.getAttribute('data-lib');
  if (!lib || !('IntersectionObserver' in window) || !window.Promise) return;

  var SELECTOR = 'pre > code.language-mermaid';
  var charts = [];
  var loading = null;
  var seq = 0;

  function load() {
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      function ready() {
        window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
        resolve(window.mermaid);
      }
      if (window.mermaid && window.mermaid.render) { ready(); return; }
      var s = document.createElement('script');
      s.src = lib;
      s.async = true;
      s.onload = function () { if (window.mermaid && window.mermaid.render) ready(); else reject(new Error('mermaid is missing')); };
      s.onerror = function () { reject(new Error('mermaid did not load')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  /* Light text around the block means a dark page. A canvas reads any colour syntax the browser accepts. */
  var probe = document.createElement('canvas');
  probe.width = probe.height = 1;
  function isDark(el) {
    try {
      var ctx = probe.getContext('2d', { willReadFrequently: true });
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = getComputedStyle(el).color;
      ctx.fillRect(0, 0, 1, 1);
      var p = ctx.getImageData(0, 0, 1, 1).data;
      return (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255 > 0.55;
    } catch (e) {
      return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
  }

  function draw(chart) {
    var dark = isDark(chart.el.parentNode || chart.el);
    var id = 'qlog-mermaid-' + (++seq);
    var source = chart.src;
    if (source.indexOf('%%{') === -1) source = '%%{init: {"theme": "' + (dark ? 'dark' : 'neutral') + '"}}%%\n' + source;
    return load().then(function (mermaid) {
      return mermaid.render(id, source);
    }).then(function (out) {
      chart.el.innerHTML = out.svg;
      chart.dark = dark;
      if (!chart.done) {
        chart.done = true;
        chart.el.classList.add('qlog-mermaid');
        chart.el.style.cssText += ';background:none;border:0;box-shadow:none;padding:0;white-space:normal;text-align:center;overflow-x:auto;max-width:100%';
      }
    }).catch(function () {
      var left = document.getElementById('d' + id) || document.getElementById(id);
      if (left && !chart.el.contains(left)) left.remove();
    });
  }

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      io.unobserve(entry.target);
      for (var i = 0; i < charts.length; i++) if (charts[i].el === entry.target) { draw(charts[i]); break; }
    });
  }, { rootMargin: '300px 0px' });

  function scan() {
    var found = document.querySelectorAll(SELECTOR);
    for (var i = 0; i < found.length; i++) {
      var pre = found[i].parentNode;
      if (pre.hasAttribute('data-qlog-mermaid')) continue;
      pre.setAttribute('data-qlog-mermaid', '');
      charts.push({ el: pre, src: found[i].textContent, done: false, dark: false });
      io.observe(pre);
    }
  }
  scan();

  /* Fall puts a post on the page after load (from a <template>): look again when nodes are added. */
  if (document.querySelector('template') && 'MutationObserver' in window) {
    var queued = false;
    new MutationObserver(function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; scan(); });
    }).observe(document.body, { childList: true, subtree: true });
  }

  /* Light / dark switched (a class or attribute on <html> or <body>, or the system setting): redraw what changed. */
  var timer = 0;
  function recheck() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      charts.forEach(function (chart) {
        if (chart.done && document.contains(chart.el) && isDark(chart.el.parentNode || chart.el) !== chart.dark) draw(chart);
      });
    }, 450);
  }
  if ('MutationObserver' in window) {
    var watch = new MutationObserver(recheck);
    watch.observe(document.documentElement, { attributes: true });
    watch.observe(document.body, { attributes: true });
  }
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', recheck);
  }
})();
