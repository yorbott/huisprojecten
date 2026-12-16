import { useLayoutEffect, useRef, useState } from 'react';
import { dueText, effortOf, estimate, formatRange, impactOf, isRecurring, nameWithRoom, repeatLabel, pendingChoice, roomOf, variantEstimate, type Derived, type Traject } from '../logic';
import { createProject, renameRoom, setGoal, setHideDone, useData, useDerived, useHideDone } from '../store';
import type { AppData, Effort } from '../types';
import { letter } from './Variants';
import { useExperimental } from '../flags';
import { Icon, ProjectIcon, ScreenShell, Sheet, STATE_LABEL, toast } from '../ui';
import type { Nav } from '../App';

/** Eén korte regel onder een project, met de vaste woorden Kan nu · Bezig · Wacht · Klaar. */
export function subFor(id: string, data: AppData, d: Derived): string {
  const p = data.projects[id];
  const s = d.state[id];
  const group = d.alt.members[d.alt.rootOf[id]];
  const chosen = d.alt.chosen[d.alt.rootOf[id]];
  if (isRecurring(p)) {
    if (s === 'klaar') return `Klaar · volgende keer ${p.dueAt ? dueText(p.dueAt) : 'nog niet gepland'}`;
    if (s === 'beschikbaar') return `Aan de beurt · ${repeatLabel(p.repeatMonths)}`;
  }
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
      onClick={() => setHideDone(!hide)}>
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
const GOAL_OPEN_KEY = 'huisprojecten-doel-open';

/** Je doel als uitklapbare kaart, met het hele traject ervan als boom. */
function RouteCard({ nav }: { nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const [open, setOpenState] = useState(() => { try { return localStorage.getItem(GOAL_OPEN_KEY) === '1'; } catch { return false; } });
  const setOpen = (v: boolean) => { setOpenState(v); try { localStorage.setItem(GOAL_OPEN_KEY, v ? '1' : '0'); } catch { /* niet beschikbaar */ } };
  const [picking, setPicking] = useState(false);
  const goal = data.goalId ? data.projects[data.goalId] : undefined;
  const picker = picking && <GoalPickerSheet onClose={() => setPicking(false)} />;
  if (!goal) {
    return (
      <>
        <button className="card pad tappable goal-empty" onClick={() => setPicking(true)}>
          <span style={{ color: 'var(--accent)', display: 'flex' }}><Icon name="flag" size={20} /></span>
          <span className="row-main"><span style={{ fontSize: 15, fontWeight: 600 }}>Kies een doel</span><span className="row-sub" style={{ fontSize: 13 }}>Dan zie je hier stap voor stap hoe je er komt</span></span>
          <span className="chev"><Icon name="chevronRight" size={16} stroke={2.5} /></span>
        </button>
        {picker}
      </>
    );
  }
  if (goal.status === 'klaar' || d.state[goal.id] === 'afgevallen') {
    // bereikt, of het doel viel af bij een keuze: tijd voor een nieuw doel
    const reachedNow = goal.status === 'klaar';
    const chosen = d.alt.chosen[d.alt.rootOf[goal.id]];
    return (
      <>
        <div className={`card traject-card doel-card${reachedNow ? ' reached' : ''}`}>
          <div className="traject-head">
            <span className="route-flag" style={{ background: reachedNow ? 'var(--green)' : 'var(--text-3)' }}><Icon name={reachedNow ? 'check' : 'flag'} size={20} stroke={2.4} /></span>
            <span className="row-main" style={{ gap: 2 }}>
              <span className="row-sub" style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.3, textTransform: 'uppercase' }}>{reachedNow ? 'Doel bereikt' : 'Doel valt af'}</span>
              <span style={{ fontSize: 18, fontWeight: 700 }}>{goal.title}</span>
              {!reachedNow && <span className="row-sub" style={{ fontSize: 13 }}>{chosen && chosen !== goal.id ? `Je koos ${nameWithRoom(data.projects[chosen])}` : 'Het hoort bij een keuze die je niet maakte'}</span>}
            </span>
          </div>
          <div style={{ padding: '0 14px 14px' }}>
            <button className="btn primary" style={{ height: 44, fontSize: 15 }} onClick={() => setPicking(true)}>Nieuw doel kiezen</button>
          </div>
        </div>
        {picker}
      </>
    );
  }
  const left = d.route.size;
  const nextId = d.routeSteps.find((i) => d.state[i] === 'beschikbaar' || d.state[i] === 'bezig');
  // het traject van je doel staat hier, niet nog eens in de lijst eronder
  const t = d.trajecten.find((x) => x.id === d.trajectOf[goal.id]);
  const ids = t ? t.all : [goal.id];
  const room = t ? t.name.replace(/-traject( \d+)?$/, '') : goal.room;
  const total = d.routeSteps.length;
  const done = d.routeSteps.filter((i) => data.projects[i].status === 'klaar').length;
  const reached = goal.status === 'klaar';
  const next = nextId ? data.projects[nextId] : undefined;
  const nextText = reached ? 'Bereikt!' : next ? `${d.state[nextId!] === 'bezig' ? 'Bezig' : 'Volgende'}: ${next.room === room ? next.title : nameWithRoom(next)}` : 'Wacht op een ander project';
  return (
    <div className="card traject-card doel-card">
      <button className="traject-head tappable" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="route-flag"><Icon name="flag" size={20} stroke={2.2} /></span>
        <span className="row-main" style={{ gap: 6 }}>
          <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <span className="row-main" style={{ gap: 0 }}>
              <span className="row-sub" style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.3, textTransform: 'uppercase' }}>Jouw doel</span>
              <span style={{ fontSize: 18, fontWeight: 700 }}>{goal.title}</span>
            </span>
            <span className="row-sub" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{reached ? '' : `nog ${left} ${left === 1 ? 'stap' : 'stappen'}`}</span>
          </span>
          <span className="progress"><span style={{ display: 'block', height: '100%', borderRadius: 3, background: reached ? 'var(--green)' : 'var(--accent)', width: `${total ? (done / total) * 100 : 0}%` }} /></span>
          <span className="row-sub" style={{ fontSize: 13 }}>{[nextText, !reached && d.routeCost ? formatRange(d.routeCost) : ''].filter(Boolean).join(' · ')}</span>
        </span>
        <span className={`collapse-btn${open ? ' open' : ''}`}><Icon name="chevronDown" size={16} stroke={2.5} /></span>
      </button>
      {open && (
        <div className="traject-body fade-in">
          <ProjectTree ids={ids} room={room} nav={nav} goalId={goal.id} nextId={nextId} />
        </div>
      )}
    </div>
  );
}

/** Kies een (nieuw) doel uit de projecten die nog open staan. */
function GoalPickerSheet({ onClose }: { onClose: () => void }) {
  const data = useData();
  const d = useDerived();
  const [q, setQ] = useState('');
  const list = Object.values(data.projects)
    .filter((p) => p.status !== 'klaar' && d.state[p.id] !== 'afgevallen' && p.id !== data.goalId)
    .filter((p) => !q || `${p.title} ${p.room}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (impactOf(b) ?? 3) - (impactOf(a) ?? 3) || a.title.localeCompare(b.title, 'nl'));
  return (
    <Sheet top onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-header">
            <button style={{ textAlign: 'left' }} onClick={close}>Annuleer</button>
            <span className="title">Kies een doel</span>
            <span />
          </div>
          <div className="sheet-body">
            <input className="search" placeholder="Zoek een project" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="list">
              {list.map((p) => (
                <button key={p.id} className="row tappable" onClick={() => { setGoal(p.id); close(); }}>
                  <ProjectIcon p={p} size={30} state={d.state[p.id]} />
                  <span className="row-main"><span style={{ fontSize: 15 }}>{p.title}</span><span className="row-sub">{[p.room, STATE_LABEL[d.state[p.id]]].join(' · ')}</span></span>
                </button>
              ))}
              {!list.length && <div className="row row-sub">Geen projecten gevonden.</div>}
            </div>
            {data.goalId && <button className="btn danger" onClick={() => { setGoal(undefined); close(); }}>Geen doel</button>}
          </div>
        </>
      )}
    </Sheet>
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
            <span className="row-sub" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{complete ? 'Klaar' : t.steps > 1 ? `stap ${t.currentStep} van ${t.steps}` : ''}</span>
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
          {exp ? <ProjectTree ids={t.all} room={t.name.replace(/-traject( \d+)?$/, '')} nav={nav} /> : shown.map((id) => <Row key={id} id={id} nav={nav} />)}
        </div>
      )}
    </div>
  );
}

/* ---------- Experimenteel: traject als vertakkende boom ---------- */

const NODE_W = 100;
const NODE_H = 100;
const GAP_X = 16;
const ALT_GAP = 44; // ruimte tussen alternatieven, voor het OF-label
const GAP_Y = 44;
const LANE_W = 12; // doorgaande lijn die een rij overslaat

interface TreeItem { key: string; id?: string; w: number }

/**
 * Het traject als boom: elke stap een rij, lijnen van wat eerst moet naar wat erop volgt.
 * Lijnen die een rij overslaan krijgen een eigen baan, zodat ze nooit achter een kaart verdwijnen.
 */
function ProjectTree({ ids, room, nav, goalId, nextId }: { ids: string[]; /** ruimte die al duidelijk is; andere ruimtes krijgen een label */ room: string; nav: Nav; goalId?: string; nextId?: string }) {
  const data = useData();
  const d = useDerived();
  const inT = new Set(ids);
  const groupOf = (id: string) => (d.alt.members[d.alt.rootOf[id]] ? d.alt.rootOf[id] : id);
  const memberIndex = (id: string) => d.alt.members[groupOf(id)]?.indexOf(id) ?? 0;

  // hoeveel kaartjes passen er naast elkaar? Meer dan dat op één stap: dan door op een volgende rij
  const outerRef = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(330);
  useLayoutEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const measure = () => setAvail(el.clientWidth - 24);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const maxN = Math.max(2, Math.floor((avail + GAP_X) / (NODE_W + GAP_X)));

  const depthKeys = [...new Set(ids.map((i) => d.depth[i]))].sort((x, y) => x - y);
  const rowOf: Record<string, number> = {};
  const rowDepth: number[] = [];
  let rowCount = 0;
  for (const k of depthKeys) {
    // alternatieven blijven bij elkaar op dezelfde rij
    const units = new Map<string, string[]>();
    for (const id of ids.filter((i) => d.depth[i] === k).sort((a, b) => data.projects[a].title.localeCompare(data.projects[b].title, 'nl'))) {
      units.set(groupOf(id), [...(units.get(groupOf(id)) ?? []), id]);
    }
    let inRow = 0;
    for (const u of units.values()) {
      if (inRow > 0 && inRow + u.length > maxN) { rowCount++; inRow = 0; }
      for (const id of u) rowOf[id] = rowCount;
      rowDepth[rowCount] = k;
      inRow += u.length;
    }
    rowCount++;
  }
  const rows: TreeItem[][] = Array.from({ length: rowCount }, () => []);
  for (const id of ids) rows[rowOf[id]].push({ key: id, id, w: NODE_W });

  const edges = ids.flatMap((id) => data.projects[id].deps.filter((x) => inT.has(x.id) && rowOf[x.id] < rowOf[id]).map((x) => ({ from: x.id, to: id, soft: x.kind === 'soft' })));
  // elke lijn als ketting van rij naar rij, met een tussenpunt in elke overgeslagen rij
  const chains = edges.map((e, i) => {
    const chain = [e.from];
    for (let r = rowOf[e.from] + 1; r < rowOf[e.to]; r++) {
      // een doorgeschoven rij van dezelfde stap: de lijn loopt door de opening tussen de kaartjes, zonder eigen baan
      if (rowDepth[r] === d.depth[e.to]) { chain.push(`@${r}`); continue; }
      const k = `~${i}~${r}`; rows[r].push({ key: k, w: LANE_W }); chain.push(k);
    }
    chain.push(e.to);
    return chain;
  });
  const parentsOf: Record<string, string[]> = {};
  for (const c0 of chains) { const c = c0.filter((k) => !k.startsWith('@')); for (let i = 1; i < c.length; i++) (parentsOf[c[i]] ??= []).push(c[i - 1]); }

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
  /** de opening in rij r die het dichtst bij x ligt */
  const gapNear = (r: number, x: number) => {
    const row = ordered[r];
    const gaps = [X(row[0].key) - row[0].w / 2 - GAP_X / 2, X(row[row.length - 1].key) + row[row.length - 1].w / 2 + GAP_X / 2];
    for (let i = 1; i < row.length; i++) gaps.push((X(row[i - 1].key) + row[i - 1].w / 2 + X(row[i].key) - row[i].w / 2) / 2);
    return gaps.reduce((best, g) => (Math.abs(g - x) < Math.abs(best - x) ? g : best));
  };
  const posOf = (c: string[], k: string) => (k.startsWith('@') ? X(c[0]) : X(k));
  const top = (r: number) => r * (NODE_H + GAP_Y);

  // aansluitpunten: meerdere lijnen naast elkaar op de kaart, op volgorde van waar ze vandaan komen
  const portIn: Record<string, number> = {};
  const portOut: Record<string, number> = {};
  const spread = (n: number, i: number) => (n < 2 ? 0 : (i - (n - 1) / 2) * Math.min(18, (NODE_W - 44) / (n - 1)));
  for (const id of ids) {
    const inc = chains.map((c, i) => ({ c, i })).filter(({ c }) => c[c.length - 1] === id).sort((a2, b2) => posOf(a2.c, a2.c[a2.c.length - 2]) - posOf(b2.c, b2.c[b2.c.length - 2]));
    inc.forEach(({ i }, k) => { portIn[i] = X(id) + spread(inc.length, k); });
    const out = chains.map((c, i) => ({ c, i })).filter(({ c }) => c[0] === id).sort((a2, b2) => posOf(a2.c, a2.c[1]) - posOf(b2.c, b2.c[1]) || X(a2.c[a2.c.length - 1]) - X(b2.c[b2.c.length - 1]));
    out.forEach(({ i }, k) => { portOut[i] = X(id) + spread(out.length, k); });
  }
  const pathFor = (c: string[], i: number) => {
    let x = portOut[i];
    let y = top(rowOf[c[0]]) + NODE_H;
    let dPath = `M${x},${y}`;
    for (let k = 1; k < c.length; k++) {
      const last = k === c.length - 1;
      const r = rowOf[c[0]] + k;
      const nx = last ? portIn[i] : c[k].startsWith('@') ? gapNear(r, x) : X(c[k]);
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
  // breder dan het scherm? Begin dan in het midden, je kunt opzij vegen
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const el = scrollRef.current; if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; }, [width]);

  return (
    <div ref={outerRef} style={{ padding: '4px 12px 10px' }}>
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
              <button key={id} className={`tree-node ${st}${chosen ? ' chosen' : ''}${id === goalId ? ' goal' : ''}`} style={{ left: X(id) - NODE_W / 2, top: top(rowOf[id]), width: NODE_W, height: NODE_H }} onClick={() => nav.openProject(id)} aria-label={`${p.title}, ${STATE_LABEL[st]}`}>
                <ProjectIcon p={p} size={30} state={st} />
                {id === goalId && <span className="tree-tag"><Icon name="flag" size={10} stroke={2.8} />Doel</span>}
                {id === nextId && id !== goalId && <span className="tree-tag">Volgende</span>}
                {roomOf(p) && p.room !== room && <span className="room">{p.room}</span>}
                <span className="t">{p.title}</span>
              </button>
            );
          })}
          {orPills.map((o) => <span key={o.key} className="or-pill" style={{ left: o.x, top: o.y }}>OF</span>)}
        </div>
      </div>
    </div>
  );
}

function LosseKlussen({ nav }: { nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const hide = useHideDone();
  const [open, setOpen] = useState(false);
  const goal = data.goalId ? data.projects[data.goalId] : undefined;
  const losse = d.losse.filter((i) => !(i === data.goalId && goal?.status !== 'klaar' && d.state[i] !== 'afgevallen')); // je doel staat al bovenaan
  const openIds = losse.filter((i) => data.projects[i].status !== 'klaar');
  const done = losse.length - openIds.length;
  const shown = hide ? openIds : losse;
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

/** Veelvoorkomend onderhoud, met één tik toe te voegen. */
const MAINTENANCE = [
  { title: 'Cv-ketel onderhoud', months: 12, room: 'Heel het huis', doer: 'vakman' as const, icon: 'Heater' },
  { title: 'Rookmelders testen', months: 6, room: 'Heel het huis', icon: 'AlarmSmoke' },
  { title: 'Dakgoten schoonmaken', months: 12, room: 'Heel het huis', icon: 'CloudRain' },
  { title: 'Kitranden nakijken', months: 12, room: 'Badkamer', icon: 'Droplets' },
  { title: 'Ventilatieroosters schoonmaken', months: 6, room: 'Heel het huis', icon: 'Fan' },
  { title: 'Afvoeren ontstoppen', months: 6, room: 'Keuken', icon: 'Waves' },
  { title: 'Schoorsteen vegen', months: 12, room: 'Woonkamer', doer: 'vakman' as const, icon: 'FlameKindling' },
];

/** Terugkerend onderhoud: wat aan de beurt is bovenaan, daarna op datum. */
function Onderhoud({ nav }: { nav: Nav }) {
  const data = useData();
  const [open, setOpen] = useState(false);
  const list = Object.values(data.projects).filter(isRecurring)
    .sort((a, b) => Number(b.status !== 'klaar') - Number(a.status !== 'klaar') || (a.dueAt ?? 0) - (b.dueAt ?? 0));
  const due = list.filter((p) => p.status !== 'klaar');
  const next = list.find((p) => p.status === 'klaar' && p.dueAt);
  const existing = new Set(list.map((p) => p.title.toLowerCase()));
  const suggestions = MAINTENANCE.filter((m) => !existing.has(m.title.toLowerCase()));
  const sub = !list.length ? 'Cv-ketel, rookmelders, dakgoten…'
    : [due.length ? `${due.length} aan de beurt` : '', next ? `volgende: ${next.title} ${dueText(next.dueAt!)}` : ''].filter(Boolean).join(' · ');
  return (
    <div className="card traject-card">
      <button className="traject-head tappable" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="row-main" style={{ gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>Onderhoud{due.length > 0 && <span className="count-badge">{due.length}</span>}</span>
          <span className="row-sub" style={{ fontSize: 13 }}>{sub}</span>
        </span>
        <span className={`collapse-btn${open ? ' open' : ''}`}><Icon name="chevronDown" size={16} stroke={2.5} /></span>
      </button>
      {open && (
        <div className="traject-body fade-in">
          {list.map((p) => <Row key={p.id} id={p.id} nav={nav} />)}
          {suggestions.length > 0 && (
            <div className="maint-suggest">
              <span className="row-sub" style={{ fontSize: 13 }}>{list.length ? 'Meer toevoegen' : 'Snel toevoegen'}</span>
              <div className="chips">
                {suggestions.map((m) => (
                  <button key={m.title} className="chip on-bg tappable" onClick={() => createProject({ title: m.title, room: m.room, icon: m.icon, repeatMonths: m.months, effort: 'S', impact: 3, deps: [], ...(m.doer ? { doer: m.doer } : {}) })}>
                    + {m.title}
                  </button>
                ))}
              </div>
            </div>
          )}
          <button className="link-btn" style={{ fontSize: 15, textAlign: 'left', padding: '10px 0' }} onClick={() => nav.openNew({ repeatMonths: 12, room: 'Heel het huis' })}>Eigen onderhoud toevoegen</button>
        </div>
      )}
    </div>
  );
}

function Trajecten({ nav }: { nav: Nav }) {
  const d = useDerived();
  const hide = useHideDone();
  const data = useData();
  const goal = data.goalId ? data.projects[data.goalId] : undefined;
  const goalActive = !!goal && goal.status !== 'klaar' && d.state[goal.id] !== 'afgevallen';
  const goalT = goalActive ? d.trajectOf[goal!.id] : undefined;
  const list = d.trajecten.filter((t) => t.id !== goalT);
  const active = list.filter((t) => t.done < t.ids.length);
  const finished = list.filter((t) => t.done === t.ids.length);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <RouteCard nav={nav} />
      {(d.trajecten.length > 0 || d.losse.length > 0) && (
        <div className="section-head" style={{ paddingTop: 10 }}><span className="section-label">Alle projecten</span></div>
      )}
      {active.map((t) => <TrajectCard key={t.id} t={t} nav={nav} />)}
      {d.losse.some((i) => !(goalActive && i === data.goalId)) && <LosseKlussen nav={nav} />}
      <Onderhoud nav={nav} />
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
    .filter((p) => p.status !== 'klaar' && !isRecurring(p) && d.state[p.id] !== 'afgevallen' && (!onlyOpen || d.state[p.id] !== 'op_slot'))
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
    // een rooster binnen een rechthoek (in procenten van de matrix)
    const grid = (list: Entry[], x0: number, x1: number, y0: number, y1: number) => {
      const perRow = Math.max(1, Math.min(list.length, Math.ceil(Math.sqrt((list.length * (x1 - x0)) / Math.max(1, y1 - y0)))));
      const rows = Math.ceil(list.length / perRow);
      const sx = Math.min(8.5, perRow > 1 ? (x1 - x0) / (perRow - 1) : 0);
      const sy = Math.min(9, rows > 1 ? (y1 - y0) / (rows - 1) : 0);
      list.forEach((e, i) => {
        const inRow = Math.min(perRow, list.length - Math.floor(i / perRow) * perRow);
        placed.push({ e, x: (x0 + x1) / 2 + ((i % perRow) - (inRow - 1) / 2) * sx, y: (y0 + y1) / 2 + (Math.floor(i / perRow) - (rows - 1) / 2) * sy });
      });
    };
    const fits = (n: number, w: number, h: number) => n <= Math.max(1, Math.floor(w / 7.5) + 1) * Math.max(1, Math.floor(h / 8.5) + 1);
    // per kolom en helft: past alles in de eigen vakjes? Anders samen in de hele kolom van dat vlak
    for (let col = 0; col < 4; col++) {
      for (const top of [true, false]) {
        const impacts = top ? [5, 4] : [3, 2, 1];
        const bandH = top ? 25 : 50 / 3;
        const x0 = col * 25 + 3.5, x1 = (col + 1) * 25 - 3.5;
        const per = impacts.map((imp) => cells.get(`${EFFORTS[col]}-${imp}`) ?? []);
        const crowded = per.some((list) => !fits(list.length, x1 - x0, bandH - 8));
        if (crowded) {
          grid(per.flat(), x0, x1, top ? 10 : 54, top ? 46 : 88); // ruimte voor de naam van het vlak
        } else {
          per.forEach((list, j) => {
            if (!list.length) return;
            // bovenste rij iets lager, zodat de naam van het vlak vrij blijft
            const y0 = (top ? 0 : 50) + j * bandH + (top && j === 0 ? 8 : 4);
            grid(list, x0, x1, y0, (top ? 0 : 50) + (j + 1) * bandH - 4);
          });
        }
      }
    }
  } else {
    // bolletjes die te dicht op elkaar komen, schuiven een rijtje op
    const taken: { x: number; y: number }[] = [];
    for (const e of [...items].sort((a, b) => a.cost! - b.cost!)) {
      const x = costX(e.cost!);
      let y = impactY(e.impact ?? 3);
      for (let k = 1; taken.some((t) => Math.abs(t.x - x) < 8.5 && Math.abs(t.y - y) < 8) && k < 8; k++) y = impactY(e.impact ?? 3) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 8.5;
      // nooit over de middellijn: bovenste helft blijft boven, onderste onder
      y = (e.impact ?? 3) >= 4 ? Math.min(46, Math.max(4, y)) : Math.min(96, Math.max(54, y));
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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', padding: '0 4px' }}>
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
                  <span className="row-sub">{v ? `${nameWithRoom(p)} · nog kiezen` : [roomOf(p), axis === 'kosten' && e.cost != null ? formatRange(estimate(p)) : STATE_LABEL[d.state[e.id]]].filter(Boolean).join(' · ')}</span>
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
      <div style={{ display: 'flex', padding: '0 4px', justifyContent: 'flex-end' }}>
        <button className="link-btn" onClick={() => { setOnlyOpen(!onlyOpen); setPicked(undefined); }}>{onlyOpen ? 'Toon wachtende' : 'Verberg wachtende'}</button>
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
                      <span className="row-sub">{[roomOf(p), v ? 'Nog kiezen' : STATE_LABEL[d.state[e.id]]].filter(Boolean).join(' · ')}</span>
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
          <div className="section-head"><span className="section-label">Nog geen prijs</span></div>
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

/**
 * Zoeken in naam, ruimte, notities, stappen, offertes en varianten; ook afgeronde projecten.
 * Treffers in de naam eerst; anders staat erbij waar het gevonden is.
 */
function searchProjects(data: AppData, query: string): { id: string; where: string }[] {
  const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const words = norm(query).split(/\s+/).filter(Boolean);
  const hits: { id: string; where: string; score: number }[] = [];
  for (const p of Object.values(data.projects)) {
    const fields: [string, string, number][] = [
      ['', p.title, 3], ['', p.room, 2], ['in notities', p.notes, 1],
      ['in stappen', p.steps.map((x) => x.title).join(' '), 1],
      ['in offertes', p.quotes.map((x) => `${x.party} ${x.note ?? ''} ${x.contact ?? ''}`).join(' '), 1],
      ['in ontwerp', p.variants.map((v) => `${v.title} ${v.notes} ${v.pros.join(' ')} ${v.cons.join(' ')}`).join(' '), 1],
    ];
    const all = norm(fields.map((f) => f[1]).join(' '));
    if (!words.every((w) => all.includes(w))) continue;
    const best = fields.filter((f) => words.some((w) => norm(f[1]).includes(w))).sort((a, b) => b[2] - a[2])[0];
    hits.push({ id: p.id, where: best?.[0] ?? '', score: (best?.[2] ?? 0) * 10 + (norm(p.title).startsWith(words[0]) ? 5 : 0) + (p.status !== 'klaar' ? 1 : 0) });
  }
  return hits.sort((a, b) => b.score - a.score || data.projects[a.id].title.localeCompare(data.projects[b.id].title, 'nl')).map(({ id, where }) => ({ id, where }));
}

/** Ruimte hernoemen; geldt voor alle projecten in die ruimte. */
function RoomSheet({ room, onClose }: { room: string; onClose: () => void }) {
  const data = useData();
  const none = room === 'Zonder ruimte';
  const [name, setName] = useState(none ? '' : room);
  const n = Object.values(data.projects).filter((p) => (p.room || 'Zonder ruimte') === room).length;
  const exists = Object.values(data.projects).some((p) => p.room === name.trim()) && name.trim() !== room;
  const save = (close: () => void) => {
    if (!name.trim() || name.trim() === room) { close(); return; }
    renameRoom(none ? '' : room, name.trim());
    toast(exists ? `Samengevoegd met ${name.trim()}` : 'Ruimte hernoemd');
    close();
  };
  return (
    <Sheet onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-header">
            <button style={{ textAlign: 'left' }} onClick={close}>Annuleer</button>
            <span className="title">{none ? 'Ruimte geven' : 'Ruimte hernoemen'}</span>
            <button style={{ textAlign: 'right', fontWeight: 600 }} disabled={!name.trim()} onClick={() => save(close)}>Bewaar</button>
          </div>
          <div className="sheet-body">
            <input className="text-input big" placeholder="Naam van de ruimte" value={name} autoFocus onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') save(close); }} enterKeyHint="done" />
            <span className="row-sub" style={{ padding: '0 4px' }}>
              {exists ? `${name.trim()} bestaat al; de ${n} ${n === 1 ? 'project wordt' : 'projecten worden'} samengevoegd.` : `Geldt voor ${n} ${n === 1 ? 'project' : 'projecten'}.`}
            </span>
          </div>
        </>
      )}
    </Sheet>
  );
}

export function RuimtesScreen({ nav }: { nav: Nav }) {
  const data = useData();
  const [renaming, setRenaming] = useState<string>();
  const [query, setQuery] = useState('');
  const d = useDerived();
  const hide = useHideDone();
  const results = query.trim() ? searchProjects(data, query) : undefined;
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
      <div className="find-bar">
        <Icon name="search" size={17} />
        <input className="search-field" type="search" placeholder="Zoek in projecten" value={query} onChange={(e) => setQuery(e.target.value)} enterKeyHint="search" aria-label="Zoek in projecten" />
        {query && <button className="search-clear" aria-label="Wis zoekopdracht" onClick={() => setQuery('')}><Icon name="close" size={12} stroke={3} /></button>}
      </div>
      {results ? (
        <div className="stack" style={{ marginTop: 10 }}>
          {results.length ? (
            <div className="list">
              {results.map(({ id, where }) => (
                <button key={id} className="row tappable" onClick={() => nav.openProject(id)}>
                  <ProjectIcon p={data.projects[id]} size={32} state={d.state[id]} />
                  <span className="row-main">
                    <span className="row-title">{data.projects[id].title}</span>
                    <span className="row-sub">{[data.projects[id].room, STATE_LABEL[d.state[id]], where].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : <div className="empty"><p>Niets gevonden voor “{query.trim()}”.</p></div>}
        </div>
      ) : (
      <div className="stack" style={{ marginTop: 14 }}>
        {rooms.length === 0 && <div className="empty"><p>{Object.keys(data.projects).length ? 'Alles is klaar. Goed bezig!' : 'Nog geen projecten.'}</p></div>}
        {rooms.map((r) => {
          const ids = groups.get(r)!.sort((a, b) => order.indexOf(d.state[a]) - order.indexOf(d.state[b]));
          const all = Object.values(data.projects).filter((p) => (p.room || 'Zonder ruimte') === r);
          const done = all.filter((p) => p.status === 'klaar').length;
          return (
            <div className="section" key={r}>
              <div className="section-head">
                <button className="section-label room-btn" onClick={() => setRenaming(r)} aria-label={`${r} hernoemen`}>{r}<Icon name="pencil" size={12} stroke={2.4} /></button>
                <span className="section-meta">{done} van {all.length} klaar</span>
              </div>
              <div className="list">{ids.map((id) => <Row key={id} id={id} nav={nav} showRoom={false} />)}</div>
            </div>
          );
        })}
        <HiddenNote />
      </div>
      )}
      {renaming && <RoomSheet room={renaming} onClose={() => setRenaming(undefined)} />}
    </ScreenShell>
  );
}
