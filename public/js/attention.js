// Usage counting: tells vendor/atencao/atencao.js (a copy of pedalhidro/atencao's client/atencao.js:
// change it there) what the person is doing, which it adds up as anonymous daily totals.
// The switch is in the ⧉ sheet's Ajustes tab. Also loaded by /sobre, which is BROWSE.
//   CHECKPLACE  a station, terminal, bus or parking popup is open, or the lists of lines
//               in the menu were used in the last minute
//   PLANTRIP    the planner was used in the last minute, or a route is on the map
//   BROWSE      anything else
// The planner starts open, so "open" alone says nothing about planning a trip.

const STILL_MS = 60000;
let used = null; // the part of the menu touched last: { code, at }

function onUse(e) {
  const code = e.target.closest?.('#plan-section') ? 'PLANTRIP'
    : e.target.closest?.('#rail-details, #bus-section, #emtu-section') ? 'CHECKPLACE' : null;
  if (code) used = { code, at: Date.now() };
  else if (e.type === 'pointerdown' && e.target.closest?.('#map')) used = null; // back to the map
}
for (const type of ['pointerdown', 'input', 'keydown']) document.addEventListener(type, onUse, true);

window.Atencao?.start({
  site: 'BUSAO',
  hosts: ['busao.bicisampa.info'],
  activity() {
    const popup = document.querySelector('#map .leaflet-popup');
    if (popup && !popup.querySelector('.plan-menu')) return 'CHECKPLACE'; // .plan-menu: the trip's own pins
    if (used && Date.now() - used.at < STILL_MS) return used.code;
    return document.querySelector('#map.route-shown') ? 'PLANTRIP' : 'BROWSE';
  },
});
