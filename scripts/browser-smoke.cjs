const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE, args: ['--no-proxy-server'] } : {}) });
  const origin = process.env.SMOKE_URL || 'http://127.0.0.1:4173/my-blog';
  const output = process.env.SCREENSHOT_DIR || '/tmp/qlog-browser-screenshots';
  fs.mkdirSync(output, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(origin + '/');
    // Desktop: the sidebar is a single-row bar across the top that also holds the search box.
    const nav = await page.evaluate(() => {
      const bar = document.getElementById('sidebar').getBoundingClientRect();
      const rows = new Set([...document.querySelectorAll('#sidebar .nav-item')].map(li => Math.round(li.getBoundingClientRect().top)));
      return { height: bar.height, width: bar.width, rows: rows.size, search: !!document.getElementById('search').closest('#sidebar') };
    });
    assert.ok(nav.height < 90 && nav.width >= 1279 && nav.rows === 1 && nav.search, 'desktop top navigation: ' + JSON.stringify(nav));
    // Home: the bar is clear over the night hero and the wordmark folds to "Q" once the page scrolls.
    assert.equal(await page.locator('.qlog-index a').count(), 5, 'home index entries');
    // Every index entry scrolls to a section on this page (none of them leaves the page).
    const targets = await page.locator('.qlog-index a').evaluateAll(as => as.map(a => { const h = a.getAttribute('href'); return h.startsWith('#') && !!document.getElementById(h.slice(1)) ? '' : h; }));
    assert.deepEqual(targets.filter(Boolean), [], 'index entries are in-page anchors with a target');
    assert.match(await page.locator('.hero-title').evaluate(el => getComputedStyle(el).fontFamily), /Great Vibes/, 'the name is set as a signature');
    // 中 / EN: the toggle swaps the labels, survives a reload, and switches back.
    await page.locator('#qlogLang').click();
    assert.equal((await page.locator('#sidebar a.nav-link').first().innerText()).trim(), 'Home', 'EN: nav labels in English');
    assert.equal(await page.locator('#recentTitle').innerText(), 'Recent Posts', 'EN: section titles in English');
    await page.reload();
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en', 'EN is remembered');
    assert.equal(await page.locator('#yearsTitle').innerText(), 'Archives');
    await page.locator('#qlogLang').click();
    assert.equal((await page.locator('#sidebar a.nav-link').first().innerText()).trim(), '首页', 'back to Chinese');
    assert.equal(await page.locator('#recentTitle').innerText(), '最近文章');
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains('qlog-over-hero')), 'bar should be clear over the hero');
    assert.ok(await page.locator('#fsSlider').isHidden(), 'text-size control belongs to articles');
    // Liquid glass (assets/js/qlog-glass.js): the tabs share one platter and, with WebGL2, a glass
    // lens sits on the current tab (the bar looks different with the canvas hidden); without WebGL2
    // the current tab keeps a flat fill.
    const glass = await page.evaluate(() => ({
      gl2: !!document.createElement('canvas').getContext('webgl2'),
      on: document.documentElement.classList.contains('qlog-glass'),
      platter: getComputedStyle(document.querySelector('#sidebar ul.nav')).backgroundColor,
      active: getComputedStyle(document.querySelector('#sidebar .nav-item.active a.nav-link')).backgroundColor,
    }));
    assert.ok(!/rgba\(0, 0, 0, 0\)/.test(glass.platter), 'the tabs share a platter: ' + glass.platter);
    const lens = '#sidebar ul.nav > .qlog-glass-canvas';
    if (glass.gl2) {
      await page.waitForFunction(sel => document.querySelector('#sidebar ul.nav.qlog-glassed') && Number(document.querySelector(sel).dataset.frames) > 0, lens);
      // The hero index and the intro buttons are glass too.
      await page.waitForFunction(() => document.querySelector('.qlog-index ol.qlog-glassed') && document.querySelectorAll('.btn-hero.qlog-glassed').length === 2);
      const clip = await page.locator('#sidebar a.nav-link').first().evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.left - 6, y: r.top - 6, width: r.width + 12, height: r.height + 12 }; });
      await page.evaluate(() => { const v = document.querySelector('.qlog-hero-video'); if (v) v.pause(); });
      await page.waitForTimeout(100);
      const withGlass = await page.screenshot({ clip });
      await page.evaluate(sel => { document.querySelector(sel).style.visibility = 'hidden'; }, lens);
      const without = await page.screenshot({ clip });
      await page.evaluate(sel => { document.querySelector(sel).style.visibility = ''; }, lens);
      assert.ok(!withGlass.equals(without), 'the glass lens should sit on the current tab');
      // Interaction: pressing another tab slides the lens there; the tab text itself never moves.
      const link = page.locator('#sidebar a.nav-link').nth(2);
      const box = await link.boundingBox();
      const at = { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 };
      const before = await page.screenshot({ clip: at });
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(700);
      const pressed = await page.screenshot({ clip: at });
      assert.ok(!before.equals(pressed), 'pressing a tab should bring the lens to it');
      assert.equal(await link.evaluate(el => el.style.transform), '', 'tab text stays put on the platter');
      await page.mouse.move(640, 500);   // leave before releasing: no navigation
      await page.mouse.up();
      await page.evaluate(() => { const v = document.querySelector('.qlog-hero-video'); if (v) v.play().catch(() => {}); });
    } else {
      assert.ok(!glass.on && !/rgba\(0, 0, 0, 0\)/.test(glass.active), 'without WebGL2 the current tab keeps its fill: ' + JSON.stringify(glass));
    }
    // A short scroll, with the hero still under the bar: the bar must frost so the title cannot show through it.
    await page.mouse.wheel(0, 240);
    await page.waitForFunction(() => window.scrollY > 24 && !document.documentElement.classList.contains('qlog-over-hero'));
    await page.waitForTimeout(500);
    const bar = await page.evaluate(() => getComputedStyle(document.getElementById('sidebar')).backgroundColor);
    assert.ok(!/rgba\(0, 0, 0, 0\)|transparent/.test(bar), 'bar should be opaque once the page scrolls over the hero: ' + bar);
    await page.mouse.wheel(0, 1600);
    await page.waitForFunction(() => document.documentElement.classList.contains('qlog-scrolled') && !document.documentElement.classList.contains('qlog-over-hero'));
    await page.waitForFunction(() => document.querySelector('#sidebar .qlog-mark-tail').getBoundingClientRect().width < 1);
    assert.equal(await page.locator('#sidebar .site-title').getAttribute('aria-label'), 'Qlog');
    // Article: the text-size control is in the bar and persists.
    await page.goto(origin + '/posts/nujabes/');
    await page.locator('#fsSlider').waitFor({ state: 'visible' });
    await page.locator('#fsSlider').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#fsSlider').inputValue(), '110');
    await page.reload();
    assert.equal(await page.locator('#fsSlider').inputValue(), '110');
    await page.locator('#fsSlider').focus(); await page.keyboard.press('ArrowLeft');
    await page.getByRole('searchbox').click();
    await page.getByRole('searchbox').fill('nujabes');
    await page.locator('#search-results a[href$="/posts/nujabes/"]').waitFor();
    await page.goto(origin + '/');
    const first = await page.locator('.post-card-link').evaluateAll(nodes => nodes.map(n => n.href));
    await page.getByRole('link', { name: '下一页 →' }).click();
    const second = await page.locator('.post-card-link').evaluateAll(nodes => nodes.map(n => n.href));
    assert.equal(first.filter(url => second.includes(url)).length, 0);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(origin + '/');
    await page.getByRole('button', { name: 'Sidebar', exact: true }).click();
    // Phone drawer in the bar's language: no avatar, the tabs on one platter, the lens on the current one.
    assert.equal(await page.locator('#avatar').evaluate(el => getComputedStyle(el).display), 'none', 'drawer hides the avatar');
    assert.ok(!/rgba\(0, 0, 0, 0\)/.test(await page.locator('#sidebar ul.nav').evaluate(el => getComputedStyle(el).backgroundColor)), 'drawer tabs share a platter');
    if (glass.gl2) await page.waitForFunction(sel => document.querySelector('#sidebar ul.nav.qlog-glassed') && Number(document.querySelector(sel).dataset.frames) > 0, lens);
    else assert.ok(!/rgba\(0, 0, 0, 0\)/.test(await page.locator('#sidebar .nav-item.active a.nav-link').evaluate(el => getComputedStyle(el).backgroundColor)), 'drawer: the current tab keeps its fill without WebGL2');
    await page.getByRole('link', { name: '足迹', exact: true }).click();
    await page.locator('#fpSvgMap').waitFor();
    const map = page.locator('#fpSvgMap');
    const waitViewBox = expected => page.waitForFunction(v => document.getElementById('fpSvgMap').getAttribute('viewBox') === v, expected);
    const activeMarker = id => page.waitForFunction(id => { const m = document.querySelector('.fp-marker[data-id="' + id + '"]'); return m && m.classList.contains('is-active') && m.style.display !== 'none'; }, id);
    // 33 places (Taipei added 2026-05); Tokyo (2026 and 2019) is listed under both years.
    assert.equal(await page.locator('.fp-place').count(), 34);
    assert.equal(await page.locator('.fp-place[data-id="tokyo"]').count(), 2);
    assert.equal(await map.getAttribute('viewBox'), '0 0 960 500');
    assert.ok(await page.locator('.fp-cluster').count() > 0, 'world view must merge nearby footprints into clusters');
    const pinWidth = () => page.locator('.fp-marker[data-id="sydney"] .fp-pin').evaluate(el => el.getBoundingClientRect().width);
    const worldPin = await pinWidth();
    // List entries locate their place on the map (beihai only separates from weizhou at maximum zoom).
    for (const id of ['bangkok', 'beihai', 'sydney', 'tokyo']) {
      await page.locator('.fp-place[data-id="' + id + '"]').first().click();
      await activeMarker(id);
      const marker = page.locator('.fp-marker[data-id="' + id + '"]');
      assert.equal(await marker.evaluate(el => el === document.activeElement), true, id + ' marker should take focus');
      assert.ok(await page.locator('#fpTooltip').isVisible());
      if (id === 'tokyo') assert.equal(await page.locator('#fpTooltip').textContent(), '东京 · 2026、2019');
      assert.ok(await marker.evaluate(el => { const r = el.querySelector('.fp-pin').getBoundingClientRect(), m = document.getElementById('fpSvgMap').getBoundingClientRect(); return r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom; }), id + ' should be on screen after locating');
    }
    // Only places with the author's own writing open a detail view, from the list or from the marker.
    assert.equal(await page.locator('.fp-read').count(), 2);
    for (const id of ['hangzhou', 'siem-reap']) {
      const read = page.locator('.fp-read[data-id="' + id + '"]');
      await read.click();
      assert.ok(await page.locator('#fpDetail').isVisible());
      if (id === 'siem-reap') {
        await page.locator('#fpDetail img').scrollIntoViewIfNeeded();
        await page.waitForFunction(() => { const img = document.querySelector('#fpDetail img'); return img.complete && img.naturalWidth > 0; });
      }
      await page.getByRole('button', { name: '← 返回地图与年记' }).click();
      assert.equal(await read.evaluate(el => el === document.activeElement), true);
    }
    await page.locator('.fp-place[data-id="hangzhou"]').click();
    await activeMarker('hangzhou');
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('#fpDetail').isVisible());
    await page.getByRole('button', { name: '← 返回地图与年记' }).click();
    assert.equal(await page.locator('.fp-marker[data-id="hangzhou"]').evaluate(el => el === document.activeElement), true);
    // Clusters expand by zooming in; zoom stays within its bounds; markers keep their on-screen size.
    await page.getByRole('button', { name: '世界全图', exact: true }).click();
    await waitViewBox('0 0 960 500');
    assert.ok(await page.getByRole('button', { name: '缩小地图', exact: true }).isDisabled());
    await page.locator('.fp-cluster').first().click();
    await page.waitForFunction(() => Number(document.getElementById('fpSvgMap').getAttribute('viewBox').split(' ')[2]) < 960);
    await page.getByRole('button', { name: '聚焦亚洲', exact: true }).click();
    await waitViewBox(await page.evaluate(() => { const a = window.QlogMapGeometry.ASIA; return [a.x, a.y, a.w, a.h].join(' '); }));
    for (let i = 0; i < 12; i++) {
      const zoom = page.getByRole('button', { name: '放大地图', exact: true });
      if (await zoom.isDisabled()) break;
      await zoom.click();
    }
    assert.equal(Number((await map.getAttribute('viewBox')).split(' ')[2]), 100);
    assert.equal(await page.locator('.fp-cluster').count(), 0, 'no clusters at maximum zoom');
    assert.ok(Math.abs(await pinWidth() - worldPin) < 0.6, 'marker size must not change with zoom');
    await page.getByRole('button', { name: '重置地图', exact: true }).click();
    assert.equal(await map.getAttribute('viewBox'), '0 0 960 500');
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const mode of ['light', 'dark', 'auto']) {
        await page.emulateMedia({ colorScheme: mode === 'light' ? 'light' : 'dark', reducedMotion: 'reduce' });
        await page.evaluate(mode => { if (mode === 'auto') sessionStorage.removeItem('mode'); else sessionStorage.setItem('mode', mode); }, mode);
        await page.reload();
        await page.locator('#fpSvgMap').waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} ${mode}: overflow`);
        const bg = await page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor);
        assert.equal(bg, mode === 'light' ? 'rgb(250, 249, 245)' : 'rgb(20, 20, 19)');   // --bg: warm cream / charcoal
        await page.screenshot({ path: path.join(output, `footprint-${width}-${mode}.png`), fullPage: true });
      }
    }
    await page.goto(origin + '/posts/' + encodeURIComponent('数论') + '/');
    await page.locator('#qlogToc').waitFor({ state: 'visible' });
    assert.ok(await page.locator('#qlogToc a').count() > 3);
    assert.equal(await page.locator('script[src*=twikoo]').count(), 0);
    const a11yPages = ['/posts/' + encodeURIComponent('数论') + '/', '/', '/links/', '/about/'];
    for (const route of a11yPages) {
      await page.goto(origin + route);
      const report = await page.evaluate(() => {
        const name = el => (el.getAttribute('aria-label') || el.textContent || '').trim();
        return {
          unnamed: [...document.querySelectorAll('.share-btn, .sidebar-social-icon')].filter(el => !name(el)).map(el => el.outerHTML.slice(0, 80)),
          noAlt: [...document.querySelectorAll('img')].filter(img => !img.hasAttribute('alt')).map(img => img.getAttribute('src')),
          noNoopener: [...document.querySelectorAll('a[target="_blank"]')].filter(a => !/\bnoopener\b/.test(a.rel)).map(a => a.href)
        };
      });
      assert.deepEqual(report.unnamed, [], route + ': share/social controls need an accessible name');
      assert.deepEqual(report.noAlt, [], route + ': img without alt attribute');
      assert.deepEqual(report.noNoopener, [], route + ': target=_blank without noopener');
    }
    // ---- Spring edition (/spring/ and /spring/posts/<slug>/, branch style/spring) ----
    // Layout at 375 / 1280 / a short 1000x490 window in light and dark: no sideways overflow, the hero's
    // title and index never overlap and stay on screen; then the mode and 中/EN switches, the chapter dock,
    // and the post pages.
    await page.evaluate(() => { sessionStorage.removeItem('mode'); localStorage.removeItem('qlog-lang'); });
    // The painted canvas (assets/spring/spring-scene.js): with WebGL2 it replaces the CSS fallback and never
    // holds still; scrolling towards the first chapter pulls the painting apart. Without WebGL2 the fallback stays.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
    await page.goto(origin + '/spring/');
    const springGl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
    if (springGl) {
      await page.waitForFunction(() => document.documentElement.classList.contains('sp-gl') && document.getElementById('spCanvas').width > 300);
      assert.equal(await page.locator('#spArch').evaluate(el => getComputedStyle(el).visibility), 'hidden', 'spring: the ring replaces the fallback title');
      await page.waitForTimeout(3200);   // the opening: dabs gather into the painting
      const clip = { x: 340, y: 180, width: 600, height: 420 };
      const still1 = await page.screenshot({ clip });
      await page.waitForTimeout(500);
      const still2 = await page.screenshot({ clip });
      assert.ok(!still1.equals(still2), 'spring: the painting should keep moving');
      await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, innerHeight * 0.5); });
      await page.waitForTimeout(400);
      await page.waitForFunction(() => document.getElementById('spCanvas').getAttribute('data-sp-state') === '0,1');   // cover and first chapter, mid-change
      await page.locator('#music').evaluate(el => el.scrollIntoView());
      await page.waitForFunction(() => document.getElementById('spCanvas').getAttribute('data-sp-state') === '2,2');   // the second chapter's painting alone
    } else {
      assert.ok(!(await page.evaluate(() => document.documentElement.classList.contains('sp-gl'))), 'spring: no WebGL2, the CSS fallback stays');
    }
    console.log('Spring canvas: WebGL2 ' + (springGl ? 'on (ring, motion and scene changes on scroll checked)' : 'unavailable here (CSS fallback checked; canvas NOT exercised)'));
    for (const [width, height] of [[375, 812], [1280, 900], [1000, 490]]) {
      await page.setViewportSize({ width, height });
      for (const mode of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
        await page.goto(origin + '/spring/');
        const box = await page.evaluate(() => {
          const r = s => document.querySelector(s).getBoundingClientRect();
          const hero = r('#top'), arch = r('#spArch'), foot = r('.sp-hero-foot'), bar = r('#spBar');
          return { overflow: document.documentElement.scrollWidth - innerWidth, bg: getComputedStyle(document.body).backgroundColor,
            archTop: arch.top, archBottom: arch.bottom, footTop: foot.top, footBottom: foot.bottom, heroBottom: hero.bottom, barBottom: bar.bottom, ih: innerHeight };
        });
        const at = `spring ${width}x${height} ${mode}`;
        assert.ok(box.overflow <= 0, `${at}: horizontal overflow ${box.overflow}px`);
        assert.equal(box.bg, mode === 'light' ? 'rgb(244, 241, 234)' : 'rgb(16, 16, 16)', `${at}: page colour`);
        assert.ok(box.archTop >= box.barBottom - 1 && box.archBottom <= box.footTop + 1, `${at}: arch overlaps the bar or the index ` + JSON.stringify(box));
        assert.ok(box.footBottom <= Math.min(box.heroBottom, box.ih) + 1, `${at}: hero index cut off ` + JSON.stringify(box));
        await page.waitForTimeout(500);   // one painted frame (reduced motion: the canvas draws once and rests)
        await page.screenshot({ path: path.join(output, `spring-${width}x${height}-${mode}.png`) });
      }
    }
    assert.equal(await page.locator('[data-spring-chapter]').count(), 4, 'spring: four chapters');
    assert.equal(await page.locator('.sp-chapter .sp-lead-title a').count(), 4, 'spring: every chapter has a lead post');
    assert.equal(await page.locator('.sp-year li').count(), await page.locator('.sp-hero-lede').evaluate(el => parseInt(el.textContent, 10)), 'spring: the index lists every post');
    assert.deepEqual(await page.locator('img').evaluateAll(imgs => imgs.filter(i => !i.hasAttribute('alt')).length), 0, 'spring: img without alt');
    // Mode: shares Chirpy's sessionStorage key.
    await page.locator('#spMode').click();
    assert.equal(await page.evaluate(() => [document.documentElement.dataset.mode, sessionStorage.getItem('mode')].join()), 'light,light', 'spring: mode switch');
    // 中 / EN: shares the default blog's localStorage key and survives a reload.
    await page.locator('#spLang').click();
    assert.equal(await page.locator('#essays h2').innerText(), 'Essays');
    await page.reload();
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en', 'spring: EN is remembered');
    assert.equal(await page.locator('#notes h2').innerText(), 'Notes');
    await page.locator('#spLang').click();
    assert.equal(await page.locator('#essays h2').innerText(), '随笔');
    // Dock: hidden over the hero, names the chapter in view, its list fits a short window and closes on Escape.
    assert.ok(await page.locator('#spDock').evaluate(el => el.classList.contains('is-away')), 'spring: dock stays off the hero');
    await page.locator('#music').evaluate(el => el.scrollIntoView());
    await page.waitForFunction(() => document.getElementById('spDockLabel').textContent === '音乐');
    await page.locator('#spDockBtn').click();
    const list = await page.locator('#spDockList').evaluate(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, ih: innerHeight }; });
    assert.ok(list.top >= 0 && list.bottom <= list.ih, 'spring: dock list fits the window ' + JSON.stringify(list));
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#spDockList').isHidden(), 'spring: Escape closes the dock list');
    // Posts in the Spring edition (/spring/posts/<slug>/, one small page per post in spring/posts/): the Spring home
    // links every post to its copy, each copy shows the post's own text in this look and never sends the reader
    // back to the default pages, and the layout holds at 375 / 1280 / a short 1000x490 window in light and dark.
    await page.evaluate(() => { sessionStorage.removeItem('mode'); localStorage.removeItem('qlog-lang'); });   // the switches above stored a choice
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.goto(origin + '/spring/');
    const springPosts = await page.locator('.sp-year li a').evaluateAll(as => as.map(a => a.href));
    assert.deepEqual(springPosts.filter(h => !h.includes('/spring/posts/')), [], 'spring: these posts have no page in spring/posts/ yet (add one; see _layouts/spring/post.html)');
    assert.deepEqual(await page.locator('.sp-chapter a.sp-sheet, .sp-chapter .sp-lead-title a, .sp-grid-title').evaluateAll(as => as.map(a => a.href).filter(h => !h.includes('/spring/posts/'))), [], 'spring: chapter links stay in the edition');
    let springMath = 0;
    for (const href of springPosts) {
      const response = await page.goto(href);
      const at = 'spring post ' + decodeURIComponent(new URL(href).pathname);
      assert.equal(response.status(), 200, at);
      const post = await page.evaluate(() => ({
        title: (document.querySelector('.sp-cover--post h1') || {}).textContent || '', body: document.querySelectorAll('#spProse p, #spProse img').length,
        canonical: (document.querySelector('link[rel=canonical]') || {}).href || '', overflow: document.documentElement.scrollWidth - innerWidth,
        noAlt: [...document.querySelectorAll('img')].filter(i => !i.hasAttribute('alt')).length, scenes: document.querySelectorAll('[data-sp-scene]').length,
        away: [...document.querySelectorAll('#spMain a[href]')].map(a => a.getAttribute('href')).filter(h => h.includes('/posts/') && !h.includes('/spring/posts/')),
        math: !!document.getElementById('MathJax-script'), next: (document.querySelector('.sp-cover--next') || {}).href || ''
      }));
      assert.ok(post.title.trim() && post.body > 0, at + ': the post\'s title and text');
      assert.ok(post.canonical.includes('/posts/') && !post.canonical.includes('/spring/'), at + ': canonical stays on the default post ' + post.canonical);
      assert.ok(post.overflow <= 0, at + `: horizontal overflow ${post.overflow}px`);
      assert.equal(post.noAlt, 0, at + ': img without alt');
      assert.equal(post.scenes, 2, at + ': a painting behind the title and one behind the next post');
      assert.deepEqual(post.away, [], at + ': links leave the edition');
      assert.ok(post.next.includes('/spring/'), at + ': ends on the next post in the edition');
      if (post.math) { springMath++; await page.waitForSelector('#spProse mjx-container'); }   // formulas are typeset (MathJax, from the CDN)
    }
    const springPost = springPosts.find(h => decodeURIComponent(h).includes('吴哥窟')) || springPosts[0];   // one with a picture
    for (const [width, height] of [[375, 812], [1280, 900], [1000, 490]]) {
      await page.setViewportSize({ width, height });
      for (const mode of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
        await page.goto(springPost);
        const box = await page.evaluate(() => {
          const r = s => document.querySelector(s).getBoundingClientRect();
          const h1 = r('.sp-cover--post h1'), cover = r('.sp-cover--post'), prose = r('#spProse'), bar = r('#spBar');
          return { overflow: document.documentElement.scrollWidth - innerWidth, bg: getComputedStyle(document.querySelector('.sp-post-body')).backgroundColor,
            h1Top: h1.top, h1Left: h1.left, h1Right: h1.right, coverBottom: cover.bottom, proseLeft: prose.left, proseRight: prose.right, barBottom: bar.bottom, iw: innerWidth };
        });
        const at = `spring post ${width}x${height} ${mode}`;
        assert.ok(box.overflow <= 0, `${at}: horizontal overflow ${box.overflow}px`);
        assert.equal(box.bg, mode === 'light' ? 'rgb(244, 241, 234)' : 'rgb(16, 16, 16)', `${at}: paper colour`);
        assert.ok(box.h1Top >= box.barBottom - 1 && box.h1Left >= 0 && box.h1Right <= box.iw + 1, `${at}: title cut off or under the bar ` + JSON.stringify(box));
        assert.ok(box.proseLeft >= 0 && box.proseRight <= box.iw + 1, `${at}: text wider than the window ` + JSON.stringify(box));
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(output, `spring-post-${width}x${height}-${mode}.png`) });
      }
    }
    // With motion allowed, the post's title sits on the canvas; reading moves the line across the top.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
    await page.goto(springPost);
    if (springGl) await page.waitForFunction(() => document.getElementById('spCanvas').getAttribute('data-sp-state') === '0,0');
    await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; document.querySelector('.sp-post-nav').scrollIntoView({ block: 'center' }); });
    await page.waitForFunction(() => parseFloat(getComputedStyle(document.getElementById('spProgress')).getPropertyValue('--sp-read')) > 0.9);
    console.log(`Spring posts: ${springPosts.length} pages checked (${springMath} with formulas), layout at 3 sizes x 2 modes`);
    await page.evaluate(() => { sessionStorage.removeItem('mode'); localStorage.removeItem('qlog-lang'); });
    assert.deepEqual(errors, [], 'First-party production page errors');
    console.log('Browser smoke passed: navigation, search, font persistence, pagination, 32 places, locate/clusters/details/images/focus, zoom, TOC and 9 visual variants.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
