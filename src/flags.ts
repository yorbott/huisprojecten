import { useSyncExternalStore } from 'react';

/**
 * Experimentele functies (keuzepunten en boomweergave). Staat per telefoon aan of uit.
 * Uit = de app werkt precies zoals de stabiele versie; de extra gegevens blijven bewaard.
 */
const KEY = 'huisprojecten-experimenteel';
let experimental = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();
const listeners = new Set<() => void>();

export function getExperimental() {
  return experimental;
}

export function useExperimental() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => experimental);
}

export function setExperimental(value: boolean) {
  experimental = value;
  try { localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* niet beschikbaar */ }
  listeners.forEach((l) => l());
}
