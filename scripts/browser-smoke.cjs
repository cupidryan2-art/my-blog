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
    assert.deepEqual(errors, [], 'First-party production page errors');
    console.log('Browser smoke passed: navigation, search, font persistence, pagination, 32 places, locate/clusters/details/images/focus, zoom, TOC and 9 visual variants.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
