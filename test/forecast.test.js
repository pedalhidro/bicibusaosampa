// The forecast of free spaces at the bicicletários of the SPTrans terminals
// (public/js/forecast.js, public/data/terminal-spaces.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { brDate, forecastChart, forecastCount, forecastLevel, forecastLine, forecastNextHour, forecastRuns, forecastSeries, forecastSummary, parkedAt } from '../public/js/forecast.js';

// São Paulo is UTC-3 all year.
const sp = (iso) => new Date(`${iso}-03:00`);
const read = (file) => JSON.parse(readFileSync(new URL(`../public/data/${file}`, import.meta.url)));
const table = read('terminal-spaces.json');
const entry = (name) => table.terminals.find((t) => (t.terminal ?? t.parking) === name);

// A made-up bicicletário of 100 spaces: 40 bikes parked on a working day, 20 on a
// Saturday, 10 on a Sunday or holiday, give or take 10; at risk at 23h on working days.
const flat = (weekday, saturday, sunday) => [...Array(24).fill(weekday), ...Array(24).fill(saturday), ...Array(24).fill(sunday)];
const toy = {
  terminal: 'Terminal de Teste', capacity: 100, days: 100,
  p05: flat(30, 10, 0), p50: flat(40, 20, 10), p95: flat(50, 30, 20),
  risk: `${'0'.repeat(23)}1${'0'.repeat(48)}`,
};

test('every entry of terminal-spaces.json is one terminal or one bicicletário of the map', () => {
  const terminals = read('bus-terminals.geojson').features.map((f) => f.properties);
  const parking = read('bike-parking.geojson').features.map((f) => f.properties);
  assert.ok(table.terminals.length > 0);
  assert.match(table.until, /^\d{4}-\d{2}-\d{2}$/);
  const names = table.terminals.map((t) => t.terminal ?? t.parking);
  assert.equal(new Set(names).size, names.length, 'an entry is listed twice');
  for (const t of table.terminals) {
    assert.ok(!!t.terminal !== !!t.parking, `${names[table.terminals.indexOf(t)]}: give terminal or parking, not both`);
    if (t.terminal) {
      const found = terminals.filter((x) => x.name === t.terminal);
      assert.equal(found.length, 1, `"${t.terminal}": ${found.length} terminals of that name in bus-terminals.geojson`);
      assert.equal(found[0].kind, 'sptrans');
    } else {
      const found = parking.filter((x) => x.name === t.parking && x.kind === 'bicicletario');
      // With `at` the map draws the bicicletário itself: it mustn't be in the parking data too.
      assert.equal(found.length, t.at ? 0 : 1, `"${t.parking}": ${found.length} bicicletários of that name in bike-parking.geojson`);
      if (t.at) assert.ok(t.at.length === 2 && t.at[0] < -23 && t.at[0] > -24.1 && t.at[1] < -46 && t.at[1] > -47.3, `"${t.parking}": at must be [lat, lon] in Greater São Paulo`);
    }
    assert.ok(t.terminal || !t.at || t.parking, 'at goes with parking');
  }
});

test('the table has 72 hours per terminal, in order and within the capacity', () => {
  for (const t of table.terminals) {
    const name = t.terminal ?? t.parking;
    assert.ok(Number.isInteger(t.capacity) && t.capacity > 0, `"${name}" needs a capacity`);
    assert.ok(Number.isInteger(t.days) && t.days > 0, `"${name}" needs its days of records`);
    for (const key of ['p05', 'p50', 'p95']) assert.equal(t[key].length, 72, `"${name}": ${key} needs 72 values`);
    assert.match(t.risk, /^[01]{72}$/, `"${name}": risk needs 72 characters, 0 or 1`);
    for (let i = 0; i < 72; i++) {
      assert.ok(0 <= t.p05[i] && t.p05[i] <= t.p50[i] && t.p50[i] <= t.p95[i] && t.p95[i] <= t.capacity, `"${name}": hour ${i} is out of order or over the capacity`);
    }
  }
});

test('the day type picks the block of the table: working day, Saturday, Sunday; a holiday runs as a Sunday', () => {
  assert.equal(parkedAt(toy, sp('2026-12-09T15:00')).p50, 40); // Wednesday
  assert.equal(parkedAt(toy, sp('2026-12-12T15:00')).p50, 20); // Saturday
  assert.equal(parkedAt(toy, sp('2026-12-13T15:00')).p50, 10); // Sunday
  assert.equal(parkedAt(toy, sp('2026-12-25T15:00')).p50, 10); // Christmas, a Friday
});

test('between two clock hours the forecast moves from one to the other, across midnight too', () => {
  // Friday 23:30 is halfway to Saturday 00:00.
  const p = parkedAt(toy, sp('2026-12-11T23:30'));
  assert.deepEqual([p.p05, p.p50, p.p95], [20, 30, 40]);
  assert.equal(p.risk, true); // Friday 23h is a risk hour
  assert.equal(parkedAt(toy, sp('2026-12-11T22:00')).risk, false);
  assert.equal(parkedAt(toy, sp('2026-12-11T22:15')).risk, true); // already leaning on 23h
});

test('the coming hour takes the tighter of now and an hour from now, and rounds to the careful side', () => {
  // Saturday 23:30 (halfway to Sunday: 15 parked, 5 to 25) and Sunday 00:30 (10, 0 to 20).
  const f = forecastNextHour(toy, sp('2026-12-12T23:30'));
  assert.deepEqual(f, { free: 85, low: 75, high: 100, risk: false, capacity: 100 });
  assert.equal(forecastLevel(f), 'ok');
  // An hour before a risk hour already says it may fill up.
  assert.equal(forecastLevel(forecastNextHour(toy, sp('2026-12-09T22:00'))), 'few');
  // No space left at the low end is a risk too, whatever the flags say.
  const tight = { ...toy, p95: flat(100, 30, 20), risk: '0'.repeat(72) };
  const g = forecastNextHour(tight, sp('2026-12-09T15:00'));
  assert.deepEqual([g.low, g.risk], [0, true]);
  // Fractions: 0.4 of a space at the low end is no space, 0.4 at the high end is one.
  const odd = { ...toy, p05: flat(29.6, 10, 0), p50: flat(40.4, 20, 10), p95: flat(50.6, 30, 20) };
  const h = forecastNextHour(odd, sp('2026-12-09T15:00'));
  assert.deepEqual([h.low, h.free, h.high], [49, 60, 71]);
});

test('the count by the icon is one number and its level', () => {
  // Wednesday 15:00: 40 parked, 30 to 50, of 100.
  assert.deepEqual(forecastCount(toy, sp('2026-12-09T15:00')), { free: 60, level: 'ok' });
  const agua = forecastCount(entry('Bicicletário Terminal Água Espraiada'), sp('2026-12-09T23:30'));
  assert.equal(agua.level, 'few');
  assert.deepEqual(Object.keys(agua), ['free', 'level']);
});

test("the popup's line is short: the level, the count and its range", () => {
  const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
  const ok = forecastNextHour(toy, sp('2026-12-09T15:00'));
  assert.equal(text(forecastLine(ok, { tail: ' na próxima hora' })), '60 livres na próxima hora (50 a 70)');
  assert.match(forecastLine(ok), /class="dot inline ok"/);
  // At risk, the level comes in words too, not only in the dot's colour.
  const few = { free: 1, low: 0, high: 12, risk: true };
  assert.equal(text(forecastLine(few, { lead: '05:00 · ' })), '05:00 · Pode lotar · 1 livre (0 a 12)');
  assert.match(forecastLine(few), /class="dot inline few"/);
});

test('the next 24 h come in 15-minute steps from now, within the capacity', () => {
  const now = sp('2026-12-09T15:07');
  const series = forecastSeries(toy, now);
  assert.equal(series.length, 97);
  assert.equal(series[0].at, sp('2026-12-09T15:00').getTime());
  assert.equal(series.at(-1).at - series[0].at, 24 * 3_600_000);
  assert.ok(series.every((s, i) => i === 0 || s.at - series[i - 1].at === 900_000));
  assert.ok(series.every((s) => Number.isInteger(s.free) && 0 <= s.low && s.low <= s.free && s.free <= s.high && s.high <= 100));
  // The same moment always gives the same numbers.
  assert.deepEqual(forecastSeries(toy, sp('2026-12-09T15:14')), series);
});

test('the chart has the range as a band and a line per stretch, coloured by level', () => {
  const series = forecastSeries(toy, sp('2026-12-09T15:00'));
  const runs = forecastRuns(series);
  assert.deepEqual(runs.map((r) => r.level), ['ok', 'few', 'ok']); // Wednesday's 23h, then Thursday
  const svg = forecastChart(series, 100);
  assert.equal(svg.match(/class="band"/g).length, 1);
  assert.ok(svg.includes('class="line ok"') && svg.includes('class="line few"'));
  assert.ok(svg.includes('class="now ok"')); // now: 60 free, no risk
  assert.equal(forecastSummary(series), 'Próximas 24 h: cerca de 60 vagas livres');
  assert.match(forecastChart(series, 100), /aria-label="Próximas 24 h: cerca de 60 vagas livres"/);
  const two = [{ at: sp('2026-12-09T05:00').getTime(), free: 9 }, { at: sp('2026-12-09T17:30').getTime(), free: 45 }];
  assert.equal(forecastSummary(two), 'Próximas 24 h: de cerca de 9 (05:00) a 45 vagas livres (17:30)');
});

test('Água Espraiada: may fill up overnight on a working day, has room in the afternoon', () => {
  const agua = entry('Bicicletário Terminal Água Espraiada');
  assert.equal(agua.capacity, 84);
  const night = forecastNextHour(agua, sp('2026-12-09T23:30'));
  assert.equal(forecastLevel(night), 'few');
  assert.equal(night.low, 0);
  const afternoon = forecastNextHour(agua, sp('2026-12-09T15:30'));
  assert.equal(forecastLevel(afternoon), 'ok');
  assert.ok(afternoon.low >= 20 && afternoon.free > afternoon.low && afternoon.high > afternoon.free);
});

test('Jardim Britânia, with a week of records, still gets a careful forecast', () => {
  const jb = entry('Terminal Jardim Britânia');
  assert.equal(jb.capacity, 18);
  assert.ok(jb.days < 14);
  for (const when of ['2026-12-09T08:00', '2026-12-12T13:00', '2026-12-13T23:30']) {
    const f = forecastNextHour(jb, sp(when));
    assert.equal(forecastLevel(f), 'ok');
    assert.ok(f.low >= 15 && f.free >= f.low && f.high === 18, `${when}: ${JSON.stringify(f)}`);
  }
});

test('brDate turns the table\'s date around', () => {
  assert.equal(brDate('2026-12-02'), '02/12/2026');
});
