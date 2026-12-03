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
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains('qlog-over-hero')), 'bar should be clear over the hero');
    assert.ok(await page.locator('#fsSlider').isHidden(), 'text-size control belongs to articles');
    // Liquid glass (assets/js/qlog-glass.js): with WebGL2 the canvas must really paint the buttons
    // (the bar looks different with it hidden); without WebGL2 the flat outlined pills stay.
    const glass = await page.evaluate(() => ({
      gl2: !!document.createElement('canvas').getContext('webgl2'),
      on: document.documentElement.classList.contains('qlog-glass'),
      border: getComputedStyle(document.querySelector('#sidebar a.nav-link')).borderTopColor,
    }));
    if (glass.gl2) {
      await page.waitForFunction(() => document.querySelector('#sidebar.qlog-glassed') && Number(document.querySelector('#sidebar .qlog-glass-canvas').dataset.frames) > 0);
      // The hero index and the intro buttons are glass too.
      await page.waitForFunction(() => document.querySelector('.qlog-index ol.qlog-glassed') && document.querySelectorAll('.btn-hero.qlog-glassed').length === 2);
      const clip = await page.locator('#sidebar a.nav-link').first().evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.left - 6, y: r.top - 6, width: r.width + 12, height: r.height + 12 }; });
      await page.evaluate(() => { const v = document.querySelector('.qlog-hero-video'); if (v) v.pause(); });
      await page.waitForTimeout(100);
      const withGlass = await page.screenshot({ clip });
      await page.evaluate(() => { document.querySelector('#sidebar .qlog-glass-canvas').style.visibility = 'hidden'; });
      const without = await page.screenshot({ clip });
      await page.evaluate(() => { document.querySelector('#sidebar .qlog-glass-canvas').style.visibility = ''; document.querySelector('.qlog-hero-video').play().catch(() => {}); });
      assert.ok(!withGlass.equals(without), 'glass canvas should paint the nav buttons');
      // Interaction: hovering a nav button swells it (spring transform) and redraws the glass.
      const link = page.locator('#sidebar a.nav-link').nth(2);
      const frames = Number(await page.locator('#sidebar .qlog-glass-canvas').getAttribute('data-frames'));
      await link.hover();
      await page.waitForFunction(() => /scale/.test(document.querySelectorAll('#sidebar a.nav-link')[2].style.transform));
      assert.ok(Number(await page.locator('#sidebar .qlog-glass-canvas').getAttribute('data-frames')) > frames, 'hover should redraw the glass');
      await page.mouse.move(640, 500);
    } else {
      assert.ok(!glass.on && !/rgba\(0, 0, 0, 0\)/.test(glass.border), 'without WebGL2 the outlined pills should stay: ' + JSON.stringify(glass));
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
    // Phone drawer in the site's style: no avatar, pill tabs; glass when WebGL2 is there.
    assert.equal(await page.locator('#avatar').evaluate(el => getComputedStyle(el).display), 'none', 'drawer hides the avatar');
    if (glass.gl2) await page.waitForFunction(() => document.getElementById('sidebar').classList.contains('qlog-glassed') && Number(document.querySelector('#sidebar .qlog-glass-canvas').dataset.frames) > 0);
    else assert.ok(!/rgba\(0, 0, 0, 0\)/.test(await page.locator('#sidebar a.nav-link').first().evaluate(el => getComputedStyle(el).borderTopColor)), 'drawer tabs keep their outline without WebGL2');
    await page.getByRole('link', { name: '足迹', exact: true }).click();
    await page.locator('#fpSvgMap').waitFor();
    const map = page.locator('#fpSvgMap');
    const waitViewBox = expected => page.waitForFunction(v => document.getElementById('fpSvgMap').getAttribute('viewBox') === v, expected);
    const activeMarker = id => page.waitForFunction(id => { const m = document.querySelector('.fp-marker[data-id="' + id + '"]'); return m && m.classList.contains('is-active') && m.style.display !== 'none'; }, id);
    // 32 places; Tokyo (2026 and 2019) is listed under both years.
    assert.equal(await page.locator('.fp-place').count(), 33);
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
    assert.deepEqual(errors, [], 'First-party production page errors');
    console.log('Browser smoke passed: navigation, search, font persistence, pagination, 32 places, locate/clusters/details/images/focus, zoom, TOC and 9 visual variants.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
