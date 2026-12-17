// Serves a JSON response from the Cloudflare edge cache, computing it with
// `produce()` at most once per `ttl` seconds per edge location.
//
// Stale-while-revalidate: once an answer is older than `ttl`, the next request
// still gets it immediately while a fresh one is fetched in the background, so
// visitors never wait on the upstream API unless the cache is empty or the
// answer is more than STALE_FOR seconds past its `ttl`.

const STALE_FOR = 300;
const FETCHED_AT = 'X-Fetched-At';

// When this isolate last started a background refresh, by cache key: one at a time is enough.
// Only the time is shared, never the promise. Cloudflare drops a request's work when its
// visitor leaves, so a promise started by one request may never settle: others waiting on
// it would hang until they fail (502), for as long as the isolate lives.
const refreshStarted = new Map();
const REFRESH_WAIT_MS = 10_000; // after this, assume that refresh was dropped and start another

function forClient(res, maxAge) {
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', `public, max-age=${maxAge}`);
  out.headers.delete(FETCHED_AT);
  return out;
}

const JSON_TYPE = { 'Content-Type': 'application/json; charset=utf-8' };

// Resolves to the JSON text (not a Response, which can't be shared between requests).
async function refresh(context, key, produce, ttl) {
  const text = JSON.stringify(await produce());
  const stored = new Response(text, {
    headers: { ...JSON_TYPE, 'Cache-Control': `public, max-age=${ttl + STALE_FOR}`, [FETCHED_AT]: String(Date.now()) },
  });
  context.waitUntil(caches.default.put(key, stored));
  return text;
}

function refreshInBackground(context, key, produce, ttl) {
  if (Date.now() - (refreshStarted.get(key.url) ?? -Infinity) < REFRESH_WAIT_MS) return;
  refreshStarted.set(key.url, Date.now());
  context.waitUntil(refresh(context, key, produce, ttl)
    .catch((err) => console.error(err))
    .finally(() => refreshStarted.delete(key.url)));
}

export async function cachedJson(context, ttl, produce) {
  const url = new URL(context.request.url);
  const key = new Request(url.origin + url.pathname + url.search);
  const hit = await caches.default.match(key);
  const age = hit ? (Date.now() - Number(hit.headers.get(FETCHED_AT))) / 1000 : Infinity;

  if (hit && age < ttl) return forClient(hit, Math.max(1, Math.round(ttl - age)));
  if (hit) {
    refreshInBackground(context, key, produce, ttl);
    return forClient(hit, 1);
  }
  try {
    const fresh = refresh(context, key, produce, ttl);
    context.waitUntil(fresh.catch(() => {})); // fills the cache even if this visitor leaves
    const text = await fresh;
    return new Response(text, { headers: { ...JSON_TYPE, 'Cache-Control': `public, max-age=${ttl}` } });
  } catch (err) {
    console.error(err);
    return Response.json({ error: String(err.message ?? err) }, { status: 502, headers: { 'Cache-Control': 'public, max-age=5' } });
  }
}
