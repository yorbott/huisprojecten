import { useEffect, useRef } from 'react';

/**
 * Escape en de terugknop (Android, browser) sluiten wat bovenop ligt: een menu, een sheet, een projectpagina.
 * Elke open laag krijgt een stap in de geschiedenis van de browser. Op iOS doen we dat niet: daar is geen
 * terugknop, en de veeg vanaf de rand zou dan twee lagen tegelijk sluiten.
 */
type Layer = { close: () => void };
const layers: Layer[] = [];
const isIOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const useHistory = typeof window !== 'undefined' && typeof history !== 'undefined' && !isIOS;

/** hoeveel stappen er nu van ons in de geschiedenis staan */
let steps = 0;
let timer: number | undefined;

/** Brengt de geschiedenis gelijk met wat er open is. Even gewacht, zodat 'dicht en meteen iets anders open' geen heen-en-weer geeft. */
function settle() {
  if (steps > layers.length) history.go(layers.length - steps);
  while (steps < layers.length) history.pushState({ laag: ++steps }, '');
}

if (useHistory) {
  steps = (history.state as { laag?: number } | null)?.laag ?? 0;
  window.addEventListener('popstate', (e) => {
    steps = (e.state as { laag?: number } | null)?.laag ?? 0;
    for (const l of layers.slice(steps).reverse()) l.close();
    // vroeg een laag eerst om bevestiging en bleef hij open? Dan hoort die stap er weer bij
    window.clearTimeout(timer);
    timer = window.setTimeout(settle, 400);
  });
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !layers.length) return;
    e.preventDefault();
    layers[layers.length - 1].close();
  });
}

/** Meldt een laag aan zolang `open` waar is. */
export function useLayer(open: boolean, close: () => void) {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => {
    if (!open) return;
    const layer: Layer = { close: () => ref.current() };
    layers.push(layer);
    // direct bij het openen: een stap telt in Android alleen mee als hij bij een tik hoort
    if (useHistory && steps < layers.length) settle();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      if (!useHistory) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, 400);
    };
  }, [open]);
}
