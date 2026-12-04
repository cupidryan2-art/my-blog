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
    // 更多风格 (from _data/styles.yml) and the Editions look (/editions/, posts copied by _plugins/editions.rb).
    {
      const basePath = new URL(origin).pathname.replace(/\/$/, '');
      const essay = '/posts/' + encodeURIComponent('吴哥窟') + '/';
      await page.goto(origin + essay);
      const tab = page.locator('#sidebar a.nav-link[href$="/styles/"]');
      await tab.click();
      const styles = await page.locator('#qlogStyles a').evaluateAll(as => as.map(a => [a.dataset.style, new URL(a.href).pathname]));
      assert.ok(styles.length >= 2 && page.url().endsWith(essay), 'More styles opens a menu in place: ' + JSON.stringify(styles));
      assert.deepEqual(styles.find(s => s[0] === 'editions'), ['editions', basePath + '/editions' + essay], 'Editions link keeps the post');
      await page.keyboard.press('Escape');
      assert.ok(await page.locator('#qlogStyles').isHidden(), 'Esc closes the styles menu');
      await tab.click();
      await page.locator('#qlogStyles a[data-style="editions"]').click();
      await page.waitForURL('**/editions' + essay);
      assert.equal(await page.locator('link[rel=canonical]').evaluate(l => new URL(l.href).pathname), basePath + essay, 'Editions copy points canonical at the post');
      assert.equal(await page.locator('.ed-rail-nav a[aria-current]').getAttribute('data-chapter'), 'essays');
      await page.locator('.ed-bar [data-qlog-styles]').click();
      await page.locator('#qlogStyles a[data-style="classic"]').click();
      await page.waitForURL('**' + essay);
      await page.goto(origin + '/editions/');
      assert.equal(await page.locator('.ed-chapter').count(), 5, 'Editions: five chapters');
      assert.ok(await page.locator('.ed-plate').count() >= 4, 'Editions: post rows');
      await page.locator('#qlogLang').click();
      assert.equal(await page.locator('.ed-rail-name').first().innerText(), 'Essays', 'Editions: EN labels');
      await page.locator('#qlogLang').click();
      assert.equal(await page.locator('.ed-rail-name').first().innerText(), '随笔');
      await page.evaluate(() => window.scrollTo(0, document.querySelector('.ed-hero').offsetHeight * 0.4));
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(output, 'editions-hero.png') });
    }
    assert.deepEqual(errors, [], 'First-party production page errors');
    console.log('Browser smoke passed: navigation, search, font persistence, pagination, 32 places, locate/clusters/details/images/focus, zoom, TOC and 9 visual variants.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
