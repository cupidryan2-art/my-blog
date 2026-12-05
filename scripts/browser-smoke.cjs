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
    // ---- Fall '26 look (/fall/: _layouts/fall, _includes/fall, assets/fall) ----
    // A fixed canvas stage draws the post graph (chapter hubs → posts → paragraphs); its post nodes open the post.
    // Scrolling tints the page with each chapter's colour and lights the chapter titles. The mode and 中/EN switches
    // share the default look's storage keys; nothing overflows or is clipped at 375, 1280 or 1000×490, light or dark.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.evaluate(() => sessionStorage.removeItem('mode'));
    await page.goto(origin + '/fall/');
    const fallCards = await page.locator('.fl-card[data-url]').count();
    assert.equal(fallCards, Number(await page.locator('.fl-stat-big').innerText()), 'fall: one card per post');
    const fallChapters = await page.locator('.fl-ch').count();
    assert.ok(fallChapters > 0 && fallChapters === await page.locator('.fl-index a').count(), 'fall: index lists every chapter');
    assert.equal(await page.locator('.fl-index a, .fl-toc a').evaluateAll(as => as.filter(a => !document.getElementById(a.getAttribute('href').slice(1))).length), 0, 'fall: chapter links have targets');
    await page.waitForFunction(() => Number(document.getElementById('flStage').dataset.frames) > 5);
    assert.ok(Number(await page.locator('#flStage').getAttribute('data-nodes')) > fallCards + fallChapters, 'fall: graph has hubs, posts and paragraphs');
    // A post node on the stage is a link: clicking it opens that post in the Fall reading page, not the default look.
    const fallFirst = await page.locator('.fl-card[data-url]').first().getAttribute('data-url');
    const fallFirstRead = await page.locator('.fl-card[data-url]').first().getAttribute('data-read');
    const fallFirstTitle = await page.locator('.fl-card[data-url]').first().getAttribute('data-title');
    assert.equal(await page.locator('.fl-card-title a').first().getAttribute('href'), fallFirstRead, 'fall: card opens the Fall reading page');
    const fallAt = await page.evaluate(url => window.QlogFall.nodeAt(url), fallFirst);
    assert.ok(fallAt && fallAt.x > 0 && fallAt.x < 1280 && fallAt.y > 0 && fallAt.y < 900, 'fall: post node on screen ' + JSON.stringify(fallAt));
    await page.mouse.move(fallAt.x, fallAt.y);
    await page.mouse.click(fallAt.x, fallAt.y);
    await page.waitForURL(u => u.pathname.endsWith('/fall/read/') && u.searchParams.get('p'));
    await page.waitForFunction(() => window.QlogFallRead && Number(document.getElementById('flStage').dataset.frames) > 3);
    assert.equal(await page.locator('#fl-post-title').innerText(), fallFirstTitle, 'fall read: the clicked post');
    assert.ok(await page.locator('.fl-prose > *').count() > 0, 'fall read: the post text is on the page');
    await page.goto(origin + '/fall/');
    await page.waitForFunction(() => Number(document.getElementById('flStage').dataset.frames) > 5);
    // Chapters: the title lights up, and the page takes the chapter's colour.
    await page.locator('#ch-1').scrollIntoViewIfNeeded();
    await page.locator('#ch-1 .fl-ch-title.is-lit').waitFor();
    if (fallChapters > 1) {
      await page.locator('#ch-2').evaluate(el => el.scrollIntoView());
      await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgb(112, 0, 169)');
    }
    await page.evaluate(() => scrollTo(0, 0));
    const fallScheme = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    await page.locator('#flMode').click();
    const flipped = fallScheme === 'dark' ? 'light' : 'dark';
    assert.equal(await page.evaluate(() => document.documentElement.dataset.mode + '|' + sessionStorage.getItem('mode')), flipped + '|' + flipped, 'fall: mode switch');
    await page.locator('#flLang').click();
    assert.equal(await page.evaluate(() => document.documentElement.lang + '|' + localStorage.getItem('qlog-lang')), 'en|en', 'fall: EN switch');
    assert.ok(await page.locator('.fl-ch-title .en').first().isVisible() && await page.locator('.fl-ch-title .zh').first().isHidden(), 'fall: English labels shown');
    await page.reload();
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains('fl-en')), 'fall: EN is remembered');
    await page.locator('#flLang').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('qlog-lang')), 'zh', 'fall: back to Chinese');
    for (const [width, height] of [[375, 812], [1280, 900], [1000, 490]]) {
      await page.setViewportSize({ width, height });
      for (const mode of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
        await page.evaluate(mode => { sessionStorage.setItem('mode', mode); scrollTo(0, 0); }, mode);
        await page.reload();
        await page.waitForFunction(() => Number(document.getElementById('flStage').dataset.frames) > 3);
        assert.equal(await page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor), mode === 'light' ? 'rgb(10, 34, 176)' : 'rgb(4, 16, 106)', `fall ${width}x${height} ${mode}: background`);
        const fit = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const out = [...document.querySelectorAll('.fl-bar *, .fl-hero, .fl-rail > *, .fl-window, .fl-ch-title, .fl-card, .fl-foot > *')]
            .filter(el => el.getClientRects().length && !el.closest('svg'))
            .filter(el => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > vw + 0.5; })
            .map(el => el.className.baseVal === undefined ? el.className : el.className.baseVal);
          const clipped = [...document.querySelectorAll('.fl-card-title, .fl-ch-title, .fl-stat-big, .fl-bar-nav a, .fl-tool')]
            .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className);
          const hero = document.querySelector('.fl-hero').getBoundingClientRect();
          const word = [...document.querySelectorAll('.fl-word svg')].find(s => s.getClientRects().length).querySelector('text').getBoundingClientRect();
          const win = document.getElementById('flWindow').getBoundingClientRect();
          return { scroll: document.documentElement.scrollWidth <= innerWidth, out, clipped, window: win.height >= 200,
            word: word.top >= hero.top - 1 && word.bottom <= hero.bottom + 1 && word.left >= hero.left - 1 && word.right <= hero.right + 1 };
        });
        assert.deepEqual(fit, { scroll: true, out: [], clipped: [], window: true, word: true }, `fall ${width}x${height} ${mode}: overflow or clipping`);
        await page.screenshot({ path: path.join(output, `fall-${width}x${height}-${mode}.png`) });
        await page.screenshot({ path: path.join(output, `fall-${width}x${height}-${mode}-full.png`), fullPage: true });
      }
    }
    // Reading page (/fall/read/?p=<slug>): every post renders in the Fall look, with its own stage.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => sessionStorage.removeItem('mode'));
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    const fallReads = await page.locator('.fl-card[data-read]').evaluateAll(cs => cs.map(c => ({ read: c.dataset.read, url: c.dataset.url, title: c.dataset.title, ch: Number(c.dataset.ch) })));
    assert.equal(fallReads.length, fallCards, 'fall read: every post has a reading page');
    const fallChLight = ['rgb(10, 34, 176)', 'rgb(112, 0, 169)', 'rgb(178, 0, 91)', 'rgb(176, 52, 0)', 'rgb(0, 99, 46)'];
    const fallChDark = ['rgb(4, 16, 106)', 'rgb(59, 0, 97)', 'rgb(92, 0, 48)', 'rgb(90, 24, 0)', 'rgb(0, 54, 26)'];
    const fallAbs = u => new URL(u, origin + '/').href;
    let fallBest = null;
    for (const r of fallReads) {
      await page.goto(fallAbs(r.read));
      await page.waitForFunction(() => window.QlogFallRead && Number(document.getElementById('flStage').dataset.frames) > 2);
      const info = await page.evaluate(() => ({ title: document.getElementById('fl-post-title').innerText, lit: document.getElementById('fl-post-title').classList.contains('is-lit'),
        blocks: window.QlogFallRead.blocks, nodes: window.QlogFallRead.nodes, bg: getComputedStyle(document.body).backgroundColor,
        imgs: [...document.querySelectorAll('.fl-prose img')].filter(i => !i.closest('.fl-fig')).length,
        badLinks: [...document.querySelectorAll('.fl-prose a[href*="/posts/"], .fl-pager a, .fl-post-links a')].filter(a => /\/posts\//.test(new URL(a.href).pathname)).length }));
      assert.deepEqual(info, { title: r.title, lit: true, blocks: info.blocks, nodes: info.nodes, bg: fallChLight[(r.ch - 1) % 5], imgs: 0, badLinks: 0 }, 'fall read: ' + r.read);
      assert.ok(info.blocks > 0 && info.nodes > info.blocks, 'fall read: stage has the paragraphs ' + r.read);
      if (!fallBest || info.blocks > fallBest.n) fallBest = { ...r, n: info.blocks };
    }
    // The longest post: its contents, a paragraph node that jumps to its paragraph, neighbours that open Fall pages.
    await page.goto(fallAbs(fallBest.read));
    await page.waitForFunction(() => window.QlogFallRead && Number(document.getElementById('flStage').dataset.frames) > 2);
    const fallLeaf = Math.min(4, fallBest.n - 1);
    const fallLeafAt = await page.evaluate(i => window.QlogFallRead.nodeAt(i), fallLeaf);
    assert.ok(fallLeafAt && fallLeafAt.x > 0 && fallLeafAt.x < 1280 && fallLeafAt.y > 0 && fallLeafAt.y < 900, 'fall read: paragraph node on screen');
    await page.mouse.click(fallLeafAt.x, fallLeafAt.y);
    await page.waitForFunction(() => scrollY > 200 && window.QlogFallRead.current() >= 0);
    await page.evaluate(() => scrollTo(0, 0));
    const fallNext = page.locator('.fl-pager-card').first();
    const fallNextHref = await fallNext.getAttribute('href');
    assert.match(fallNextHref, /\/fall\/read\/\?p=/, 'fall read: neighbours open Fall pages');
    for (const [width, height] of [[375, 812], [1280, 900], [1000, 490]]) {
      await page.setViewportSize({ width, height });
      for (const mode of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
        await page.evaluate(mode => { sessionStorage.setItem('mode', mode); scrollTo(0, 0); }, mode);
        await page.reload();
        await page.waitForFunction(() => window.QlogFallRead && Number(document.getElementById('flStage').dataset.frames) > 2);
        assert.equal(await page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor), (mode === 'light' ? fallChLight : fallChDark)[(fallBest.ch - 1) % 5], `fall read ${width}x${height} ${mode}: chapter colour`);
        const fit = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const out = [...document.querySelectorAll('.fl-bar *, .fl-post-head > *, .fl-window, .fl-prose > *, .fl-toc, .fl-pager-card, .fl-foot > *')]
            .filter(el => el.getClientRects().length && !el.closest('svg') && !el.closest('mjx-container'))
            .filter(el => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > vw + 0.5; })
            .map(el => el.tagName + '.' + el.className);
          const clipped = [...document.querySelectorAll('.fl-post-title, .fl-pager-title, .fl-bar-nav a, .fl-tool')].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className);
          return { scroll: document.documentElement.scrollWidth <= innerWidth, out, clipped, window: document.getElementById('flWindow').getBoundingClientRect().height >= 200 };
        });
        assert.deepEqual(fit, { scroll: true, out: [], clipped: [], window: true }, `fall read ${width}x${height} ${mode}: overflow or clipping`);
        await page.screenshot({ path: path.join(output, `fall-read-${width}x${height}-${mode}.png`) });
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => sessionStorage.removeItem('mode'));
    await fallNext.click();
    await page.waitForURL(u => u.pathname.endsWith('/fall/read/') && u.search === new URL(fallAbs(fallNextHref)).search);
    await page.goto(origin + '/fall/');
    await page.locator('.fl-card-title a').first().click();
    await page.waitForURL(/\/fall\/read\/\?p=/);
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
    // ---- Summer style (/summer/, layouts in _layouts/summer/): same posts, its own shell ----
    {
      const sum = origin + '/summer/';
      const base = new URL(origin).pathname.replace(/\/$/, '');
      // Leave the page as found (size, colour scheme, motion) for the segments that run after this one.
      const before = { viewport: page.viewportSize(), media: await page.evaluate(() => ({
        colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduce' : 'no-preference' })) };
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
      await page.goto(sum);
      await page.evaluate(() => { sessionStorage.removeItem('mode'); localStorage.removeItem('qlog-lang'); });
      await page.reload();
      const postCount = await page.locator('.sum-row').count();
      assert.ok(postCount >= 13, 'summer: every post is listed (' + postCount + ')');
      assert.equal(await page.locator('.sum-lines a').count(), Math.min(10, postCount), 'summer: hero headline list');
      assert.match(await page.locator('.sum-wm-fill').evaluate(el => getComputedStyle(el).fontFamily), /Mr Dafoe/);
      assert.match(await page.locator('#recentTitle .sum-h2-en').evaluate(el => getComputedStyle(el).fontFamily), /Anybody/);
      // Topics filter "All posts"; clearing brings every post back.
      const topic = page.locator('.sum-topic').first();
      const topicName = await topic.getAttribute('data-filter');
      await topic.click();
      assert.equal(await topic.getAttribute('aria-pressed'), 'true');
      const shown = await page.locator('.sum-row:not([hidden])').evaluateAll((rows, n) => rows.every(r => r.dataset.cats.includes('|' + n + '|')) ? rows.length : -1, topicName);
      assert.ok(shown > 0 && shown <= postCount, 'summer: topic filter shows only ' + topicName);
      await page.locator('#sumFilterClear').click();
      assert.equal(await page.locator('.sum-row:not([hidden])').count(), postCount);
      // The section rail marks the section in view.
      await page.evaluate(() => document.getElementById('years').scrollIntoView());
      await page.waitForFunction(() => { const a = document.querySelector('#sumRail a[aria-current="true"]'); return a && a.getAttribute('href') === '#years'; });
      // 中 / EN shares the classic site's preference and survives a reload.
      await page.locator('#sumLang').click();
      assert.equal((await page.locator('#recentTitle .sum-h2-zh').textContent()).trim(), 'fresh from the notebook');
      await page.reload();
      assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
      assert.equal((await page.locator('#topicsTitle .sum-h2-zh').textContent()).trim(), 'pick one to filter the list');
      await page.locator('#sumLang').click();
      assert.equal((await page.locator('#recentTitle .sum-h2-zh').textContent()).trim(), '最新');
      // Mode follows Chirpy's contract: system light → dark → back to system.
      await page.locator('#sumMode').click();
      assert.equal(await page.evaluate(() => sessionStorage.getItem('mode')), 'dark');
      assert.equal(await page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(12, 10, 26)');
      await page.locator('#sumMode').click();
      assert.equal(await page.evaluate(() => sessionStorage.getItem('mode')), null);
      assert.equal(await page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(251, 241, 234)');
      // Reader: a post link opens exactly that post; ids are unique; images keep alt and get the base path once.
      const firstHref = await page.locator('.sum-row a').first().getAttribute('href');
      await page.locator('.sum-row a').first().click();
      await page.waitForFunction(id => { const a = document.querySelector('.sum-article.is-current'); return a && a.id === id; }, firstHref.split('#')[1]);
      const reader = await page.evaluate(() => {
        const arts = [...document.querySelectorAll('.sum-article')];
        return { count: arts.length, unique: new Set(arts.map(a => a.id)).size, visible: arts.filter(a => a.offsetParent).length,
          imgs: [...document.querySelectorAll('.sum-article img')].map(i => ({ alt: i.hasAttribute('alt'), src: i.getAttribute('src') })) };
      });
      assert.equal(reader.count, postCount, 'summer reader: every post');
      assert.equal(reader.unique, reader.count, 'summer reader: unique post ids');
      assert.equal(reader.visible, 1, 'summer reader: one post at a time');
      for (const img of reader.imgs) assert.ok(img.alt && img.src.startsWith(base + '/assets/') && !img.src.startsWith(base + base + '/'), 'summer reader image: ' + img.src);
      const older = page.locator('.sum-article.is-current .sum-pager-older');
      if (await older.count()) {
        const to = (await older.getAttribute('href')).slice(1);
        await older.click();
        await page.waitForFunction(id => document.querySelector('.sum-article.is-current').id === id, to);
      }
      // Layout: 375 / 1280 / a short 1000×490 window, light and dark — no horizontal overflow, nothing cut off.
      const ids = await page.locator('.sum-article').evaluateAll(as => as.map(a => ({ id: a.id, math: a.hasAttribute('data-math') })));
      const overflow = () => page.evaluate(() => {
        if (document.documentElement.scrollWidth <= innerWidth) return '';
        const wide = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 0.5 && !(e.parentElement.getBoundingClientRect().right > innerWidth + 0.5); });
        return document.documentElement.scrollWidth + '>' + innerWidth + ' ' + wide.slice(0, 4).map(e => e.tagName + '.' + e.className + '@' + Math.round(e.getBoundingClientRect().right)).join(', ');
      });
      // Right after a viewport resize Chrome can report the old scrollWidth for a frame or two; a real overflow persists.
      const fits = async () => {
        const settled = await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 3000 }).then(() => true, () => false);
        if (!settled) console.error('summer overflow: ' + await overflow());
        return settled;
      };
      for (const [width, height] of [[375, 812], [1280, 900], [1000, 490]]) {
        await page.setViewportSize({ width, height });
        for (const mode of ['light', 'dark']) {
          await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
          await page.evaluate(m => sessionStorage.setItem('mode', m), mode);
          await page.goto(sum);
          await page.waitForFunction(() => document.documentElement.classList.contains('sum-ready'));
          assert.ok(await fits(), `summer ${width}x${height} ${mode}: overflow`);
          assert.equal(await page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor), mode === 'light' ? 'rgb(251, 241, 234)' : 'rgb(12, 10, 26)');
          const hero = await page.evaluate(() => {
            const h = document.querySelector('.sum-hero').getBoundingClientRect(), i = document.querySelector('.sum-hero-inner').getBoundingClientRect();
            return { inside: i.top >= h.top && i.bottom <= h.bottom + 0.5, belowBar: i.top >= document.getElementById('sumBar').getBoundingClientRect().bottom - 0.5 };
          });
          assert.ok(hero.inside && hero.belowBar, `summer ${width}x${height} ${mode}: hero content cut off ` + JSON.stringify(hero));
          await page.screenshot({ path: path.join(output, `summer-${width}x${height}-${mode}.png`) });
          await page.goto(sum + 'read/#' + ids[0].id);
          await page.locator('.sum-article.is-current').waitFor();
          assert.ok(await fits(), `summer reader ${width}x${height} ${mode}: overflow`);
          await page.screenshot({ path: path.join(output, `summer-read-${width}x${height}-${mode}.png`) });
        }
      }
      // Every post at phone width, math typeset included, stays within the screen.
      await page.setViewportSize({ width: 375, height: 812 });
      for (const { id, math } of ids) {
        await page.goto(sum + 'read/#' + id);
        await page.waitForFunction(id => document.querySelector('.sum-article.is-current').id === id, id);
        if (math) await page.waitForFunction(id => document.querySelector('#' + id + ' mjx-container'), id, { timeout: 20000 });
        assert.ok(await fits(), 'summer reader 375: overflow in ' + id);
      }
      // The style holds: every in-site link on the Summer pages stays under /summer/ (or is an asset),
      // except the header's one deliberate switch to the classic style and the 更多风格 menu (.qlog-styles).
      for (const route of ['', 'read/', 'about/']) {
        await page.goto(sum + route);
        const leaks = await page.evaluate(prefix => [...document.querySelectorAll('a[href]')]
          .filter(a => a.origin === location.origin && !a.closest('.sum-bar, .qlog-styles'))
          .map(a => a.pathname).filter(p => !p.startsWith(prefix + '/summer/') && !p.startsWith(prefix + '/assets/')), base);
        assert.deepEqual(leaks, [], 'summer /' + route + ': links leave the Summer style');
      }
      // About renders the About tab's content in the Summer shell, at phone and desktop widths, light and dark.
      for (const [width, height] of [[375, 812], [1280, 900]]) {
        await page.setViewportSize({ width, height });
        for (const mode of ['light', 'dark']) {
          await page.evaluate(m => sessionStorage.setItem('mode', m), mode);
          await page.goto(sum + 'about/');
          assert.ok(await page.locator('.sum-about-body .about-name').isVisible(), 'summer about: content rendered');
          assert.ok(await fits(), `summer about ${width}x${height} ${mode}: overflow`);
          await page.screenshot({ path: path.join(output, `summer-about-${width}x${height}-${mode}.png`), fullPage: true });
        }
      }
      // Motion on: the intro ends in the still wordmark, counters land on their targets, the hero sinks on scroll,
      // headline letters morph to their final width/weight, and nothing overflows mid-animation.
      for (const [width, height] of [[1280, 900], [375, 812]]) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
        await page.goto(sum);
        await page.waitForFunction(() => document.documentElement.classList.contains('sum-ready') && !document.documentElement.classList.contains('sum-intro'), null, { timeout: 10000 });
        const still = await page.evaluate(() => ({
          fill: getComputedStyle(document.querySelector('.sum-wm-fill')).opacity,
          counts: [...document.querySelectorAll('.sum-kicker [data-count]')].every(e => e.textContent === e.dataset.count)
        }));
        assert.equal(still.fill, '1', `summer motion ${width}: wordmark visible after intro`);
        assert.ok(still.counts, `summer motion ${width}: hero counters reach their targets`);
        assert.ok(await fits(), `summer motion ${width}: overflow after intro`);
        await page.evaluate(() => scrollTo({ top: innerHeight * 0.6, behavior: 'instant' }));
        await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('.sum-hero')).getPropertyValue('--hp')) > 0.3);
        const st = await page.evaluate(() => { const s = document.getElementById('statement'); return s.getBoundingClientRect().top + scrollY + s.offsetHeight * 0.45; });
        await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), st);
        assert.ok(await fits(), `summer motion ${width}: overflow mid-morph`);
        await page.evaluate(() => { const s = document.getElementById('statement'); scrollTo({ top: s.getBoundingClientRect().top + scrollY + s.offsetHeight - innerHeight, behavior: 'instant' }); });
        // Letters animate with transform/opacity only and settle with no inline transform left.
        const settled = sel => page.waitForFunction(s => { const ls = [...document.querySelectorAll(s)]; return ls.length && ls.every(l => !l.style.transform && !l.style.opacity && !l.style.fontWeight && !l.style.fontStretch); }, sel, { timeout: 5000 });
        await settled('#statement .sum-m-l');
        await page.evaluate(() => { const s = document.getElementById('recent'); scrollTo({ top: s.getBoundingClientRect().top + scrollY, behavior: 'instant' }); });
        await settled('#recentTitle .sum-m-l');
        assert.ok(await fits(), `summer motion ${width}: overflow in sections`);
        await page.screenshot({ path: path.join(output, `summer-motion-${width}x${height}-dark.png`) });
      }
      await page.evaluate(() => sessionStorage.removeItem('mode'));
      await page.setViewportSize(before.viewport);
      await page.emulateMedia(before.media);
    }
    // 更多风格 (from _data/styles.yml) and the Editions look (冬, at /winter/; posts copied by _plugins/editions.rb).
    {
      const basePath = new URL(origin).pathname.replace(/\/$/, '');
      const essay = '/posts/' + encodeURIComponent('吴哥窟') + '/';
      await page.goto(origin + essay);
      const tab = page.locator('#sidebar a.nav-link[href$="/styles/"]');
      await tab.click();
      const styles = await page.locator('#qlogStyles a').evaluateAll(as => as.map(a => [a.dataset.style, new URL(a.href).pathname]));
      assert.ok(styles.length >= 2 && page.url().endsWith(essay), 'More styles opens a menu in place: ' + JSON.stringify(styles));
      assert.deepEqual(styles.find(s => s[0] === 'editions'), ['editions', basePath + '/winter' + essay], 'Editions link keeps the post');
      await page.keyboard.press('Escape');
      assert.ok(await page.locator('#qlogStyles').isHidden(), 'Esc closes the styles menu');
      await tab.click();
      await page.locator('#qlogStyles a[data-style="editions"]').click();
      await page.waitForURL('**/winter' + essay);
      assert.equal(await page.locator('link[rel=canonical]').evaluate(l => new URL(l.href).pathname), basePath + essay, 'Editions copy points canonical at the post');
      assert.equal(await page.locator('.ed-rail-nav a[aria-current]').getAttribute('data-chapter'), 'essays');
      await page.locator('.ed-bar [data-qlog-styles]').click();
      await page.locator('#qlogStyles a[data-style="classic"]').click();
      await page.waitForURL('**' + essay);
      // The look's old address forwards, post by post and with the chapter anchor.
      await page.goto(origin + '/editions' + essay);
      await page.waitForURL('**/winter' + essay);
      await page.goto(origin + '/editions/#reading');
      await page.waitForURL('**/winter/#reading');
      await page.goto(origin + '/winter/');
      assert.equal(await page.locator('.ed-chapter').count(), 5, 'Editions: five chapters');
      assert.ok(await page.locator('.ed-plate').count() >= 4, 'Editions: post rows');
      await page.locator('#qlogLang').click();
      assert.equal(await page.locator('.ed-rail-name').first().innerText(), 'Essays', 'Editions: EN labels');
      await page.locator('#qlogLang').click();
      assert.equal(await page.locator('.ed-rail-name').first().innerText(), '随笔');
      await page.evaluate(() => window.scrollTo(0, document.querySelector('.ed-hero').offsetHeight * 0.4));
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(output, 'editions-hero.png') });
      // Every style in the menu opens, offers the same menu back and marks itself (a style without its own
      // button gets the floating one from _plugins/styles.rb).
      await page.goto(origin + '/');
      const all = await page.locator('#qlogStyles a').evaluateAll(as => as.map(a => [a.dataset.style, a.href]));
      for (const [id, href] of all) {
        await page.goto(href);
        await page.locator('[data-qlog-styles]:visible').first().click();
        assert.deepEqual(await page.locator('#qlogStyles a').evaluateAll(as => as.map(a => a.dataset.style)), all.map(s => s[0]), id + ': offers every style');
        assert.equal(await page.locator('#qlogStyles a[aria-current]').getAttribute('data-style'), id, id + ': marks itself in the menu');
        await page.keyboard.press('Escape');
      }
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
