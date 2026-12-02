// Regression check for _cloudflare/_worker.js: Safari plays the hero video only if Range requests
// get 206 responses, which Cloudflare Pages does not give on its own. Runs the worker in Node
// against a stand-in for the Pages asset store (which, like Pages, ignores Range) and compares
// every returned byte with the real file.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const videoPath = 'assets/video/hero-dusk-960.mp4';
const file = fs.readFileSync(path.join(root, videoPath));
const size = file.length;
const ETAG = '"qlog-test"';

const env = {
  ASSETS: {
    async fetch(input) {
      const req = input instanceof Request ? input : new Request(input);
      const url = new URL(req.url);
      if (url.pathname !== '/' + videoPath) return new Response('not found', { status: 404 });
      if (req.headers.get('If-None-Match') === ETAG) return new Response(null, { status: 304, headers: { ETag: ETAG } });
      return new Response(file, { status: 200, headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(size), ETag: ETAG, 'Cache-Control': 'public, max-age=0, must-revalidate' } });
    },
  },
};

(async () => {
  // Imported as a data: URL so Node treats it as an ES module whatever its module-detection settings.
  const source = fs.readFileSync(path.join(root, '_cloudflare/_worker.js'), 'utf8');
  const worker = (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;
  const url = 'https://example.pages.dev/' + videoPath;
  const get = (headers = {}, method = 'GET', u = url) => worker.fetch(new Request(u, { method, headers }), env);
  const bytes = async res => Buffer.from(await res.arrayBuffer());
  const expectPart = async (range, start, end) => {
    const res = await get({ Range: range });
    assert.equal(res.status, 206, `${range}: status`);
    assert.equal(res.headers.get('Content-Range'), `bytes ${start}-${end}/${size}`, `${range}: Content-Range`);
    assert.equal(res.headers.get('Content-Length'), String(end - start + 1), `${range}: Content-Length`);
    assert.equal(res.headers.get('Content-Type'), 'video/mp4', `${range}: Content-Type`);
    assert.equal(res.headers.get('Accept-Ranges'), 'bytes', `${range}: Accept-Ranges`);
    assert.ok((await bytes(res)).equals(file.subarray(start, end + 1)), `${range}: body bytes`);
  };

  // No Range: the whole file, advertising range support.
  let res = await get();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Accept-Ranges'), 'bytes');
  assert.ok((await bytes(res)).equals(file), 'full body');

  // Safari's probe, then the usual shapes of a range.
  await expectPart('bytes=0-1', 0, 1);
  await expectPart('bytes=1000-', 1000, size - 1);
  await expectPart('bytes=-500', size - 500, size - 1);
  await expectPart(`bytes=0-${size * 10}`, 0, size - 1);
  await expectPart(`bytes=${size - 1}-${size - 1}`, size - 1, size - 1);

  // Past the end: 416 with the size.
  res = await get({ Range: `bytes=${size}-` });
  assert.equal(res.status, 416);
  assert.equal(res.headers.get('Content-Range'), `bytes */${size}`);

  // Several ranges or a malformed header: the whole file (allowed by RFC 9110).
  for (const range of ['bytes=0-1,5-6', 'bytes=9-3', 'items=0-1']) {
    res = await get({ Range: range });
    assert.equal(res.status, 200, `${range}: status`);
    assert.ok((await bytes(res)).equals(file), `${range}: full body`);
  }

  // If-Range for another version: the whole current file. For the same version: the part.
  res = await get({ Range: 'bytes=0-1', 'If-Range': '"older"' });
  assert.equal(res.status, 200);
  res = await get({ Range: 'bytes=0-1', 'If-Range': ETAG });
  assert.equal(res.status, 206);

  // HEAD with a range: the headers of the part, no body.
  res = await get({ Range: 'bytes=0-99' }, 'HEAD');
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('Content-Length'), '100');
  assert.equal((await bytes(res)).length, 0);

  // Revalidation and missing files pass through untouched.
  res = await get({ 'If-None-Match': ETAG });
  assert.equal(res.status, 304);
  res = await get({ Range: 'bytes=0-1' }, 'GET', 'https://example.pages.dev/assets/video/missing.mp4');
  assert.equal(res.status, 404);

  // The worker is routed to the videos only.
  const routes = JSON.parse(fs.readFileSync(path.join(root, '_cloudflare/_routes.json'), 'utf8'));
  assert.deepEqual(routes, { version: 1, include: ['/assets/video/*'], exclude: [] });

  console.log(`check-cf-worker: Range handling OK against ${videoPath} (${size} bytes)`);
})().catch(err => { console.error(err); process.exit(1); });
