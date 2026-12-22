import type { AppData, Effort, Project, ProjectState, Variant } from './types';
import { getExperimental } from './flags';

/* ---------- Punten en huis-level ---------- */

export const EFFORT_POINTS: Record<Effort, number> = { S: 10, M: 30, L: 60, XL: 100 };
const IMPACT_MULT = [0.8, 0.9, 1, 1.1, 1.2];

/** Punten voor een moeite en impact. */
export function rawPoints(effort: Effort | undefined, impact: number | undefined): number {
  const base = EFFORT_POINTS[effort ?? 'M'];
  const mult = IMPACT_MULT[Math.min(5, Math.max(1, impact ?? 3)) - 1];
  return Math.round(base * mult);
}

/** Punten voor een project; telt de moeite en impact van de gekozen variant als die er zijn. */
export function pointsFor(p: Pick<Project, 'effort' | 'impact'> & Partial<Pick<Project, 'variants' | 'chosenVariantId'>>): number {
  return rawPoints(effortOf(p), impactOf(p));
}

/** Totaal aantal punten dat nodig is om level n te bereiken (level 1 = 0). */
export function levelThreshold(n: number): number {
  if (n <= 1) return 0;
  return Math.round(40 * Math.pow(n - 1, 1.6));
}

export interface LevelInfo {
  level: number;
  points: number;
  currentFloor: number;
  nextAt: number;
  toNext: number;
  progress: number; // 0..1 binnen het huidige level
}

export function levelFor(points: number): LevelInfo {
  let level = 1;
  while (levelThreshold(level + 1) <= points) level++;
  const currentFloor = levelThreshold(level);
  const nextAt = levelThreshold(level + 1);
  return {
    level,
    points,
    currentFloor,
    nextAt,
    toNext: nextAt - points,
    progress: (points - currentFloor) / (nextAt - currentFloor),
  };
}

/* ---------- Kosten ---------- */

export interface Range {
  min: number;
  max: number;
}

type WithVariants = Partial<Pick<Project, 'variants' | 'chosenVariantId'>>;

/** De gekozen variant, als die er is. */
export function chosenVariant(p: WithVariants) {
  return p.chosenVariantId ? p.variants?.find((v) => v.id === p.chosenVariantId) : undefined;
}

const hasOwnEstimate = (v: Variant) => v.effort != null || v.impact != null || v.costMin != null || v.costMax != null;

/** Moet er nog gekozen worden tussen varianten die elk een eigen inschatting hebben? */
export function pendingChoice(p: WithVariants): boolean {
  return !p.chosenVariantId && (p.variants?.length ?? 0) >= 2 && p.variants!.some(hasOwnEstimate);
}

function rangeOf(a: number | undefined, b: number | undefined): Range | undefined {
  if (a == null && b == null) return undefined;
  const min = a ?? b!;
  const max = b ?? a!;
  return { min: Math.min(min, max), max: Math.max(min, max) };
}

/** Inschatting van één variant: eigen waarden, aangevuld met die van het project. */
export function variantEstimate(p: Pick<Project, 'effort' | 'impact' | 'costMin' | 'costMax'>, v: Variant) {
  const ownCost = v.costMin != null || v.costMax != null;
  return {
    effort: v.effort ?? p.effort,
    impact: v.impact ?? p.impact,
    cost: ownCost ? rangeOf(v.costMin, v.costMax) : rangeOf(p.costMin, p.costMax),
  };
}

export const effortOf = (p: Pick<Project, 'effort'> & WithVariants) => chosenVariant(p)?.effort ?? p.effort;
export const impactOf = (p: Pick<Project, 'impact'> & WithVariants) => chosenVariant(p)?.impact ?? p.impact;

/** Bandbreedte van de punten zolang er nog gekozen moet worden. */
export function pointsRange(p: Project): Range | undefined {
  if (!pendingChoice(p)) return undefined;
  const pts = p.variants.map((v) => { const e = variantEstimate(p, v); return rawPoints(e.effort, e.impact); });
  return { min: Math.min(...pts), max: Math.max(...pts) };
}

/**
 * Schatting van een project. Heeft de gekozen variant een eigen prijs, dan telt die.
 * Moet er nog gekozen worden, dan loopt de schatting van de goedkoopste tot de duurste variant.
 */
export function estimate(p: Project): Range | undefined {
  const v = chosenVariant(p);
  if (v && (v.costMin != null || v.costMax != null)) return rangeOf(v.costMin, v.costMax);
  if (pendingChoice(p)) {
    const costs = p.variants.map((x) => variantEstimate(p, x).cost).filter((r): r is Range => !!r);
    if (costs.length) return { min: Math.min(...costs.map((r) => r.min)), max: Math.max(...costs.map((r) => r.max)) };
  }
  return rangeOf(p.costMin, p.costMax);
}

/** De offerte waarvoor jullie kozen. */
export function chosenQuote(p: Pick<Project, 'quotes' | 'chosenQuoteId'>) {
  return p.chosenQuoteId ? p.quotes.find((q) => q.id === p.chosenQuoteId) : undefined;
}

/**
 * Wat een project kost: werkelijk betaald als klaar, anders de gekozen offerte, anders de schatting.
 * Is er al meer betaald dan verwacht terwijl het nog bezig is, dan telt wat er betaald is.
 */
export function expectedCost(p: Project): Range | undefined {
  const paid = p.actualCost;
  if (p.status === 'klaar' && paid != null) return { min: paid, max: paid };
  const q = chosenQuote(p);
  const r = q ? { min: q.amount, max: q.amount } : estimate(p);
  if (p.status !== 'bezig' || paid == null) return r;
  return r ? { min: Math.max(r.min, paid), max: Math.max(r.max, paid) } : { min: paid, max: paid };
}

/** Wat je hebt betaald: werkelijk bedrag, anders de gekozen offerte. */
export function paidFor(p: Project): number | undefined {
  return p.actualCost ?? chosenQuote(p)?.amount;
}

export interface BudgetInfo {
  year: number;
  budget?: number;
  /** afgerond dit jaar */
  spent: number;
  spentIds: string[];
  /** afgerond dit jaar, maar zonder bedrag */
  unknownIds: string[];
  /** projecten die nu bezig zijn */
  planned?: Range;
  plannedIds: string[];
  /** wat er nog over is (budget − betaald − bezig, met de duurste inschatting) */
  left?: number;
  /** projecten die je nu kunt doen en die nog in het budget passen */
  fits: string[];
}

export function budgetInfo(data: AppData, d: Derived, year = new Date().getFullYear()): BudgetInfo {
  const projects = Object.values(data.projects);
  const thisYear = (t?: number) => !!t && new Date(t).getFullYear() === year;
  const done = projects.filter((p) => !isRecurring(p) && p.status === 'klaar' && thisYear(p.completedAt));
  // onderhoud: alle keren van dit jaar bij elkaar
  const maint = projects.filter((p) => isRecurring(p) && (p.log ?? []).some((e) => thisYear(e.doneAt)));
  const maintPaid = (p: Project) => { const es = (p.log ?? []).filter((e) => thisYear(e.doneAt) && e.cost != null); return es.length ? es.reduce((s, e) => s + e.cost!, 0) : undefined; };
  const spentIds = [...done.filter((p) => paidFor(p) != null), ...maint.filter((p) => maintPaid(p) != null)].map((p) => p.id);
  const unknownIds = [...done.filter((p) => paidFor(p) == null), ...maint.filter((p) => maintPaid(p) == null)].map((p) => p.id);
  const spent = spentIds.reduce((s, id) => { const p = data.projects[id]; return s + (isRecurring(p) ? maintPaid(p)! : paidFor(p)!); }, 0);
  const busy = projects.filter((p) => d.state[p.id] === 'bezig');
  const planned = sumRanges(busy.map(expectedCost));
  const budget = data.budgets?.[year];
  const left = budget != null ? budget - spent - (planned?.max ?? 0) : undefined;
  const fits = left == null ? [] : projects
    .filter((p) => d.state[p.id] === 'beschikbaar')
    .filter((p) => { const c = expectedCost(p); return c != null && c.max <= left; })
    .sort((a, b) => bestScore(b, d, data.projects) - bestScore(a, d, data.projects))
    .map((p) => p.id);
  return { year, budget, spent, spentIds, unknownIds, planned, plannedIds: busy.map((p) => p.id), left, fits };
}

/** Wat je dit jaar aan dit project betaalde (onderhoud: alle keren samen). */
export function paidThisYear(p: Project, year = new Date().getFullYear()): number | undefined {
  if (!isRecurring(p)) return paidFor(p);
  const es = (p.log ?? []).filter((e) => new Date(e.doneAt).getFullYear() === year && e.cost != null);
  return es.length ? es.reduce((s, e) => s + e.cost!, 0) : undefined;
}

/* ---------- Terugkerend onderhoud ---------- */

export const isRecurring = (p: Pick<Project, 'repeatMonths'>) => !!p.repeatMonths && p.repeatMonths > 0;

export function addMonths(t: number, months: number): number {
  const d = new Date(t);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

export function repeatLabel(months?: number): string {
  if (!months) return '';
  if (months === 1) return 'elke maand';
  if (months === 3) return 'elk kwartaal';
  if (months === 6) return 'elk halfjaar';
  if (months === 12) return 'elk jaar';
  if (months % 12 === 0) return `elke ${months / 12} jaar`;
  return `elke ${months} maanden`;
}

/** "over 3 maanden", "volgende week", "deze maand"… */
export function dueText(dueAt: number, now = Date.now()): string {
  const days = Math.round((dueAt - now) / 86_400_000);
  if (days <= 0) return 'nu aan de beurt';
  if (days < 7) return days === 1 ? 'morgen' : `over ${days} dagen`;
  if (days < 31) { const w = Math.round(days / 7); return w === 1 ? 'volgende week' : `over ${w} weken`; }
  const m = Math.round(days / 30.4);
  if (m < 12) return m === 1 ? 'volgende maand' : `over ${m} maanden`;
  return new Date(dueAt).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
}

export function sumRanges(rs: (Range | undefined)[]): Range | undefined {
  let any = false;
  let min = 0;
  let max = 0;
  for (const r of rs) {
    if (!r) continue;
    any = true;
    min += r.min;
    max += r.max;
  }
  return any ? { min, max } : undefined;
}

/* ---------- Afhankelijkheden ---------- */

export interface Traject {
  id: string;
  name: string;
  ids: string[]; // gesorteerd op stap, zonder afgevallen projecten
  /** experimenteel: ook de afgevallen projecten, voor de boomweergave */
  all: string[];
  steps: number; // aantal stappen (diepte)
  currentStep: number; // eerste stap die nog niet klaar is
  done: number;
  remaining: Range | undefined;
}

/** Experimenteel: keuzepunten, waar je het een óf het ander doet. */
export interface Alternatives {
  /** id → eerste project van zijn keuzepunt (of zichzelf) */
  rootOf: Record<string, string>;
  /** eerste project → alle alternatieven; alleen keuzepunten met 2 of meer */
  members: Record<string, string[]>;
  chosen: Record<string, string | undefined>;
  /** niet gekozen, of hoort bij een tak die daardoor afviel */
  dead: Set<string>;
}

export interface Derived {
  state: Record<string, ProjectState>;
  depth: Record<string, number>; // stap binnen traject, 1-based
  trajectOf: Record<string, string | undefined>;
  trajecten: Traject[];
  losse: string[];
  dependents: Record<string, string[]>;
  /** aantal projecten dat open gaat zodra dit project klaar is */
  unlocks: Record<string, string[]>;
  route: Set<string>; // nog-niet-klare projecten op weg naar het doel (incl. doel)
  /** alle stappen naar het doel (ook klare), op volgorde; doel als laatste */
  routeSteps: string[];
  routeCost: Range | undefined;
  points: number;
  level: LevelInfo;
  alt: Alternatives;
}

function validDeps(p: Project, projects: Record<string, Project>) {
  return p.deps.filter((d) => d.id !== p.id && projects[d.id]);
}

export function stateOf(p: Project, projects: Record<string, Project>): ProjectState {
  if (p.status === 'klaar') return 'klaar';
  const blocked = validDeps(p, projects).some((d) => d.kind === 'hard' && projects[d.id].status !== 'klaar');
  if (blocked) return 'op_slot';
  return p.status === 'bezig' ? 'bezig' : 'beschikbaar';
}

/** Zou "project wacht op dep" een rondje maken? */
export function wouldCreateCycle(projects: Record<string, Project>, projectId: string, depId: string): boolean {
  if (projectId === depId) return true;
  // rondje als dep (indirect) al op project wacht
  const seen = new Set<string>();
  const stack = [depId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === projectId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const p = projects[cur];
    if (p) for (const d of p.deps) stack.push(d.id);
  }
  return false;
}

function mostCommon(values: string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | undefined;
  let n = 0;
  for (const [k, c] of counts) if (c > n) { best = k; n = c; }
  return best;
}

/**
 * Alles wat uit de projecten volgt. Met `exp` uit (de stabiele werking) worden keuzepunten
 * genegeerd en gedraagt alles zich precies als voorheen.
 */
export function derive(data: AppData, exp = getExperimental()): Derived {
  const { projects } = data;
  const ids = Object.keys(projects);

  // keuzepunten: elk alternatief wijst naar het eerste project van zijn keuzepunt
  const rootOf: Record<string, string> = {};
  for (const id of ids) {
    let r = id;
    if (exp) for (let k = 0; k < 5; k++) { const a = projects[r].alternativeOf; if (!a || a === r || !projects[a]) break; r = a; }
    rootOf[id] = r;
  }
  const members: Record<string, string[]> = {};
  for (const id of ids) (members[rootOf[id]] ??= []).push(id);
  for (const r of Object.keys(members)) {
    if (members[r].length < 2) delete members[r];
    else members[r].sort((a, b) => Number(b === r) - Number(a === r) || projects[a].createdAt - projects[b].createdAt);
  }
  const chosen: Record<string, string | undefined> = {};
  const rejected = new Set<string>();
  for (const [r, m] of Object.entries(members)) {
    const explicit = projects[r].altChosenId;
    const c = explicit && m.includes(explicit) ? explicit : m.find((i) => projects[i].status === 'klaar') ?? m.find((i) => projects[i].status === 'bezig');
    chosen[r] = c;
    if (c) for (const i of m) if (i !== c && projects[i].status === 'open') rejected.add(i);
  }
  // afgevallen: niet gekozen, of moet wachten op iets dat afviel zonder dat een alternatief het overneemt
  const deadMemo: Record<string, boolean> = {};
  const visiting = new Set<string>();
  const isDead = (id: string): boolean => {
    if (deadMemo[id] != null) return deadMemo[id];
    if (rejected.has(id)) return (deadMemo[id] = true);
    if (projects[id].status !== 'open' || visiting.has(id)) return false;
    visiting.add(id);
    const byGroup = new Map<string, boolean[]>();
    for (const d of validDeps(projects[id], projects)) {
      if (d.kind !== 'hard') continue;
      const g = rootOf[d.id];
      byGroup.set(g, [...(byGroup.get(g) ?? []), isDead(d.id)]);
    }
    visiting.delete(id);
    return (deadMemo[id] = [...byGroup.values()].some((list) => list.every(Boolean)));
  };
  const dead = new Set(ids.filter(isDead));

  // 'moet eerst' is gelukt als van elke groep alternatieven er één klaar is (afgevallen telt niet mee)
  const hardOk = (id: string, assumeDone?: string) => {
    const byGroup = new Map<string, string[]>();
    for (const d of validDeps(projects[id], projects)) {
      if (d.kind !== 'hard' || dead.has(d.id)) continue;
      const g = rootOf[d.id];
      byGroup.set(g, [...(byGroup.get(g) ?? []), d.id]);
    }
    return [...byGroup.values()].every((list) => list.some((i) => i === assumeDone || projects[i].status === 'klaar'));
  };

  const state: Record<string, ProjectState> = {};
  const dependents: Record<string, string[]> = {};
  for (const id of ids) dependents[id] = [];
  for (const id of ids) {
    const p = projects[id];
    state[id] = p.status === 'klaar' ? 'klaar' : dead.has(id) ? 'afgevallen' : !hardOk(id) ? 'op_slot' : p.status === 'bezig' ? 'bezig' : 'beschikbaar';
    for (const d of validDeps(p, projects)) dependents[d.id].push(id);
  }

  // diepte = langste pad vanaf een begin-project (rondjes worden genegeerd); alternatieven staan op dezelfde stap
  const depIdsFor = (id: string) => (members[rootOf[id]] ?? [id])
    .flatMap((m) => validDeps(projects[m], projects).map((d) => d.id))
    .filter((x) => rootOf[x] !== rootOf[id]);
  const depth: Record<string, number> = {};
  const inDepth = new Set<string>();
  const depthOf = (id: string): number => {
    if (depth[id] != null) return depth[id];
    if (inDepth.has(id)) return 1;
    inDepth.add(id);
    const deps = depIdsFor(id);
    const d = deps.length ? 1 + Math.max(...deps.map(depthOf)) : 1;
    inDepth.delete(id);
    depth[id] = d;
    return d;
  };
  ids.forEach(depthOf);

  // trajecten = samenhangende groepen (ongericht); alternatieven horen bij elkaar
  const comp: Record<string, number> = {};
  const groups: string[][] = [];
  // onderhoud staat los van trajecten: het komt telkens terug en heeft zijn eigen plek
  for (const id of ids) {
    if (comp[id] != null || isRecurring(projects[id])) continue;
    const g: string[] = [];
    const stack = [id];
    comp[id] = groups.length;
    while (stack.length) {
      const cur = stack.pop()!;
      g.push(cur);
      const nb = [...validDeps(projects[cur], projects).map((d) => d.id), ...dependents[cur], ...(members[rootOf[cur]] ?? [])];
      for (const n of nb) if (comp[n] == null && !isRecurring(projects[n])) { comp[n] = groups.length; stack.push(n); }
    }
    groups.push(g);
  }

  // nog te betalen: bij een keuzepunt zonder keuze tel je één alternatief, dus van het goedkoopste tot het duurste
  const openCost = (open: string[]) => {
    const singles: (Range | undefined)[] = [];
    const choices = new Map<string, Range[]>();
    for (const i of open) {
      const r = rootOf[i];
      const e = expectedCost(projects[i]);
      if (members[r] && !chosen[r]) { if (e) choices.set(r, [...(choices.get(r) ?? []), e]); }
      else singles.push(e);
    }
    for (const rs of choices.values()) singles.push({ min: Math.min(...rs.map((x) => x.min)), max: Math.max(...rs.map((x) => x.max)) });
    return sumRanges(singles);
  };

  const trajectOf: Record<string, string | undefined> = {};
  const trajecten: Traject[] = [];
  const losse: string[] = [];
  const usedNames = new Map<string, number>();
  for (const g of groups) {
    if (g.length === 1) { losse.push(g[0]); continue; }
    const all = [...g].sort((a, b) => depth[a] - depth[b] || projects[a].title.localeCompare(projects[b].title, 'nl'));
    const sorted = all.filter((i) => !dead.has(i));
    const live = sorted.length ? sorted : all;
    const room = mostCommon(g.map((i) => projects[i].room)) ?? 'Project';
    const base = `${room}-traject`;
    const n = (usedNames.get(base) ?? 0) + 1;
    usedNames.set(base, n);
    const name = n > 1 ? `${base} ${n}` : base;
    const steps = Math.max(...live.map((i) => depth[i]));
    const open = live.filter((i) => projects[i].status !== 'klaar');
    const currentStep = open.length ? Math.min(...open.map((i) => depth[i])) : steps;
    const t: Traject = {
      id: all[0],
      name,
      ids: live,
      all,
      steps,
      currentStep,
      done: live.length - open.length,
      remaining: openCost(open),
    };
    trajecten.push(t);
    for (const i of g) trajectOf[i] = t.id;
  }
  trajecten.sort((a, b) => {
    const aDone = a.done === a.ids.length ? 1 : 0;
    const bDone = b.done === b.ids.length ? 1 : 0;
    return aDone - bDone || a.name.localeCompare(b.name, 'nl');
  });
  losse.sort((a, b) => projects[a].title.localeCompare(projects[b].title, 'nl'));

  // wat gaat er open als dit project klaar is?
  const unlocks: Record<string, string[]> = {};
  for (const id of ids) {
    unlocks[id] = projects[id].status === 'klaar' ? [] : dependents[id].filter((dep) =>
      state[dep] === 'op_slot' && validDeps(projects[dep], projects).some((d) => d.kind === 'hard' && d.id === id) && hardOk(dep, id));
  }

  // route naar doel (afgevallen takken tellen niet mee)
  const route = new Set<string>();
  const goal = data.goalId && projects[data.goalId] ? data.goalId : undefined;
  if (goal) {
    const stack = [goal];
    while (stack.length) {
      const cur = stack.pop()!;
      if (route.has(cur) || projects[cur].status === 'klaar' || (cur !== goal && dead.has(cur))) continue;
      route.add(cur);
      for (const d of validDeps(projects[cur], projects)) stack.push(d.id);
    }
  }
  const routeAll = new Set<string>();
  if (goal) {
    const stack = [goal];
    while (stack.length) {
      const cur = stack.pop()!;
      if (routeAll.has(cur) || (cur !== goal && dead.has(cur))) continue;
      routeAll.add(cur);
      for (const d of validDeps(projects[cur], projects)) stack.push(d.id);
    }
  }
  const routeSteps = [...routeAll].sort((a, b) =>
    (a === goal ? 1 : 0) - (b === goal ? 1 : 0) ||
    Number(projects[b].status === 'klaar') - Number(projects[a].status === 'klaar') ||
    depth[a] - depth[b] || projects[a].title.localeCompare(projects[b].title, 'nl'));
  const routeCost = openCost([...route]);

  // onderhoud levert elke keer punten op
  const points = ids.reduce((s, i) => {
    const p = projects[i];
    if (isRecurring(p)) return s + pointsFor(p) * (p.log?.length ?? 0);
    return p.status === 'klaar' ? s + pointsFor(p) : s;
  }, 0);

  return { state, depth, trajectOf, trajecten, losse, dependents, unlocks, route, routeSteps, routeCost, points, level: levelFor(points), alt: { rootOf, members, chosen, dead } };
}

/** Sortering voor "Beste keuze eerst" op het Nu-scherm. */
export function bestScore(p: Project, d: Derived, projects: Record<string, Project>): number {
  const effortIdx = { S: 0, M: 1, L: 2, XL: 3 }[effortOf(p) ?? 'M'];
  const softOpen = p.deps.filter((x) => x.kind === 'soft' && projects[x.id] && projects[x.id].status !== 'klaar').length;
  return (impactOf(p) ?? 3) * 2 - effortIdx * 1.2 + d.unlocks[p.id].length * 1.5 + (d.route.has(p.id) ? 3 : 0) - softOpen * 2;
}

/** Aantal projecten dat je echt gaat doen: bij een keuzepunt waarin je nog moet kiezen telt er één. */
const countSteps = (ids: string[], d: Derived) => new Set(ids.map((i) => { const r = d.alt.rootOf[i]; return d.alt.members[r] && !d.alt.chosen[r] ? r : i; })).size;

/**
 * Waar een project op wacht, in groepjes: van elk groepje moet er één klaar zijn (alternatieven van een keuzepunt).
 * Wat al gelukt is of afviel, staat er niet bij.
 */
export function waitingFor(p: Project, projects: Record<string, Project>, d: Derived): string[][] {
  const groups = new Map<string, string[]>();
  for (const x of p.deps) {
    if (x.kind !== 'hard' || x.id === p.id || !projects[x.id] || d.alt.dead.has(x.id)) continue;
    const root = d.alt.rootOf[x.id];
    groups.set(root, [...(groups.get(root) ?? []), x.id]);
  }
  return [...groups.values()].filter((g) => !g.some((i) => projects[i].status === 'klaar'));
}

/** "Leidingwerk en Tegels of Beton", voor in een zin. */
export const waitingText = (groups: string[][], projects: Record<string, Project>) => groups.map((g) => g.map((i) => nameWithRoom(projects[i])).join(' of ')).join(' en ');

/**
 * Het beste om nu te doen: waar je al mee bezig bent, anders wat niet liever op iets anders wacht,
 * en daarna wat het meeste oplevert voor het minste werk (dezelfde telling als 'Beste keuze eerst' op Nu).
 */
export function nextStep(ids: string[], data: AppData, d: Derived): string | undefined {
  const { projects } = data;
  const busy = (id: string) => Number(d.state[id] === 'bezig');
  const rather = (id: string) => Number(projects[id].deps.some((x) => x.kind === 'soft' && projects[x.id] && projects[x.id].status !== 'klaar' && !d.alt.dead.has(x.id)));
  return ids.filter((i) => d.state[i] === 'beschikbaar' || d.state[i] === 'bezig')
    .sort((a, b) => busy(b) - busy(a) || rather(a) - rather(b) || bestScore(projects[b], d, projects) - bestScore(projects[a], d, projects))[0];
}

/** Hoort dit project bij een keuzepunt waarin je nog moet kiezen? Dan alle opties die nu kunnen. */
export function openChoice(id: string | undefined, d: Derived): string[] | undefined {
  if (!id || d.state[id] !== 'beschikbaar' || d.alt.chosen[d.alt.rootOf[id]]) return undefined;
  const options = d.alt.members[d.alt.rootOf[id]]?.filter((m) => d.state[m] === 'beschikbaar');
  return options && options.length > 1 ? options : undefined;
}

/** De volgende stap in woorden: Bezig, Kies of Volgende. `room` = ruimte die al duidelijk is. */
export function nextInWords(nextId: string, data: AppData, d: Derived, room?: string): { word: string; name: string } {
  const name = (id: string) => (data.projects[id].room === room ? data.projects[id].title : nameWithRoom(data.projects[id]));
  const choice = openChoice(nextId, d);
  if (choice) return { word: 'Kies', name: choice.map(name).join(' of ') };
  return { word: d.state[nextId] === 'bezig' ? 'Bezig' : 'Volgende', name: name(nextId) };
}

/** Waar je staat op weg naar je doel. Leeg zonder doel, of als het doel al klaar is of afviel. */
export function goalInfo(data: AppData, d: Derived) {
  const goal = data.goalId ? data.projects[data.goalId] : undefined;
  if (!goal || goal.status === 'klaar' || d.state[goal.id] === 'afgevallen') return undefined;
  return {
    goal,
    nextId: nextStep(d.routeSteps, data, d),
    left: countSteps([...d.route], d),
    total: countSteps(d.routeSteps, d),
    done: d.routeSteps.filter((i) => data.projects[i].status === 'klaar').length,
  };
}

/* ---------- Hoeveel tijd kost het? ---------- */

export type TimeSlot = 'middag' | 'weekend' | 'langer';
const slotFor = (e: Effort | undefined): TimeSlot | undefined => (!e ? undefined : e === 'S' ? 'middag' : e === 'M' ? 'weekend' : 'langer');

/** In welke tijd past dit project? Moet er nog een variant gekozen worden, dan tellen ze allemaal. Leeg = moeite niet ingevuld. */
export function timeSlots(p: Project): TimeSlot[] {
  const efforts = pendingChoice(p) ? p.variants.map((v) => variantEstimate(p, v).effort) : [effortOf(p)];
  return [...new Set(efforts.map(slotFor).filter((s): s is TimeSlot => !!s))];
}

/* ---------- Opmaak ---------- */

const eur = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 });

export function formatEuro(n: number): string {
  return eur.format(n).replace(/ /g, ' ');
}

export function formatRange(r: Range | undefined): string {
  if (!r) return '';
  // vaste spaties en een onzichtbaar koppelteken na het streepje, zodat een bedrag nooit halverwege afbreekt
  const text = r.min === r.max ? formatEuro(r.min) : `${formatEuro(r.min)} – ${num.format(r.max)}`;
  return text.replace(/ /g, '\u00a0').replace('–', '–\u2060');
}

/* ---------- Ruimte bij de naam ---------- */

/** Zit de ruimte al in de naam ("Badkamer betegelen")? Dan hoeft hij er niet nog eens bij. */
export function roomInTitle(p: Pick<Project, 'title' | 'room'>): boolean {
  const words = (p.room || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
  if (!words.length) return true;
  const t = p.title.toLowerCase();
  return words.some((w) => t.includes(w));
}

/** De ruimte, maar alleen als die niet al in de naam staat. Voor de grijze regel onder een naam. */
export function roomOf(p: Pick<Project, 'title' | 'room'>): string {
  return roomInTitle(p) ? '' : p.room;
}

/** Naam met ruimte, voor in een zin: "Wrappen (keuken)". */
export function nameWithRoom(p: Pick<Project, 'title' | 'room'>): string {
  return roomInTitle(p) ? p.title : `${p.title} (${p.room.toLowerCase()})`;
}

/* ---------- Wie doet wat ---------- */

/** Namen die in het huis voorkomen: jijzelf en wie er iets aanpaste of oppakte. */
export function peopleOf(data: AppData, me: string): string[] {
  const names = new Set<string>();
  if (me) names.add(me);
  for (const p of Object.values(data.projects)) for (const n of [p.who, p.updatedBy, p.completedBy]) if (n && n !== 'Samen') names.add(n);
  return [...names];
}

/** 'Jij', de naam van de ander, of 'Samen'. */
export function whoLabel(who: string | undefined, me: string): string {
  if (!who) return '';
  return who === me ? 'Jij' : who;
}

/** Hoort dit project bij 'Voor mij'? Van jou, samen, of nog van niemand. */
export function isForMe(p: Pick<Project, 'who'>, me: string): boolean {
  return !p.who || p.who === 'Samen' || p.who === me;
}

/** Veelvoorkomend onderhoud, met één tik toe te voegen. */
export const MAINTENANCE = [
  { title: 'Cv-ketel onderhoud', months: 12, room: 'Heel het huis', doer: 'vakman' as const, icon: 'Heater' },
  { title: 'Rookmelders testen', months: 6, room: 'Heel het huis', icon: 'AlarmSmoke' },
  { title: 'Dakgoten schoonmaken', months: 12, room: 'Heel het huis', icon: 'CloudRain' },
  { title: 'Kitranden nakijken', months: 12, room: 'Badkamer', icon: 'Droplets' },
  { title: 'Ventilatieroosters schoonmaken', months: 6, room: 'Heel het huis', icon: 'Fan' },
  { title: 'Afvoeren ontstoppen', months: 6, room: 'Keuken', icon: 'Waves' },
  { title: 'Schoorsteen vegen', months: 12, room: 'Woonkamer', doer: 'vakman' as const, icon: 'FlameKindling' },
];

