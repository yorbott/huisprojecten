/** Op wat voor toestel draait de app, en als losse app of in de browser? */
const nav = typeof navigator !== 'undefined' ? navigator : undefined;

export const isIOS = !!nav && (/iP(hone|ad|od)/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1));
export const isAndroid = !!nav && /Android/.test(nav.userAgent);
/** Geopend via het icoon op het beginscherm? */
export const isStandalone = () => !!window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Android kan de app met één knop installeren; de browser meldt vanzelf wanneer dat kan. */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let installEvent: InstallEvent | undefined;
export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { installEvent = e as InstallEvent; });
}
export const canInstall = () => !!installEvent;
export async function install(): Promise<boolean> {
  const e = installEvent;
  if (!e) return false;
  installEvent = undefined; // mag maar één keer gebruikt worden
  await e.prompt();
  return (await e.userChoice).outcome === 'accepted';
}
