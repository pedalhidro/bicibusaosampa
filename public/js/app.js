// Bici Busão Sampa — live map of the buses and rail lines that carry bicycles in Greater São Paulo.

import { headingOfMove, headingOnRoute, iconTransform } from './heading.js';
import { brDate, forecastCount, forecastLine, forecastNextHour, forecastSeries, mountForecast } from './forecast.js';
import { DEFAULT_VIEW, initLocate } from './locate.js';
import { offsetPolylineClass } from './offset.js';
import { ACCESS, parkingStatus } from './parking.js';
import { currentSpaces, freeText, LEVEL_LABEL, mountHistory, SIMULATED, spaceHistory, spaceLevel } from './spaces.js';
import { initCredits, liveOff, openCredits } from './credits.js';
import { initIntent } from './intent.js';
import { initPlanner } from './planner.js';
import { railStatus as lineStatus } from './rail.js';
import { bikeStatus, describeTime } from './schedule.js';
import { holidayName, spParts } from './time.js';
import { icon } from './icons.js';
import { tokens } from './tokens.js';
import { initSheets, initTabs, initUpdates, setSheetOpen, sheetInsets, toast } from './ui.js';

const RAIL_REFRESH_MS = 60_000;
const BUS_REFRESH_MS = 20_000;
const CLOCK_REFRESH_MS = 15_000;
const SPACES_REFRESH_MS = 60_000;

// Colours are design tokens (design/tokens/map.tokens.json, DESIGN.md).
const MAP = tokens.map;
const STATUS_COLORS = { ok: MAP.status.ok, wait: MAP.status.wait, closed: MAP.status.closed };
// Bus colours (icons, routes, badges) answer two questions at once: are bikes allowed
// on buses at this hour, and does this line usually run superarticulated buses?
//                 usual line          off its usual lines
//   bikes allowed  green               purple
//   outside hours  yellow              orange
// Buses have no "closed" state.
const BUS_COLORS = {
  ok: { expected: MAP.bus.usual.ok, unusual: MAP.bus.offroute.ok },
  wait: { expected: MAP.bus.usual.wait, unusual: MAP.bus.offroute.wait },
};
const busColor = (status, unusual) => BUS_COLORS[status][unusual ? 'unusual' : 'expected'];
// EMTU seletivo coaches carry the bike in the luggage hold, with no published hours:
// one colour of their own, and boxier icons.
const EMTU_COLOR = MAP.bus.emtu;
const isEmtu = (x) => x?.agency === 'emtu';
// Vehicle prefixes are only unique within an operator.
const busId = (bus) => (isEmtu(bus) ? `emtu:${bus.prefix}` : bus.prefix);
const RAIL_DASH = { ok: null, wait: '7 5', closed: '1 6' };
const STATUS_LABELS = { ok: 'Bici liberada', wait: 'Fora do horário da bici', closed: 'Fechada' };
// Said wherever the live state shows while the pool of public credits is empty (credits.js).
const LIVE_OFF = 'créditos da Abirutolândia esgotados';
const LIVE_OFF_NOTE = `<b>Ônibus ao vivo desligados:</b> ${LIVE_OFF.replace('Abirutolândia', '<a href="https://abiru.to/landia" target="_blank" rel="noopener">Abirutolândia</a>')}. <button type="button" class="credits-open" data-credits>Recarregar com Pix</button>`;

const $ = (sel) => document.querySelector(sel);

// While a planned trip is on the map, the bus and rail lines it doesn't use fade out
// (stations and parking fade as a whole in style.css). null = nothing planned.
// A tapped bus does the same for its own line while its popup is open (busFocus wins
// over the planner's focus, which comes back when the popup closes).
// A tapped station, terminal, rail line or parking spot (its popup open) does the same
// for itself: the rail lines it's on stay solid and thicker, and everything else
// fades, down to the other stations and parking spots, one marker at a time.
let focus = null; // { buses: Set(code), rails: Set(ref) | null }
let planFocus = null, busFocus = null, spotFocus = null;
let spotMarker = null; // the tapped station, terminal or parking marker, kept solid
const FADED = 0.2;
const railOpacity = (line) => (focus?.rails && !focus.rails.has(String(line.ref)) ? FADED : 1);
const busOpacity = (code) => (focus && !focus.buses.has(code) ? FADED : 1);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------------------------------------------------------------- map

// Rotation (leaflet-rotate): two fingers turning on phones, Shift + wheel with a mouse.
// Lines and tiles turn with the map (they live in its rotatePane); markers stay upright.
// Credits sit in the map corner (CARTO's terms want them visible on the map), next to
// a chip with what's live right now; both stay above the phone's bottom sheet.
const map = L.map('map', {
  zoomControl: false, preferCanvas: true, attributionControl: false,
  rotate: true, touchRotate: true, rotateControl: false, bearing: 0,
}).setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);
/** A pane whose content turns with the map: every vector layer (lines) goes in one. */
const rotatingPane = (name) => map.createPane(name, map.getPane('rotatePane'));
/**
 * A pane for upright markers. It must sit inside leaflet-rotate's norotatePane with
 * Leaflet's own marker (600), tooltip (650) and popup (700) panes: a pane made in the
 * map pane stacks above that whole group (z 400), popups included.
 */
const markerPane = (name) => map.createPane(name, map.getPane('norotatePane') ?? undefined);

// The compass shows while the map is turned; tapping it puts north up again.
const compass = $('#compass-btn');
map.on('rotate', () => {
  const b = map.getBearing();
  compass.hidden = Math.abs(((b + 180) % 360) - 180) < 0.5;
  compass.querySelector('svg').style.transform = `rotate(${b}deg)`;
});
compass.addEventListener('click', () => map.setBearing(0));
// On phones tile layers only load new tiles when a move ends ("updateWhenIdle"), and a
// rotation isn't a move: refresh them once the map stops turning, or corners stay blank.
let tileTimer = null;
map.on('rotate', () => {
  clearTimeout(tileTimer);
  tileTimer = setTimeout(() => map.eachLayer((l) => { if (l instanceof L.TileLayer) l._update(); }), 150);
});
L.control.zoom({ position: 'topleft', zoomInText: icon('zoom-in', 'icon-lg'), zoomInTitle: 'Aproximar', zoomOutText: icon('zoom-out', 'icon-lg'), zoomOutTitle: 'Afastar' }).addTo(map);
// Only the credits that must stay on the map: OpenStreetMap (the base map and much of
// the data, on every map) and CARTO when its base map is on (their terms: visible, not
// behind a click). Everything else is in the layers sheet's Info tab.
L.control.attribution({
  position: 'bottomright',
  prefix: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
// The balance of the public credits that pay for the cloud behind this map (credits.js):
// the widget puts a button in this slot once it has read the pool. Added before the live
// chip, so it sits under it: in a bottom corner the last control added goes on top.
const creditsSlot = L.control({ position: 'bottomleft' });
creditsSlot.onAdd = () => {
  const el = L.DomUtil.create('div', 'credits-slot');
  L.DomEvent.disableClickPropagation(el);
  return el;
};
creditsSlot.addTo(map);
let credits = null; // started at the end, once everything it switches off exists
// What's live, in one line on the map: tapping it opens the menu at the line lists (at
// the buses, which say why and how to recharge, while the credits have run out).
const liveChip = L.control({ position: 'bottomleft' });
liveChip.onAdd = () => {
  const el = L.DomUtil.create('button', 'live-chip');
  el.type = 'button';
  L.DomEvent.disableClickPropagation(el);
  el.addEventListener('click', () => {
    setSheetOpen('panel', true);
    const target = $(liveOff() ? '#bus-details' : '#rail-details');
    target.open = true;
    target.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  return el;
};
liveChip.addTo(map);
// Phones: the bottom controls ride above whichever sheet is open, and the credits alert
// above them.
const trackSheets = () => {
  document.documentElement.style.setProperty('--sheet-bottom', `${sheetInsets().bottom}px`);
  credits?.place();
};
const sheetObserver = new ResizeObserver(trackSheets);
for (const id of ['panel', 'layers-panel']) sheetObserver.observe(document.getElementById(id));
window.addEventListener('sheetchange', trackSheets);

// Base maps: one background map (radio) under an optional coloured relief. OSM is
// desaturated in style.css so the line colours stand out ("claro" lightens it further);
// the relief is Pedal Hidrográfico's topo-hydrographic map of Greater SP (rmsampa-v2:
// native tiles at zooms 8–16 inside its bounding box), drawn over the background.
//
// CARTO's Positron and Voyager are cleaner, but since 2026-09 every CARTO tile request
// needs a (free, domain-locked) key. It comes from the CARTO_API_KEY environment
// variable through /api/config; without it (or offline) those options aren't offered.
// CARTO's terms: attribution visible on the map, no browser cache over 30 days, no
// server-side proxying.
let cartoKey = null;
const dark = matchMedia('(prefers-color-scheme: dark)');
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const carto = (style) => ({
  url: () => `https://{s}.basemaps.cartocdn.com/${typeof style === 'function' ? style() : style}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`,
  options: { subdomains: 'abcd', maxNativeZoom: 18, attribution: '&copy; <a href="https://carto.com/attribution/">CARTO</a>' },
});
// Offered once the key arrives, before "Nenhum".
const CARTO_BASES = {
  // Positron turns into its dark twin, Dark Matter, in dark mode.
  positron: { label: 'Positron (limpo)', ...carto(() => (dark.matches ? 'dark_all' : 'light_all')) },
  voyager: { label: 'Voyager', ...carto('rastertiles/voyager') },
};
const BASES = {
  osm: { label: 'OpenStreetMap', url: () => OSM_URL, options: { className: 'osm-tiles' } },
  osmLight: { label: 'OpenStreetMap claro', url: () => OSM_URL, options: { className: 'osm-tiles light' } },
  none: { label: 'Nenhum', url: null },
};
const baseLayer = (key) => {
  const b = BASES[key];
  b.layer ??= b.url && L.tileLayer(b.url(), { maxZoom: 19, ...b.options });
  return b.layer;
};
dark.addEventListener('change', () => CARTO_BASES.positron.layer?.setUrl(CARTO_BASES.positron.url()));
const topoLayer = L.tileLayer('https://telhas.pedalhidrografi.co/rmsampa-v2/{z}/{x}/{y}.png', {
  maxZoom: 19,
  minNativeZoom: 8,
  maxNativeZoom: 16,
  bounds: [[-24.207, -47.461], [-22.918, -45.703]],
});
// On phones the relief starts off: two tile layers double the images to load and draw.
const BASE_DEFAULTS = { base: 'osm', opacity: 1, topo: { on: !matchMedia('(max-width: 640px)').matches, opacity: 0.2 } };
let baseState = structuredClone(BASE_DEFAULTS);
try {
  const saved = JSON.parse(localStorage.getItem('baseMaps') ?? 'null');
  if (saved?.osm) {
    // Before 2026-11 the base maps were two stacked on/off layers: { osm, topo }.
    baseState.base = saved.osm.on === false ? 'none' : 'osm';
    baseState.opacity = Number(saved.osm.opacity) || 1;
    Object.assign(baseState.topo, saved.topo);
  } else if (saved) {
    Object.assign(baseState, saved, { topo: { ...baseState.topo, ...saved.topo } });
  }
  if (!(baseState.base in BASES) && !(baseState.base in CARTO_BASES)) baseState.base = BASE_DEFAULTS.base;
} catch {}
// A saved CARTO choice waits for the key; OSM stands in meanwhile.
const wantedBase = baseState.base;
const rememberBases = () => { try { localStorage.setItem('baseMaps', JSON.stringify(baseState)); } catch {} };
function showBase(key) {
  for (const b of Object.values(BASES)) b.layer?.remove();
  baseState.base = key;
  baseLayer(key)?.setZIndex(1).setOpacity(baseState.opacity).addTo(map);
}
showBase(wantedBase in BASES ? wantedBase : BASE_DEFAULTS.base);
topoLayer.setZIndex(2).setOpacity(baseState.topo.opacity);
if (baseState.topo.on) topoLayer.addTo(map);

rotatingPane('tracks').style.zIndex = 405;
// Wider click tolerance so the thin rails are easy to tap.
const trackRenderer = L.canvas({ pane: 'tracks', tolerance: 6 });
rotatingPane('busRoutes').style.zIndex = 410;
const busRouteRenderer = L.canvas({ pane: 'busRoutes', tolerance: 4 });
rotatingPane('lowFloor').style.zIndex = 412;
const lowFloorRenderer = L.canvas({ pane: 'lowFloor', tolerance: 6 });
markerPane('parking').style.zIndex = 418;
markerPane('stations').style.zIndex = 420;

const trackLayer = L.layerGroup();
const stationLayer = L.layerGroup();
// Bus routes and live vehicles per operator ('sptrans' or 'emtu'): each operator is one
// toggle, a group holding both.
const agencyOf = (x) => (isEmtu(x) ? 'emtu' : 'sptrans');
const busRouteLayers = { sptrans: L.layerGroup(), emtu: L.layerGroup() };
const busLayers = { sptrans: L.layerGroup(), emtu: L.layerGroup() };
const busGroups = {
  sptrans: L.layerGroup([busRouteLayers.sptrans, busLayers.sptrans]),
  emtu: L.layerGroup([busRouteLayers.emtu, busLayers.emtu]),
};
const lowFloorLayer = L.layerGroup();
const bicicletarioLayer = L.layerGroup();
const paracicloLayer = L.layerGroup();

// Stations and bike parking only appear when zoomed in, each inside a group the
// user can toggle. Bicicletários (few, big) show up before paraciclos (many, small).
const stationGroup = L.layerGroup();
const bicicletarioGroup = L.layerGroup();
const paracicloGroup = L.layerGroup();
const PARKING_MIN_ZOOM = 12;
const PARACICLO_MIN_ZOOM = 14;
const ZOOMED_LAYERS = [
  [stationLayer, stationGroup, 12],
  [bicicletarioLayer, bicicletarioGroup, PARKING_MIN_ZOOM],
  [paracicloLayer, paracicloGroup, PARACICLO_MIN_ZOOM],
];

function updateZoomedLayers() {
  for (const [layer, group, minZoom] of ZOOMED_LAYERS) {
    if (map.getZoom() >= minZoom) group.addLayer(layer);
    else group.removeLayer(layer);
  }
}

// Layer control entries: [storage key, label, layer].
const TOGGLES = [
  ['rail', 'Metrô e trens', trackLayer],
  ['stations', 'Estações e terminais', stationGroup],
  ['sptrans', 'Ônibus (SPTrans)', busGroups.sptrans],
  ['emtu', 'Ônibus (EMTU)', busGroups.emtu],
  ['bicicletarios', 'Bicicletários', bicicletarioGroup],
  ['paraciclos', 'Paraciclos', paracicloGroup],
  ['lowFloor', 'Ônibus de piso baixo (todas as linhas)', lowFloorLayer],
];
// Layers that start off; the user's choice is kept in 'shownLayers' instead of 'hiddenLayers'.
const OPT_IN = new Set(['emtu', 'paraciclos', 'lowFloor']);

let hidden = [], shown = [];
try { hidden = JSON.parse(localStorage.getItem('hiddenLayers') ?? '[]'); } catch {}
try { shown = JSON.parse(localStorage.getItem('shownLayers') ?? '[]'); } catch {}
// Choices saved before the layers were split (buses by operator, parking by kind):
// what was hidden stays hidden.
if (hidden.includes('parking')) hidden.push('bicicletarios');
if (hidden.includes('busRoutes') && hidden.includes('buses')) hidden.push('sptrans');
for (const [key, , layer] of TOGGLES) if (OPT_IN.has(key) ? shown.includes(key) : !hidden.includes(key)) layer.addTo(map);

function rememberLayers() {
  const off = TOGGLES.filter(([key, , layer]) => !OPT_IN.has(key) && !map.hasLayer(layer)).map(([key]) => key);
  const on = TOGGLES.filter(([key, , layer]) => OPT_IN.has(key) && map.hasLayer(layer)).map(([key]) => key);
  try { localStorage.setItem('hiddenLayers', JSON.stringify(off)); localStorage.setItem('shownLayers', JSON.stringify(on)); } catch {}
}

// The layers sheet (⧉): background map as radio buttons with one opacity slider, the
// relief and the overlays as switches. Adding a layer fires 'overlayadd' like
// L.control.layers did, which lazy layers listen to.
const opacityRow = (key, value, label) => `<input type="range" min="0" max="100" step="5" value="${Math.round(value * 100)}" data-opacity="${key}" aria-label="Opacidade: ${label}">
      <output>${Math.round(value * 100)}%</output>`;
function buildLayerRows() {
  const bases = Object.entries(BASES).map(([key, b]) => `
    <li><label><input type="radio" name="base-map" value="${key}" ${baseState.base === key ? 'checked' : ''}><span>${b.label}</span></label></li>`);
  const overlays = TOGGLES.map(([key, label, layer]) => `
    <li><label><input type="checkbox" data-layer="${key}" ${map.hasLayer(layer) ? 'checked' : ''}><span>${label}</span></label></li>`);
  $('#layer-rows').innerHTML = `<li class="layer-group">Mapa de fundo</li>${bases.join('')}
    <li class="base-row opacity-only">${opacityRow('base', baseState.opacity, 'mapa de fundo')}</li>
    <li class="base-row"><label><input type="checkbox" data-topo ${baseState.topo.on ? 'checked' : ''}><span>Topográfico colorido (por cima)</span></label>
      ${opacityRow('topo', baseState.topo.opacity, 'topográfico')}</li>
    <li class="layer-group">No mapa</li>${overlays.join('')}`;
}
buildLayerRows();
getJson('api/config').then(({ cartoKey: key }) => {
  if (!key) return;
  cartoKey = key;
  const none = BASES.none;
  delete BASES.none;
  Object.assign(BASES, CARTO_BASES, { none });
  if (wantedBase in CARTO_BASES && baseState.base !== wantedBase) showBase(wantedBase);
  buildLayerRows();
}).catch(() => {}); // offline or no function: OSM only
$('#layer-rows').addEventListener('input', (e) => {
  const key = e.target.dataset.opacity;
  if (!key) return;
  const value = Number(e.target.value) / 100;
  if (key === 'base') { baseState.opacity = value; baseLayer(baseState.base)?.setOpacity(value); }
  else { baseState.topo.opacity = value; topoLayer.setOpacity(value); }
  e.target.nextElementSibling.textContent = `${e.target.value}%`;
  rememberBases();
});
$('#layer-rows').addEventListener('change', (e) => {
  const input = e.target;
  if (input.name === 'base-map') {
    showBase(input.value);
    rememberBases();
    return;
  }
  if ('topo' in input.dataset) {
    baseState.topo.on = input.checked;
    if (input.checked) topoLayer.addTo(map);
    else topoLayer.remove();
    rememberBases();
    return;
  }
  if (input.dataset.opacity) return; // handled on 'input'
  const layer = TOGGLES.find(([key]) => key === input.dataset.layer)?.[2];
  if (!layer) return;
  if (input.checked) {
    layer.addTo(map);
    map.fire('overlayadd', { layer });
  } else {
    layer.remove();
    map.fire('overlayremove', { layer });
  }
  rememberLayers();
});
map.on('zoomend', updateZoomedLayers);
// Bus icons shrink as you zoom out so busy corridors don't turn into a pile.
const BUS_SCALE = { 10: 0.45, 11: 0.55, 12: 0.7, 13: 0.85 };
const setBusScale = () => {
  const z = Math.round(map.getZoom());
  map.getContainer().style.setProperty('--bus-scale', z >= 14 ? 1 : BUS_SCALE[Math.max(10, z)]);
};
map.on('zoomend', setBusScale);
setBusScale();
updateZoomedLayers();

// ---------------------------------------------------------------- data

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

// Start every download at once. Only the two small config files block the first
// render; the map layers are drawn whenever they arrive.
const railGeoPromise = getJson('data/rail.geojson').catch(() => ({ features: [] }));
const busGeoPromise = getJson('data/bus-routes.geojson').catch(() => ({ features: [] }));
const emtuGeoPromise = getJson('data/emtu-routes.geojson').catch(() => ({ features: [] }));
const terminalGeoPromise = getJson('data/bus-terminals.geojson').catch(() => ({ features: [] }));
const [railConfig, busConfig, emtuConfig, spacesConfig, forecastConfig] = await Promise.all([
  getJson('data/rail-lines.json'),
  getJson('data/bike-buses.json'),
  getJson('data/emtu-seletivo.json').catch(() => ({ lines: [], rules: {} })),
  getJson('data/bike-spaces.json').catch(() => ({ stations: [] })),
  getJson('data/terminal-spaces.json').catch(() => ({ terminals: [] })),
]);

const state = {
  live: {}, // ref -> { code, status, description }
  buses: [], // SPTrans 23m buses, then EMTU seletivo coaches (agency: 'emtu')
  busError: null,
  emtuError: null,
  busesLoaded: false,
};

// ---------------------------------------------------------------- rail

// Official Metrô / CPTM symbols; interchanges between the two show both.
const stationIcons = new Map();
/** `counted`: { free, level } to write the free spaces of its bicicletário under the icon. */
function stationIcon(modes, counted = null) {
  const key = `${modes.join('+') || 'metro'}|${counted ? `${counted.free}${counted.level}` : ''}`;
  if (!stationIcons.has(key)) {
    const imgs = (modes.length ? modes : ['metro'])
      .map((m) => `<img src="icons/${m === 'train' ? 'cptm' : 'metro'}.svg" alt="">`).join('');
    const n = Math.max(1, modes.length);
    stationIcons.set(key, L.divIcon({
      className: 'station-icon',
      html: imgs + (counted ? `<span class="spaces-pill ${counted.level}">${counted.free}</span>` : ''),
      // Padded to a 32 px tap target around the 16 px symbols.
      iconSize: [16 * n + 2 * (n - 1) + 16, 32],
      iconAnchor: [(16 * n + 2 * (n - 1) + 16) / 2, 16],
    }));
  }
  return stationIcons.get(key);
}

function railStatus(line, date = new Date()) {
  return lineStatus(line, railConfig.bikeRules.bikes, state.live[line.ref], date);
}

const lines = railConfig.lines.map((line) => ({ ...line, tracks: [], casings: [], bounds: null }));
// Rails get a dark casing under the status-coloured core, the railway symbol of road
// maps, so they don't look like the (uncased) bus lines. The core keeps its dashes for
// the bike status.
const RAIL_CASING = MAP.rail.casing;
// Line widths (px), and thicker for the lines in focus (a tapped station or line).
const RAIL_WEIGHT = { core: 3, casing: 6, coreFocus: 5, casingFocus: 9 };

/** A rail line's popup at `latlng`; the line stays in focus while it's open. */
function openLinePopup(line, latlng) {
  const popup = L.popup().setLatLng(latlng).setContent(linePopup(line)).openOn(map);
  focusSpot([String(line.ref)]);
  popup.on('remove', () => { if (spotFocus?.popup === popup) focusSpot(null); });
  spotFocus.popup = popup;
}
const lineByRef = new Map(lines.map((l) => [l.ref, l]));
const stationMarkers = new Map(); // station name -> marker (with .refs and .modes)
const spacesByStation = new Map(spacesConfig.stations.map((s) => [s.station, s]));

function addRailGeometry(railGeo) {
  for (const f of railGeo.features) {
    if (f.properties.kind === 'track') {
      const line = lineByRef.get(f.properties.ref);
      if (!line) continue;
      const latlngs = f.geometry.coordinates.map((part) => part.map(([lon, lat]) => [lat, lon]));
      line.casings.push(L.polyline(latlngs, { renderer: trackRenderer, weight: RAIL_WEIGHT.casing, color: RAIL_CASING, opacity: railOpacity(line), lineCap: 'round', interactive: false }).addTo(trackLayer));
      // Thin line in the bike status colour (set in renderRail), over the casing.
      const track = L.polyline(latlngs, { renderer: trackRenderer, weight: RAIL_WEIGHT.core, opacity: railOpacity(line), lineCap: 'round', bubblingMouseEvents: false });
      track.on('click', (e) => openLinePopup(line, e.latlng));
      trackLayer.addLayer(track);
      line.tracks.push(track);
      line.bounds = track.getBounds();
    } else if (f.properties.kind === 'station') {
      const [lon, lat] = f.geometry.coordinates;
      const refs = f.properties.refs.filter((r) => lineByRef.has(r));
      const modes = [...new Set(refs.map((r) => lineByRef.get(r).mode))].sort(); // metro before train
      const { name } = f.properties;
      const marker = L.marker([lat, lon], { pane: 'stations', icon: stationIcon(modes), keyboard: false })
        .bindTooltip(esc(name), { direction: 'top', offset: [0, -8] })
        .bindPopup(() => `<h3>${esc(name)}</h3>${refs.map((r) => lineRow(lineByRef.get(r))).join('')}${spacesHtml(name)}`)
        .on('popupopen', (e) => { focusSpot(refs.map(String), e.target); loadSpacesChart(e.popup, name); })
        .on('popupclose', () => focusSpot(null))
        .addTo(stationLayer);
      marker.refs = refs.map(String);
      marker.modes = modes;
      stationMarkers.set(name, marker);
    }
  }
  refreshSpaces();
  // Every core above every casing: a neighbouring line's casing mustn't hide the
  // status dashes where tracks run side by side or cross.
  for (const line of lines) for (const t of line.tracks) t.bringToFront();
  renderRail();
}

function badge(line) {
  return `<span class="badge" style="background:${line.color}">${esc(line.ref)}</span>`;
}

function lineRow(line) {
  const s = railStatus(line);
  return `<p class="row">${badge(line)} <span class="dot inline ${s.status}"></span> ${esc(s.detail)}</p>`;
}

function linePopup(line) {
  const s = railStatus(line);
  return `<h3>${badge(line)} ${esc(line.name)}</h3>
    <p class="first">${esc(line.operator)}</p>
    <p><span class="dot inline ${s.status}"></span> <b>${STATUS_LABELS[s.status]}</b><br>${esc(s.detail)}</p>
    ${s.live ? `<p>${icon('warning', 'icon-sm')} ${esc(s.live)}</p>` : ''}
    ${s.note ? `<p class="meta">${esc(s.note)}</p>` : ''}`;
}

function renderRail() {
  const now = new Date();
  const items = lines.map((line) => {
    const s = railStatus(line, now);
    // Dashes too, not just colour: solid = bikes allowed, dashed = outside hours,
    // dotted = closed.
    for (const t of line.tracks) t.setStyle({ color: STATUS_COLORS[s.status], dashArray: RAIL_DASH[s.status] });
    const extra = s.live;
    return `<li data-ref="${esc(line.ref)}">
      ${badge(line)}
      <span class="dot ${s.status}" title="${STATUS_LABELS[s.status]}"></span>
      <span><span class="name">${esc(line.name)}</span>
        <span class="detail">${esc(s.detail)}</span>
        ${extra ? `<span class="detail clamp" title="${esc(extra)}">${icon('warning', 'icon-sm')} ${esc(extra)}</span>` : ''}</span>
    </li>`;
  });
  $('#rail-list').innerHTML = items.join('');
  renderLiveChip();
}

/** The chip on the map: rail lines open to bikes now, live rack buses, live EMTU coaches. */
function renderLiveChip() {
  const el = liveChip.getContainer();
  if (!el) return;
  const now = new Date();
  const railOk = lines.filter((l) => railStatus(l, now).status === 'ok').length;
  // Short on screen; spelled out for screen readers.
  const parts = [['train', `${railOk}/${lines.length} linhas liberadas`, `${railOk} de ${lines.length} linhas de metrô e trem com bici liberada agora`]];
  if (liveOff()) {
    parts.push(['bus', 'ônibus ao vivo desligados', `ônibus ao vivo desligados: ${LIVE_OFF}`]);
  } else if (state.busesLoaded) {
    const sptrans = state.buses.filter((b) => !isEmtu(b)).length;
    const emtu = state.buses.filter(isEmtu).length;
    parts.push(state.busError ? ['bus', 'sem posições', 'ônibus sem posições ao vivo'] : ['bus', `${sptrans} aceitando bici ao vivo`, `${sptrans} ônibus aceitando bici ao vivo`]);
    if (!state.emtuError) parts.push(['bus', `${emtu} seletivos EMTU`, `${emtu} seletivos EMTU ao vivo`]);
  }
  el.innerHTML = parts.map(([glyph, short]) => `<span>${icon(glyph, 'icon-sm')}${esc(short)}</span>`).join('');
  el.setAttribute('aria-label', `${parts.map(([, , long]) => long).join(', ')}. Abrir a lista de linhas`);
}

$('#rail-list').addEventListener('click', (e) => {
  const line = lineByRef.get(e.target.closest('li')?.dataset.ref);
  if (!line?.bounds) return;
  map.fitBounds(line.bounds, { padding: [40, 40] });
  openLinePopup(line, line.bounds.getCenter());
});

async function refreshLive() {
  try {
    state.live = (await getJson('api/rail-status')).lines ?? {};
  } catch (err) {
    console.warn('rail status unavailable', err);
  }
  renderRail();
}

// ---------------------------------------------------------------- bus terminals

// SPTrans, EMTU and coach terminals (GeoSampa): a bus under a roof on a square in the
// operator's colour, with the stations (same toggle, same zoom). Few, so not culled.
const TERMINAL_KINDS = {
  // Short on purpose: the name above already says "Terminal", and the popup has to fit a phone.
  sptrans: { color: MAP.terminal.sptrans, label: 'SPTrans' },
  emtu: { color: MAP.terminal.emtu, label: 'Metropolitano (EMTU)' },
  rodoviario: { color: MAP.terminal.coach, label: 'Rodoviário' },
};
const terminalIcons = {};
/** `counted`: forecastCount() to write the forecast of its bicicletário under the icon. */
function terminalIcon(kind, counted = null) {
  terminalIcons[`${kind}|${forecastKey(counted)}`] ??= L.divIcon({
    className: 'terminal-icon',
    html: `<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true">
      <rect x="1" y="1" width="20" height="20" rx="4" fill="${TERMINAL_KINDS[kind].color}" stroke="${MAP.icon.on}" stroke-width="1.5"/>
      <path d="M4.5 7.2 11 4l6.5 3.2" fill="none" stroke="${MAP.icon.on}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="6.5" y="8.6" width="9" height="8.4" rx="1.6" fill="${MAP.icon.on}"/>
      <rect x="7.7" y="9.8" width="6.6" height="3.2" rx=".5" fill="${TERMINAL_KINDS[kind].color}"/>
      <circle cx="8.6" cy="15" r=".9" fill="${TERMINAL_KINDS[kind].color}"/><circle cx="13.4" cy="15" r=".9" fill="${TERMINAL_KINDS[kind].color}"/>
    </svg>${forecastPill(counted)}`,
    iconSize: [34, 34], // tap target around the 22 px symbol
    iconAnchor: [17, 17],
  });
  return terminalIcons[`${kind}|${forecastKey(counted)}`];
}

function terminalPopup(t) {
  const lot = t.parking;
  const entry = forecastShown() ? forecastByTerminal.get(t.name) : null;
  const dot = lot ? `<span class="dot inline" style="background:${PARKING_COLORS[lot.access] ?? PARKING_COLORS.cadastro}"></span> ` : '';
  const access = lot && ACCESS[lot.access] ? ` · ${ACCESS[lot.access].label}` : '';
  // With a forecast the bicicletário gets one line (no name: it's the terminal's) and
  // the two sources share one, so the popup stays small on a phone.
  const parking = entry ? forecastHtml(entry, `<p class="spaces-title">${dot}<b>Bicicletário</b>${access} · ${entry.capacity} vagas</p>`)
    : lot ? `<p>${dot}<b>${esc(lot.name)}</b>${access}</p>` : '';
  return `<h3>${esc(t.name)}</h3>
    <p class="first meta">${TERMINAL_KINDS[t.kind].label}${t.address ? ` · ${esc(t.address)}` : ''}</p>
    ${parking}
    <p class="meta source">${entry ? `${forecastSource(entry)} · GeoSampa` : 'Fonte: GeoSampa (Prefeitura de SP)'}</p>`;
}

const terminalMarkers = new Map(); // terminal name -> marker (with .kind), for those with a forecast
const allTerminalMarkers = [];
function addTerminals(geo) {
  for (const { properties: t, geometry } of geo.features) {
    if (!TERMINAL_KINDS[t.kind]) continue;
    const [lon, lat] = geometry.coordinates;
    const marker = L.marker([lat, lon], { pane: 'stations', icon: terminalIcon(t.kind), keyboard: false })
      .bindTooltip(esc(t.name), { direction: 'top', offset: [0, -10] })
      .bindPopup(() => terminalPopup(t))
      .on('popupopen', (e) => { focusSpot([], e.target); loadForecastChart(e.popup, forecastByTerminal.get(t.name)); })
      .on('popupclose', () => focusSpot(null))
      .addTo(stationLayer);
    marker.kind = t.kind;
    allTerminalMarkers.push(marker);
    if (forecastByTerminal.has(t.name)) terminalMarkers.set(t.name, marker);
  }
  renderForecast();
}

// ---------------------------------------------------------------- buses

// Expected lines come from the config; lines a bike-rack bus runs unexpectedly are
// added on the fly (`unusual`). `shapes` maps Olho Vivo "sentido" (1 or 2) to the
// route as [[lat, lon], ...] in travel order.
const newLine = (props) => ({ routes: [], shapes: {}, bounds: null, ...props });
// EMTU line codes ("280", "218EX1") never look like SPTrans ones ("1178-10").
const busLineByCode = new Map([
  ...busConfig.lines.map((l) => [l.code, newLine(l)]),
  ...emtuConfig.lines.map((l) => [l.code, newLine({ ...l, agency: 'emtu' })]),
]);

// Bike status of buses right now ('ok' or 'wait'), refreshed by renderBuses().
let busNow = 'ok';
const lineColor = (line) => (isEmtu(line) ? EMTU_COLOR : busColor(busNow, line?.unusual));

const OffsetPolyline = offsetPolylineClass(L);
// Routes are drawn 10 m wide on the ground, but never thinner than 1.5 px so they
// stay visible when zoomed out. Lane n sits beside the street centre, right of the
// direction of travel, so lines sharing a street lie side by side. Lanes are
// assigned by scripts/build-data.mjs.
const ROUTE_METERS = 10;
const MIN_ROUTE_PX = 1.5;
// Metres per pixel at São Paulo's latitude (Web Mercator).
const metersPerPixel = (zoom) => (156_543.03 * Math.cos((-23.55 * Math.PI) / 180)) / 2 ** zoom;
const routeWeight = (zoom) => Math.max(MIN_ROUTE_PX, ROUTE_METERS / metersPerPixel(zoom));
const laneOffset = (lane, zoom) => (lane + 0.6) * routeWeight(zoom);
// The route of a tapped bus (its direction) is drawn thicker, on top of the others.
let highlighted = null; // { code, sentido }
const HIGHLIGHT_PX = 5;
const isHighlighted = (r) => highlighted && r.lineCode === highlighted.code
  && (highlighted.sentido == null || r.sentido === highlighted.sentido);
const weightOf = (r) => routeWeight(map.getZoom()) + (isHighlighted(r) ? HIGHLIGHT_PX : 0);
/** Every bus route drawn, of both operators, whether its layer is shown or not. */
function* busRoutes() {
  for (const line of busLineByCode.values()) yield* line.routes;
}
map.on('zoomend', () => { for (const r of busRoutes()) r.setStyle({ weight: weightOf(r) }); });

function addRoute(line, sentido, coordinates, lane, headsign) {
  const latlngs = coordinates.map(([lon, lat]) => [lat, lon]);
  if (latlngs.length < 2) return;
  line.shapes[sentido] = latlngs;
  const route = new OffsetPolyline(latlngs, {
    renderer: busRouteRenderer,
    weight: routeWeight(map.getZoom()),
    opacity: busOpacity(line.code),
    offset: (zoom) => laneOffset(lane, zoom),
    color: lineColor(line),
  }).bindTooltip(`${esc(line.code)}${headsign ? ` → ${esc(headsign)}` : ''}`, { sticky: true });
  route.lineCode = line.code;
  route.sentido = sentido;
  busRouteLayers[agencyOf(line)].addLayer(route);
  if (isHighlighted(route)) { route.setStyle({ weight: weightOf(route) }); route.bringToFront(); }
  line.routes.push(route);
  line.bounds = line.bounds ? line.bounds.extend(route.getBounds()) : route.getBounds();
}

function addBusRoutes(busGeo) {
  for (const f of busGeo.features) {
    const line = busLineByCode.get(f.properties.code);
    if (!line) continue;
    if (f.properties.fare) line.fare = f.properties.fare; // EMTU
    addRoute(line, f.properties.sentido, f.geometry.coordinates, f.properties.lane ?? 0, f.properties.headsign);
  }
}

/**
 * Fetches and draws the route of an unusual line (once): from the
 * per-line GTFS file, else from GeoSampa (routes only) for lines missing there.
 */
async function loadUnusualRoute(line) {
  line.routeRequested ??= getJson(`data/lines/${encodeURIComponent(line.code)}.json`)
    .catch(() => getJson(`api/route?line=${encodeURIComponent(line.code)}`))
    .then((data) => {
      if (!busLineByCode.has(line.code)) return; // dropped while loading
      if (data.name) line.name = data.name;
      for (const d of data.directions ?? []) addRoute(line, d.sentido, d.coordinates, 0, d.headsign);
    })
    .catch((err) => console.warn(`route ${line.code} unavailable`, err));
  return line.routeRequested;
}

function dropUnusualLine(line) {
  for (const r of line.routes) busRouteLayers[agencyOf(line)].removeLayer(r);
  busLineByCode.delete(line.code);
}

function busBadge(code) {
  return `<span class="badge" style="background:${lineColor(busLineByCode.get(code))}">${esc(code)}</span>`;
}

// A box in the bus colour with an arrow pointing right; turned by iconTransform()
// to point the way the bus is going.
// Outside bike hours the outline is dashed, so the status doesn't rely on colour alone.
// EMTU coaches get square corners.
const busSvg = (body, ink, dashed, corner = 3) => `<svg class="bus-icon" viewBox="0 0 26 14" width="26" height="14" aria-hidden="true">
  <rect x="1" y="1" width="24" height="12" rx="${corner}" fill="${body}" stroke="${ink}" stroke-width="2"${dashed ? ' stroke-dasharray="3 2"' : ''}/>
  <path d="M6 7h11M13.5 3.6 17.5 7l-4 3.4" fill="none" stroke="${MAP.icon.on}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const busIcons = new Map();
/** `status` is the SPTrans bike status, or 'emtu' for a seletivo coach. */
function busIcon(status, unusual) {
  const key = `${status}|${unusual}`;
  if (!busIcons.has(key)) {
    busIcons.set(key, L.divIcon({
      className: 'bus-marker',
      html: status === 'emtu' ? busSvg(EMTU_COLOR, MAP.icon.ink, false, 0.8) : busSvg(busColor(status, unusual), MAP.icon.ink, status !== 'ok'),
      // A 40 px box around the small icon: what the finger hits.
      iconSize: [40, 40],
      iconAnchor: [20, 20],
      popupAnchor: [0, -10],
    }));
  }
  return busIcons.get(key);
}

const lastPosition = new Map(); // prefix -> [lat, lon]
const lastHeading = new Map(); // prefix -> angle

/** Direction the bus is travelling: along its route shape, else from its last move. */
function busHeading(bus) {
  const here = [bus.lat, bus.lon];
  const line = busLineByCode.get(bus.line);
  const shape = line?.shapes[bus.sentido] ?? Object.values(line?.shapes ?? {})[0];
  const onRoute = shape && headingOnRoute(here, shape);
  let angle = onRoute && onRoute.distance < 60 ? onRoute.angle : null;
  const id = busId(bus);
  const prev = lastPosition.get(id);
  angle ??= prev ? headingOfMove(prev, here) : null;
  angle ??= lastHeading.get(id) ?? null;
  lastPosition.set(id, here);
  if (angle != null) lastHeading.set(id, angle);
  return angle;
}

const busMarkers = new Map(); // busId -> marker
let tappedBus = null; // busId of the bus whose popup is open: drawn bigger, on top

/** Marks the tapped bus's marker (if it's on the map); the others lose the mark. */
function markTapped(marker, id) {
  const on = id === tappedBus;
  marker.getElement()?.classList.toggle('tapped', on);
  marker.setZIndexOffset(on ? 1000 : 0);
}

const fare = (n) => `R$ ${n.toFixed(2).replace('.', ',')}`;

function busPopup(bus, s) {
  const line = busLineByCode.get(bus.line);
  const seen = bus.at ? new Date(bus.at) : null;
  const emtu = isEmtu(bus);
  const rule = emtu
    ? `<p><b>Seletivo EMTU</b>${line?.operator ? ` · ${esc(line.operator)}` : ''}${line?.fare ? ` · ${fare(line.fare)}` : ''}<br>${esc(emtuConfig.rules.summary)}</p>`
    : `<p><span class="dot inline ${s.status}"></span> <b>${STATUS_LABELS[s.status]}</b><br>${esc(s.detail)}</p>`;
  return `<h3>Ônibus ${esc(bus.prefix)}</h3>
    <p class="first">${busBadge(bus.line)} → ${esc(bus.to)}</p>
    ${line?.name ? `<p class="sub meta">${esc(line.name)}</p>` : ''}
    ${bus.expected ? '' : `<p>${icon('warning', 'icon-sm')} Fora da rota habitual</p>`}
    ${rule}
    ${bus.accessible ? `<p>${icon('accessible', 'icon-sm')} Acessível</p>` : ''}
    ${seen ? `<p class="first meta">Posição das ${describeTime(seen)}</p>` : ''}
    ${line?.note ? `<p>${icon('warning', 'icon-sm')} ${esc(line.note)}</p>` : ''}`;
}

function lineItem(code, n) {
  const line = busLineByCode.get(code);
  const what = isEmtu(line) ? 'ao vivo' : 'com suporte';
  const count = liveOff() ? 'posições ao vivo desligadas'
    : !state.busesLoaded ? 'carregando posições…'
    : n ? `${n} ônibus ${what} agora` : `nenhum ônibus ${what} agora`;
  return `<li data-code="${esc(code)}">
    ${busBadge(code)}
    <span><span class="name">${esc(line?.name ?? '')}</span>
      <span class="detail">${count}</span>
      ${line?.note ? `<span class="detail">${icon('warning', 'icon-sm')} ${esc(line.note)}</span>` : ''}</span>
  </li>`;
}

function renderBuses() {
  const s = bikeStatus({ bikes: busConfig.rules.bikes });
  if (s.status !== busNow) {
    busNow = s.status;
    for (const line of busLineByCode.values()) line.routes.forEach((r) => r.setStyle({ color: lineColor(line) }));
  }
  const counts = new Map();
  for (const bus of state.buses) {
    counts.set(bus.line, (counts.get(bus.line) ?? 0) + 1);
    if (!bus.expected && !busLineByCode.has(bus.line)) {
      busLineByCode.set(bus.line, newLine({ code: bus.line, name: `${bus.from} – ${bus.to}`, unusual: true }));
    }
  }
  for (const line of [...busLineByCode.values()]) {
    if (!line.unusual) continue;
    if (counts.has(line.code)) loadUnusualRoute(line).then(() => renderBusMarkers(s));
    else dropUnusualLine(line);
  }
  renderBusMarkers(s);

  const byCount = (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b);
  const sptrans = [...busLineByCode.values()].filter((l) => !isEmtu(l));
  const expected = sptrans.filter((l) => !l.unusual).map((l) => l.code).sort(byCount);
  const unusual = sptrans.filter((l) => l.unusual).map((l) => l.code).sort(byCount);
  const active = expected.filter((c) => counts.has(c)).length;
  const sptransLive = state.buses.filter((b) => !isEmtu(b)).length;

  // With the public credits used up the live feeds are off (credits.js): say so, and why.
  const off = liveOff();
  $('#bus-count').textContent = off ? '· ao vivo desligado' : state.busesLoaded && !state.busError ? `· ${sptransLive} ao vivo` : '';
  $('#bus-status').innerHTML = `<span class="dot inline ${s.status}"></span> ${esc(s.detail)}`
    + (off ? `<br>${LIVE_OFF_NOTE}` : state.busError ? '<br><b>Sem posições ao vivo agora</b>' : '');
  $('#bus-unusual').hidden = !unusual.length;
  const offRoute = unusual.reduce((n, c) => n + (counts.get(c) ?? 0), 0);
  $('#bus-unusual-summary').textContent = `Fora da rota habitual (${offRoute} ônibus em ${unusual.length} ${unusual.length === 1 ? 'linha' : 'linhas'})`;
  $('#bus-unusual-list').innerHTML = unusual.map((c) => lineItem(c, counts.get(c))).join('');
  $('#bus-lines-summary').textContent = off ? `Linhas habituais (${expected.length})` : `Linhas habituais (${active} de ${expected.length} com ônibus agora)`;
  $('#bus-list').innerHTML = expected.map((c) => lineItem(c, counts.get(c))).join('');

  const emtu = [...busLineByCode.values()].filter(isEmtu).map((l) => l.code).sort(byCount);
  const emtuLive = state.buses.filter(isEmtu).length;
  $('#emtu-count').textContent = off ? '· ao vivo desligado' : state.busesLoaded && !state.emtuError ? `· ${emtuLive} ao vivo` : '';
  $('#emtu-status').innerHTML = esc(emtuConfig.rules.summary)
    + (off ? `<br>${LIVE_OFF_NOTE}` : state.emtuError ? '<br><b>Sem posições ao vivo agora</b>' : '');
  $('#emtu-list').innerHTML = emtu.map((c) => lineItem(c, counts.get(c))).join('');
  // The accessibility menu has no bus lists: its note about the low-floor buses says it.
  $('#access-live-off').hidden = !off;
  $('#access-live-off').innerHTML = off ? LIVE_OFF_NOTE : '';
  renderLiveChip();
}

// Only the buses in view get a marker (hundreds of DOM icons make panning and zooming
// slow on phones), and none when zoomed out past BUS_MIN_ZOOM. Popups are built when
// opened, not on every refresh.
const BUS_MIN_ZOOM = 12;
let busStatusNow = null; // bike status of buses at the last refresh
const busById = new Map(); // busId -> latest vehicle
const busHeadings = new Map(); // busId -> angle (math convention) or null

function renderBusMarkers(s) {
  busStatusNow = s;
  busById.clear();
  for (const bus of state.buses) {
    busById.set(busId(bus), bus);
    busHeadings.set(busId(bus), busHeading(bus)); // tracks every bus, shown or not
  }
  syncBusMarkers();
}

function syncBusMarkers() {
  const s = busStatusNow;
  if (!s) return;
  const view = map.getZoom() >= BUS_MIN_ZOOM ? map.getBounds().pad(0.2) : null;
  const shown = new Set();
  if (view) {
    const bearing = map.getBearing();
    for (const [id, bus] of busById) {
      const layer = busLayers[agencyOf(bus)];
      if (!map.hasLayer(layer) || !view.contains([bus.lat, bus.lon])) continue;
      shown.add(id);
      const icon = busIcon(isEmtu(bus) ? 'emtu' : s.status, !bus.expected);
      let marker = busMarkers.get(id);
      if (!marker) {
        marker = L.marker([bus.lat, bus.lon], { keyboard: false, icon })
          .bindPopup(() => busPopup(busById.get(id) ?? bus, busStatusNow))
          .on('popupopen', () => highlightBus(busById.get(id) ?? bus))
          .on('popupclose', () => highlightBus(null))
          .addTo(layer);
        busMarkers.set(id, marker);
      } else {
        marker.setLatLng([bus.lat, bus.lon]);
        if (marker.isPopupOpen()) marker.getPopup().update();
      }
      if (marker.options.icon !== icon) marker.setIcon(icon);
      marker.setOpacity(busOpacity(bus.line));
      markTapped(marker, id);
      const svg = marker.getElement()?.querySelector('.bus-icon');
      if (svg) {
        const heading = busHeadings.get(id);
        svg.dataset.heading = heading ?? '';
        svg.style.transform = iconTransform(heading == null ? null : heading - bearing);
      }
    }
  }
  for (const [id, marker] of busMarkers) {
    if (!shown.has(id)) {
      // Out of its group too, or the group would bring it back when toggled on again.
      for (const layer of Object.values(busLayers)) layer.removeLayer(marker);
      busMarkers.delete(id);
    }
  }
}
map.on('moveend overlayadd overlayremove', syncBusMarkers);

async function showBusLine(e) {
  const code = e.target.closest('li[data-code]')?.dataset.code;
  const line = busLineByCode.get(code);
  if (!line) return;
  showLayer(agencyOf(line)); // picked from the menu: its operator's layer may be off
  if (line.unusual) await loadUnusualRoute(line);
  let bounds = line.bounds;
  for (const b of state.buses.filter((x) => x.line === code)) bounds = bounds ? bounds.extend([b.lat, b.lon]) : L.latLngBounds([[b.lat, b.lon]]);
  if (bounds) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
  for (const r of line.routes) r.setStyle({ weight: routeWeight(map.getZoom()) + 3 });
  setTimeout(() => line.routes.forEach((r) => r.setStyle({ weight: routeWeight(map.getZoom()) })), 2500);
}
$('#bus-section').addEventListener('click', showBusLine);
$('#emtu-section').addEventListener('click', showBusLine);

// SPTrans and EMTU come from separate feeds: either can fail without hiding the other.
let sptransBuses = [], emtuBuses = [];
let busesAt = 0; // when the last refresh started
async function refreshBuses() {
  // Each reply costs CPU on the relay (relay/): a tab left open in the background must not
  // poll, and nobody does once the public credits that pay for it have run out (credits.js).
  if (liveOff() || document.hidden) return;
  busesAt = Date.now();
  const [sptrans, emtu] = await Promise.allSettled([getJson('api/buses'), getJson('api/emtu-buses')]);
  if (liveOff()) return; // the credits ran out while the feeds were answering
  const vehicles = (r) => {
    if (r.status === 'rejected') throw r.reason;
    if (r.value.error) throw new Error(r.value.error);
    return r.value.vehicles ?? [];
  };
  try {
    sptransBuses = vehicles(sptrans);
    state.busError = null;
  } catch (err) {
    state.busError = err.message;
  }
  try {
    emtuBuses = vehicles(emtu);
    state.emtuError = null;
  } catch (err) {
    state.emtuError = err.message;
  }
  state.buses = [...sptransBuses, ...emtuBuses];
  state.busesLoaded = true;
  renderBuses();
}
// Back in view: don't wait for the next round.
document.addEventListener('visibilitychange', () => {
  if (Date.now() - busesAt > BUS_REFRESH_MS) refreshBuses();
});

// ---------------------------------------------------------------- low-floor buses

// Every SPTrans low-floor bus (step-free boarding) on the road, whatever its line, from
// the SPTrans fleet register: a first look at where they run. Thousands of them, so they
// are small canvas dots, fetched only while the layer is on and zoomed in, and only the
// ones in view are drawn.
const LOW_FLOOR_MIN_ZOOM = 12;
const LOW_FLOOR_COLOR = MAP.bus.lowFloor;
const DOOR_LABEL = { D: 'porta dianteira', C: 'porta central', T: 'porta traseira' };
let lowFloor = null; // last /api/low-floor reply
let lowFloorAt = 0;
let lowFloorBusy = false;
const lowFloorWanted = () => map.hasLayer(lowFloorLayer) && map.getZoom() >= LOW_FLOOR_MIN_ZOOM;

async function refreshLowFloor() {
  // Off with the public credits used up, like the bike-rack buses (credits.js).
  if (liveOff() || !lowFloorWanted() || lowFloorBusy || document.hidden) return;
  lowFloorBusy = true;
  try {
    const reply = await getJson('api/low-floor');
    if (reply.error) throw new Error(reply.error);
    if (liveOff()) return; // the credits ran out while the feed was answering
    lowFloor = reply;
    lowFloorAt = Date.now();
  } catch (err) {
    console.warn('low-floor buses unavailable', err);
    if (!lowFloor) toast('Ônibus de piso baixo: sem posições agora');
  } finally {
    lowFloorBusy = false;
  }
  drawLowFloor();
}

function lowFloorPopup([prefix, line, sentido, , , door]) {
  const to = lowFloor?.to?.[`${line}|${sentido}`];
  const date = lowFloor?.register?.split('-').reverse().join('/');
  return `<h3>${icon('accessible', 'icon-sm')} Ônibus ${esc(prefix)}</h3>
    <p class="first"><span class="badge" style="background:${LOW_FLOOR_COLOR}">${esc(line)}</span>${to ? ` → ${esc(to)}` : ''}</p>
    <p><b>Piso baixo</b>: embarque sem degrau pela ${DOOR_LABEL[door] ?? 'porta indicada'}</p>
    <p class="meta source">Fonte: cadastro da frota SPTrans${date ? ` (${date})` : ''} e Olho Vivo</p>`;
}

function drawLowFloor() {
  lowFloorLayer.clearLayers();
  if (!lowFloor || !lowFloorWanted()) return;
  const view = map.getBounds().pad(0.2);
  for (const row of lowFloor.vehicles) {
    const [, line, , lat, lon] = row;
    if (!view.contains([lat, lon])) continue;
    L.circleMarker([lat, lon], {
      renderer: lowFloorRenderer, radius: 4.5, weight: 1.5, color: MAP.icon.on, fillColor: LOW_FLOOR_COLOR, fillOpacity: 1,
      opacity: busOpacity(line), bubblingMouseEvents: false,
    }).bindPopup(() => lowFloorPopup(row)).addTo(lowFloorLayer);
  }
}
map.on('moveend overlayadd', () => {
  if (!lowFloorWanted()) return lowFloorLayer.clearLayers();
  if (Date.now() - lowFloorAt > BUS_REFRESH_MS) refreshLowFloor();
  else drawLowFloor();
});
// Switched on with the credits used up: the layer would just stay empty.
map.on('overlayadd', (e) => {
  if (e.layer === lowFloorLayer && liveOff()) toast(`Ônibus de piso baixo desligados: ${LIVE_OFF}`);
});

// ---------------------------------------------------------------- public credits

// The pool of public credits pays for the cloud behind this map (credits.js). When it's
// empty, the feeds that cost money on the relay go quiet (refreshBuses() and
// refreshLowFloor() check liveOff() themselves, whoever calls them) and what they drew
// leaves the map; rail status, lines, stations, parking and the planner stay. They come
// back at once when the pool does, e.g. when a Pix is confirmed.
function applyCredits(off) {
  if (off) {
    sptransBuses = [];
    emtuBuses = [];
    Object.assign(state, { buses: [], busError: null, emtuError: null, busesLoaded: false });
    lowFloor = null;
    lowFloorAt = 0;
    lowFloorLayer.clearLayers();
  } else {
    toast('Créditos recarregados: ônibus ao vivo de volta');
    refreshBuses();
    refreshLowFloor();
  }
  renderBuses();
}

// ---------------------------------------------------------------- bike parking

// Colour = can I leave my bike here now, and on what terms. Shape = kind: a circle
// for a paraciclo (stands), a house for a bicicletário (covered, usually staffed).
const PARKING_COLORS = { livre: MAP.parking.free, cadastro: MAP.parking.signup, pago: MAP.parking.paid, clientes: MAP.parking.customers, closed: MAP.parking.closed };
// A white inverted-U stand (the paraciclo symbol) in a circle or a house, outlined in
// dark ink like the bus icons so green spots stand out on green bus routes.
const PARKING_SHAPES = {
  paraciclo: { size: 20, outline: '<circle cx="12" cy="12" r="10"/>', stand: 0 },
  bicicletario: { size: 25, outline: '<path d="M12 1.6 22.6 10.2V21a1.4 1.4 0 0 1-1.4 1.4H2.8A1.4 1.4 0 0 1 1.4 21V10.2Z"/>', stand: 1.6 },
};
// Closed spots also get a diagonal bar, so "closed" doesn't rely on red alone.
const parkingSvg = (kind, fill, closed = false) => {
  const { size, outline, stand } = PARKING_SHAPES[kind];
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">
    <g fill="${fill}" stroke="${MAP.icon.ink}" stroke-width="1.6">${outline}</g>
    <path d="M8.6 16.4V11.4a3.4 3.4 0 0 1 6.8 0v5M6.6 16.6h10.8" transform="translate(0 ${stand})" fill="none" stroke="${MAP.icon.on}" stroke-width="2.2" stroke-linecap="round"/>
    ${closed ? `<path d="M4.5 19.5 19.5 4.5" stroke="${MAP.icon.ink}" stroke-width="4.2" stroke-linecap="round"/><path d="M4.5 19.5 19.5 4.5" stroke="${MAP.icon.on}" stroke-width="2" stroke-linecap="round"/>` : ''}
  </svg>`;
};
for (const el of document.querySelectorAll('[data-parking-shape]')) el.innerHTML = parkingSvg(el.dataset.parkingShape, MAP.parking.customers);

const parkingIcons = new Map();
/** `counted`: forecastCount() for a terminal's bicicletário that carries the forecast itself. */
function parkingIcon(kind, colorKey, counted = null) {
  const key = `${kind}|${colorKey}|${forecastKey(counted)}`;
  if (!parkingIcons.has(key)) {
    parkingIcons.set(key, L.divIcon({
      className: 'parking-icon',
      html: parkingSvg(kind, PARKING_COLORS[colorKey], colorKey === 'closed') + forecastPill(counted),
      iconSize: [36, 36], // tap target around the icon
      iconAnchor: [18, 18],
    }));
  }
  return parkingIcons.get(key);
}

function parkingPopup(p) {
  const s = parkingStatus(p);
  const entry = forecastShown() ? forecastByParking.get(p.name) : null;
  const facts = [p.operator, p.capacity && `${p.capacity} vagas`, p.covered && 'coberto'].filter(Boolean);
  // "Com cadastro" goes without its explanation here (the maintainer's choice, 2026-11),
  // and since 2026-12 in a terminal's popup too.
  const notes = [p.access !== 'cadastro' && ACCESS[p.access].detail, p.biometric && 'Entrada com biometria.'].filter(Boolean);
  const source = p.osm
    ? `<a href="https://www.openstreetmap.org/${esc(p.osm)}" target="_blank" rel="noopener">OpenStreetMap</a>`
    : p.source === 'smt' ? 'SMT (registros de acesso, via LAI)' : 'GeoSampa (Prefeitura de SP)';
  return `<h3>${esc(p.name ?? (p.kind === 'bicicletario' ? 'Bicicletário' : 'Paraciclo'))}</h3>
    ${facts.length ? `<p class="first meta">${esc(facts.join(' · '))}</p>` : ''}
    <p><span class="dot inline" style="background:${PARKING_COLORS[p.access]}"></span> <b>${ACCESS[p.access].label}</b>${notes.length ? `<br>${esc(notes.join(' '))}` : ''}</p>
    ${s.detail ? `<p>${s.open === false ? '<span class="dot inline closed"></span> ' : ''}${esc(s.detail)}</p>` : ''}
    ${forecastHtml(entry)}
    <p class="meta source">${entry ? `${forecastSource(entry)}${p.source === 'smt' ? '' : ` · ${source}`}` : `Fonte: ${source}`}</p>`;
}

const parkingMarkers = []; // [{ marker, props, layer }]
let parkingLoading = null;
const bicicletariosShown = () => map.hasLayer(bicicletarioGroup) && map.getZoom() >= PARKING_MIN_ZOOM;
const paraciclosShown = () => map.hasLayer(paracicloGroup) && map.getZoom() >= PARACICLO_MIN_ZOOM;

function loadParking() {
  if (!bicicletariosShown() && !paraciclosShown()) return;
  parkingLoading ??= getJson('data/bike-parking.geojson')
    .then((geo) => {
      // A terminal's bicicletário that neither OSM nor GeoSampa has yet: drawn from the
      // forecast table, which carries its place (`at`).
      const extra = forecastConfig.terminals.filter((t) => t.parking && t.at).map((t) => ({
        properties: { kind: 'bicicletario', access: 'cadastro', name: t.parking, capacity: t.capacity, source: 'smt' },
        geometry: { coordinates: [t.at[1], t.at[0]] },
      }));
      for (const { properties: props, geometry } of [...geo.features, ...extra]) {
        const [lon, lat] = geometry.coordinates;
        const marker = L.marker([lat, lon], { pane: 'parking', keyboard: false, icon: parkingIcon(props.kind, 'livre') })
          .bindTooltip(esc(props.name ?? (props.kind === 'bicicletario' ? 'Bicicletário' : 'Paraciclo')), { direction: 'top', offset: [0, -10] })
          .bindPopup(() => parkingPopup(props))
          .on('popupopen', (e) => { focusSpot([], e.target); loadForecastChart(e.popup, forecastByParking.get(props.name)); })
          .on('popupclose', () => focusSpot(null));
        parkingMarkers.push({ marker, props, layer: props.kind === 'bicicletario' ? bicicletarioLayer : paracicloLayer });
      }
      renderParking();
      showParkingInView();
    })
    .catch((err) => console.warn('bike parking unavailable', err));
}
map.on('zoomend overlayadd', loadParking);

// Like the live buses, only the parking spots in view are on the map.
function showParkingInView() {
  if (!parkingMarkers.length) return;
  const view = map.getBounds().pad(0.25);
  const shown = new Map([[bicicletarioLayer, bicicletariosShown()], [paracicloLayer, paraciclosShown()]]);
  for (const { marker, layer } of parkingMarkers) {
    const inView = shown.get(layer) && view.contains(marker.getLatLng());
    if (inView && !layer.hasLayer(marker)) layer.addLayer(marker);
    else if (!inView && layer.hasLayer(marker)) layer.removeLayer(marker);
  }
}
map.on('moveend overlayadd', showParkingInView);

/** Recolours the parking markers that opened or closed since the last call. */
function renderParking(markers = parkingMarkers) {
  const now = new Date();
  for (const { marker, props } of markers) {
    const { colorKey } = parkingStatus(props, now);
    // The forecast by the icon, for the terminals whose bicicletário carries it; not while closed.
    const entry = colorKey !== 'closed' && bicicletariosShown() ? forecastByParking.get(props.name) : null;
    const counted = entry ? forecastCount(entry, now) : null;
    if (counted) counted.side = pillSide(marker, PARKING_SHAPES[props.kind].size / 2, counted, pillObstacles());
    const icon = parkingIcon(props.kind, colorKey, counted);
    if (marker.options.icon !== icon) marker.setIcon(icon);
  }
}
/** Only the few bicicletários that carry a forecast: cheap enough to redo while the map turns. */
const renderParkingForecast = () => renderParking(parkingMarkers.filter(({ props }) => forecastByParking.has(props.name)));

// ---------------------------------------------------------------- free spaces

// Stations whose bicicletário counts its free spaces (data/bike-spaces.json, spaces.js).
// The count belongs to the station: a pill under its icon, green with room, yellow when
// few are left, orange when full, and in its popup with the last 24 hours. It's bike
// information, so it follows the Bicicletários toggle (and needs the stations shown).
const SPACES_COLORS = { ok: MAP.parking.room, few: MAP.parking.few, full: MAP.parking.full };
const HOURS_WITHIN_M = 150; // a station's bicicletário in the parking data, for its hours
let spaces = {}; // by station name, from the last refreshSpaces(); empty without a feed
let spacesAt = 0;
let spacesBusy = false;
const spacesShown = () => map.hasLayer(bicicletarioGroup) && map.hasLayer(stationGroup) && map.getZoom() >= PARKING_MIN_ZOOM;

/**
 * Open or closed, from the hours of the station's bicicletário in the parking data
 * (the feed has none); null when there's none nearby or the parking isn't loaded.
 */
function spacesHours(counted, date = new Date()) {
  const at = stationMarkers.get(counted.station)?.getLatLng();
  if (!at || !parkingMarkers.length) return null;
  counted.parking ??= parkingMarkers
    .filter(({ props }) => props.kind === 'bicicletario')
    .map(({ marker, props }) => ({ props, meters: at.distanceTo(marker.getLatLng()) }))
    .filter((c) => c.meters <= HOURS_WITHIN_M)
    .sort((a, b) => a.meters - b.meters)[0]?.props ?? false;
  return counted.parking ? parkingStatus(counted.parking, date) : null;
}

/** Puts the count under each counted station, or takes it away: toggle off, or closed now. */
function renderSpaces() {
  const on = spacesShown();
  const now = new Date();
  for (const counted of spacesConfig.stations) {
    const marker = stationMarkers.get(counted.station);
    if (!marker) continue;
    const s = on && spacesHours(counted, now)?.open !== false ? spaces[counted.station] : null;
    const icon = stationIcon(marker.modes, s ? { free: s.free, level: spaceLevel(s.free, s.capacity) } : null);
    if (marker.options.icon !== icon) marker.setIcon(icon);
  }
}

/** Fetches the free spaces while they're shown; the parking data comes first, for the hours. */
async function refreshSpaces() {
  if (!spacesShown() || spacesBusy || document.hidden) return renderSpaces();
  spacesBusy = true;
  try {
    await parkingLoading;
    spaces = await currentSpaces(spacesConfig.stations);
    spacesAt = Date.now();
  } catch (err) {
    console.warn('free spaces unavailable', err);
    spaces = {}; // no count is better than an old one
  } finally {
    spacesBusy = false;
  }
  renderSpaces();
}
// Shown again after being hidden or zoomed out: don't wait for the next round.
map.on('zoomend overlayadd overlayremove', () => {
  if (spacesShown() && Date.now() - spacesAt > SPACES_REFRESH_MS) refreshSpaces();
  else renderSpaces();
});

/** The bicicletário of a counted station, in the station's popup: the count, then the last 24 h. */
function spacesHtml(name) {
  const counted = spacesByStation.get(name);
  const now = spaces[name];
  if (!counted || !now || !map.hasLayer(bicicletarioGroup)) return '';
  const hours = spacesHours(counted);
  const level = spaceLevel(now.free, now.capacity);
  const text = level === 'ok' ? `<b>${freeText(now.free)}</b> de ${now.capacity}`
    : `<b>${LEVEL_LABEL[level]}</b> · ${now.free} de ${now.capacity} vagas livres`;
  return `<p class="spaces-title"><b>Bicicletário</b>${hours?.detail ? ` · ${hours.open === false ? '<span class="dot inline closed"></span> ' : ''}${esc(hours.detail)}` : ''}</p>
    <p class="sub"><span class="dot inline" style="background:${SPACES_COLORS[level]}"></span> ${text}</p>
    <div class="spaces-chart" data-spaces-chart>Carregando as últimas 24 h…</div>
    ${SIMULATED ? '<p class="meta source">Vagas livres: dados simulados, em teste</p>' : ''}`;
}

/** Fills the chart of an open station popup (the history is fetched when it opens). */
async function loadSpacesChart(popup, name) {
  const el = popup.getElement()?.querySelector('[data-spaces-chart]');
  const counted = spacesByStation.get(name);
  if (!el || !counted) return;
  try {
    const series = await spaceHistory(counted);
    if (el.isConnected) mountHistory(el, series, counted.capacity);
  } catch (err) {
    console.warn('free spaces history unavailable', err);
    el.textContent = 'Sem histórico agora';
  }
}

// ---------------------------------------------------------------- forecast of free spaces

// Bicicletários of the SPTrans bus terminals (data/terminal-spaces.json, forecast.js):
// not a count but a forecast from past access records, shown like the stations' count:
// a pill by the terminal's icon (the number with its range) and a block in its popup
// with the coming hour and the next 24 hours as a chart. Where the map has no marker for the terminal,
// the bicicletário's own icon and popup carry it. It's bike information, so it follows
// the Bicicletários toggle.
const forecastByTerminal = new Map(forecastConfig.terminals.filter((t) => t.terminal).map((t) => [t.terminal, t]));
const forecastByParking = new Map(forecastConfig.terminals.filter((t) => t.parking).map((t) => [t.parking, t]));
// A terminal with few days of records says so: its range is less sure.
const FORECAST_FEW_DAYS = 60;

/** One icon per distinct pill. */
const forecastKey = (counted) => (counted ? `${counted.level}${counted.free}${counted.side ?? ''}` : '');
/**
 * The pill by a terminal's (or its bicicletário's) icon: one number, like a station's
 * count (the range is in the popup). `side` is where it hangs: below (the default),
 * above, right or left.
 */
function forecastPill(counted) {
  return counted ? `<span class="spaces-pill ${counted.level} ${counted.side ?? 'below'}">${counted.free}</span>` : '';
}

// The pill goes below the icon unless it would cover a neighbour (Terminal Pirituba sits
// right above its train station): then above, to the right or to the left, whichever is
// free first. Worked out on screen, so it follows the zoom and the map's rotation.
const PILL_SIDES = ['below', 'above', 'right', 'left'];
const PILL_HEIGHT = 16;
const pillWidth = (counted) => 9 + 7.5 * String(counted.free).length;
const STATION_PILL = { width: 30, height: 18 }; // a station's count, under its icon

/** Screen boxes of what a pill mustn't cover: station, terminal and parking symbols, and the stations' counts. */
function pillObstacles() {
  const boxes = [];
  const add = (marker, width, height, dy = 0) => {
    const p = map.latLngToContainerPoint(marker.getLatLng());
    boxes.push({ marker, x0: p.x - width / 2, x1: p.x + width / 2, y0: p.y + dy - height / 2, y1: p.y + dy + height / 2 });
  };
  if (map.hasLayer(stationLayer)) {
    for (const [name, marker] of stationMarkers) {
      const n = Math.max(1, marker.modes.length);
      add(marker, 16 * n + 2 * (n - 1), 16);
      if (spaces[name] && spacesShown()) add(marker, STATION_PILL.width, STATION_PILL.height, 8 + STATION_PILL.height / 2);
    }
    for (const marker of allTerminalMarkers) add(marker, 22, 22);
  }
  for (const { marker, props, layer } of parkingMarkers) {
    if (layer.hasLayer(marker)) add(marker, PARKING_SHAPES[props.kind].size, PARKING_SHAPES[props.kind].size);
  }
  return boxes;
}

/** The first side where the pill of `marker` (symbol half-size `half`) covers nothing; the box is then taken. */
function pillSide(marker, half, counted, obstacles) {
  const c = map.latLngToContainerPoint(marker.getLatLng());
  const w = pillWidth(counted), h = PILL_HEIGHT;
  const boxOf = {
    below: { x0: c.x - w / 2, x1: c.x + w / 2, y0: c.y + half, y1: c.y + half + h },
    above: { x0: c.x - w / 2, x1: c.x + w / 2, y0: c.y - half - h, y1: c.y - half },
    right: { x0: c.x + half, x1: c.x + half + w, y0: c.y - h / 2, y1: c.y + h / 2 },
    left: { x0: c.x - half - w, x1: c.x - half, y0: c.y - h / 2, y1: c.y + h / 2 },
  };
  const free = (b) => !obstacles.some((o) => o.marker !== marker && o.x0 < b.x1 && o.x1 > b.x0 && o.y0 < b.y1 && o.y1 > b.y0);
  const side = PILL_SIDES.find((s) => free(boxOf[s])) ?? 'below';
  obstacles.push({ marker: null, ...boxOf[side] });
  return side;
}

/** Puts the forecast under each terminal that has one, or takes it away with the toggle off. */
function renderForecast() {
  const on = spacesShown();
  const now = new Date();
  const obstacles = on ? pillObstacles() : [];
  for (const [name, marker] of terminalMarkers) {
    const counted = on ? forecastCount(forecastByTerminal.get(name), now) : null;
    if (counted) counted.side = pillSide(marker, 11, counted, obstacles);
    const icon = terminalIcon(marker.kind, counted);
    if (marker.options.icon !== icon) marker.setIcon(icon);
  }
}
// The zoom, the rotation and the parking spots in view all change what a pill may cover.
map.on('zoomend moveend rotate overlayadd overlayremove', () => { renderForecast(); renderParkingForecast(); });

/** The forecast block of a popup: the coming hour in words, then the chart's place. */
/** The forecast is bike information: only with the Bicicletários toggle on. */
const forecastShown = () => map.hasLayer(bicicletarioGroup);

/**
 * The forecast block of a popup, kept short for phones: `title` (a terminal's line about
 * its bicicletário), the coming hour in one line, and the next 24 h as a chart. Touching
 * the chart puts that moment in the line.
 */
function forecastHtml(entry, title = '') {
  if (!entry) return '';
  return `${title}
    <p class="${title ? 'sub' : 'spaces-title'} spaces-head" data-forecast-head>${forecastLine(forecastNextHour(entry), { tail: ' na próxima hora' })}</p>
    <div class="spaces-chart forecast" data-forecast-chart>Carregando a previsão…</div>`;
}

/** The forecast's source, for a popup's source line: it always says it's not a count. */
function forecastSource(entry) {
  const few = entry.days < FORECAST_FEW_DAYS ? `, só ${entry.days} dias` : '';
  return `Previsão, não contagem ao vivo: acessos até ${brDate(forecastConfig.until)}${few} (SMT, via LAI)`;
}

/** Fills the chart of an open popup that has a forecast block. */
function loadForecastChart(popup, entry) {
  const root = popup.getElement();
  const el = root?.querySelector('[data-forecast-chart]');
  if (el && entry) mountForecast(el, forecastSeries(entry), entry.capacity, root.querySelector('[data-forecast-head]'));
}

// ---------------------------------------------------------------- clock & panel

function renderClock() {
  const p = spParts();
  const date = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(new Date());
  const holiday = holidayName(p.iso);
  $('#clock').textContent = holiday ? `${date} · ${holiday}` : date;
}

initSheets();
initTabs(document.querySelector('#layers-panel .tabs'));
initUpdates();
const locate = initLocate(map);

/**
 * Focus on a tapped spot: `rails` (refs) stay solid and thicker, `marker` stays solid,
 * everything else fades. null undoes it.
 */
function focusSpot(rails, marker = null) {
  spotFocus = rails ? { buses: new Set(), rails: new Set(rails) } : null;
  spotMarker = rails ? marker : null;
  applyFocus();
}

/** Station, terminal and parking markers: faded unless kept by the spot focus. */
function dimSpots() {
  const keep = (m) => !spotFocus || m === spotMarker || m.refs?.some((r) => spotFocus.rails.has(r));
  stationLayer.eachLayer((m) => m.setOpacity(keep(m) ? 1 : FADED));
  for (const { marker } of parkingMarkers) marker.setOpacity(keep(marker) ? 1 : FADED);
}

function applyFocus() {
  focus = busFocus ?? spotFocus ?? planFocus;
  const thick = (line) => spotFocus?.rails.has(String(line.ref));
  for (const line of lines) {
    for (const t of line.casings) t.setStyle({ opacity: railOpacity(line), weight: thick(line) ? RAIL_WEIGHT.casingFocus : RAIL_WEIGHT.casing });
    for (const t of line.tracks) t.setStyle({ opacity: railOpacity(line), weight: thick(line) ? RAIL_WEIGHT.coreFocus : RAIL_WEIGHT.core });
    if (thick(line)) for (const t of line.tracks) t.bringToFront();
  }
  dimSpots();
  for (const line of busLineByCode.values()) for (const r of line.routes) r.setStyle({ opacity: busOpacity(line.code) });
  for (const bus of state.buses) busMarkers.get(busId(bus))?.setOpacity(busOpacity(bus.line));
  drawLowFloor();
}

/** Planner: fade what a planned trip doesn't use (null = nothing planned). */
function focusLines(used) {
  planFocus = used;
  applyFocus();
}

/** Highlights the route of `bus` (its direction) and fades the other bus lines; null undoes it. */
function highlightBus(bus) {
  const line = bus && busLineByCode.get(bus.line);
  tappedBus = bus ? busId(bus) : null;
  for (const [id, marker] of busMarkers) markTapped(marker, id);
  highlighted = line ? { code: line.code, sentido: line.routes.some((r) => r.sentido === bus.sentido) ? bus.sentido : null } : null;
  // Rail lines fade too, except those of a planned trip on the map.
  busFocus = line ? { buses: new Set([line.code]), rails: planFocus?.rails ?? new Set() } : null;
  // Stations, terminals and bike parking fade too (style.css), as with a planned route.
  map.getContainer().classList.toggle('bus-focus', !!line);
  applyFocus();
  for (const r of busRoutes()) {
    r.setStyle({ weight: weightOf(r) });
    if (isHighlighted(r)) r.bringToFront();
  }
  // A line it doesn't usually run may not be drawn yet: highlight it once it is.
  if (line?.unusual && !line.routes.length) {
    loadUnusualRoute(line).then(() => { if (highlighted?.code === line.code && line.routes.length) highlightBus(bus); });
  }
}

// Bus arrows point the way the bus goes on screen, so they turn when the map does.
map.on('rotate', () => {
  const bearing = map.getBearing();
  for (const marker of busMarkers.values()) {
    const svg = marker.getElement()?.querySelector('.bus-icon');
    if (svg?.dataset.heading) svg.style.transform = iconTransform(Number(svg.dataset.heading) - bearing);
  }
});

initPlanner({
  map,
  rotatingPane,
  markerPane,
  focusLines,
  locate,
  sheetInsets,
  railLines: lineByRef,
  getBuses: () => (!liveOff() && state.busesLoaded && !state.busError ? state.buses : null),
});

/** Turns on one overlay layer (a TOGGLES key) that may be off, and remembers that. */
function showLayer(key) {
  const layer = TOGGLES.find(([k]) => k === key)[2];
  if (map.hasLayer(layer)) return;
  layer.addTo(map);
  map.fire('overlayadd', { layer });
  rememberLayers();
  buildLayerRows();
}

/** Shows exactly the overlay layers in `keys` (TOGGLES keys), and remembers that. */
function setLayers(keys) {
  for (const [key, , layer] of TOGGLES) {
    const on = keys.includes(key);
    if (on && !map.hasLayer(layer)) { layer.addTo(map); map.fire('overlayadd', { layer }); }
    else if (!on && map.hasLayer(layer)) { layer.remove(); map.fire('overlayremove', { layer }); }
  }
  rememberLayers();
  buildLayerRows();
}

// The welcome screen and the Ajustes tab (intent.js). A shared trip link already says
// what the person wants: no welcome screen over it.
const sharedTrip = /(^|[#&])p=/.test(location.hash);
initIntent({
  setLayers,
  openPanel: () => {
    setSheetOpen('panel', true);
    $('#plan-details').open = true;
    document.querySelector('#plan-stops li:last-child input')?.focus();
  },
  closeSheets: () => { setSheetOpen('panel', false); setSheetOpen('layers-panel', false); },
  skipWelcome: sharedTrip,
});
// A shared trip is planned in the menu: show it, whatever was left closed last time.
if (sharedTrip) setSheetOpen('panel', true);

// The public credits: the balance in its slot, the alert above that corner, and the live
// buses off while the pool is empty. "Recarregar com Pix" buttons are drawn with the lists.
credits = initCredits({
  badge: creditsSlot.getContainer(),
  stack: creditsSlot.getContainer().parentElement,
  ceiling: $('#map-buttons'),
  onChange: applyCredits,
});
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-credits]')) openCredits();
});

renderClock();
renderRail();
renderBuses();
loadParking();
refreshLive();
refreshBuses();
railGeoPromise.then(addRailGeometry);
terminalGeoPromise.then(addTerminals);
busGeoPromise.then((geo) => {
  addBusRoutes(geo);
  renderBuses();
});
emtuGeoPromise.then((geo) => {
  addBusRoutes(geo);
  renderBuses();
});
setInterval(() => { renderClock(); renderRail(); renderParking(); renderSpaces(); renderForecast(); }, CLOCK_REFRESH_MS);
setInterval(refreshLive, RAIL_REFRESH_MS);
setInterval(refreshBuses, BUS_REFRESH_MS);
setInterval(refreshLowFloor, BUS_REFRESH_MS);
setInterval(refreshSpaces, SPACES_REFRESH_MS);
refreshLowFloor();
