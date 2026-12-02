// Cloudflare Pages worker (advanced mode), copied into the deploy directory by
// .github/workflows/cloudflare-preview.yml. _routes.json sends only /assets/video/* here; every
// other path is served by Pages as usual.
//
// Why: Pages answers a Range request with 200 and the whole file. Safari (macOS and iOS) requires
// 206 partial responses for <video> and will not play the hero footage without them. This worker
// fetches the file from Pages' own asset store and returns the requested byte range.
// Checked by scripts/check-cf-worker.cjs (run from scripts/verify.sh).

const PASS_HEADERS = ['content-type', 'cache-control', 'etag', 'last-modified', 'access-control-allow-origin'];

// "bytes=a-b", "bytes=a-" or "bytes=-n" against a file of `size` bytes -> [start, end] (inclusive),
// 'unsatisfiable', or null when the header is not one simple range (then the whole file is sent).
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') {                       // suffix: the last n bytes
    const n = Number(m[2]);
    if (n === 0) return 'unsatisfiable';
    start = Math.max(0, size - n); end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (m[2] !== '' && Number(m[2]) < start) return null;   // invalid: ignore the header
  }
  if (start >= size) return 'unsatisfiable';
  return [start, end];
}

function withRanges(res) {
  const out = new Response(res.body, res);
  out.headers.set('Accept-Ranges', 'bytes');
  return out;
}

export default {
  async fetch(request, env) {
    const rangeHeader = request.headers.get('Range');
    if (!rangeHeader || (request.method !== 'GET' && request.method !== 'HEAD')) {
      return withRanges(await env.ASSETS.fetch(request));
    }
    // A plain, unconditional GET so the asset store returns the whole file with a body.
    const full = await env.ASSETS.fetch(new Request(request.url, { method: 'GET' }));
    if (full.status !== 200) return full;
    // If-Range: only serve a part of the version the client already has.
    const ifRange = request.headers.get('If-Range');
    const etag = full.headers.get('ETag');
    if (ifRange && (!etag || ifRange !== etag)) return withRanges(full);

    const body = await full.arrayBuffer();
    const size = body.byteLength;
    const range = parseRange(rangeHeader, size);
    if (range === null) {
      return withRanges(new Response(request.method === 'HEAD' ? null : body, full));
    }
    const headers = new Headers({ 'Accept-Ranges': 'bytes' });
    for (const name of PASS_HEADERS) { const v = full.headers.get(name); if (v) headers.set(name, v); }
    if (range === 'unsatisfiable') {
      headers.set('Content-Range', `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }
    const [start, end] = range;
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(request.method === 'HEAD' ? null : body.slice(start, end + 1), { status: 206, headers });
  },
};
