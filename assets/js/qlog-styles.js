(function () {
  'use strict';
  /* 「更多风格 / More styles」 popover. The list itself is _includes/style-menu.html (from _data/styles.yml),
     rendered hidden as #qlogStyles. Triggers:
     - any element with [data-qlog-styles] (the Editions top bar button);
     - the default look's nav tab that links to /styles/ (its own page stays the no-JS fallback,
       and a modified click still opens that page).
     The popover is moved to <body> and placed under its trigger with position: fixed, so the nav's
     own transforms and overflow never clip it. */
  var menu = document.getElementById('qlogStyles');
  if (!menu) return;
  var triggers = [].slice.call(document.querySelectorAll('[data-qlog-styles]'));
  document.querySelectorAll('#sidebar a.nav-link').forEach(function (a) {
    if (/\/styles\/?$/.test(a.pathname)) { a.setAttribute('data-qlog-styles', ''); triggers.push(a); }
  });
  if (!triggers.length) return;
  if (!menu.id) menu.id = 'qlogStyles';
  triggers.forEach(function (t) {
    t.setAttribute('aria-haspopup', 'true');
    t.setAttribute('aria-expanded', 'false');
    t.setAttribute('aria-controls', menu.id);
  });
  document.body.appendChild(menu);

  var owner = null;

  function place() {
    if (!owner) return;
    var r = owner.getBoundingClientRect();
    var vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var w = menu.offsetWidth, h = menu.offsetHeight, gap = 10;
    var left = Math.min(Math.max(16, r.left + r.width / 2 - w / 2), vw - w - 16);
    var top = r.bottom + gap;
    if (top + h > vh - 12 && r.top - gap - h > 12) top = r.top - gap - h;
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(Math.max(12, top)) + 'px';
  }

  function open(t, byKeyboard) {
    owner = t;
    menu.hidden = false;
    menu.classList.add('is-open');
    t.setAttribute('aria-expanded', 'true');
    place();
    if (byKeyboard) {
      var first = menu.querySelector('a[aria-current]') || menu.querySelector('a');
      if (first) first.focus();
    }
  }

  function close(refocus) {
    if (!owner) return;
    var t = owner;
    owner = null;
    menu.classList.remove('is-open');
    menu.hidden = true;
    t.setAttribute('aria-expanded', 'false');
    if (refocus) t.focus();
  }

  triggers.forEach(function (t) {
    t.addEventListener('click', function (e) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();                 // also keeps the glass lens from settling on this tab
      if (owner === t) close(false); else { close(false); open(t, e.detail === 0); }
    });
  });

  document.addEventListener('click', function (e) {
    if (owner && !menu.contains(e.target) && !owner.contains(e.target)) close(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && owner) { e.preventDefault(); close(true); }
  });
  menu.addEventListener('focusout', function (e) {
    if (owner && e.relatedTarget && !menu.contains(e.relatedTarget) && e.relatedTarget !== owner) close(false);
  });
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, { passive: true });
  // Text widths change with the language: measure again.
  document.addEventListener('qlog:lang', place);
})();
