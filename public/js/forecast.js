// Forecast of free spaces at the bicicletários of the SPTrans bus terminals, shown in the
// terminal's popup: how many spaces to expect in the coming hour, a range around it, and
// the next 24 hours as a chart.
//
// It is NOT a live count. data/terminal-spaces.json holds, for each terminal, the bikes
// parked at the start of every hour of a working day, a Saturday and a Sunday or
// holiday (median, 5th and 95th percentiles), worked out from the access records the
// city handed over (see the file's _comment). The page only looks the hour up, so the
// same moment always gives the same numbers.
//
// It leans to the careful side on purpose: `risk` marks the hours in which the
// bicicletário has ever come within 10% of its capacity, and then the popup says it
// may fill up, whatever the expected number.

import { dayType } from './schedule.js';
import { freeText } from './spaces.js';
import { spParts } from './time.js';

const HOUR = 3_600_000;
const SAMPLE_MS = 15 * 60_000;
const SERIES_SAMPLES = 96; // 24 h

// The table's three blocks of 24 hours. A holiday runs as a Sunday.
const DAY_ROW = { weekday: 0, saturday: 1, sunday: 2, holiday: 2 };

/** 'few' when it may fill up, else 'ok': the two levels a forecast can tell apart. */
export const forecastLevel = (f) => (f.risk ? 'few' : 'ok');
export const FORECAST_LABEL = { ok: 'Deve ter vaga', few: 'Pode lotar' };

const cell = (date) => {
  const p = spParts(date);
  return DAY_ROW[dayType(p.iso)] * 24 + p.hour;
};

/** Bikes expected to be parked at `date`: { p05, p50, p95, risk }, between two clock hours. */
export function parkedAt(entry, date) {
  const part = spParts(date).minute / 60;
  const a = cell(date), b = cell(new Date(date.getTime() + HOUR));
  const mix = (key) => entry[key][a] * (1 - part) + entry[key][b] * part;
  return { p05: mix('p05'), p50: mix('p50'), p95: mix('p95'), risk: entry.risk[a] === '1' || (part > 0 && entry.risk[b] === '1') };
}

// Free spaces from parked bikes: the low end rounds down and the high end up, so the
// range never promises more than the table does.
function asFree(entry, parked) {
  const low = Math.max(0, Math.floor(entry.capacity - parked.p95));
  const high = Math.min(entry.capacity, Math.ceil(entry.capacity - parked.p05));
  const free = Math.min(high, Math.max(low, Math.round(entry.capacity - parked.p50)));
  return { free, low, high, risk: parked.risk || low <= 0 };
}

/**
 * The coming hour at one bicicletário: { free, low, high, risk, capacity }. It takes the
 * tighter of now and an hour from now, since the person still has to get there.
 */
export function forecastNextHour(entry, now = new Date()) {
  const a = parkedAt(entry, now), b = parkedAt(entry, new Date(now.getTime() + HOUR));
  return {
    ...asFree(entry, { p05: Math.min(a.p05, b.p05), p50: Math.max(a.p50, b.p50), p95: Math.max(a.p95, b.p95), risk: a.risk || b.risk }),
    capacity: entry.capacity,
  };
}

/** What goes by an icon: the free spaces expected in the coming hour and their level. The range stays in the popup. */
export function forecastCount(entry, now = new Date()) {
  const f = forecastNextHour(entry, now);
  return { free: f.free, level: forecastLevel(f) };
}

/** The next 24 hours in 15-minute steps, from now on: [{ at, free, low, high, risk }]. */
export function forecastSeries(entry, now = new Date()) {
  const first = Math.floor(now.getTime() / SAMPLE_MS);
  return Array.from({ length: SERIES_SAMPLES + 1 }, (_, i) => {
    const at = (first + i) * SAMPLE_MS;
    return { at, ...asFree(entry, parkedAt(entry, new Date(at))) };
  });
}

/** An ISO date as dd/mm/aaaa, for the source line. */
export const brDate = (iso) => iso.split('-').reverse().join('/');

// ------------------------------------------------------------ the 24 h chart

const clock = (ms) => {
  const p = spParts(new Date(ms));
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
};

/** The chart in words: its lowest and highest expected points. */
export function forecastSummary(series) {
  if (!series.length) return '';
  let min = series[0], max = series[0];
  for (const s of series) {
    if (s.free < min.free) min = s;
    if (s.free > max.free) max = s;
  }
  if (min.free === max.free) return `Próximas 24 h: cerca de ${freeText(min.free)}`;
  return `Próximas 24 h: de cerca de ${min.free} (${clock(min.at)}) a ${freeText(max.free)} (${clock(max.at)})`;
}

// Drawn 1:1 in the popup, like the stations' chart. Colours and type come from
// style.css (.spaces-chart).
const W = 260, H = 84;
const PLOT = { left: 26, right: 250, top: 8, bottom: 64 };

function scales(series, capacity) {
  const t0 = series[0].at, span = series.at(-1).at - t0 || 1;
  return {
    x: (at) => PLOT.left + ((at - t0) / span) * (PLOT.right - PLOT.left),
    y: (free) => PLOT.bottom - (Math.min(free, capacity) / capacity) * (PLOT.bottom - PLOT.top),
  };
}
const n = (v) => v.toFixed(1);

/** The series cut where the level changes: [{ level, points }], as in the stations' chart. */
export function forecastRuns(series) {
  const runs = [];
  for (let i = 1; i < series.length; i++) {
    const level = forecastLevel(series[i]);
    if (runs.at(-1)?.level === level) runs.at(-1).points.push(series[i]);
    else runs.push({ level, points: [series[i - 1], series[i]] });
  }
  return runs;
}

/**
 * The chart as an SVG string: expected free spaces (0 to capacity) over the series' time
 * span, the range as a band behind the line, each stretch in the colour of its level.
 */
export function forecastChart(series, capacity) {
  const { x, y } = scales(series, capacity);
  const edge = (key, points) => points.map((s) => `${n(x(s.at))} ${n(y(s[key]))}`).join('L');
  const band = `<path class="band" d="M${edge('high', series)}L${edge('low', [...series].reverse())}Z"/>`;
  const lines = forecastRuns(series).map(({ level, points }) => `<path class="line ${level}" d="M${edge('free', points)}"/>`);
  const grid = [0, capacity / 2, capacity].map((v) => `<path class="grid" d="M${PLOT.left} ${n(y(v))}H${PLOT.right}"/>`);
  const yLabels = [0, capacity].map((v) => `<text class="axis" x="${PLOT.left - 4}" y="${n(y(v) + 3.5)}" text-anchor="end">${v}</text>`);
  // A tick at 0h, 6h, 12h and 18h, São Paulo time (not at the very start: its label
  // would run into the 0 of the other axis).
  const ticks = series.slice(1).filter((s) => spParts(new Date(s.at)).minutes % 360 === 0);
  const xLabels = ticks.map((s) => `<path class="grid" d="M${n(x(s.at))} ${PLOT.bottom}v3"/>
    <text class="axis" x="${n(x(s.at))}" y="${PLOT.bottom + 14}" text-anchor="middle">${spParts(new Date(s.at)).hour}h</text>`);
  const first = series[0];
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${forecastSummary(series)}">
    ${grid.join('')}${yLabels.join('')}${xLabels.join('')}
    ${band}${lines.join('')}
    <circle class="now ${forecastLevel(first)}" cx="${n(x(first.at))}" cy="${n(y(first.free))}" r="3.5"/>
    <g class="probe" visibility="hidden"><path class="rule" d="M0 ${PLOT.top}V${PLOT.bottom}"/><circle class="now" cy="0" r="3.5"/></g>
  </svg>`;
}

/**
 * One line for a moment of the forecast, as HTML, short enough for a phone: the level's
 * dot, the expected free spaces and their range, as in "33 livres na próxima hora (26 a
 * 43)". `lead` goes before (a time), `tail` after the count.
 */
export function forecastLine(s, { lead = '', tail = '' } = {}) {
  const level = forecastLevel(s);
  const free = `${s.free} ${s.free === 1 ? 'livre' : 'livres'}`;
  const count = level === 'ok' ? `<b>${free}</b>` : `<b>${FORECAST_LABEL.few}</b> · ${free}`;
  // The range never breaks across lines.
  return `<span class="dot inline ${level}"></span> ${lead}${count}${tail} (${s.low}&nbsp;a&nbsp;${s.high})`;
}

/**
 * Draws the chart into `el`. `head` is the popup's line about the coming hour: while a
 * finger or the mouse is over the chart it tells the time, the expected count and its
 * range at that point instead (no line of its own under the chart: the popup has to
 * stay small on a phone). When some stretch may fill up, a key names the two colours.
 */
export function mountForecast(el, series, capacity, head) {
  if (series.length < 2) { el.textContent = 'Sem previsão agora'; return; }
  const summary = head?.innerHTML;
  const key = series.some((s) => s.risk)
    ? `<p class="spaces-key">${Object.keys(FORECAST_LABEL).filter((l) => series.some((s) => forecastLevel(s) === l)).map((l) => `<span><span class="dot inline ${l}"></span> ${FORECAST_LABEL[l]}</span>`).join('')}</p>`
    : '';
  el.innerHTML = `${forecastChart(series, capacity)}${key}`;
  const svg = el.querySelector('svg'), probe = el.querySelector('.probe');
  const { x, y } = scales(series, capacity);
  const show = (e) => {
    const box = svg.getBoundingClientRect();
    const at = series[0].at + ((((e.clientX - box.left) / box.width) * W - PLOT.left) / (PLOT.right - PLOT.left)) * (series.at(-1).at - series[0].at);
    const s = series.reduce((best, c) => (Math.abs(c.at - at) < Math.abs(best.at - at) ? c : best));
    probe.setAttribute('transform', `translate(${n(x(s.at))} 0)`);
    probe.querySelector('circle').setAttribute('cy', n(y(s.free)));
    probe.querySelector('circle').setAttribute('class', `now ${forecastLevel(s)}`);
    probe.setAttribute('visibility', 'visible');
    if (head) head.innerHTML = forecastLine(s, { lead: `${clock(s.at)} · ` });
  };
  const hide = () => {
    probe.setAttribute('visibility', 'hidden');
    if (head) head.innerHTML = summary;
  };
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointermove', show);
  // A finger "leaves" as soon as it lifts: what it tapped stays up. The mouse clears it.
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
}
