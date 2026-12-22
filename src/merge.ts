import type { AppData, Idea, Project } from './types';

/**
 * Samenvoegen van twee versies van het huis (deze telefoon en de gedeelde opslag).
 * Per project wint per veld de nieuwste wijziging. Vinkt de een een stap af terwijl
 * de ander een offerte toevoegt, dan blijven dus allebei bewaard.
 */

const SKIP = new Set(['id', 'fieldTimes', 'updatedAt', 'removed']);
/** Lijstjes die per stuk worden samengevoegd, zodat twee mensen tegelijk verschillende stappen kunnen afvinken. */
export const LIST_KEYS = ['steps', 'quotes', 'variants', 'photos', 'log'] as const;
const LISTS = new Set<string>(LIST_KEYS);
/**
 * Wanneer een veld voor het laatst veranderde. Staat er geen tijd bij, dan is het sinds het aanmaken niet
 * aangeraakt (en wint dus elke wijziging van de ander). Oude gegevens zonder tijden: die van het hele project.
 */
const timeOf = (p: Project, field: string) => p.fieldTimes?.[field] ?? (p.fieldTimes ? p.createdAt : p.updatedAt) ?? 0;

type Item = { id: string; at?: number };

function mergeList(a: Project, b: Project, key: string, removed: Record<string, number>): Item[] | undefined {
  const la = (a as unknown as Record<string, Item[] | undefined>)[key];
  const lb = (b as unknown as Record<string, Item[] | undefined>)[key];
  if (!la && !lb) return undefined;
  const ta = timeOf(a, key);
  const tb = timeOf(b, key);
  // zonder eigen tijd is een stuk nooit apart gewijzigd: ouder dan elke gestempelde versie.
  // Hebben beide kanten geen tijd (oude gegevens), dan telt de tijd van de hele lijst.
  const pick = new Map<string, { it: Item; t: number }>();
  const other = new Map((lb ?? []).map((it) => [it.id, it]));
  for (const it of la ?? []) {
    const o = other.get(it.id);
    pick.set(it.id, { it, t: it.at ?? (o && o.at == null ? ta : 0) });
  }
  for (const it of lb ?? []) {
    const cur = pick.get(it.id);
    const t = it.at ?? (cur && cur.it.at == null ? tb : 0);
    if (!cur || t > cur.t) pick.set(it.id, { it, t });
  }
  // volgorde: die van de kant die het laatst aan de lijst werkte, nieuwe stukken van de ander erachter
  const [first, second] = tb > ta ? [lb ?? [], la ?? []] : [la ?? [], lb ?? []];
  const order = [...first.map((x) => x.id), ...second.map((x) => x.id).filter((id) => !first.some((x) => x.id === id))];
  return order.filter((id) => !(removed[id] != null && removed[id] >= pick.get(id)!.t)).map((id) => pick.get(id)!.it);
}

export function mergeProject(a: Project, b: Project): Project {
  const keys = new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(a.fieldTimes ?? {}), ...Object.keys(b.fieldTimes ?? {})]);
  const out: Record<string, unknown> = { id: a.id };
  const times: Record<string, number> = {};
  const removed: Record<string, number> = { ...(a.removed ?? {}) };
  for (const [k, t] of Object.entries(b.removed ?? {})) removed[k] = Math.max(t, removed[k] ?? 0);
  for (const k of keys) {
    if (SKIP.has(k)) continue;
    const ta = timeOf(a, k);
    const tb = timeOf(b, k);
    times[k] = Math.max(ta, tb);
    if (LISTS.has(k)) { const list = mergeList(a, b, k, removed); if (list) out[k] = list; continue; }
    const value = tb > ta ? (b as unknown as Record<string, unknown>)[k] : (a as unknown as Record<string, unknown>)[k];
    if (value !== undefined) out[k] = value;
  }
  if (Object.keys(removed).length) out.removed = removed;
  out.fieldTimes = times;
  out.updatedAt = Math.max(a.updatedAt ?? 0, b.updatedAt ?? 0);
  return out as unknown as Project;
}

export function mergeData(local: AppData, remote: AppData | undefined): AppData {
  if (!remote) return local;
  const tombstones: Record<string, number> = { ...(remote.tombstones ?? {}) };
  for (const [id, t] of Object.entries(local.tombstones ?? {})) tombstones[id] = Math.max(t, tombstones[id] ?? 0);

  const projects: Record<string, Project> = {};
  const ids = new Set([...Object.keys(local.projects), ...Object.keys(remote.projects ?? {})]);
  for (const id of ids) {
    const a = local.projects[id];
    const b = remote.projects?.[id];
    // ook als het project maar aan één kant bestaat, zodat de tijden altijd volledig zijn
    const merged = mergeProject((a ?? b)!, (b ?? a)!);
    // verwijderd, tenzij iemand er daarna nog aan heeft gewerkt
    if (tombstones[id] && tombstones[id] >= (merged.updatedAt ?? 0)) continue;
    projects[id] = merged;
  }

  // per idee wint de nieuwste tekst; verwijderd blijft verwijderd, tenzij het daarna is hersteld of aangepast
  const ideaMap = new Map<string, Idea>();
  for (const i of [...(remote.ideas ?? []), ...local.ideas]) {
    if (tombstones[i.id] && tombstones[i.id] >= (i.at ?? 0)) continue;
    const cur = ideaMap.get(i.id);
    if (!cur || (i.at ?? 0) >= (cur.at ?? 0)) ideaMap.set(i.id, i);
  }
  const ideas = [...ideaMap.values()].sort((x, y) => y.createdAt - x.createdAt);

  const remoteGoalNewer = (remote.goalAt ?? 0) > (local.goalAt ?? 0);
  const goalId = remoteGoalNewer ? remote.goalId : local.goalId;
  const roomsLocal = local.roomsAt ?? 0;
  const roomsRemote = remote.roomsAt ?? 0;
  const remoteBudgetNewer = (remote.budgetsAt ?? 0) > (local.budgetsAt ?? 0);

  return {
    version: 1,
    projects,
    goalId: goalId && projects[goalId] ? goalId : undefined,
    goalAt: Math.max(local.goalAt ?? 0, remote.goalAt ?? 0) || undefined,
    // de nieuwste lijst wint, anders komt een hernoemde ruimte onder zijn oude naam terug
    rooms: roomsLocal === roomsRemote ? [...new Set([...(local.rooms ?? []), ...(remote.rooms ?? [])])] : (roomsLocal > roomsRemote ? local.rooms : remote.rooms) ?? [],
    roomsAt: Math.max(roomsLocal, roomsRemote) || undefined,
    ideas,
    tombstones,
    budgets: remoteBudgetNewer ? remote.budgets : local.budgets,
    budgetsAt: Math.max(local.budgetsAt ?? 0, remote.budgetsAt ?? 0) || undefined,
    lastUnlock: local.lastUnlock,
  };
}

/** JSON met vaste sleutelvolgorde, zodat dezelfde inhoud altijd dezelfde tekst oplevert. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(v).sort()) sorted[key] = (v as Record<string, unknown>)[key];
      return sorted;
    }
    return v;
  });
}

/** Wat er gedeeld wordt: alles behalve meldingen die alleen voor deze telefoon zijn. */
export function toShared(d: AppData): AppData {
  const { lastUnlock: _ignored, ...rest } = d;
  return rest as AppData;
}
