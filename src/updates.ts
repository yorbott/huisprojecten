import { toast } from './ui';

/**
 * De app start altijd meteen vanaf de telefoon; op de achtergrond kijkt de service worker of er een nieuwe
 * versie is. Staat die klaar en heb je nog niets aangeraakt, dan laadt de app hem direct. Anders kies je zelf.
 */
const CHECK_EVERY = 3600_000;

export function startUpdates() {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  const sw = navigator.serviceWorker;
  const updating = !!sw.controller; // eerste keer op deze telefoon? Dan is er niets te vernieuwen
  let touched = false;
  window.addEventListener('pointerdown', () => { touched = true; }, { once: true, capture: true });
  let handled = false;
  sw.addEventListener('controllerchange', () => {
    if (!updating || handled) return;
    handled = true;
    if (!touched) location.reload();
    else toast('Er is een nieuwe versie', { label: 'Vernieuw', onClick: () => location.reload() });
  });
  window.addEventListener('load', () => {
    sw.register('./sw.js').then((reg) => {
      let last = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - last < CHECK_EVERY) return;
        last = Date.now();
        reg.update().catch(() => {});
      });
    }).catch(() => {});
  });
}
