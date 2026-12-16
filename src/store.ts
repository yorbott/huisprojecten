import { useSyncExternalStore } from 'react';
import { addMonths, derive, isRecurring, pointsFor, wouldCreateCycle } from './logic';
import { useExperimental } from './flags';
import type { AppData, Dep, Idea, Project, ProjectPhoto, Quote, Step, Variant } from './types';
import { LIST_KEYS } from './merge';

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

export async function deletePhoto(path: string) {
  try {
    const db = await openDb();
    db.transaction(PHOTOS, 'readwrite').objectStore(PHOTOS).delete(path);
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
    projects[id] = { ...p, deps: p.deps ?? [], quotes: p.quotes ?? [], steps: p.steps ?? [], notes: p.notes ?? '', variants: p.variants ?? [], photos: p.photos ?? [] };
  }
  return { version: 1, projects, goalId: d.goalId, goalAt: d.goalAt, rooms: d.rooms ?? [], lastUnlock: d.lastUnlock, ideas: d.ideas ?? [], tombstones: d.tombstones ?? {}, budgets: d.budgets, budgetsAt: d.budgetsAt };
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
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); // uid: alleen uniek, geen tijd
}

export type ProjectInput = Omit<Project, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'quotes' | 'steps' | 'notes' | 'variants'> &
  Partial<Pick<Project, 'quotes' | 'steps' | 'notes' | 'variants'>>;

export function createProject(input: ProjectInput): string {
  const id = uid();
  const now = clock();
  const base: Project = { quotes: [], steps: [], notes: '', variants: [], ...input, id, status: 'open', createdAt: now, updatedAt: now, ...(actor ? { updatedBy: actor } : {}) };
  const p: Project = { ...base, fieldTimes: stamp(Object.keys(base), undefined, now) };
  commit({ ...data, projects: { ...data.projects, [id]: p }, rooms: addRoom(data.rooms, p.room) });
  return id;
}

function addRoom(rooms: string[], room: string) {
  if (!room || DEFAULT_ROOMS.includes(room) || rooms.includes(room)) return rooms;
  return [...rooms, room];
}

type Item = { id: string; at?: number };
const sameItem = (a: Item, b: Item) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });

/** Geeft gewijzigde stukken in een lijst een eigen tijd, en onthoudt wat er is weggehaald. */
function stampLists(cur: Project, patch: Partial<Project>, now: number): Partial<Project> {
  const out: Record<string, unknown> = { ...patch };
  let removed = cur.removed;
  for (const k of LIST_KEYS) {
    if (!(k in patch)) continue;
    const before = new Map(((cur as unknown as Record<string, Item[] | undefined>)[k] ?? []).map((it) => [it.id, it]));
    const list = ((patch as unknown as Record<string, Item[] | undefined>)[k] ?? []).map((it) => {
      const old = before.get(it.id);
      return old && sameItem(old, it) ? { ...it, at: old.at } : { ...it, at: now };
    });
    for (const id of before.keys()) if (!list.some((it) => it.id === id)) removed = { ...removed, [id]: now };
    out[k] = list;
  }
  if (removed !== cur.removed) out.removed = removed;
  return out as Partial<Project>;
}

export function updateProject(id: string, patch: Partial<Project>) {
  const cur = data.projects[id];
  if (!cur) return;
  const now = clock();
  const withLists = stampLists(cur, patch, now);
  const full = actor ? { ...withLists, updatedBy: actor } : withLists;
  const next = { ...cur, ...full, updatedAt: now, fieldTimes: stamp(Object.keys(full), cur.fieldTimes, now) };
  commit({ ...data, projects: { ...data.projects, [id]: next }, rooms: addRoom(data.rooms, next.room) });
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
  if (isRecurring(p) && p.log?.length) {
    const log = [...p.log];
    log[log.length - 1] = { ...log[log.length - 1], cost };
    updateProject(id, { actualCost: cost, log });
  } else updateProject(id, { actualCost: cost });
}

/** Onderhoud dat weer aan de beurt is, gaat terug naar 'Kan nu' (stappen weer open). */
export function reviveDue() {
  const now = clock();
  for (const p of Object.values(data.projects)) {
    if (!isRecurring(p) || p.status !== 'klaar' || !p.dueAt || p.dueAt > now) continue;
    updateProject(p.id, {
      status: 'open', completedAt: undefined, completedBy: undefined, startedAt: undefined, actualCost: undefined,
      steps: p.steps.map((st) => ({ ...st, done: false })),
    });
  }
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
  updateProject(id, { quotes: p.quotes.filter((q) => q.id !== quoteId), ...(p.chosenQuoteId === quoteId ? { chosenQuoteId: undefined } : {}) });
}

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

export function removeProjectPhoto(id: string, photoId: string) {
  const p = data.projects[id];
  if (!p) return;
  updateProject(id, { photos: (p.photos ?? []).filter((x) => x.id !== photoId) });
}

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
  const idea: Idea = { id: uid(), text, createdAt: clock() };
  commit({ ...data, ideas: [idea, ...data.ideas] });
}

export function removeIdea(id: string) {
  commit({ ...data, ideas: data.ideas.filter((i) => i.id !== id), tombstones: { ...data.tombstones, [id]: clock() } });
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

export function replaceAll(next: AppData) {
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
  commit({ ...n, projects, tombstones, goalAt: now });
}

/* ---------- Ruimtes ---------- */

/** Hernoemt een ruimte bij alle projecten. Bestaat de nieuwe naam al, dan worden ze samengevoegd. */
export function renameRoom(from: string, to: string) {
  const name = to.trim();
  if (!name || name === from) return;
  for (const p of Object.values(data.projects)) if ((p.room || '') === from) updateProject(p.id, { room: name });
  commit({ ...data, rooms: addRoom(data.rooms.filter((r) => r !== from), name) });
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
  commit(emptyData());
}

/**
 * Back-up terugzetten terwijl jullie samen gebruiken: alleen aanvullen wat ontbreekt,
 * zodat nieuwer werk (ook van de ander) blijft staan. Geeft het aantal teruggezette projecten.
 */
export function restoreBackup(text: string): number | undefined {
  try {
    const parsed = JSON.parse(text) as AppData;
    if (parsed.version !== 1 || typeof parsed.projects !== 'object') return undefined;
    const backup = normalize(parsed);
    const missing = Object.values(backup.projects).filter((p) => !data.projects[p.id]);
    const ideas = backup.ideas.filter((i) => !data.ideas.some((x) => x.id === i.id));
    if (missing.length) restoreProjects(missing);
    if (ideas.length) {
      const tombstones = { ...data.tombstones };
      for (const i of ideas) delete tombstones[i.id];
      commit({ ...data, ideas: [...ideas, ...data.ideas], tombstones });
    }
    return missing.length;
  } catch {
    return undefined;
  }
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
