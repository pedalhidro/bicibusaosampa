import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cachedJson } from '../functions/_lib/cache.js';

// A minimal edge cache, and a request context that collects its waitUntil() work.
function edge() {
  const store = new Map();
  globalThis.caches = { default: {
    match: async (key) => store.get(key.url)?.clone(),
    put: async (key, res) => { store.set(key.url, res); },
  } };
  return store;
}
function visit(path) {
  const work = [];
  return { request: new Request(`https://example.test${path}`), waitUntil: (p) => work.push(p), work };
}
const never = () => new Promise(() => {}); // what is left of a request whose visitor went away
const inTime = (p) => {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('still waiting')), 500); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
};

test('a visitor who leaves mid-load does not block the next ones', async () => {
  edge();
  cachedJson(visit('/a'), 20, never);
  const res = await inTime(cachedJson(visit('/a'), 20, async () => ({ n: 2 })));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { n: 2 });
});

test('the first load is kept going and cached even if its visitor leaves', async () => {
  const store = edge();
  const first = visit('/b');
  cachedJson(first, 20, async () => ({ n: 1 }));
  await new Promise((r) => setTimeout(r));
  assert.ok(first.work.length);
  await Promise.all(first.work);
  assert.equal(store.size, 1);
});

test('a stale answer is served at once, with one background refresh at a time', async (t) => {
  edge();
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const first = visit('/c');
  await cachedJson(first, 20, async () => ({ n: 1 }));
  await Promise.all(first.work);
  let refreshes = 0;
  const stuck = () => { refreshes++; return never(); };
  const ask = async (produce) => { const c = visit('/c'); const res = await inTime(cachedJson(c, 20, produce)); return { c, n: (await res.json()).n }; };
  t.mock.timers.tick(30_000);
  assert.equal((await ask(stuck)).n, 1);
  assert.equal((await ask(stuck)).n, 1);
  assert.equal(refreshes, 1);
  t.mock.timers.tick(11_000); // that refresh was dropped: the next visit starts another
  const { c, n } = await ask(async () => ({ n: 3 }));
  assert.equal(n, 1);
  await inTime(Promise.all(c.work));
  assert.equal((await ask(stuck)).n, 3);
});

test('an upstream failure answers 502 and is not cached', async (t) => {
  t.mock.method(console, 'error', () => {});
  const store = edge();
  const res = await cachedJson(visit('/d'), 20, async () => { throw new Error('relay: HTTP 500'); });
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'relay: HTTP 500' });
  assert.equal(store.size, 0);
});
