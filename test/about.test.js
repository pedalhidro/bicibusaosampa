// The about page (public/sobre.html) is generated from the data files the map reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildAbout, DESCRIPTION, OUT_HTML, PAGE_URL } from '../scripts/build-about.mjs';

const ROOT = join(import.meta.dirname, '..');
const json = (name) => JSON.parse(readFileSync(join(ROOT, 'public/data', name), 'utf8'));

test('sobre.html is up to date (run npm run build:about)', () => {
  assert.equal(readFileSync(OUT_HTML, 'utf8'), buildAbout());
});

test('sobre.html carries every line and rule in the data', () => {
  const html = buildAbout();
  const escaped = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rail = json('rail-lines.json');
  const buses = json('bike-buses.json');
  const emtu = json('emtu-seletivo.json');
  for (const text of [rail.bikeRules.summary, buses.rules.summary, emtu.rules.summary]) assert.ok(html.includes(escaped(text)), text);
  for (const l of rail.lines) assert.ok(html.includes(`<td>${escaped(l.name)}</td>`), l.name);
  for (const l of [...buses.lines, ...emtu.lines]) assert.ok(html.includes(`<td>${escaped(l.code)}</td>`), l.code);
});

test('sobre.html has a short description, a canonical address, valid JSON-LD and no colour of its own', () => {
  const html = buildAbout();
  assert.ok(DESCRIPTION.length <= 155, `description has ${DESCRIPTION.length} characters`);
  assert.ok(html.includes(`<link rel="canonical" href="${PAGE_URL}">`));
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  assert.deepEqual(graph.map((n) => n['@type']), ['AboutPage', 'FAQPage']);
  // The answers in the structured data are sentences of the page itself.
  const plain = html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  for (const q of graph[1].mainEntity) {
    assert.ok(plain.includes(q.name), q.name);
    for (const sentence of q.acceptedAnswer.text.split(/(?<=\.) /)) assert.ok(plain.includes(sentence), sentence);
  }
  assert.equal(html.match(/(?<![&\w])#(?:[0-9a-f]{6}|[0-9a-f]{3})\b|\b(?:rgba?|hsla?)\(/gi), null);
  assert.ok(readFileSync(join(ROOT, 'public/sitemap.xml'), 'utf8').includes(`<loc>${PAGE_URL}</loc>`));
});
