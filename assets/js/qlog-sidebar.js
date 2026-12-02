(function () {
  'use strict';
  var sidebar = document.getElementById('sidebar');
  var social = document.getElementById('sidebarSocial');
  var sizer = document.getElementById('fontSizer');
  var slider = document.getElementById('fsSlider');
  if (sidebar && social) {
    var toggle = sidebar.querySelector('#mode-toggle');
    if (toggle) toggle.before(social);
    else sidebar.append(social);
    social.style.display = '';
  }
  /* On desktop the sidebar is a top bar (see TOP NAVIGATION in _sass/custom-style.scss) and the search
     box joins it; below 850px it goes back to Chirpy's own top bar. Moving the element keeps its listeners. */
  var search = document.getElementById('search');
  if (sidebar && search && window.matchMedia) {
    var home = document.createElement('span');
    home.hidden = true;
    search.before(home);
    var slot = document.createElement('div');
    slot.className = 'qlog-nav-search';
    var bottom = sidebar.querySelector('.sidebar-bottom');
    if (bottom) bottom.before(slot); else sidebar.append(slot);
    var wide = window.matchMedia('(min-width: 850px)');
    var place = function () { if (wide.matches) slot.append(search); else home.after(search); };
    place();
    if (wide.addEventListener) wide.addEventListener('change', place); else wide.addListener(place);
  }
  /* Wordmark: split "Qlog" into "Q" + "log" so CSS can fold the tail away once the page scrolls. */
  var root = document.documentElement;
  var title = sidebar && sidebar.querySelector('.site-title');
  if (title && !title.querySelector('.qlog-mark-tail')) {
    var name = title.textContent.trim();
    if (name.length > 1) {
      title.setAttribute('aria-label', name);
      var lead = document.createElement('span');
      lead.className = 'qlog-mark-lead'; lead.textContent = name.charAt(0); lead.setAttribute('aria-hidden', 'true');
      var tail = document.createElement('span');
      tail.className = 'qlog-mark-tail'; tail.textContent = name.slice(1); tail.setAttribute('aria-hidden', 'true');
      title.replaceChildren(lead, tail);
    }
  }
  /* .qlog-scrolled folds the wordmark; .qlog-over-hero keeps the bar clear over the home hero, but only
     at the top of the page: once it scrolls, the hero's title would pass under a clear bar and show
     through the links, so the bar frosts and covers it. */
  var hero = document.querySelector('.qlog-hero');
  var ticking = false;
  var update = function () {
    ticking = false;
    var scrolled = window.scrollY > 24;
    root.classList.toggle('qlog-scrolled', scrolled);
    if (hero && sidebar) root.classList.toggle('qlog-over-hero', !scrolled && hero.getBoundingClientRect().bottom > sidebar.getBoundingClientRect().height);
  };
  var request = function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', request);
  update();
  if (!sizer || !slider) return;
  if (sidebar) sidebar.append(sizer);
  sizer.style.display = '';
  var value = 105;
  try {
    var saved = Number(localStorage.getItem('qlog-fs'));
    if (Number.isFinite(saved) && saved >= 90 && saved <= 140) value = Math.round(saved / 5) * 5;
  } catch (_) { /* Storage may be disabled; the control still works. */ }
  function apply(size) {
    document.documentElement.style.fontSize = size + '%';
    slider.value = size;
    slider.setAttribute('aria-valuetext', size + '%');
  }
  apply(value);
  slider.addEventListener('input', function () {
    value = Math.min(140, Math.max(90, Number(slider.value)));
    apply(value);
    try { localStorage.setItem('qlog-fs', value); } catch (_) { /* Optional persistence. */ }
  });
})();
