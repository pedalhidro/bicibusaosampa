import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
const SITE = 'https://busao.bicisampa.info';
const POOL = 'https://atencao.pedalhidrografi.co';

test('an empty pool switches nothing off here', () => {
  const app = read('js/app.js') + read('js/credits.js');
  assert.ok(app.includes('keepsOn: true'), 'the alert says so');
  assert.doesNotMatch(app, /liveOff|onLevel|cached\(/, 'no feature asks for the level of the pool');
});

// The worker as the browser runs it, with just enough around it to see what it answers.
function worker() {
  const handlers = {};
  const cache = { match: async () => new Response('cached'), put: async () => {} };
  const context = vm.createContext({
    self: { addEventListener: (type, fn) => { handlers[type] = fn; }, skipWaiting: async () => {}, clients: { claim: async () => {} } },
    location: { origin: SITE },
    caches: { open: async () => cache, keys: async () => [], delete: async () => true },
    fetch: async () => new Response('network'),
    URL, Headers, Response, Date,
  });
  vm.runInContext(read('sw-template.js').replaceAll('__VERSION__', 'abc123'), context);
  /** True when the worker takes the request for itself instead of leaving it to the network. */
  const answers = (url, { method = 'GET', mode = 'cors' } = {}) => {
    let answered = false;
    handlers.fetch({ request: { url, method, mode }, respondWith: (reply) => { answered = true; Promise.resolve(reply).catch(() => {}); } });
    return answered;
  };
  return { answers, shell: vm.runInContext('SHELL', context), cdn: vm.runInContext('CDN', context) };
}

test('the service worker keeps every local script and stylesheet of the page', () => {
  const { shell } = worker();
  const html = read('index.html');
  const local = [
    ...[...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/<link\b[^>]*\brel="(?:stylesheet|modulepreload)"[^>]*\bhref="([^"]+)"/g)].map((m) => m[1]),
  ].filter((href) => !/^https?:/.test(href)).map((href) => (href.startsWith('/') ? href : `/${href}`));
  assert.ok(local.includes('/vendor/atencao/creditos.js') && local.includes('/vendor/atencao/creditos.css'), 'index.html loads the credits widget');
  for (const path of [...local, '/js/credits.js']) assert.ok(shell.includes(path), `${path} is missing from SHELL in sw-template.js`);
});

test('the service worker never answers for the pool of public credits', () => {
  const { answers, shell, cdn } = worker();
  // The harness does see an answer when there is one.
  assert.equal(answers(`${SITE}/js/credits.js`), true);
  assert.equal(answers(cdn[0]), true);
  assert.equal(answers(`${SITE}/api/buses`), false);

  assert.equal(answers(`${POOL}/pool`), false);
  assert.equal(answers(`${POOL}/pool?t=1`), false);
  assert.equal(answers(`${POOL}/pix`, { method: 'POST' }), false);
  assert.equal(answers(`${POOL}/a`), false);
  assert.ok(![...shell, ...cdn].some((url) => url.includes('atencao.pedalhidrografi.co')), 'nothing from the pool is cached at install');
});
