import { useLayoutEffect, useRef, useState } from 'react';
import { effortOf, estimate, formatRange, impactOf, nameWithRoom, pendingChoice, roomOf, variantEstimate, type Derived, type Traject } from '../logic';
import { setHideDone, useData, useDerived, useHideDone } from '../store';
import type { AppData, Effort } from '../types';
import { letter } from './Variants';
import { useExperimental } from '../flags';
import { Icon, ProjectIcon, ScreenShell, STATE_LABEL, toast } from '../ui';
import type { Nav } from '../App';

/** Eén korte regel onder een project, met de vaste woorden Kan nu · Bezig · Wacht · Klaar. */
export function subFor(id: string, data: AppData, d: Derived): string {
  const p = data.projects[id];
  const s = d.state[id];
  const group = d.alt.members[d.alt.rootOf[id]];
  const chosen = d.alt.chosen[d.alt.rootOf[id]];
  if (s === 'afgevallen') return group && chosen && chosen !== id ? `Afgevallen · je koos ${nameWithRoom(data.projects[chosen])}` : 'Afgevallen · hoort bij een keuze die je niet maakte';
  if (s === 'beschikbaar' && group && !chosen) return `Kan nu · of ${group.filter((m) => m !== id).map((m) => nameWithRoom(data.projects[m])).join(' of ')}`;
  if (s === 'klaar') return ['Klaar', p.actualCost != null ? formatRange({ min: p.actualCost, max: p.actualCost }) : ''].filter(Boolean).join(' · ');
  if (s === 'op_slot') {
    const waiting = p.deps.filter((x) => x.kind === 'hard' && data.projects[x.id] && data.projects[x.id].status !== 'klaar');
    return `Wacht op ${waiting.map((x) => nameWithRoom(data.projects[x.id])).join(' en ')}`;
  }
  if (s === 'bezig') {
    const done = p.steps.filter((x) => x.done).length;
    return p.steps.length ? `Bezig · ${done} van ${p.steps.length} stappen` : 'Bezig';
  }
  const softOpen = p.deps.filter((x) => x.kind === 'soft' && data.projects[x.id] && data.projects[x.id].status !== 'klaar');
  if (softOpen.length) return `Kan nu · liefst na ${softOpen.map((x) => nameWithRoom(data.projects[x.id])).join(' en ')}`;
  return [STATE_LABEL[s], formatRange(estimate(p))].filter(Boolean).join(' · ');
}

/** Projectregel. `showRoom`: zet de ruimte erbij als die niet uit de naam of de lijst blijkt. */
export function Row({ id, nav, showRoom = true }: { id: string; nav: Nav; showRoom?: boolean }) {
  const data = useData();
  const d = useDerived();
  const p = data.projects[id];
  return (
    <button className="row tappable" onClick={() => nav.openProject(id)}>
      <ProjectIcon p={p} size={32} state={d.state[id]} />
      <span className="row-main">
        <span className="row-title" style={{ color: d.state[id] === 'klaar' ? 'var(--text-2)' : undefined }}>{p.title}</span>
        <span className="row-sub">{[showRoom ? roomOf(p) : '', subFor(id, data, d)].filter(Boolean).join(' · ')}</span>
      </span>
    </button>
  );
}

/** Knop in de navigatiebalk: afgeronde projecten verbergen of tonen. Gevuld = filter staat aan. */
export function DoneFilterButton() {
  const hide = useHideDone();
  return (
    <button className={`icon-btn ${hide ? 'filled' : 'plain'}`} aria-pressed={hide} aria-label={hide ? 'Toon afgeronde projecten' : 'Verberg afgeronde projecten'}
      onClick={() => { setHideDone(!hide); toast(hide ? 'Afgeronde projecten zichtbaar' : 'Afgeronde projecten verborgen'); }}>
      <Icon name="filter" size={20} stroke={hide ? 2.2 : 2} />
    </button>
  );
}

/** Regel onderaan als er iets verborgen is, zodat niemand zich afvraagt waar het gebleven is. */
export function HiddenNote() {
  const data = useData();
  const hide = useHideDone();
  const n = Object.values(data.projects).filter((p) => p.status === 'klaar').length;
  if (!hide || n === 0) return null;
  return (
    <p className="row-sub" style={{ textAlign: 'center', fontSize: 13, margin: '6px 0 0' }}>
      {n} afgeronde {n === 1 ? 'project' : 'projecten'} verborgen · <button className="link-btn" onClick={() => setHideDone(false)}>Toon</button>
    </p>
  );
}

/** De route naar het doel als duidelijke stappenlijst. */
function RouteCard({ nav }: { nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const goal = data.goalId ? data.projects[data.goalId] : undefined;
  if (!goal) {
    return (
      <div className="card pad row-sub" style={{ fontSize: 13, display: 'flex', gap: 10, alignItems: 'center' }}>
        <span style={{ color: 'var(--accent)' }}><Icon name="flag" size={20} /></span>
        Heb je een droomproject? Open het en kies ⋯ › Instellen als doel. Dan zie je hier stap voor stap hoe je er komt.
      </div>
    );
  }
  const left = d.route.size;
  const nextId = d.routeSteps.find((i) => d.state[i] === 'beschikbaar' || d.state[i] === 'bezig');
  return (
    <div className="card route-card">
      <div className="route-head">
        <span className="route-flag"><Icon name="flag" size={18} stroke={2.2} /></span>
        <span className="row-main">
          <span className="row-sub" style={{ fontSize: 13 }}>{['Jouw doel', roomOf(goal)].filter(Boolean).join(' · ')}</span>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{goal.title}</span>
        </span>
        <span style={{ textAlign: 'right', display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{goal.status === 'klaar' ? 'Bereikt!' : `nog ${left} ${left === 1 ? 'stap' : 'stappen'}`}</span>
          {goal.status !== 'klaar' && d.routeCost && <span className="row-sub">{formatRange(d.routeCost)}</span>}
        </span>
      </div>
      <ol className="timeline">
        {d.routeSteps.map((id) => {
          const st = d.state[id];
          const isGoal = id === goal.id;
          const isNext = id === nextId;
          return (
            <li key={id} className={`tl-item ${st}${isNext ? ' next' : ''}`}>
              <button className="tl-btn" onClick={() => nav.openProject(id)}>
                <span className="tl-dot">
                  {st === 'klaar' ? <Icon name="check" size={12} stroke={3} /> : isGoal ? <Icon name="flag" size={12} stroke={2.6} /> : null}
                </span>
                <span className="row-main">
                  <span className="tl-title">{data.projects[id].title}</span>
                  <span className="row-sub">
                    {roomOf(data.projects[id]) && `${roomOf(data.projects[id])} · `}{isNext ? (st === 'bezig' ? 'Bezig · hier werk je nu aan' : 'Kan nu · je volgende stap') : isGoal && st !== 'klaar' ? `${STATE_LABEL[st]} · je doel` : STATE_LABEL[st]}
                  </span>
                </span>
                {isNext && <span className="tl-badge">Volgende</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Compacte kaart per traject; tik om de projecten te zien. */
function TrajectCard({ t, nav }: { t: Traject; nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const hide = useHideDone();
  const exp = useExperimental();
  const [open, setOpen] = useState(false);
  const complete = t.done === t.ids.length;
  const next = t.ids.find((i) => d.state[i] === 'bezig') ?? t.ids.find((i) => d.state[i] === 'beschikbaar');
  // ruimte alleen noemen als die afwijkt van waar het traject naar heet
  const inTraject = (i: string) => (t.name.startsWith(data.projects[i].room) ? data.projects[i].title : nameWithRoom(data.projects[i]));
  // staat de volgende stap bij een keuzepunt waarin nog niet gekozen is? Dan is de volgende stap: kiezen
  const choice = next && d.state[next] === 'beschikbaar' && d.alt.members[d.alt.rootOf[next]] && !d.alt.chosen[d.alt.rootOf[next]]
    ? d.alt.members[d.alt.rootOf[next]].filter((m) => d.state[m] === 'beschikbaar') : undefined;
  const nextText = choice && choice.length > 1
    ? `Kies: ${choice.map((m) => inTraject(m)).join(' of ')}`
    : next ? `${d.state[next] === 'bezig' ? 'Bezig' : 'Kan nu'}: ${inTraject(next)}` : 'Wacht op een ander project';
  // een afgerond traject is alleen zichtbaar als het filter uit staat; dan alles tonen
  const shown = hide && !complete ? t.ids.filter((i) => data.projects[i].status !== 'klaar') : t.ids;
  return (
    <div className="card traject-card">
      <button className="traject-head tappable" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="row-main" style={{ gap: 6 }}>
          <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 16, fontWeight: 600 }}>{t.name}</span>
            <span className="row-sub" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{complete ? 'Klaar' : `stap ${t.currentStep} van ${t.steps}`}</span>
          </span>
          <span className="progress"><span style={{ display: 'block', height: '100%', borderRadius: 3, background: complete ? 'var(--green)' : 'var(--accent)', width: `${(t.done / t.ids.length) * 100}%` }} /></span>
          <span className="row-sub" style={{ fontSize: 13 }}>
            {complete ? `${t.ids.length} projecten afgerond` : [nextText, t.remaining ? formatRange(t.remaining) : ''].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className={`collapse-btn${open ? ' open' : ''}`}><Icon name="chevronDown" size={16} stroke={2.5} /></span>
      </button>
      {open && (
        <div className="traject-body fade-in">
          {exp ? <TrajectTree t={t} nav={nav} /> : shown.map((id) => <Row key={id} id={id} nav={nav} />)}
        </div>
      )}
    </div>
  );
}

/* ---------- Experimenteel: traject als vertakkende boom ---------- */

const NODE_W = 100;
const NODE_H = 88;
const GAP_X = 16;
const ALT_GAP = 44; // ruimte tussen alternatieven, voor het OF-label
const GAP_Y = 44;
const LANE_W = 12; // doorgaande lijn die een rij overslaat

interface TreeItem { key: string; id?: string; w: number }

/**
 * Het traject als boom: elke stap een rij, lijnen van wat eerst moet naar wat erop volgt.
 * Lijnen die een rij overslaan krijgen een eigen baan, zodat ze nooit achter een kaart verdwijnen.
 */
function TrajectTree({ t, nav }: { t: Traject; nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const ids = t.all;
  const inT = new Set(ids);
  const groupOf = (id: string) => (d.alt.members[d.alt.rootOf[id]] ? d.alt.rootOf[id] : id);
  const memberIndex = (id: string) => d.alt.members[groupOf(id)]?.indexOf(id) ?? 0;

  const depthKeys = [...new Set(ids.map((i) => d.depth[i]))].sort((x, y) => x - y);
  const rowOf: Record<string, number> = {};
  for (const id of ids) rowOf[id] = depthKeys.indexOf(d.depth[id]);
  const rows: TreeItem[][] = depthKeys.map(() => []);
  for (const id of ids) rows[rowOf[id]].push({ key: id, id, w: NODE_W });

  const edges = ids.flatMap((id) => data.projects[id].deps.filter((x) => inT.has(x.id) && rowOf[x.id] < rowOf[id]).map((x) => ({ from: x.id, to: id, soft: x.kind === 'soft' })));
  // elke lijn als ketting van rij naar rij, met een tussenpunt in elke overgeslagen rij
  const chains = edges.map((e, i) => {
    const chain = [e.from];
    for (let r = rowOf[e.from] + 1; r < rowOf[e.to]; r++) { const k = `~${i}~${r}`; rows[r].push({ key: k, w: LANE_W }); chain.push(k); }
    chain.push(e.to);
    return chain;
  });
  const parentsOf: Record<string, string[]> = {};
  for (const c of chains) for (let i = 1; i < c.length; i++) (parentsOf[c[i]] ??= []).push(c[i - 1]);

  // volgorde en plek per rij: zo dicht mogelijk onder wat ervoor moet, alternatieven naast elkaar
  const cx: Record<string, number> = {};
  const ordered: TreeItem[][] = [];
  const gapBetween = (a: TreeItem, b: TreeItem) => (a.id && b.id && groupOf(a.id) === groupOf(b.id) && d.alt.members[groupOf(a.id)] ? ALT_GAP : a.id && b.id ? GAP_X : GAP_X / 2);
  for (const row of rows) {
    const target = (it: TreeItem) => { const ps = (parentsOf[it.key] ?? []).filter((k) => cx[k] != null); return ps.length ? ps.reduce((sum, k) => sum + cx[k], 0) / ps.length : undefined; };
    const units = new Map<string, TreeItem[]>();
    for (const it of row) { const g = it.id ? groupOf(it.id) : it.key; units.set(g, [...(units.get(g) ?? []), it]); }
    const list = [...units.values()]
      .map((u) => u.sort((x, y) => memberIndex(x.id!) - memberIndex(y.id!)))
      .map((u) => { const ts = u.map(target).filter((v): v is number => v != null); return { u, score: ts.length ? ts.reduce((s2, v) => s2 + v, 0) / ts.length : Infinity }; })
      .sort((x, y) => x.score - y.score || (x.u[0].id && y.u[0].id ? data.projects[x.u[0].id].title.localeCompare(data.projects[y.u[0].id].title, 'nl') : 0))
      .flatMap((x) => x.u);
    // eerst netjes aaneen, daarna naar de gewenste plek schuiven zonder te overlappen
    const pos: number[] = [];
    list.forEach((it, i) => { pos[i] = i === 0 ? 0 : pos[i - 1] + (list[i - 1].w + it.w) / 2 + gapBetween(list[i - 1], it); });
    const mid = (pos[0] + pos[pos.length - 1]) / 2;
    for (let i = 0; i < pos.length; i++) pos[i] -= mid;
    const targets = list.map(target);
    if (targets.some((v) => v != null)) {
      for (let i = 0; i < pos.length; i++) if (targets[i] != null) pos[i] = targets[i]!;
      for (let i = 1; i < pos.length; i++) pos[i] = Math.max(pos[i], pos[i - 1] + (list[i - 1].w + list[i].w) / 2 + gapBetween(list[i - 1], list[i]));
      const off = targets.map((v, i) => (v == null ? undefined : v - pos[i])).filter((v): v is number => v != null);
      const shift = off.reduce((s2, v) => s2 + v, 0) / off.length;
      for (let i = 0; i < pos.length; i++) pos[i] += shift;
    }
    list.forEach((it, i) => { cx[it.key] = pos[i]; });
    ordered.push(list);
  }
  const minX = Math.min(...ordered.flat().map((it) => cx[it.key] - it.w / 2));
  const maxX = Math.max(...ordered.flat().map((it) => cx[it.key] + it.w / 2));
  const width = Math.ceil(maxX - minX);
  const height = rows.length * NODE_H + (rows.length - 1) * GAP_Y;
  const X = (k: string) => cx[k] - minX;
  const top = (r: number) => r * (NODE_H + GAP_Y);

  // aansluitpunten: meerdere lijnen naast elkaar op de kaart, op volgorde van waar ze vandaan komen
  const portIn: Record<string, number> = {};
  const portOut: Record<string, number> = {};
  const spread = (n: number, i: number) => (n < 2 ? 0 : (i - (n - 1) / 2) * Math.min(18, (NODE_W - 44) / (n - 1)));
  for (const id of ids) {
    const inc = chains.map((c, i) => ({ c, i })).filter(({ c }) => c[c.length - 1] === id).sort((a2, b2) => X(a2.c[a2.c.length - 2]) - X(b2.c[b2.c.length - 2]));
    inc.forEach(({ i }, k) => { portIn[i] = X(id) + spread(inc.length, k); });
    const out = chains.map((c, i) => ({ c, i })).filter(({ c }) => c[0] === id).sort((a2, b2) => X(a2.c[1]) - X(b2.c[1]));
    out.forEach(({ i }, k) => { portOut[i] = X(id) + spread(out.length, k); });
  }
  const pathFor = (c: string[], i: number) => {
    let x = portOut[i];
    let y = top(rowOf[c[0]]) + NODE_H;
    let dPath = `M${x},${y}`;
    for (let k = 1; k < c.length; k++) {
      const last = k === c.length - 1;
      const r = rowOf[c[0]] + k;
      const nx = last ? portIn[i] : X(c[k]);
      const ny = top(r);
      const my = (y + ny) / 2;
      dPath += ` C${x},${my} ${nx},${my} ${nx},${ny}`;
      x = nx;
      y = ny;
      if (!last) { y = ny + NODE_H; dPath += ` L${x},${y}`; }
    }
    return dPath;
  };

  const orPills: { key: string; x: number; y: number; x1: number; x2: number }[] = [];
  ordered.forEach((row, r) => {
    const nodes = row.filter((it) => it.id);
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1].id!, b = nodes[i].id!;
      if (groupOf(a) !== groupOf(b) || !d.alt.members[groupOf(a)]) continue;
      const x1 = X(a) + NODE_W / 2, x2 = X(b) - NODE_W / 2;
      orPills.push({ key: `${a}-${b}`, x: (x1 + x2) / 2, y: top(r) + NODE_H / 2, x1, x2 });
    }
  });
  const hasGone = ids.some((i) => d.state[i] === 'afgevallen');
  // breder dan het scherm? Begin dan in het midden, je kunt opzij vegen
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const el = scrollRef.current; if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; }, [width]);

  return (
    <div style={{ padding: '4px 12px 10px' }}>
      <div className="tree-scroll" ref={scrollRef}>
        <div className="tree" style={{ width, height }}>
          <svg className="tree-lines" width={width} height={height} aria-hidden="true">
            {chains.map((c, i) => {
              const e = edges[i];
              const gone = d.state[e.from] === 'afgevallen' || d.state[e.to] === 'afgevallen';
              const done = !gone && d.state[e.from] === 'klaar';
              return <path key={`${e.from}>${e.to}`} className={`tree-edge${e.soft ? ' soft' : ''}${gone ? ' gone' : done ? ' done' : ''}`} d={pathFor(c, i)} />;
            })}
            {orPills.map((o) => <line key={o.key} className="tree-or-line" x1={o.x1} y1={o.y} x2={o.x2} y2={o.y} />)}
          </svg>
          {ids.map((id) => {
            const p = data.projects[id];
            const st = d.state[id];
            const chosen = d.alt.chosen[d.alt.rootOf[id]] === id && !!d.alt.members[d.alt.rootOf[id]] && st !== 'klaar';
            return (
              <button key={id} className={`tree-node ${st}${chosen ? ' chosen' : ''}`} style={{ left: X(id) - NODE_W / 2, top: top(rowOf[id]), width: NODE_W, height: NODE_H }} onClick={() => nav.openProject(id)} aria-label={`${p.title}, ${STATE_LABEL[st]}`}>
                <ProjectIcon p={p} size={30} state={st} />
                {roomOf(p) && !t.name.startsWith(p.room) && <span className="room">{p.room}</span>}
                <span className="t">{p.title}</span>
              </button>
            );
          })}
          {orPills.map((o) => <span key={o.key} className="or-pill" style={{ left: o.x, top: o.y }}>OF</span>)}
        </div>
      </div>
      <div className="tree-legend">
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 12, height: 12, borderRadius: 4, boxShadow: 'inset 0 0 0 1.5px var(--accent)' }} />Kan nu</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><svg width="18" height="4" aria-hidden="true"><line x1="1" y1="2" x2="17" y2="2" stroke="var(--text-2)" strokeWidth="2" strokeDasharray="3 3" strokeLinecap="round" /></svg>Liefst eerst</span>
        {orPills.length > 0 && <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span className="or-pill" style={{ fontSize: 9, padding: '1px 5px' }}>OF</span>Kies er één</span>}
        {hasGone && <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 12, height: 12, borderRadius: 4, boxShadow: 'inset 0 0 0 1.5px var(--sep)', opacity: 0.6 }} />Afgevallen</span>}
      </div>
    </div>
  );
}

function LosseKlussen({ nav }: { nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const hide = useHideDone();
  const [open, setOpen] = useState(false);
  const openIds = d.losse.filter((i) => data.projects[i].status !== 'klaar');
  const done = d.losse.length - openIds.length;
  const shown = hide ? openIds : d.losse;
  if (!shown.length) return null;
  return (
    <div className="card traject-card">
      <button className="traject-head tappable" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="row-main" style={{ gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Losse klussen</span>
          <span className="row-sub" style={{ fontSize: 13 }}>{openIds.length} te doen{done && !hide ? ` · ${done} klaar` : ''}</span>
        </span>
        <span className={`collapse-btn${open ? ' open' : ''}`}><Icon name="chevronDown" size={16} stroke={2.5} /></span>
      </button>
      {open && <div className="traject-body fade-in">{shown.map((id) => <Row key={id} id={id} nav={nav} />)}</div>}
    </div>
  );
}

function Trajecten({ nav }: { nav: Nav }) {
  const d = useDerived();
  const hide = useHideDone();
  const active = d.trajecten.filter((t) => t.done < t.ids.length);
  const finished = d.trajecten.filter((t) => t.done === t.ids.length);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <RouteCard nav={nav} />
      {(d.trajecten.length > 0 || d.losse.length > 0) && (
        <div className="section-head" style={{ paddingTop: 10 }}><span className="section-label">Alle projecten</span></div>
      )}
      {active.map((t) => <TrajectCard key={t.id} t={t} nav={nav} />)}
      {d.losse.length > 0 && <LosseKlussen nav={nav} />}
      {!hide && finished.map((t) => <TrajectCard key={t.id} t={t} nav={nav} />)}
      <HiddenNote />
      {d.trajecten.length === 0 && (
        <p className="row-sub" style={{ fontSize: 13, lineHeight: 1.4, padding: '0 4px', margin: 0 }}>
          Geef bij een project aan waarop het wacht. Dan ontstaat hier vanzelf een traject.
        </p>
      )}
    </div>
  );
}

const EFFORTS = ['S', 'M', 'L', 'XL'] as const;
type Axis = 'moeite' | 'kosten';

/** Namen van de vier vlakken; rechts betekent veel moeite of duur. */
const QUADRANTS: Record<Axis, { key: string; name: string; hint: string }[]> = {
  moeite: [
    { key: 'q1', name: 'Snelle winst', hint: 'veel impact, weinig moeite' },
    { key: 'q2', name: 'Grote klappers', hint: 'veel impact, veel moeite' },
    { key: 'q3', name: 'Opvullers', hint: 'weinig impact, weinig moeite' },
    { key: 'q4', name: 'Ondankbaar werk', hint: 'weinig impact, veel moeite' },
  ],
  kosten: [
    { key: 'q1', name: 'Waar voor je geld', hint: 'veel impact, goedkoop' },
    { key: 'q2', name: 'Investeringen', hint: 'veel impact, duur' },
    { key: 'q3', name: 'Kleintjes', hint: 'weinig impact, goedkoop' },
    { key: 'q4', name: 'Dure wensen', hint: 'weinig impact, duur' },
  ],
};

const AXIS_KEY = 'huisprojecten-matrix-as';
const readAxis = (): Axis => { try { return localStorage.getItem(AXIS_KEY) === 'kosten' ? 'kosten' : 'moeite'; } catch { return 'moeite'; } };

/** Verticale plek op basis van impact: bovenste helft 4–5, onderste helft 1–3. */
const impactY = (impact: number) => (impact >= 4 ? ((5 - impact + 0.5) / 2) * 50 : 50 + ((3 - impact + 0.5) / 3) * 50);

const shortEuro = (n: number) => (n >= 10000 ? `€ ${Math.round(n / 1000)}k` : formatRange({ min: n, max: n }));

/** Eén bolletje in de matrix: een project, of één variant van een project waarin nog gekozen moet worden. */
interface Entry { key: string; id: string; vi?: number; label: string; effort?: Effort; impact?: number; cost?: number }

function Matrix({ nav }: { nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [picked, setPicked] = useState<string>();
  const [axis, setAxisState] = useState<Axis>(readAxis);
  const setAxis = (a: Axis) => { setAxisState(a); setPicked(undefined); try { localStorage.setItem(AXIS_KEY, a); } catch { /* niet beschikbaar */ } };

  const projects = Object.values(data.projects)
    .filter((p) => p.status !== 'klaar' && d.state[p.id] !== 'afgevallen' && (!onlyOpen || d.state[p.id] !== 'op_slot'))
    .sort((a, b) => (impactOf(b) ?? 3) - (impactOf(a) ?? 3) || EFFORTS.indexOf(effortOf(a) ?? 'M') - EFFORTS.indexOf(effortOf(b) ?? 'M') || a.title.localeCompare(b.title, 'nl'));
  const mid = (r?: { min: number; max: number }) => (r ? (r.min + r.max) / 2 : undefined);
  // nog niet gekozen tussen varianten met een eigen inschatting? Dan krijgt elke variant een eigen bolletje
  const all: Entry[] = projects.flatMap((p, n) => pendingChoice(p)
    ? p.variants.map((v, vi) => { const e = variantEstimate(p, v); return { key: `${p.id}:${vi}`, id: p.id, vi, label: `${n + 1}${letter(vi)}`, effort: e.effort, impact: e.impact, cost: mid(e.cost) }; })
    : [{ key: p.id, id: p.id, label: String(n + 1), effort: effortOf(p), impact: impactOf(p), cost: mid(estimate(p)) }]);
  const items = axis === 'kosten' ? all.filter((e) => e.cost != null) : all;
  const noPrice = axis === 'kosten' ? projects.filter((p) => all.some((e) => e.id === p.id && e.cost == null)) : [];

  // kosten-as: naar verhouding (logaritmisch), met het middelste bedrag precies in het midden
  const values = items.map((e) => e.cost).filter((v): v is number => v != null).sort((x, y) => x - y);
  const lo = values[0] ?? 0;
  const hi = values[values.length - 1] ?? 0;
  const median = values.length ? (values.length % 2 ? values[(values.length - 1) / 2] : (values[values.length / 2 - 1] + values[values.length / 2]) / 2) : 0;
  // goedkoop links, duur rechts; nooit precies op de middellijn, zodat elk bolletje duidelijk in één vlak valt
  const L = (n: number) => Math.log(Math.max(1, n));
  const spread = hi > lo;
  const isRight = (e: Entry) => (axis === 'kosten' ? spread && e.cost! >= median : e.effort === 'L' || e.effort === 'XL');
  const costX = (v: number) => {
    if (!spread) return 27;
    if (v >= median) return hi > median ? 54 + 38 * ((L(v) - L(median)) / (L(hi) - L(median))) : 54;
    return median > lo ? 8 + 38 * ((L(v) - L(lo)) / (L(median) - L(lo))) : 8;
  };
  const quadrantOf = (e: Entry) => {
    const top = (e.impact ?? 3) >= 4;
    const right = isRight(e);
    return top ? (right ? 'q2' : 'q1') : right ? 'q4' : 'q3';
  };

  const placed: { e: Entry; x: number; y: number }[] = [];
  if (axis === 'moeite') {
    // elk vakje (moeite × impact) krijgt een klein raster, zodat bolletjes nooit overlappen
    const cells = new Map<string, Entry[]>();
    for (const e of items) {
      const key = `${e.effort ?? 'M'}-${e.impact ?? 3}`;
      cells.set(key, [...(cells.get(key) ?? []), e]);
    }
    for (const [key, list] of cells) {
      const [effort, impactS] = key.split('-');
      const col = EFFORTS.indexOf(effort as (typeof EFFORTS)[number]);
      list.forEach((e, i) => {
        const perRow = 3;
        const cx = (col + 0.5) / 4 * 100 + ((i % perRow) - (Math.min(list.length, perRow) - 1) / 2) * 8.5;
        const cy = impactY(Number(impactS)) + (Math.floor(i / perRow) - (Math.ceil(list.length / perRow) - 1) / 2) * 9;
        placed.push({ e, x: cx, y: cy });
      });
    }
  } else {
    // bolletjes die te dicht op elkaar komen, schuiven een rijtje op
    const taken: { x: number; y: number }[] = [];
    for (const e of [...items].sort((a, b) => a.cost! - b.cost!)) {
      const x = costX(e.cost!);
      let y = impactY(e.impact ?? 3);
      for (let k = 1; taken.some((t) => Math.abs(t.x - x) < 8.5 && Math.abs(t.y - y) < 8) && k < 8; k++) y = impactY(e.impact ?? 3) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 8.5;
      taken.push({ x, y });
      placed.push({ e, x, y });
    }
  }
  // stippellijn tussen de varianten van hetzelfde project
  const links: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const p of projects) {
    const pts = placed.filter((q) => q.e.id === p.id && q.e.vi != null).sort((a, b) => a.e.vi! - b.e.vi!);
    for (let i = 1; i < pts.length; i++) links.push({ x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y });
  }
  // en tussen alternatieven van een keuzepunt waarin nog niet gekozen is
  for (const [root, m] of Object.entries(d.alt.members)) {
    if (d.alt.chosen[root]) continue;
    const pts = m.map((id) => placed.find((q) => q.e.id === id && q.e.vi == null)).filter((q): q is (typeof placed)[number] => !!q);
    for (let i = 1; i < pts.length; i++) links.push({ x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y });
  }
  const quads = QUADRANTS[axis];
  const pickedPos = placed.find((q) => q.e.key === picked);

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
        <span className="row-sub" style={{ fontSize: 13 }}>Zet impact af tegen</span>
        <div className="mini-seg" role="radiogroup" aria-label="Horizontale as">
          <button role="radio" aria-checked={axis === 'moeite'} className={axis === 'moeite' ? 'on' : ''} onClick={() => setAxis('moeite')}>Moeite</button>
          <button role="radio" aria-checked={axis === 'kosten'} className={axis === 'kosten' ? 'on' : ''} onClick={() => setAxis('kosten')}>Kosten</button>
        </div>
      </div>
      <div className="card" style={{ padding: '14px 14px 10px 30px', position: 'relative' }} onClick={() => setPicked(undefined)}>
        <span style={{ position: 'absolute', left: 8, top: '50%', transform: 'rotate(-90deg) translateX(50%)', transformOrigin: 'left top', fontSize: 11, fontWeight: 600, color: 'var(--text-2)' }}>IMPACT</span>
        <div className="matrix">
          {quads.map((q) => <div key={q.key} className={`q ${q.key}`}>{q.name}</div>)}
          {links.length > 0 && (
            <svg className="mlinks" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {links.map((l, i) => <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />)}
            </svg>
          )}
          {placed.map(({ e, x, y }) => (
            <button key={e.key} className={`mdot${d.state[e.id] === 'op_slot' ? ' locked' : ''}${e.vi != null ? ' variant' : ''}${picked === e.key ? ' picked' : ''}`} style={{ left: `${x}%`, top: `${y}%`, transition: 'left 0.5s cubic-bezier(0.32, 0.72, 0, 1), top 0.5s cubic-bezier(0.32, 0.72, 0, 1)' }} aria-label={data.projects[e.id].title + (e.vi != null ? `, variant ${letter(e.vi)}` : '')} onClick={(ev) => { ev.stopPropagation(); setPicked(picked === e.key ? undefined : e.key); }}>
              {e.label}
            </button>
          ))}
          {pickedPos && (() => {
            const { e, x, y } = pickedPos;
            const p = data.projects[e.id];
            const v = e.vi != null ? p.variants[e.vi] : undefined;
            return (
              <button
                className={`mtip${y < 30 ? ' below' : ''}`}
                style={{ left: `${Math.min(64, Math.max(36, x))}%`, top: `${y}%` }}
                onClick={(ev) => { ev.stopPropagation(); nav.openProject(e.id); }}
              >
                <span className="row-main">
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{v ? v.title || `Variant ${letter(e.vi!)}` : p.title}</span>
                  <span className="row-sub">{v ? `${nameWithRoom(p)} · nog kiezen` : [roomOf(p), axis === 'kosten' && e.cost != null ? formatRange(estimate(p)) : STATE_LABEL[d.state[e.id]]].filter(Boolean).join(' · ')} · tik om te openen</span>
                </span>
                <Icon name="chevronRight" size={14} stroke={2.5} />
              </button>
            );
          })()}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 600, color: 'var(--text-2)', paddingTop: 8 }}>
          {axis === 'moeite' ? <><span>S</span><span>MOEITE</span><span>XL</span></> : <><span>{values.length ? shortEuro(lo) : '€'}</span><span>KOSTEN</span><span>{values.length ? shortEuro(hi) : '€€€'}</span></>}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 14, fontSize: 12, color: 'var(--text-2)', padding: '0 4px', flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--accent)' }} />Kan nu</span>
        {links.length > 0 && <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 14, borderTop: '2px dashed var(--accent)' }} />Nog kiezen</span>}
        {!onlyOpen && <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 5, border: '2px solid var(--text-3)' }} />Wacht</span>}
        <button className="link-btn" style={{ marginLeft: 'auto' }} onClick={() => { setOnlyOpen(!onlyOpen); setPicked(undefined); }}>{onlyOpen ? 'Toon wachtende' : 'Verberg wachtende'}</button>
      </div>
      {quads.map((q) => {
        const list = items.filter((e) => quadrantOf(e) === q.key);
        if (!list.length) return null;
        return (
          <div className="section" key={q.key}>
            <div className="section-head"><span className="section-label">{q.name}</span><span className="section-meta">{q.hint}</span></div>
            <div className="list">
              {list.map((e) => {
                const p = data.projects[e.id];
                const v = e.vi != null ? p.variants[e.vi] : undefined;
                return (
                  <button key={e.key} className="row tappable" onClick={() => nav.openProject(e.id)}>
                    <span className={`mnum${d.state[e.id] === 'op_slot' ? ' locked' : ''}`}>{e.label}</span>
                    <span className="row-main">
                      <span className="row-title">{p.title}{v ? <span style={{ fontWeight: 400, color: 'var(--text-2)' }}> · {v.title || `variant ${letter(e.vi!)}`}</span> : null}</span>
                      <span className="row-sub">{[roomOf(p), v ? 'Nog kiezen' : STATE_LABEL[d.state[e.id]], axis === 'kosten' && e.cost != null ? formatRange(v ? variantEstimate(p, v).cost : estimate(p)) : `moeite ${e.effort ?? '?'}`, `impact ${e.impact ?? '?'}/5`].join(' · ')}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {noPrice.length > 0 && (
        <div className="section">
          <div className="section-head"><span className="section-label">Nog geen prijs</span><span className="section-meta">tik om een schatting te geven</span></div>
          <div className="list">
            {noPrice.map((p) => (
              <button key={p.id} className="row tappable" onClick={() => nav.openEdit(p.id)}>
                <ProjectIcon p={p} size={30} />
                <span className="row-main">
                  <span className="row-title">{p.title}</span>
                  <span className="row-sub">{[roomOf(p), STATE_LABEL[d.state[p.id]], `impact ${impactOf(p) ?? '?'}/5`].filter(Boolean).join(' · ')}</span>
                </span>
                <span style={{ color: 'var(--accent)', fontSize: 14 }}>Prijs toevoegen</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function PlanScreen({ nav }: { nav: Nav }) {
  const [mode, setMode] = useState<'trajecten' | 'matrix'>('trajecten');
  const data = useData();
  return (
    <ScreenShell title="Plan" left={<DoneFilterButton />} right={<button className="icon-btn filled" aria-label="Nieuw project" onClick={() => nav.openNew()}><Icon name="plus" size={18} stroke={2.5} /></button>}>
      <div className="segmented" style={{ margin: '12px 0' }}>
        <button className={mode === 'trajecten' ? 'on' : ''} onClick={() => setMode('trajecten')}>Trajecten</button>
        <button className={mode === 'matrix' ? 'on' : ''} onClick={() => setMode('matrix')}>Matrix</button>
      </div>
      {Object.keys(data.projects).length === 0 ? (
        <div className="empty"><p>Nog geen projecten. Voeg er een toe met de plusknop.</p></div>
      ) : mode === 'trajecten' ? <Trajecten nav={nav} /> : <Matrix nav={nav} />}
    </ScreenShell>
  );
}

export function RuimtesScreen({ nav }: { nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const hide = useHideDone();
  const groups = new Map<string, string[]>();
  for (const p of Object.values(data.projects)) {
    if (hide && p.status === 'klaar') continue;
    const r = p.room || 'Zonder ruimte';
    groups.set(r, [...(groups.get(r) ?? []), p.id]);
  }
  const rooms = [...groups.keys()].sort((a, b) => a.localeCompare(b, 'nl'));
  const order = ['bezig', 'beschikbaar', 'op_slot', 'klaar', 'afgevallen'];
  return (
    <ScreenShell title="Ruimtes" left={<DoneFilterButton />} right={<button className="icon-btn filled" aria-label="Nieuw project" onClick={() => nav.openNew()}><Icon name="plus" size={18} stroke={2.5} /></button>}>
      <div className="stack" style={{ marginTop: 14 }}>
        {rooms.length === 0 && <div className="empty"><p>{Object.keys(data.projects).length ? 'Alles is klaar. Goed bezig!' : 'Nog geen projecten.'}</p></div>}
        {rooms.map((r) => {
          const ids = groups.get(r)!.sort((a, b) => order.indexOf(d.state[a]) - order.indexOf(d.state[b]));
          const all = Object.values(data.projects).filter((p) => (p.room || 'Zonder ruimte') === r);
          const done = all.filter((p) => p.status === 'klaar').length;
          return (
            <div className="section" key={r}>
              <div className="section-head">
                <span className="section-label">{r}</span>
                <span className="section-meta">{done} van {all.length} klaar</span>
              </div>
              <div className="list">{ids.map((id) => <Row key={id} id={id} nav={nav} showRoom={false} />)}</div>
            </div>
          );
        })}
        <HiddenNote />
      </div>
    </ScreenShell>
  );
}
