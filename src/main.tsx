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
const noAutofill = (root: ParentNode) => root.querySelectorAll('input:not([autocomplete]), textarea:not([autocomplete])').forEach((el) => el.setAttribute('autocomplete', 'off'));
new MutationObserver(() => noAutofill(document)).observe(document.body, { childList: true, subtree: true });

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
