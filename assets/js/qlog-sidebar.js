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
