// Public credits of Abirutolândia, the commons this map is part of: a shared pool that pays
// for the cloud behind these open sites. vendor/atencao/creditos.js and creditos.css are
// copies of pedalhidro/atencao's client/ (change them there, never here): the widget reads
// the pool, shows the balance where we tell it to, an alert when it runs low and the form
// to recharge it with Pix.
//
// What this site does with it:
//   - the balance sits on the map, under the live chip (app.js makes the slot);
//   - nothing is switched off when the pool is empty (the maintainer's decision): the live
//     buses stay on for everyone, so the alert says the features that are off are elsewhere;
//   - the alert rides above the map's bottom-left corner and the phone sheet, and steps
//     aside when there's no room for it; style.css keeps it off the menu on wide screens.

const GAP = 8; // px kept between the alert and the buttons above it

/**
 * Starts the widget.
 * badge: where the balance goes. stack: the map corner the alert must stay above (its
 * height becomes --live-stack, for style.css). ceiling: the alert hides rather than reach
 * this element. --credits-alert is how far up the screen the alert reaches (0 without one).
 * Returns { place() }, to call when the sheets move.
 */
export function initCredits({ badge, stack, ceiling }) {
  const root = document.documentElement;
  globalThis.Creditos?.start({ badge, keepsOn: true });
  const bar = document.querySelector('.creditos-bar');

  function place() {
    root.style.setProperty('--live-stack', `${stack.offsetHeight}px`);
    if (!bar) return;
    // Measured where it would go: on a phone with a tall sheet it would climb over the
    // map buttons, so it steps aside until there's room again.
    document.body.classList.remove('credits-bar-away');
    const top = bar.offsetHeight ? bar.getBoundingClientRect().top : null; // null: no alert now, or the welcome screen is up
    const away = top != null && top < ceiling.getBoundingClientRect().bottom + GAP;
    document.body.classList.toggle('credits-bar-away', away);
    root.style.setProperty('--credits-alert', `${top == null || away ? 0 : Math.ceil(window.innerHeight - top)}px`);
  }
  const observer = new ResizeObserver(place);
  for (const el of [stack, ceiling, bar]) if (el) observer.observe(el);
  window.addEventListener('resize', place);
  place();
  return { place };
}
