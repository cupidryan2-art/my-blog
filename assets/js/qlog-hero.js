(function () {
  'use strict';
  /* Home hero footage: one clip (the dusk sea) in both light and dark mode; the CSS veil over it
     follows the theme. Files are <base>-1920.mp4 / <base>-960.mp4 / <base>-poster.jpg under
     assets/video/ (made with scripts/make-hero-video.sh). The poster is the still frame for reduced
     motion and Save-Data; playback pauses while the hero is off screen. Until a clip plays, the CSS
     gradient shows. */
  var video = document.querySelector('.qlog-hero-video');
  if (!video || !video.dataset.src) return;
  var base = video.dataset.src;
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var saveData = !!(navigator.connection && navigator.connection.saveData);
  var onScreen = true, current = '';
  video.poster = base + '-poster.jpg';

  function stillOnly() { return reducedMotion.matches || saveData; }
  function sync() {
    if (stillOnly()) {
      video.pause(); video.removeAttribute('src'); video.load(); current = '';
      video.classList.add('is-playing');   // show the poster frame
      return;
    }
    var src = base + '-' + (window.innerWidth > 900 ? '1920' : '960') + '.mp4';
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
  reducedMotion.addEventListener('change', sync);
  sync();
})();
