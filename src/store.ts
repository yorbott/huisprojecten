import { useSyncExternalStore } from 'react';
import { derive, pointsFor, wouldCreateCycle } from './logic';
import { useExperimental } from './flags';
import type { AppData, Dep, Idea, Project, Quote, Step, Variant } from './types';

export const DEFAULT_ROOMS = ['Badkamer', 'Keuken', 'Woonkamer', 'Slaapkamer', 'Zolder', 'Gang en trap', 'Tuin', 'Heel het huis'];

const DB_NAME = 'huisprojecten';
const STORE = 'kv';
const PHOTOS = 'photos';
const KEY = 'data';

export function emptyData(): AppData {
  return { version: 1, projects: {}, rooms: [], ideas: [] };
}

let data: AppData = emptyData();
let loaded = false;
const listeners = new Set<() => void>();

/* ---------- IndexedDB (met localStorage als reserve) ---------- */

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(PHOTOS)) db.createObjectStore(PHOTOS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readStored(): Promise<AppData | undefined> {
  try {
    const db = await openDb();
    const value = await new Promise<AppData | undefined>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result as AppData | undefined);
      req.onerror = () => reject(req.error);
    });
    if (value) return value;
  } catch {
    /* val terug op localStorage */
  }
  try {
    const raw = localStorage.getItem(DB_NAME);
    return raw ? (JSON.parse(raw) as AppData) : undefined;
  } catch {
    return undefined;
  }
}

/** Fotocache: gesynchroniseerde foto's (pad → data-URL), los van de projectgegevens. */
export async function getPhoto(path: string): Promise<string | undefined> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(PHOTOS, 'readonly').objectStore(PHOTOS).get(path);
      req.onsuccess = () => resolve(req.result as string | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

export async function putPhoto(path: string, dataUrl: string) {
  try {
    const db = await openDb();
    db.transaction(PHOTOS, 'readwrite').objectStore(PHOTOS).put(dataUrl, path);
  } catch {
    /* negeer */
  }
}

let saveTimer: number | undefined;
function scheduleSave() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    const snapshot = data;
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(snapshot, KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      // gelukt: oude reservekopie opruimen (die zou met foto's te groot worden)
      try { localStorage.removeItem(DB_NAME); } catch { /* niet beschikbaar */ }
      return;
    } catch {
      /* val terug op localStorage */
    }
    try {
      localStorage.setItem(DB_NAME, JSON.stringify(snapshot));
    } catch {
      /* vol of niet beschikbaar */
    }
  }, 150);
}

export async function loadData() {
  const stored = await readStored();
  if (stored && stored.version === 1) data = normalize(stored);
  loaded = true;
  emit();
  // vraag de browser de opslag niet op te ruimen
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* niet ondersteund */
  }
}

function normalize(d: AppData): AppData {
  const projects: Record<string, Project> = {};
  for (const [id, p] of Object.entries(d.projects ?? {})) {
    projects[id] = { ...p, deps: p.deps ?? [], quotes: p.quotes ?? [], steps: p.steps ?? [], notes: p.notes ?? '', variants: p.variants ?? [] };
  }
  return { version: 1, projects, goalId: d.goalId, goalAt: d.goalAt, rooms: d.rooms ?? [], lastUnlock: d.lastUnlock, ideas: d.ideas ?? [], tombstones: d.tombstones ?? {} };
}

function emit() {
  derivedCache = undefined;
  listeners.forEach((l) => l());
}

const localListeners = new Set<() => void>();
/** Luister naar wijzigingen die op deze telefoon zijn gemaakt (niet naar binnenkomende). */
export function onLocalChange(l: () => void) {
  localListeners.add(l);
  return () => localListeners.delete(l);
}

function commit(next: AppData) {
  data = next;
  emit();
  scheduleSave();
  localListeners.forEach((l) => l());
}

/** Gegevens van de andere telefoon overnemen, zonder dat dit weer een synchronisatie start. */
export function applyRemote(next: AppData) {
  data = { ...normalize(next), lastUnlock: data.lastUnlock };
  emit();
  scheduleSave();
}

/** Wie er op deze telefoon wijzigt (naam uit 'Samen gebruiken'). */
let actor = '';
export function setActor(name: string) {
  actor = name;
}

function stamp(keys: string[], times: Record<string, number> | undefined, now: number) {
  const t = { ...(times ?? {}) };
  for (const k of keys) t[k] = now;
  return t;
}

/* ---------- React hooks ---------- */

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

let derivedCache: { data: AppData; exp: boolean; d: ReturnType<typeof derive> } | undefined;

export function useData() {
  const d = useSyncExternalStore(subscribe, () => data);
  return d;
}

export function useLoaded() {
  return useSyncExternalStore(subscribe, () => loaded);
}

export function useDerived() {
  const d = useData();
  const exp = useExperimental();
  if (!derivedCache || derivedCache.data !== d || derivedCache.exp !== exp) derivedCache = { data: d, exp, d: derive(d, exp) };
  return derivedCache.d;
}

export function getData() {
  return data;
}

/* ---------- Acties ---------- */

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export type ProjectInput = Omit<Project, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'quotes' | 'steps' | 'notes' | 'variants'> &
  Partial<Pick<Project, 'quotes' | 'steps' | 'notes' | 'variants'>>;

export function createProject(input: ProjectInput): string {
  const id = uid();
  const now = Date.now();
  const base: Project = { quotes: [], steps: [], notes: '', variants: [], ...input, id, status: 'open', createdAt: now, updatedAt: now, ...(actor ? { updatedBy: actor } : {}) };
  const p: Project = { ...base, fieldTimes: stamp(Object.keys(base), undefined, now) };
  commit({ ...data, projects: { ...data.projects, [id]: p }, rooms: addRoom(data.rooms, p.room) });
  return id;
}

function addRoom(rooms: string[], room: string) {
  if (!room || DEFAULT_ROOMS.includes(room) || rooms.includes(room)) return rooms;
  return [...rooms, room];
}

export function updateProject(id: string, patch: Partial<Project>) {
  const cur = data.projects[id];
  if (!cur) return;
  const now = Date.now();
  const full = actor ? { ...patch, updatedBy: actor } : patch;
  const next = { ...cur, ...full, updatedAt: now, fieldTimes: stamp(Object.keys(full), cur.fieldTimes, now) };
  commit({ ...data, projects: { ...data.projects, [id]: next }, rooms: addRoom(data.rooms, next.room) });
}

export function deleteProject(id: string) {
  const now = Date.now();
  const projects: Record<string, Project> = {};
  // was dit het eerste project van een keuzepunt? dan wordt het volgende alternatief het eerste
  const followers = Object.values(data.projects).filter((x) => x.id !== id && x.alternativeOf === id).map((x) => x.id);
  const head = followers[0];
  for (const [k, p] of Object.entries(data.projects)) {
    if (k === id) continue;
    let next = p;
    if (p.deps.some((d) => d.id === id)) next = { ...next, deps: next.deps.filter((d) => d.id !== id), updatedAt: now, fieldTimes: stamp(['deps'], next.fieldTimes, now) };
    if (k === head) next = { ...next, alternativeOf: undefined, altChosenId: data.projects[id].altChosenId === id ? undefined : data.projects[id].altChosenId, updatedAt: now, fieldTimes: stamp(['alternativeOf', 'altChosenId'], next.fieldTimes, now) };
    else if (head && p.alternativeOf === id) next = { ...next, alternativeOf: head, updatedAt: now, fieldTimes: stamp(['alternativeOf'], next.fieldTimes, now) };
    else if (p.altChosenId === id) next = { ...next, altChosenId: undefined, updatedAt: now, fieldTimes: stamp(['altChosenId'], next.fieldTimes, now) };
    projects[k] = next;
  }
  const goalGone = data.goalId === id;
  commit({ ...data, projects, goalId: goalGone ? undefined : data.goalId, goalAt: goalGone ? now : data.goalAt, tombstones: { ...data.tombstones, [id]: now } });
}

export function setGoal(id: string | undefined) {
  commit({ ...data, goalId: id, goalAt: Date.now() });
}

export function startProject(id: string) {
  updateProject(id, { status: 'bezig', startedAt: Date.now() });
}

export interface CompletionResult {
  points: number;
  unlocked: string[];
  levelBefore: number;
  levelAfter: number;
}

export function completeProject(id: string): CompletionResult {
  const before = derive(data);
  const p = data.projects[id];
  const now = Date.now();
  const extra = actor ? { completedBy: actor, updatedBy: actor } : {};
  const next = { ...p, status: 'klaar' as const, completedAt: now, updatedAt: now, ...extra, fieldTimes: stamp(['status', 'completedAt', ...Object.keys(extra)], p.fieldTimes, now) };
  const projects = { ...data.projects, [id]: next };
  const after = derive({ ...data, projects });
  const unlocked = Object.values(projects)
    .filter((x) => before.state[x.id] === 'op_slot' && after.state[x.id] !== 'op_slot' && after.state[x.id] !== 'afgevallen')
    .map((x) => x.id);
  const nextData: AppData = {
    ...data,
    projects,
    lastUnlock: unlocked.length ? { fromTitle: p.title, ids: unlocked, at: Date.now() } : data.lastUnlock,
  };
  commit(nextData);
  return { points: pointsFor(p), unlocked, levelBefore: before.level.level, levelAfter: after.level.level };
}

/** Zet een afgerond project terug. Was je er al mee bezig, dan wordt het weer Bezig. */
export function reopenProject(id: string) {
  const p = data.projects[id];
  if (!p) return;
  updateProject(id, { status: p.startedAt || p.steps.some((s) => s.done) ? 'bezig' : 'open', completedAt: undefined, completedBy: undefined });
}

export function dismissUnlock() {
  commit({ ...data, lastUnlock: undefined });
}

export function canDependOn(projectId: string | undefined, depId: string) {
  if (!projectId) return true; // nieuw project kan nog geen rondje maken
  return !wouldCreateCycle(data.projects, projectId, depId);
}

export function setDeps(id: string, deps: Dep[]) {
  updateProject(id, { deps: deps.filter((d) => canDependOn(id, d.id)) });
}

export function addStep(id: string, title: string) {
  const p = data.projects[id];
  const step: Step = { id: uid(), title, done: false };
  updateProject(id, { steps: [...p.steps, step] });
}

export function toggleStep(id: string, stepId: string) {
  const p = data.projects[id];
  updateProject(id, { steps: p.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done } : s)) });
}

export function removeStep(id: string, stepId: string) {
  const p = data.projects[id];
  updateProject(id, { steps: p.steps.filter((s) => s.id !== stepId) });
}

export function addQuote(id: string, party: string, amount: number) {
  const p = data.projects[id];
  const q: Quote = { id: uid(), party, amount };
  updateProject(id, { quotes: [...p.quotes, q] });
}

export function removeQuote(id: string, quoteId: string) {
  const p = data.projects[id];
  updateProject(id, { quotes: p.quotes.filter((q) => q.id !== quoteId) });
}

/* ---------- Varianten ---------- */

export function addVariant(id: string): string {
  const p = data.projects[id];
  const v: Variant = { id: uid(), title: '', photos: [], pros: [], cons: [], notes: '', createdAt: Date.now() };
  updateProject(id, { variants: [...p.variants, v] });
  return v.id;
}

export function updateVariant(id: string, variantId: string, patch: Partial<Variant>) {
  const p = data.projects[id];
  if (!p) return;
  updateProject(id, { variants: p.variants.map((v) => (v.id === variantId ? { ...v, ...patch } : v)) });
}

export function removeVariant(id: string, variantId: string) {
  const p = data.projects[id];
  if (!p) return;
  updateProject(id, {
    variants: p.variants.filter((v) => v.id !== variantId),
    chosenVariantId: p.chosenVariantId === variantId ? undefined : p.chosenVariantId,
  });
}

export function chooseVariant(id: string, variantId: string | undefined) {
  updateProject(id, { chosenVariantId: variantId });
}

/* ---------- Ideeën ---------- */

/* ---------- Experimenteel: keuzepunten ---------- */

/** Eerste project van het keuzepunt waar `id` bij hoort (of zichzelf). */
export function altRoot(id: string): string {
  let r = id;
  for (let k = 0; k < 5; k++) { const a = data.projects[r]?.alternativeOf; if (!a || a === r || !data.projects[a]) break; r = a; }
  return r;
}

/** Alle projecten in hetzelfde keuzepunt als `id`, inclusief `id`. */
export function altMembers(id: string): string[] {
  const r = altRoot(id);
  return Object.values(data.projects).filter((p) => altRoot(p.id) === r).map((p) => p.id);
}

/** Kan `id` een alternatief worden voor `of`? Niet als het een op het ander wacht. */
export function canBeAlternative(id: string | undefined, of: string) {
  if (!id) return true;
  if (altRoot(of) === altRoot(id)) return false;
  return !wouldCreateCycle(data.projects, id, of) && !wouldCreateCycle(data.projects, of, id);
}

/** Leg vast dat `id` een alternatief is voor `of` (of haal het los met undefined). */
export function setAlternative(id: string, of: string | undefined) {
  const p = data.projects[id];
  if (!p) return;
  const oldRoot = altRoot(id);
  const followers = Object.values(data.projects).filter((x) => x.id !== id && x.alternativeOf === id).map((x) => x.id);
  if (followers.length) {
    // dit project was het eerste van een keuzepunt: de rest blijft bij elkaar met een nieuw eerste project
    const [head, ...rest] = followers;
    const chosen = p.altChosenId;
    updateProject(head, { alternativeOf: undefined, altChosenId: chosen && chosen !== id ? chosen : undefined });
    for (const f of rest) updateProject(f, { alternativeOf: head });
  } else if (oldRoot !== id && data.projects[oldRoot]?.altChosenId === id) {
    updateProject(oldRoot, { altChosenId: undefined });
  }
  if (!of) { updateProject(id, { alternativeOf: undefined, altChosenId: undefined }); return; }
  updateProject(id, { alternativeOf: altRoot(of), altChosenId: undefined });
}

/** Kies welk alternatief je gaat doen (undefined = nog niet gekozen). */
export function chooseAlternative(id: string, chosen: string | undefined) {
  updateProject(altRoot(id), { altChosenId: chosen });
}

export function addIdea(text: string) {
  const idea: Idea = { id: uid(), text, createdAt: Date.now() };
  commit({ ...data, ideas: [idea, ...data.ideas] });
}

export function removeIdea(id: string) {
  commit({ ...data, ideas: data.ideas.filter((i) => i.id !== id), tombstones: { ...data.tombstones, [id]: Date.now() } });
}

/** Vervangt lokale foto's door hun pad in de gedeelde opslag (zelfde foto, dus geen nieuwe wijziging). */
export function replacePhotoRefs(map: Map<string, string>) {
  if (!map.size) return;
  const projects: Record<string, Project> = {};
  let changed = false;
  for (const [id, p] of Object.entries(data.projects)) {
    if (!p.variants.some((v) => v.photos.some((ph) => map.has(ph)))) { projects[id] = p; continue; }
    changed = true;
    projects[id] = { ...p, variants: p.variants.map((v) => ({ ...v, photos: v.photos.map((ph) => map.get(ph) ?? ph) })) };
  }
  if (changed) applyRemote({ ...data, projects });
}

/* ---------- Weergave: afgeronde projecten verbergen ---------- */

const HIDE_KEY = 'huisprojecten-verberg-klaar';
let hideDone = (() => { try { return localStorage.getItem(HIDE_KEY) !== '0'; } catch { return true; } })();
const hideListeners = new Set<() => void>();

export function useHideDone() {
  return useSyncExternalStore((l) => { hideListeners.add(l); return () => hideListeners.delete(l); }, () => hideDone);
}

export function setHideDone(value: boolean) {
  hideDone = value;
  try { localStorage.setItem(HIDE_KEY, value ? '1' : '0'); } catch { /* niet beschikbaar */ }
  hideListeners.forEach((l) => l());
}

/* ---------- Back-up ---------- */

export function replaceAll(next: AppData) {
  const now = Date.now();
  const n = normalize(next);
  const tombstones = { ...data.tombstones, ...n.tombstones };
  for (const id of Object.keys(data.projects)) if (!n.projects[id]) tombstones[id] = now;
  for (const i of data.ideas) if (!n.ideas.some((x) => x.id === i.id)) tombstones[i.id] = now;
  const projects: Record<string, Project> = {};
  for (const [id, p] of Object.entries(n.projects)) {
    delete tombstones[id];
    projects[id] = { ...p, updatedAt: now, fieldTimes: stamp(Object.keys(p).filter((k) => k !== 'fieldTimes'), undefined, now) };
  }
  commit({ ...n, projects, tombstones, goalAt: now });
}

export function exportJson(): string {
  return JSON.stringify(data, null, 2);
}

export function importJson(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as AppData;
    if (parsed.version !== 1 || typeof parsed.projects !== 'object') return false;
    replaceAll(parsed);
    return true;
  } catch {
    return false;
  }
}
