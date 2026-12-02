(function () {
  'use strict';
  /* Home hero footage: the day clip in light mode, the dusk clip in dark mode. Files are
     <base>-1920.mp4 / <base>-960.mp4 / <base>-poster.jpg under assets/video/ (made with
     scripts/make-hero-video.sh). The poster is the still frame for reduced motion and Save-Data;
     playback pauses while the hero is off screen. Until a clip plays, the CSS gradient shows. */
  var video = document.querySelector('.qlog-hero-video');
  if (!video) return;
  var root = document.documentElement;
  var darkScheme = window.matchMedia('(prefers-color-scheme: dark)');
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var saveData = !!(navigator.connection && navigator.connection.saveData);
  var onScreen = true, current = '';

  function isDark() {
    var mode = root.getAttribute('data-mode');   // Chirpy sets this when the visitor picks a mode
    return mode ? mode === 'dark' : darkScheme.matches;
  }
  function stillOnly() { return reducedMotion.matches || saveData; }
  function sync() {
    var base = video.dataset[isDark() ? 'dusk' : 'day'];
    if (!base) return;
    var width = window.innerWidth > 900 ? '1920' : '960';
    var src = base + '-' + width + '.mp4';
    video.poster = base + '-poster.jpg';
    if (stillOnly()) {
      video.pause(); video.removeAttribute('src'); video.load(); current = '';
      video.classList.add('is-playing');   // show the poster frame
      return;
    }
    if (src !== current) {
      current = src;
      video.classList.remove('is-playing');
      video.src = src;
      video.load();
    }
    if (onScreen) { var p = video.play(); if (p && p.catch) p.catch(function () { /* autoplay refused: the poster stays */ }); }
  }

  video.addEventListener('playing', function () { video.classList.add('is-playing'); });
  video.addEventListener('error', function () { video.classList.remove('is-playing'); });
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (entries) {
      onScreen = entries[0].isIntersecting;
      if (onScreen) sync(); else video.pause();
    }).observe(video);
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) video.pause(); else if (onScreen) sync(); });
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-mode'] });
  darkScheme.addEventListener('change', sync);
  reducedMotion.addEventListener('change', sync);
  sync();
})();
