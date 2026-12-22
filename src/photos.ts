import { deletePhoto, getData, getPhoto, photoPaths, photosOf, putPhoto, replacePhotoRefs } from './store';
import type { AppData } from './types';

/**
 * Foto's staan los van de projectgegevens: in de gegevens staat alleen een pad (photos/<hash>.jpg), de foto
 * zelf staat in een eigen vak van de opslag. Zo blijft bewaren na elke letter snel, ook met veel foto's.
 */

/** Laatst getoonde foto's, zodat ze meteen in beeld staan. Begrensd, anders loopt het geheugen vol. */
const memory = new Map<string, string>();
const KEEP = 40;
export function remember(path: string, url: string) {
  memory.delete(path);
  memory.set(path, url);
  if (memory.size > KEEP) memory.delete(memory.keys().next().value!);
}
export const forget = (path: string) => { memory.delete(path); };
export const cachedPhoto = (src: string) => (isInline(src) ? src : memory.get(src));

export const isInline = (src: string) => src.startsWith('data:');
export const base64Of = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);

export async function pathFor(dataUrl: string) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(base64Of(dataUrl)));
  return `photos/${[...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')}.jpg`;
}

/** Bewaart een foto en geeft het pad terug. Lukt dat niet, dan blijft de foto zelf in de gegevens staan. */
export async function storePhoto(dataUrl: string): Promise<string> {
  try {
    const path = await pathFor(dataUrl);
    await putPhoto(path, dataUrl);
    remember(path, dataUrl);
    return path;
  } catch {
    return dataUrl;
  }
}

/** Haalt foto's die nog in de projectgegevens zelf staan (uit oudere versies) daaruit. */
export async function externalizePhotos() {
  const inline = new Set(allPhotos(getData()).filter(isInline));
  const map = new Map<string, string>();
  for (const url of inline) {
    const path = await storePhoto(url);
    if (path !== url) map.set(url, path);
  }
  replacePhotoRefs(map);
}

export const allPhotos = (data: AppData) => Object.values(data.projects).flatMap(photosOf);

/**
 * Ruimt foto's op deze telefoon op die nergens meer bij horen. Pas als ze minstens een dag ongebruikt zijn,
 * zodat Herstel altijd blijft werken.
 */
const ORPHAN_KEY = 'huisprojecten-losse-fotos';
const UNUSED_FOR = 24 * 3600_000;
export async function tidyPhotos() {
  try {
    const seen = JSON.parse(localStorage.getItem(ORPHAN_KEY) ?? '{}') as Record<string, number>;
    const used = new Set(allPhotos(getData()));
    const next: Record<string, number> = {};
    for (const path of await photoPaths()) {
      if (used.has(path)) continue;
      const since = seen[path] ?? Date.now();
      if (Date.now() - since < UNUSED_FOR) next[path] = since; else { await deletePhoto(path); forget(path); }
    }
    localStorage.setItem(ORPHAN_KEY, JSON.stringify(next));
  } catch { /* volgende keer */ }
}

/* ---------- Back-up ---------- */

/** Back-up met alles erin, ook de foto's. `missing` = foto's die nu niet te laden waren. */
export async function makeBackup(load: (src: string) => Promise<string | undefined>): Promise<{ text: string; missing: number }> {
  const data = getData();
  const photos: Record<string, string> = {};
  let missing = 0;
  for (const src of new Set(allPhotos(data))) {
    if (isInline(src)) continue;
    const url = (await getPhoto(src)) ?? (await load(src));
    if (url) photos[src] = url; else missing++;
  }
  return { text: JSON.stringify({ ...data, photos }), missing };
}

/** Zet de foto's uit een back-up terug in de opslag. */
export async function restorePhotos(photos: Record<string, string>) {
  for (const [path, url] of Object.entries(photos)) {
    if (/^photos\/[0-9a-f]+\.jpg$/.test(path) && typeof url === 'string' && url.startsWith('data:image/')) await putPhoto(path, url).catch(() => {});
  }
}
