import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadData, reviveDue } from './store';
import { startSync } from './sync';
import './styles.css';
import './samen.css';

// Houd de zichtbare schermhoogte bij. Als het toetsenbord opent, krimpt de app mee
// en schuift het actieve invoerveld in beeld, net boven het toetsenbord.
const vv = window.visualViewport;
let kbTimer: number | undefined;
function syncViewport() {
  const root = document.documentElement;
  const h = vv ? vv.height : window.innerHeight;
  root.style.setProperty('--vvh', `${h}px`);
  root.style.setProperty('--vvtop', `${vv ? vv.offsetTop : 0}px`);
  const keyboard = window.innerHeight - h > 120;
  root.classList.toggle('kb', keyboard);
  if (window.scrollY) window.scrollTo(0, 0);
  if (keyboard) {
    window.clearTimeout(kbTimer);
    kbTimer = window.setTimeout(() => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 80);
  }
}
syncViewport();
vv?.addEventListener('resize', syncViewport);
vv?.addEventListener('scroll', syncViewport);
window.addEventListener('resize', syncViewport);

createRoot(document.getElementById('root')!).render(<App />);
// geen 'Vul contact automatisch in' boven het toetsenbord: dit zijn geen adresvelden
// Safari negeert autocomplete="off" voor contactgegevens, maar biedt nooit AutoFill aan bij velden
// waarvan de naam 'search' bevat. Daarom krijgt elk tekstveld zo'n naam (zonder dat het een zoekveld wordt).
const noAutofill = (root: ParentNode) => root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([data-af]), textarea:not([data-af])').forEach((el) => {
  el.setAttribute('data-af', '');
  if (el instanceof HTMLInputElement && ['file', 'checkbox', 'radio', 'range', 'hidden'].includes(el.type)) return;
  if (!el.hasAttribute('autocomplete')) el.setAttribute('autocomplete', 'off');
  if (!el.name) el.name = `search_${el.id || 'veld'}`;
});
// De statusbalk bovenin hoort niet bij de app; iOS kleurt hem met theme-color. Gaat er een sheet open,
// dan dimt de achtergrond: geef de statusbalk dezelfde gedimde kleur, zodat het één geheel blijft.
const lightMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][media*="light"]');
let lastBar = '';
function updateStatusBar() {
  if (!lightMeta) return;
  const dark = document.querySelector('.scanner, .photo-viewer');
  const n = document.querySelectorAll('.sheet-backdrop:not(.leaving)').length;
  const f = Math.pow(0.65, n); // --sheet-dim is 35% zwart, per laag
  const shade = (c: number) => Math.round(c * f).toString(16).padStart(2, '0');
  const color = dark ? '#000000' : `#${shade(0xf2)}${shade(0xf2)}${shade(0xf7)}`;
  if (color !== lastBar) { lightMeta.content = color; lastBar = color; }
}

new MutationObserver(() => { noAutofill(document); updateStatusBar(); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

loadData().then(() => {
  // onderhoud dat aan de beurt is weer klaarzetten: bij openen, bij terugkomen in de app en elk uur
  reviveDue();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reviveDue(); });
  window.setInterval(reviveDue, 3600_000);
  startSync();
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
