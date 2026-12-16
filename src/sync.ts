import { useSyncExternalStore } from 'react';
import { canonical, mergeData, toShared } from './merge';
import { applyRemote, deletePhoto, getData, getPhoto, onLocalChange, photosOf, putPhoto, replacePhotoRefs, setActor, setClockOffset } from './store';
import type { AppData } from './types';
import { toast } from './ui';

/**
 * Samen gebruiken via een privé-repository op GitHub (bijv. huisprojecten-data).
 * - data.json bevat alle projecten (zonder foto's)
 * - photos/<hash>.jpg bevat de foto's (varianten, offertes en het project zelf)
 * De app haalt wijzigingen op, voegt ze per veld samen en zet het resultaat terug.
 */

export interface SyncConfig {
  repo: string; // eigenaar/naam
  token: string;
  name: string;
}

export interface SyncStatus {
  state: 'uit' | 'bezig' | 'ok' | 'fout';
  last?: number;
  error?: string;
}

const CONFIG_KEY = 'huisprojecten-sync';
const API = 'https://api.github.com';
const FILE = 'data.json';

let config: SyncConfig | undefined = (() => {
  try { const raw = localStorage.getItem(CONFIG_KEY); return raw ? (JSON.parse(raw) as SyncConfig) : undefined; } catch { return undefined; }
})();
let status: SyncStatus = { state: config ? 'ok' : 'uit' };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
const setStatus = (s: SyncStatus) => { status = s; emit(); };

export const useSyncStatus = () => useSyncExternalStore(subscribe, () => status);
export const useSyncConfig = () => useSyncExternalStore(subscribe, () => config);
export const getSyncConfig = () => config;

/* ---------- GitHub ---------- */

export class SyncError extends Error {}

function explain(statusCode: number): string {
  if (statusCode === 401) return 'Je token klopt niet of is verlopen.';
  if (statusCode === 403) return 'Je token mag niet in deze repository schrijven. Geef het de rechten Contents: Read and write.';
  if (statusCode === 404) return 'Repository niet gevonden. Klopt de naam, en heeft je token er toegang toe?';
  return `GitHub gaf een foutmelding (${statusCode}). Probeer het later nog eens.`;
}

async function gh(cfg: Pick<SyncConfig, 'repo' | 'token'>, path: string, init: RequestInit = {}) {
  let res: Response;
  try {
    res = await fetch(`${API}/repos/${cfg.repo}${path}`, {
      ...init,
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${cfg.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(init.headers ?? {}) },
    });
  } catch {
    throw new SyncError('Geen verbinding. De app probeert het straks opnieuw.');
  }
  return res;
}

const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const fromBase64 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

/** Controleert of de repository bestaat en of het token mag schrijven. */
export async function testConnection(cfg: Pick<SyncConfig, 'repo' | 'token'>) {
  const res = await gh(cfg, '');
  if (!res.ok) throw new SyncError(explain(res.status));
  const repo = (await res.json()) as { permissions?: { push?: boolean } };
  if (repo.permissions && repo.permissions.push === false) throw new SyncError(explain(403));
}

interface Remote { data: AppData; sha: string; canon: string; etag?: string }
let cache: Remote | undefined;

async function fetchRemote(cfg: SyncConfig): Promise<Remote | undefined> {
  const headers: Record<string, string> = {};
  if (cache?.etag) headers['If-None-Match'] = cache.etag;
  const res = await gh(cfg, `/contents/${FILE}`, { headers });
  if (res.status === 304 && cache) return cache;
  if (res.status === 404) { cache = undefined; return undefined; }
  if (!res.ok) throw new SyncError(explain(res.status));
  const body = (await res.json()) as { content: string; sha: string };
  const data = JSON.parse(fromBase64(body.content)) as AppData;
  cache = { data, sha: body.sha, canon: canonical(data), etag: res.headers.get('ETag') ?? undefined };
  return cache;
}

/** Schrijft data.json. Geeft false bij een botsing (iemand anders was net eerder). */
async function putRemote(cfg: SyncConfig, text: string, sha: string | undefined): Promise<boolean> {
  const sent = Date.now();
  const res = await gh(cfg, `/contents/${FILE}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: `Bijgewerkt door ${cfg.name || 'Huisprojecten'}`, content: toBase64(text), ...(sha ? { sha } : {}) }),
  });
  if (res.status === 409 || res.status === 422) { cache = undefined; return false; }
  if (!res.ok) throw new SyncError(explain(res.status));
  const body = (await res.json()) as { content: { sha: string }; commit?: { committer?: { date?: string } } };
  // klokverschil met GitHub bijhouden (GitHub geeft de tijd op de seconde; ruim genoeg)
  const server = Date.parse(body.commit?.committer?.date ?? '');
  if (Number.isFinite(server)) setClockOffset(server + 500 - (sent + Date.now()) / 2);
  cache = { data: JSON.parse(text) as AppData, sha: body.content.sha, canon: text };
  return true;
}

/* ---------- Foto's ---------- */

/**
 * Foto's die nergens meer gebruikt worden, verdwijnen ook van GitHub. Pas als een foto minstens een dag
 * ongebruikt is: zo kan de ander rustig een nieuwe foto uploaden voordat de gegevens die ernaar verwijzen
 * aankomen, en blijft 'Herstel' na verwijderen werken. Hooguit een paar keer per dag.
 */
const CLEAN_KEY = 'huisprojecten-foto-opruimen';
const CLEAN_EVERY = 6 * 3600_000;
const UNUSED_FOR = 24 * 3600_000;
async function cleanupPhotos(cfg: SyncConfig) {
  let state: { last: number; seen: Record<string, number> };
  try { state = JSON.parse(localStorage.getItem(CLEAN_KEY) ?? '') as typeof state; } catch { state = { last: 0, seen: {} }; }
  state.seen ??= {};
  if (Date.now() - (state.last ?? 0) < CLEAN_EVERY) return;
  const res = await gh(cfg, '/contents/photos');
  if (res.status === 404) { state.last = Date.now(); localStorage.setItem(CLEAN_KEY, JSON.stringify(state)); return; }
  if (!res.ok) return;
  const list = (await res.json()) as { path: string; sha: string; type: string }[];
  const used = new Set(Object.values(getData().projects).flatMap(photosOf));
  const seen: Record<string, number> = {};
  for (const f of list) {
    if (f.type !== 'file' || used.has(f.path)) continue;
    const since = state.seen[f.path] ?? Date.now();
    if (Date.now() - since < UNUSED_FOR) { seen[f.path] = since; continue; }
    const del = await gh(cfg, `/contents/${encodePath(f.path)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Ongebruikte foto opgeruimd', sha: f.sha }),
    });
    if (del.ok || del.status === 404) { photoMemory.delete(f.path); await deletePhoto(f.path); }
    else seen[f.path] = since;
  }
  localStorage.setItem(CLEAN_KEY, JSON.stringify({ last: Date.now(), seen }));
}

async function sha1(text: string) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Nieuwe foto's (nog als data-URL) uploaden en in de gegevens vervangen door hun pad. */
async function uploadPhotos(cfg: SyncConfig) {
  const pending = new Set<string>();
  for (const p of Object.values(getData().projects)) for (const ph of photosOf(p)) if (ph.startsWith('data:')) pending.add(ph);
  if (!pending.size) return;
  const map = new Map<string, string>();
  for (const dataUrl of pending) {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const path = `photos/${await sha1(b64)}.jpg`;
    const res = await gh(cfg, `/contents/${encodePath(path)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Foto toegevoegd', content: b64 }),
    });
    // 422 = bestaat al (zelfde foto), ook goed
    if (!res.ok && res.status !== 422) throw new SyncError(explain(res.status));
    await putPhoto(path, dataUrl);
    photoMemory.set(path, dataUrl);
    map.set(dataUrl, path);
  }
  replacePhotoRefs(map);
}

const photoMemory = new Map<string, string>();
const photoLoading = new Map<string, Promise<string | undefined>>();

/** Geeft een toonbare foto terug: direct als data-URL, anders uit de cache of van GitHub. */
export function loadPhoto(src: string): Promise<string | undefined> {
  if (src.startsWith('data:')) return Promise.resolve(src);
  if (photoMemory.has(src)) return Promise.resolve(photoMemory.get(src));
  if (!photoLoading.has(src)) {
    photoLoading.set(src, (async () => {
      const local = await getPhoto(src);
      if (local) { photoMemory.set(src, local); return local; }
      if (!config) return undefined;
      const res = await gh(config, `/contents/${encodePath(src)}`).catch(() => undefined);
      if (!res?.ok) { photoLoading.delete(src); return undefined; }
      const body = (await res.json()) as { content: string };
      const url = `data:image/jpeg;base64,${body.content.replace(/\s/g, '')}`;
      photoMemory.set(src, url);
      await putPhoto(src, url);
      return url;
    })());
  }
  return photoLoading.get(src)!;
}
export const cachedPhoto = (src: string) => (src.startsWith('data:') ? src : photoMemory.get(src));

/* ---------- Synchroniseren ---------- */

let running = false;
let again = false;

/** Meldt kort wat de ander heeft veranderd. */
function report(before: AppData, after: AppData) {
  if (!config) return;
  const changed = Object.values(after.projects).filter((p) => p.updatedBy && p.updatedBy !== config!.name && canonical(p) !== canonical(before.projects[p.id]));
  const finished = changed.filter((p) => p.status === 'klaar' && before.projects[p.id]?.status !== 'klaar');
  const who = changed[0]?.updatedBy;
  if (!who) return;
  if (finished.length === 1) toast(`${finished[0].completedBy ?? who} heeft ${finished[0].title} afgerond`);
  else if (changed.length === 1) toast(`${who} heeft ${changed[0].title} bijgewerkt`);
  else toast(`${who} heeft ${changed.length} projecten bijgewerkt`);
}

export async function syncNow() {
  const cfg = config;
  if (!cfg) return;
  if (running) { again = true; return; }
  running = true;
  setStatus({ ...status, state: 'bezig' });
  try {
    await uploadPhotos(cfg);
    for (let attempt = 0; attempt < 4; attempt++) {
      const remote = await fetchRemote(cfg);
      if (config !== cfg) return; // intussen ontkoppeld
      const before = getData();
      const merged = mergeData(before, remote?.data);
      if (canonical(toShared(merged)) !== canonical(toShared(before))) {
        report(before, merged);
        applyRemote(merged);
      }
      const out = canonical(toShared(merged));
      if (remote && out === remote.canon) break;
      if (await putRemote(cfg, out, remote?.sha)) break;
    }
    setStatus({ state: 'ok', last: Date.now() });
    // opruimen mag nooit het bijwerken in de weg zitten
    try { await cleanupPhotos(cfg); } catch { /* volgende keer */ }
  } catch (e) {
    setStatus({ ...status, state: 'fout', error: e instanceof SyncError ? e.message : 'Er ging iets mis bij het bijwerken.' });
  } finally {
    running = false;
    if (again) { again = false; void syncNow(); }
  }
}

let debounce: number | undefined;
function scheduleSync(delay = 2000) {
  if (!config) return;
  window.clearTimeout(debounce);
  debounce = window.setTimeout(() => void syncNow(), delay);
}

let started = false;
/** Start het automatisch bijwerken: na elke wijziging, bij openen van de app en elke 45 seconden. */
export function startSync() {
  if (started) return;
  started = true;
  if (config) setActor(config.name);
  onLocalChange(() => scheduleSync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(300); });
  window.addEventListener('online', () => scheduleSync(300));
  window.setInterval(() => { if (document.visibilityState === 'visible') void syncNow(); }, 45_000);
  scheduleSync(500);
}

export async function connect(cfg: SyncConfig) {
  await testConnection(cfg);
  config = { repo: cfg.repo.trim(), token: cfg.token.trim(), name: cfg.name.trim() };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  setActor(config.name);
  cache = undefined;
  setStatus({ state: 'bezig' });
  await syncNow();
}

export function setName(name: string) {
  if (!config) return;
  config = { ...config, name: name.trim() };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  setActor(config.name);
  emit();
}

export function disconnect() {
  config = undefined;
  cache = undefined;
  try { localStorage.removeItem(CONFIG_KEY); } catch { /* niet beschikbaar */ }
  setActor('');
  setStatus({ state: 'uit' });
}

/* ---------- Koppelcode ---------- */

const b64url = (s: string) => toBase64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => fromBase64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

export function pairCode(cfg: SyncConfig) {
  return b64url(JSON.stringify({ r: cfg.repo, t: cfg.token, n: cfg.name }));
}

export function pairLink(cfg: SyncConfig) {
  return `${location.origin}${location.pathname}#koppel=${pairCode(cfg)}`;
}

/** Leest een koppelcode of een hele koppellink. */
export function readPairCode(text: string): { repo: string; token: string; from: string } | undefined {
  const raw = text.trim().replace(/^.*#koppel=/, '');
  try {
    const o = JSON.parse(fromB64url(raw)) as { r?: string; t?: string; n?: string };
    if (!o.r || !o.t) return undefined;
    return { repo: o.r, token: o.t, from: o.n ?? '' };
  } catch {
    return undefined;
  }
}

export function timeAgo(t?: number) {
  if (!t) return '';
  const min = Math.floor((Date.now() - t) / 60000);
  if (min < 1) return 'zojuist';
  if (min < 60) return `${min} min geleden`;
  return `om ${new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`;
}
