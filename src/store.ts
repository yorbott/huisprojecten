import { useSyncExternalStore } from 'react';
import { addMonths, derive, isRecurring, pointsFor, wouldCreateCycle } from './logic';
import { useExperimental } from './flags';
import type { AppData, Dep, Idea, Project, ProjectPhoto, Quote, Step, Variant } from './types';
import { canonical, LIST_KEYS, mergeData, toShared } from './merge';
import { toast } from './ui';

export const DEFAULT_ROOMS = ['Badkamer', 'Keuken', 'Woonkamer', 'Slaapkamer', 'Zolder', 'Gang en trap', 'Tuin', 'Heel het huis'];

const DB_NAME = 'huisprojecten';
const STORE = 'kv';
const PHOTOS = 'photos';
const KEY = 'data';

export function emptyData(): AppData {
  return { version: 1, projects: {}, rooms: [], ideas: [] };
}

let data: AppData = emptyData();

/**
 * Klok voor wijzigingstijden. Loopt de klok van deze telefoon voor of achter, dan corrigeert
 * 'Samen gebruiken' dat met de tijd van GitHub, zodat de nieuwste wijziging echt wint.
 */
const OFFSET_KEY = 'huisprojecten-klokverschil';
let clockOffset = (() => { try { return Number(localStorage.getItem(OFFSET_KEY)) || 0; } catch { return 0; } })();
export function clock() {
  return Date.now() + clockOffset;
}
export function setClockOffset(ms: number) {
  clockOffset = Math.abs(ms) < 2000 ? 0 : Math.round(ms);
  try { localStorage.setItem(OFFSET_KEY, String(clockOffset)); } catch { /* niet beschikbaar */ }
}
type LoadState = 'laden' | 'klaar' | 'fout';
let loadState: LoadState = 'laden';
const listeners = new Set<() => void>();

/* ---------- IndexedDB (met localStorage als reserve) ---------- */

const OPEN_TIMEOUT = 3000; // op iOS komt er soms nooit antwoord
let dbPromise: Promise<IDBDatabase> | undefined;

/** Eén verbinding voor alles. Valt die weg (iOS doet dat soms op de achtergrond), dan volgt vanzelf een nieuwe. */
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const mine: Promise<IDBDatabase> = new Promise<IDBDatabase>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Opslag reageert niet')), OPEN_TIMEOUT);
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(PHOTOS)) db.createObjectStore(PHOTOS);
    };
    req.onsuccess = () => {
      window.clearTimeout(timer);
      const db = req.result;
      db.onclose = () => { if (dbPromise === mine) dbPromise = undefined; };
      db.onversionchange = () => { db.close(); if (dbPromise === mine) dbPromise = undefined; };
      resolve(db);
    };
    req.onerror = () => { window.clearTimeout(timer); reject(req.error); };
  });
  dbPromise = mine;
  mine.catch(() => { if (dbPromise === mine) dbPromise = undefined; });
  return mine;
}

/** Voert iets uit in de opslag. Is de verbinding verlopen, dan één keer opnieuw met een verse verbinding. */
async function withStore<T>(name: string, mode: IDBTransactionMode, run: (store: IDBObjectStore, done: (value: T) => void) => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const db = await openDb();
      return await new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Opslag reageert niet')), OPEN_TIMEOUT * 3);
        const tx = db.transaction(name, mode);
        let value: T;
        run(tx.objectStore(name), (v) => { value = v; });
        tx.oncomplete = () => { window.clearTimeout(timer); resolve(value); };
        tx.onerror = tx.onabort = () => { window.clearTimeout(timer); reject(tx.error); };
      });
    } catch (e) {
      dbPromise = undefined;
      if (attempt) throw e;
    }
  }
}

/** Fotovak: pad → data-URL, los van de projectgegevens. */
export const getPhoto = (path: string): Promise<string | undefined> =>
  withStore<string | undefined>(PHOTOS, 'readonly', (st, done) => { const r = st.get(path); r.onsuccess = () => done(r.result as string | undefined); }).catch(() => undefined);
export const putPhoto = (path: string, dataUrl: string) => withStore<void>(PHOTOS, 'readwrite', (st) => { st.put(dataUrl, path); });
export const deletePhoto = (path: string) => withStore<void>(PHOTOS, 'readwrite', (st) => { st.delete(path); }).catch(() => {});
export const photoPaths = () => withStore<string[]>(PHOTOS, 'readonly', (st, done) => { const r = st.getAllKeys(); r.onsuccess = () => done(r.result.map(String)); });

/* ---------- Laden en bewaren ---------- */

/** Kenmerk van de laatst bewaarde versie. Is dat veranderd, dan schreef een ander venster ook iets. */
const REV = 'rev';
let lastRev: string | undefined;
let unsaved = false;
let overwrite = false;
let saveTimer: number | undefined;
const channel = typeof BroadcastChannel !== 'undefined' && typeof document !== 'undefined' ? new BroadcastChannel(DB_NAME) : undefined;

function readReserve(): AppData | undefined {
  try {
    const raw = localStorage.getItem(DB_NAME);
    const d = raw ? (JSON.parse(raw) as AppData) : undefined;
    return d?.version === 1 ? normalize(d) : undefined;
  } catch {
    return undefined;
  }
}

const readStored = () => withStore<{ stored?: AppData; rev?: string }>(STORE, 'readonly', (st, done) => {
  const r = st.get(KEY);
  const v = st.get(REV);
  v.onsuccess = () => done({ stored: r.result as AppData | undefined, rev: v.result as string | undefined });
});

/** Schrijft de gegevens weg. Heeft een ander venster intussen ook iets bewaard, dan worden ze samengevoegd. */
function writeStored(snapshot: AppData, force: boolean) {
  const rev = uid();
  return withStore<AppData>(STORE, 'readwrite', (st, done) => {
    const put = (d: AppData) => { st.put(d, KEY); st.put(rev, REV); done(d); };
    const cur = st.get(REV);
    cur.onsuccess = () => {
      if (force || cur.result === undefined || cur.result === lastRev) { put(snapshot); return; }
      const other = st.get(KEY);
      other.onsuccess = () => put(other.result ? mergeData(snapshot, normalize(other.result as AppData)) : snapshot);
    };
  }).then((written) => { lastRev = rev; return written; });
}

function scheduleSave() {
  if (loadState !== 'klaar') return; // nooit schrijven voordat vaststaat wat er al stond
  unsaved = true;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void save(), 150);
}

async function save() {
  window.clearTimeout(saveTimer);
  if (!unsaved) return;
  unsaved = false;
  const snapshot = data;
  const force = overwrite;
  overwrite = false;
  try {
    const written = await writeStored(snapshot, force);
    if (written !== snapshot) { data = mergeData(data, written); emit(); }
    // gelukt: reservekopie opruimen, tenzij daar al iets nieuwers in staat
    if (!unsaved) try { localStorage.removeItem(DB_NAME); } catch { /* niet beschikbaar */ }
    channel?.postMessage(force ? 'opnieuw' : 'bewaard');
  } catch {
    if (!saveReserve()) toast('Bewaren lukte niet. Is de opslag van je telefoon vol?');
  }
}

/** Reservekopie in localStorage: dat gaat direct, ook als de app op het punt staat te sluiten. Bij het openen wordt hij samengevoegd. */
function saveReserve(): boolean {
  try {
    localStorage.setItem(DB_NAME, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/** De app gaat naar de achtergrond of sluit: nu meteen bewaren. */
export function saveNow() {
  if (!unsaved) return;
  saveReserve();
  void save();
}

/** Een ander venster bewaarde iets: overnemen. */
channel?.addEventListener('message', async (e: MessageEvent) => {
  if (loadState !== 'klaar') return;
  if (e.data === 'opnieuw') { location.reload(); return; }
  try {
    const { stored, rev } = await readStored();
    if (!stored) return;
    const other = normalize(stored);
    const merged = mergeData(data, other);
    if (canonical(toShared(merged)) !== canonical(toShared(data))) { data = merged; emit(); }
    if (canonical(toShared(merged)) === canonical(toShared(other))) lastRev = rev; else scheduleSave();
  } catch { /* komt bij de volgende keer bewaren goed */ }
});

/**
 * Leest wat er bewaard is. Lukt dat niet, dan proberen we het een paar keer opnieuw en geven we het anders op,
 * zonder iets te overschrijven: een leeg huis tonen zou het echte huis kunnen wissen.
 */
export async function loadData(): Promise<boolean> {
  const reserve = readReserve();
  if (typeof indexedDB === 'undefined') {
    if (reserve) data = reserve;
  } else {
    for (let attempt = 0; ; attempt++) {
      try {
        const { stored, rev } = await readStored();
        const main = stored?.version === 1 ? normalize(stored) : undefined;
        lastRev = rev;
        data = main && reserve ? mergeData(reserve, main) : main ?? reserve ?? data;
        break;
      } catch {
        if (attempt === 2) { loadState = 'fout'; emit(); return false; }
        await new Promise((r) => window.setTimeout(r, 200 * 3 ** attempt));
      }
    }
  }
  loadState = 'klaar';
  emit();
  if (reserve) scheduleSave();
  // vraag de browser de opslag niet op te ruimen
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* niet ondersteund */
  }
  return true;
}

function normalize(d: AppData): AppData {
  const projects: Record<string, Project> = {};
  for (const [id, p] of Object.entries(d.projects ?? {})) {
    projects[id] = { ...p, deps: p.deps ?? [], quotes: p.quotes ?? [], steps: p.steps ?? [], notes: p.notes ?? '', variants: p.variants ?? [], photos: p.photos ?? [] };
  }
  return { version: 1, projects, goalId: d.goalId, goalAt: d.goalAt, rooms: d.rooms ?? [], roomsAt: d.roomsAt, lastUnlock: d.lastUnlock, ideas: d.ideas ?? [], tombstones: d.tombstones ?? {}, budgets: d.budgets, budgetsAt: d.budgetsAt };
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
export function getActor() {
  return actor;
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

export function useLoadState() {
  return useSyncExternalStore(subscribe, () => loadState);
}

/** Staat er nog niets in huis? (alleen een nieuwe weergave als dat verandert) */
export const useIsEmpty = () => useSyncExternalStore(subscribe, () => !Object.keys(data.projects).length);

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
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); // uid: alleen uniek, geen tijd
}

export type ProjectInput = Omit<Project, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'quotes' | 'steps' | 'notes' | 'variants'> &
  Partial<Pick<Project, 'quotes' | 'steps' | 'notes' | 'variants'>>;

export function createProject(input: ProjectInput): string {
  const id = uid();
  const now = clock();
  const base: Project = { quotes: [], steps: [], notes: '', variants: [], ...input, id, status: 'open', createdAt: now, updatedAt: now, ...(actor ? { updatedBy: actor } : {}) };
  const p: Project = { ...base, fieldTimes: stamp(Object.keys(base), undefined, now) };
  commit({ ...data, projects: { ...data.projects, [id]: p }, ...addRoom(p.room) });
  return id;
}

/** De lijst met eigen ruimtes, aangevuld met `room` als die nog niet bekend is. */
function addRoom(room: string, rooms = data.rooms): Pick<AppData, 'rooms' | 'roomsAt'> {
  if (!room || DEFAULT_ROOMS.includes(room) || rooms.includes(room)) return rooms === data.rooms ? { rooms, roomsAt: data.roomsAt } : { rooms, roomsAt: clock() };
  return { rooms: [...rooms, room], roomsAt: clock() };
}

type Item = { id: string; at?: number };
const sameItem = (a: Item, b: Item) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });

/**
 * Houdt alleen over wat echt anders is. Zo krijgt een veld dat je niet aanraakte geen nieuwe tijd,
 * en kan het dus ook geen wijziging van de ander overschrijven. Gewijzigde stukken in een lijst
 * krijgen een eigen tijd, en wat er is weggehaald wordt onthouden.
 */
function onlyChanges(cur: Project, patch: Partial<Project>, now: number): Partial<Project> {
  const out: Record<string, unknown> = {};
  const lists = new Set<string>(LIST_KEYS);
  for (const [k, v] of Object.entries(patch)) {
    const old = (cur as unknown as Record<string, unknown>)[k];
    if (!lists.has(k) && v !== old && JSON.stringify(v) !== JSON.stringify(old)) out[k] = v;
  }
  let removed = cur.removed;
  for (const k of LIST_KEYS) {
    if (!(k in patch)) continue;
    const old = (cur as unknown as Record<string, Item[] | undefined>)[k] ?? [];
    const before = new Map(old.map((it) => [it.id, it]));
    const list = ((patch as unknown as Record<string, Item[] | undefined>)[k] ?? []).map((it) => {
      const prev = before.get(it.id);
      return prev && sameItem(prev, it) ? prev : { ...it, at: now };
    });
    if (list.length === old.length && list.every((it, i) => it === old[i])) continue;
    for (const id of before.keys()) if (!list.some((it) => it.id === id)) removed = { ...removed, [id]: now };
    out[k] = list;
  }
  if (removed !== cur.removed) out.removed = removed;
  return out as Partial<Project>;
}

export function updateProject(id: string, patch: Partial<Project>, now = clock(), by = actor) {
  const cur = data.projects[id];
  if (!cur) return;
  const changes = onlyChanges(cur, patch, now);
  if (!Object.keys(changes).length) return;
  const full = by ? { ...changes, updatedBy: by } : changes;
  const next = { ...cur, ...full, updatedAt: Math.max(now, cur.updatedAt ?? 0), fieldTimes: stamp(Object.keys(full), cur.fieldTimes, now) };
  commit({ ...data, projects: { ...data.projects, [id]: next }, ...addRoom(next.room) });
}

/**
 * Verwijdert een project. Andere projecten houden hun koppeling ernaar (die wordt genegeerd),
 * zodat alles terugkomt als het project hersteld wordt. Geeft een functie terug om het ongedaan te maken.
 */
export function deleteProject(id: string): () => void {
  const now = clock();
  const before = data;
  const projects: Record<string, Project> = {};
  // was dit het eerste project van een keuzepunt? dan wordt het volgende alternatief het eerste
  const followers = Object.values(data.projects).filter((x) => x.id !== id && x.alternativeOf === id).map((x) => x.id);
  const head = followers[0];
  const touched: string[] = [id];
  for (const [k, p] of Object.entries(data.projects)) {
    if (k === id) continue;
    let next = p;
    if (k === head) next = { ...next, alternativeOf: undefined, altChosenId: data.projects[id].altChosenId === id ? undefined : data.projects[id].altChosenId, updatedAt: now, fieldTimes: stamp(['alternativeOf', 'altChosenId'], next.fieldTimes, now) };
    else if (head && p.alternativeOf === id) next = { ...next, alternativeOf: head, updatedAt: now, fieldTimes: stamp(['alternativeOf'], next.fieldTimes, now) };
    else if (p.altChosenId === id) next = { ...next, altChosenId: undefined, updatedAt: now, fieldTimes: stamp(['altChosenId'], next.fieldTimes, now) };
    if (next !== p) touched.push(k);
    projects[k] = next;
  }
  const goalGone = data.goalId === id;
  commit({ ...data, projects, goalId: goalGone ? undefined : data.goalId, goalAt: goalGone ? now : data.goalAt, tombstones: { ...data.tombstones, [id]: now } });
  return () => restoreProjects(touched.map((k) => before.projects[k]).filter(Boolean), goalGone ? id : undefined);
}

/** Zet projecten terug zoals ze waren, als nieuwste versie (zodat ook de andere telefoon ze terugkrijgt). */
function restoreProjects(list: Project[], goalId?: string) {
  const now = clock();
  const projects = { ...data.projects };
  const tombstones = { ...data.tombstones };
  for (const p of list) {
    delete tombstones[p.id];
    projects[p.id] = { ...p, updatedAt: now, fieldTimes: stamp(Object.keys(p).filter((k) => k !== 'fieldTimes'), p.fieldTimes, now) };
  }
  commit({ ...data, projects, tombstones, ...(goalId ? { goalId, goalAt: now } : {}) });
}

export function setGoal(id: string | undefined) {
  commit({ ...data, goalId: id, goalAt: clock() });
}

export function startProject(id: string) {
  updateProject(id, { status: 'bezig', startedAt: clock() });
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
  const now = clock();
  const extra: Partial<Project> = actor ? { completedBy: actor, updatedBy: actor } : {};
  // onderhoud: in het logboek, en de volgende keer inplannen
  if (isRecurring(p)) {
    extra.log = [...(p.log ?? []), { id: uid(), doneAt: now, ...(actor ? { by: actor } : {}), at: now }];
    extra.dueAt = addMonths(now, p.repeatMonths!);
  }
  const next = { ...p, status: 'klaar' as const, completedAt: now, updatedAt: now, ...extra, fieldTimes: stamp(['status', 'completedAt', ...Object.keys(extra)], p.fieldTimes, now) };
  const projects = { ...data.projects, [id]: next };
  const after = derive({ ...data, projects });
  const unlocked = Object.values(projects)
    .filter((x) => before.state[x.id] === 'op_slot' && after.state[x.id] !== 'op_slot' && after.state[x.id] !== 'afgevallen')
    .map((x) => x.id);
  const nextData: AppData = {
    ...data,
    projects,
    lastUnlock: unlocked.length ? { fromTitle: p.title, ids: unlocked, at: clock() } : data.lastUnlock,
  };
  commit(nextData);
  return { points: pointsFor(p), unlocked, levelBefore: before.level.level, levelAfter: after.level.level };
}

/** Zet een afgerond project terug. Was je er al mee bezig, dan wordt het weer Bezig. */
export function reopenProject(id: string) {
  const p = data.projects[id];
  if (!p) return;
  if (isRecurring(p) && p.status === 'klaar') {
    // de laatste keer telt niet meer
    const log = [...(p.log ?? [])];
    const lastIdx = log.map((e) => e.doneAt).lastIndexOf(Math.max(...log.map((e) => e.doneAt)));
    if (lastIdx >= 0) log.splice(lastIdx, 1);
    updateProject(id, { log, dueAt: undefined });
  }
  updateProject(id, { status: p.startedAt || p.steps.some((s) => s.done) ? 'bezig' : 'open', completedAt: undefined, completedBy: undefined });
}

/** Werkelijke kosten na afronden; bij onderhoud ook in het logboek bij deze keer. */
export function setCompletionCost(id: string, cost: number | undefined) {
  const p = data.projects[id];
  if (!p) return;
  if (isRecurring(p) && p.status === 'klaar' && p.log?.length) {
    const last = Math.max(...p.log.map((e) => e.doneAt));
    const log = p.log.map((e) => (e.doneAt === last ? { ...e, cost } : e));
    updateProject(id, { actualCost: cost, log });
  } else updateProject(id, { actualCost: cost });
}

/**
 * Onderhoud dat weer aan de beurt is, gaat terug naar 'Kan nu' (stappen weer open).
 * Dat telt vanaf de dag dat het aan de beurt was, niet vanaf nu: heeft de ander het intussen al gedaan,
 * dan wint dat, ook als deze telefoon dat nog niet wist.
 */
export function reviveDue() {
  const now = clock();
  for (const p of Object.values(data.projects)) {
    if (!isRecurring(p) || p.status !== 'klaar' || !p.dueAt || p.dueAt > now) continue;
    const patch: Partial<Project> = {
      status: 'open', completedAt: undefined, completedBy: undefined, startedAt: undefined, actualCost: undefined,
      steps: p.steps.map((st) => ({ ...st, done: false })),
    };
    const known = [...Object.keys(patch).map((k) => p.fieldTimes?.[k] ?? p.updatedAt ?? 0), ...p.steps.map((st) => st.at ?? 0)];
    updateProject(p.id, patch, Math.max(p.dueAt, ...known.map((t) => t + 1)), '');
  }
}

/** Onderhoud eerder doen dan gepland. */
export function redoNow(id: string) {
  updateProject(id, { dueAt: clock() });
  reviveDue();
}

/** Na wijzigen: een afgerond project dat terugkerend wordt, krijgt een logboek en een volgende keer. */
export function normalizeRecurring(id: string) {
  const p = data.projects[id];
  if (!p) return;
  if (isRecurring(p) && p.status === 'klaar') {
    const done = p.completedAt ?? clock();
    const log = p.log?.length ? p.log : [{ id: uid(), doneAt: done, ...(p.actualCost != null ? { cost: p.actualCost } : {}), ...(p.completedBy ? { by: p.completedBy } : {}) }];
    const last = Math.max(...log.map((e) => e.doneAt));
    updateProject(id, { log, dueAt: addMonths(last, p.repeatMonths!) });
    reviveDue();
  } else if (!isRecurring(p) && p.dueAt) updateProject(id, { dueAt: undefined });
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
  if (!p) return;
  const step: Step = { id: uid(), title, done: false };
  updateProject(id, { steps: [...p.steps, step] });
}

export function toggleStep(id: string, stepId: string) {
  const p = data.projects[id];
  updateProject(id, { steps: p.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done } : s)) });
}

export function renameStep(id: string, stepId: string, title: string) {
  const p = data.projects[id];
  if (!p || !title.trim()) return; // leeg gemaakt? dan blijft de oude naam staan
  updateProject(id, { steps: p.steps.map((s) => (s.id === stepId ? { ...s, title: title.trim() } : s)) });
}

/** Zet een stap op een andere plek in de lijst. */
export function moveStep(id: string, stepId: string, to: number) {
  const p = data.projects[id];
  const from = p?.steps.findIndex((s) => s.id === stepId) ?? -1;
  if (from < 0) return;
  const steps = [...p.steps];
  const [step] = steps.splice(from, 1);
  steps.splice(Math.max(0, Math.min(steps.length, to)), 0, step);
  updateProject(id, { steps });
}

/**
 * Haalt een stap, offerte, variant of foto weg. Geeft een functie terug om hem op dezelfde plek
 * terug te zetten; was het de gekozen offerte of variant, dan is hij daarna weer gekozen.
 */
function removeItem(id: string, key: 'steps' | 'quotes' | 'variants' | 'photos', itemId: string, chosenKey?: 'chosenQuoteId' | 'chosenVariantId'): () => void {
  const list = (p?: Project) => (p?.[key] ?? []) as Item[];
  const p = data.projects[id];
  const index = list(p).findIndex((x) => x.id === itemId);
  const item = list(p)[index];
  if (!item) return () => {};
  const wasChosen = !!chosenKey && p[chosenKey] === itemId;
  updateProject(id, { [key]: list(p).filter((x) => x.id !== itemId), ...(wasChosen ? { [chosenKey]: undefined } : {}) });
  return () => {
    const cur = data.projects[id];
    if (!cur || list(cur).some((x) => x.id === itemId)) return;
    const next = [...list(cur)];
    next.splice(Math.min(index, next.length), 0, item);
    updateProject(id, { [key]: next, ...(wasChosen && !cur[chosenKey] ? { [chosenKey]: itemId } : {}) });
  };
}

export const removeStep = (id: string, stepId: string) => removeItem(id, 'steps', stepId);

export function addQuote(id: string, party: string, amount: number) {
  const p = data.projects[id];
  const q: Quote = { id: uid(), party, amount };
  updateProject(id, { quotes: [...p.quotes, q] });
}

export const removeQuote = (id: string, quoteId: string) => removeItem(id, 'quotes', quoteId, 'chosenQuoteId');

export function updateQuote(id: string, quoteId: string, patch: Partial<Quote>) {
  const p = data.projects[id];
  if (!p) return;
  updateProject(id, { quotes: p.quotes.map((q) => (q.id === quoteId ? { ...q, ...patch } : q)) });
}

export function chooseQuote(id: string, quoteId: string | undefined) {
  updateProject(id, { chosenQuoteId: quoteId });
}

/* ---------- Foto's van het project ---------- */

export function addProjectPhotos(id: string, srcs: string[]) {
  const p = data.projects[id];
  if (!p || !srcs.length) return;
  const phase: ProjectPhoto['phase'] = p.status === 'klaar' ? 'na' : p.status === 'bezig' ? 'tijdens' : 'voor';
  const now = clock();
  updateProject(id, { photos: [...(p.photos ?? []), ...srcs.map((src) => ({ id: uid(), src, phase, createdAt: now }))] });
}

export function updateProjectPhoto(id: string, photoId: string, patch: Partial<ProjectPhoto>) {
  const p = data.projects[id];
  if (!p) return;
  updateProject(id, { photos: (p.photos ?? []).map((x) => (x.id === photoId ? { ...x, ...patch } : x)) });
}

export const removeProjectPhoto = (id: string, photoId: string) => removeItem(id, 'photos', photoId);

/* ---------- Varianten ---------- */

export function addVariant(id: string): string {
  const p = data.projects[id];
  const v: Variant = { id: uid(), title: '', photos: [], pros: [], cons: [], notes: '', createdAt: clock() };
  updateProject(id, { variants: [...p.variants, v] });
  return v.id;
}

export function updateVariant(id: string, variantId: string, patch: Partial<Variant>) {
  const p = data.projects[id];
  if (!p) return;
  updateProject(id, { variants: p.variants.map((v) => (v.id === variantId ? { ...v, ...patch } : v)) });
}

export const removeVariant = (id: string, variantId: string) => removeItem(id, 'variants', variantId, 'chosenVariantId');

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
  const idea: Idea = { id: uid(), text, createdAt: clock() };
  commit({ ...data, ideas: [idea, ...data.ideas] });
}

export function updateIdea(id: string, text: string) {
  const cur = data.ideas.find((i) => i.id === id);
  if (!cur || !text.trim() || text.trim() === cur.text) return;
  commit({ ...data, ideas: data.ideas.map((i) => (i.id === id ? { ...i, text: text.trim(), at: clock() } : i)) });
}

/** Verwijdert een idee. Geeft een functie terug om het terug te zetten. */
export function removeIdea(id: string): () => void {
  const idea = data.ideas.find((i) => i.id === id);
  if (!idea) return () => {};
  commit({ ...data, ideas: data.ideas.filter((i) => i.id !== id), tombstones: { ...data.tombstones, [id]: Math.max(clock(), idea.at ?? 0) } });
  return () => restoreIdeas([idea]);
}

/** Zet ideeën terug als nieuwste versie, zodat ook de andere telefoon ze terugkrijgt. */
function restoreIdeas(list: Idea[]) {
  const tombstones = { ...data.tombstones };
  const back = list.filter((i) => !data.ideas.some((x) => x.id === i.id)).map((i) => ({ ...i, at: Math.max(clock(), (tombstones[i.id] ?? 0) + 1) }));
  for (const i of back) delete tombstones[i.id];
  commit({ ...data, ideas: [...back, ...data.ideas].sort((a, b) => b.createdAt - a.createdAt), tombstones });
}

/** Vervangt lokale foto's door hun pad in de gedeelde opslag (zelfde foto, dus geen nieuwe wijziging). */
/** Alle foto's in een project: van varianten, offertes en het project zelf. */
export function photosOf(p: Project): string[] {
  return [...p.variants.flatMap((v) => v.photos), ...p.quotes.map((q) => q.photo).filter((x): x is string => !!x), ...(p.photos ?? []).map((x) => x.src)];
}

export function replacePhotoRefs(map: Map<string, string>) {
  if (!map.size) return;
  const projects: Record<string, Project> = {};
  let changed = false;
  const swap = (ph: string) => map.get(ph) ?? ph;
  for (const [id, p] of Object.entries(data.projects)) {
    if (!photosOf(p).some((ph) => map.has(ph))) { projects[id] = p; continue; }
    changed = true;
    projects[id] = {
      ...p,
      variants: p.variants.map((v) => ({ ...v, photos: v.photos.map(swap) })),
      quotes: p.quotes.map((q) => (q.photo ? { ...q, photo: swap(q.photo) } : q)),
      photos: (p.photos ?? []).map((x) => ({ ...x, src: swap(x.src) })),
    };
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

/**
 * Vervangt alles wat in de app staat (voorbeeldhuis, back-up, wissen).
 * Geeft een functie terug om het ongedaan te maken; wat er intussen van de ander bij kwam, blijft dan staan.
 */
export function replaceAll(next: AppData): () => void {
  const before = data;
  const now = clock();
  const n = normalize(next);
  const tombstones = { ...data.tombstones, ...n.tombstones };
  for (const id of Object.keys(data.projects)) if (!n.projects[id]) tombstones[id] = now;
  for (const i of data.ideas) if (!n.ideas.some((x) => x.id === i.id)) tombstones[i.id] = now;
  const projects: Record<string, Project> = {};
  for (const [id, p] of Object.entries(n.projects)) {
    delete tombstones[id];
    projects[id] = { ...p, updatedAt: now, fieldTimes: stamp(Object.keys(p).filter((k) => k !== 'fieldTimes'), undefined, now) };
  }
  const ideas = n.ideas.map((i) => ({ ...i, at: now }));
  for (const i of ideas) delete tombstones[i.id];
  commit({ ...n, projects, ideas, tombstones, goalAt: now, budgetsAt: now, roomsAt: now });
  return () => {
    const later = Object.fromEntries(Object.entries(data.projects).filter(([id]) => !projects[id]));
    const laterIdeas = data.ideas.filter((i) => !ideas.some((x) => x.id === i.id) && !before.ideas.some((x) => x.id === i.id));
    replaceAll({ ...before, projects: { ...later, ...before.projects }, ideas: [...before.ideas, ...laterIdeas] });
  };
}

/* ---------- Ruimtes ---------- */

/** Hernoemt een ruimte bij alle projecten. Bestaat de nieuwe naam al, dan worden ze samengevoegd. */
export function renameRoom(from: string, to: string) {
  const name = to.trim();
  if (!name || name === from) return;
  for (const p of Object.values(data.projects)) if ((p.room || '') === from) updateProject(p.id, { room: name });
  commit({ ...data, ...addRoom(name, data.rooms.filter((r) => r !== from)) });
}

/* ---------- Budget ---------- */

export function setBudget(year: number, amount: number | undefined) {
  const budgets = { ...(data.budgets ?? {}) };
  if (amount == null) delete budgets[year]; else budgets[year] = amount;
  commit({ ...data, budgets, budgetsAt: clock() });
}

/* ---------- Opnieuw beginnen en back-ups ---------- */

/** Wist alleen deze telefoon, zonder dat het als verwijderen naar de ander gaat (bij koppelen). */
export function resetLocal() {
  overwrite = true;
  commit(emptyData());
}

/**
 * Back-up terugzetten terwijl jullie samen gebruiken: alleen aanvullen wat ontbreekt,
 * zodat nieuwer werk (ook van de ander) blijft staan. Geeft het aantal teruggezette projecten.
 */
export function restoreBackup(backup: AppData): number {
  const missing = Object.values(backup.projects).filter((p) => !data.projects[p.id]);
  const ideas = backup.ideas.filter((i) => !data.ideas.some((x) => x.id === i.id));
  if (missing.length) restoreProjects(missing);
  if (ideas.length) restoreIdeas(ideas);
  return missing.length;
}

/** Leest een back-upbestand, zonder er al iets mee te doen. In oudere back-ups staan geen losse foto's. */
export function readBackup(text: string): { data: AppData; photos: Record<string, string> } | undefined {
  try {
    const parsed = JSON.parse(text) as AppData & { photos?: Record<string, string> };
    return parsed.version === 1 && parsed.projects && typeof parsed.projects === 'object' ? { data: normalize(parsed), photos: parsed.photos ?? {} } : undefined;
  } catch {
    return undefined;
  }
}
