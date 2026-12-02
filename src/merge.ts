import type { AppData, Idea, Project } from './types';

/**
 * Samenvoegen van twee versies van het huis (deze telefoon en de gedeelde opslag).
 * Per project wint per veld de nieuwste wijziging. Vinkt de een een stap af terwijl
 * de ander een offerte toevoegt, dan blijven dus allebei bewaard.
 */

const SKIP = new Set(['id', 'fieldTimes', 'updatedAt']);
const timeOf = (p: Project, field: string) => p.fieldTimes?.[field] ?? p.updatedAt ?? 0;

export function mergeProject(a: Project, b: Project): Project {
  const keys = new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(a.fieldTimes ?? {}), ...Object.keys(b.fieldTimes ?? {})]);
  const out: Record<string, unknown> = { id: a.id };
  const times: Record<string, number> = {};
  for (const k of keys) {
    if (SKIP.has(k)) continue;
    const ta = timeOf(a, k);
    const tb = timeOf(b, k);
    const value = tb > ta ? (b as unknown as Record<string, unknown>)[k] : (a as unknown as Record<string, unknown>)[k];
    if (value !== undefined) out[k] = value;
    times[k] = Math.max(ta, tb);
  }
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

  const ideaMap = new Map<string, Idea>();
  for (const i of [...(remote.ideas ?? []), ...local.ideas]) if (!tombstones[i.id]) ideaMap.set(i.id, i);
  const ideas = [...ideaMap.values()].sort((x, y) => y.createdAt - x.createdAt);

  const remoteGoalNewer = (remote.goalAt ?? 0) > (local.goalAt ?? 0);
  const goalId = remoteGoalNewer ? remote.goalId : local.goalId;

  return {
    version: 1,
    projects,
    goalId: goalId && projects[goalId] ? goalId : undefined,
    goalAt: Math.max(local.goalAt ?? 0, remote.goalAt ?? 0) || undefined,
    rooms: [...new Set([...(local.rooms ?? []), ...(remote.rooms ?? [])])],
    ideas,
    tombstones,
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
