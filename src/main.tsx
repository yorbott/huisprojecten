import { createRoot } from 'react-dom/client';
import { App } from './App';
import { watchInstall } from './device';
import { externalizePhotos, tidyPhotos } from './photos';
import { loadData, reviveDue, saveNow } from './store';
import { getSyncConfig, startSync } from './sync';
import { flushDrafts } from './ui';
import { startUpdates } from './updates';
import './styles.css';
import './samen.css';
import './welcome.css';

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
new MutationObserver(() => noAutofill(document)).observe(document.body, { childList: true, subtree: true });

// Gaat de app naar de achtergrond of dicht? Dan nu bewaren wat je net typte, want op een telefoon komt er
// daarna vaak geen kans meer. Het veld houdt gewoon de cursor.
const leave = () => {
  document.activeElement?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  flushDrafts();
  saveNow();
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); });
window.addEventListener('pagehide', leave);

loadData().then((ok) => {
  if (!ok) return;
  // onderhoud dat aan de beurt is weer klaarzetten: bij openen, bij terugkomen in de app en elk uur
  // (gebruik je de app samen, dan gebeurt dat na het bijwerken, zie sync.ts)
  const revive = () => { if (!getSyncConfig() && document.visibilityState === 'visible') reviveDue(); };
  revive();
  document.addEventListener('visibilitychange', revive);
  window.setInterval(revive, 3600_000);
  startSync();
  void externalizePhotos().then(tidyPhotos);
});

startUpdates();
watchInstall();
