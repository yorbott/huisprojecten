import { useState } from 'react';
import { bestScore, effortOf, estimate, formatRange, goalInfo, isForMe, isRecurring, nameWithRoom, pendingChoice, repeatLabel, roomOf, timeSlots, whoLabel, type Derived, type TimeSlot } from '../logic';
import { dismissUnlock, getActor, replaceAll, useData, useDerived } from '../store';
import { useSyncConfig, useSyncStatus } from '../sync';
import { BudgetCard, BudgetSheet } from './Budget';
import { sampleData } from '../sample';
import type { AppData, Project } from '../types';
import { EFFORT_SHORT, Icon, ProjectIcon, ScreenShell, toast, useSticky } from '../ui';
import { SearchAndNew } from './Search';
import { NextStep } from './Steps';
import type { Nav } from '../App';

/** Het ene label op een kaart: wat je moet weten voordat je dit project kiest. */
function cardHint(p: Project, d: Derived, data: AppData, nextOnRoute?: boolean): { tone: 'blue' | 'orange' | 'grey'; icon: string; text: string } | undefined {
  if (isRecurring(p)) return { tone: 'orange', icon: 'repeat', text: `Onderhoud · ${repeatLabel(p.repeatMonths)}` };
  const name = (id: string) => { const x = data.projects[id]; return x.room === p.room ? x.title : nameWithRoom(x); };
  const root = d.alt.rootOf[p.id];
  const others = d.alt.chosen[root] ? undefined : d.alt.members[root]?.filter((m) => m !== p.id);
  if (others?.length) return { tone: 'orange', icon: 'tree', text: `Nog kiezen: dit of ${others.map(name).join(' of ')}` };
  if (nextOnRoute) return { tone: 'blue', icon: 'flag', text: 'Volgende stap naar je doel' };
  const first = p.deps.filter((x) => x.kind === 'soft' && data.projects[x.id] && data.projects[x.id].status !== 'klaar' && d.state[x.id] !== 'afgevallen');
  if (first.length) return { tone: 'grey', icon: 'clock', text: `Liefst na ${first.map((x) => name(x.id)).join(' en ')}` };
  const n = d.unlocks[p.id].length;
  if (n) return { tone: 'orange', icon: 'unlock', text: `Maakt ${n} ${n === 1 ? 'project' : 'projecten'} vrij` };
  return undefined;
}

/** Eén rustige kaart: titel, één regel uitleg (ruimte, wie, tijd, kosten), hooguit één label. */
export function ProjectCard({ p, d, nav, nextOnRoute }: { p: Project; d: Derived; nav: Nav; nextOnRoute?: boolean }) {
  const hint = cardHint(p, d, useData(), nextOnRoute);
  const effort = pendingChoice(p) ? undefined : effortOf(p); // hangt nog af van de variant die je kiest
  const sub = [p.room, whoLabel(p.who, getActor()), effort ? EFFORT_SHORT[effort] : '', formatRange(estimate(p))].filter(Boolean).join(' · ');
  return (
    <button className="card project-card tappable" onClick={() => nav.openProject(p.id)}>
      <div className="title-row">
        <ProjectIcon p={p} size={40} />
        <span className="row-main">
          <span className="title">{p.title}</span>
          {sub && <span className="row-sub" style={{ fontSize: 13 }}>{sub}</span>}
        </span>
        <span className="chev"><Icon name="chevronRight" size={16} stroke={2.5} /></span>
      </div>
      {hint && <span className={`hint ${hint.tone}`}><Icon name={hint.icon} size={13} stroke={2.4} />{hint.text}</span>}
    </button>
  );
}

/** Je doel, met de stap die je er nu voor kunt zetten. */
function GoalCard({ nav }: { nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const info = goalInfo(data, d);
  if (!info) return null;
  const { goal, nextId, left, total, done } = info;
  // is het doel zelf aan de beurt, dan zegt de regel erboven genoeg
  const next = nextId && nextId !== goal.id ? data.projects[nextId] : undefined;
  return (
    <div className="card goal-now">
      <button className="card-main tappable" onClick={() => nav.openProject(goal.id)}>
        <span className="route-flag"><Icon name="flag" size={20} stroke={2.2} /></span>
        <span className="row-main" style={{ gap: 6 }}>
          <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: -5 }}>
            <span className="row-sub eyebrow">Jouw doel</span>
            <span className="row-sub" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{next || !nextId ? `nog ${left} ${left === 1 ? 'stap' : 'stappen'}` : d.state[goal.id] === 'bezig' ? 'Bezig' : 'Kan nu'}</span>
          </span>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{goal.title}</span>
          <span className="progress"><span style={{ display: 'block', height: '100%', borderRadius: 3, background: 'var(--accent)', width: `${total ? (done / total) * 100 : 0}%` }} /></span>
        </span>
      </button>
      {next && (
        <button className="goal-next tappable" onClick={() => nav.openProject(next.id)}>
          <ProjectIcon p={next} size={26} />
          <span className="row-main" style={{ fontSize: 15 }}><span><span className="next-label">{d.state[next.id] === 'bezig' ? 'Bezig: ' : 'Volgende: '}</span>{next.room === goal.room ? next.title : nameWithRoom(next)}</span></span>
          <span className="chev"><Icon name="chevronRight" size={16} stroke={2.5} /></span>
        </button>
      )}
    </div>
  );
}

export function LevelCard({ d, onOpen }: { d: Derived; onOpen: () => void }) {
  const l = d.level;
  return (
    <button className="card pad tappable" style={{ display: 'flex', alignItems: 'center', gap: 14, border: 0, width: '100%', textAlign: 'left', fontSize: 'inherit' }} onClick={onOpen} aria-label={`Huislevel ${l.level}, uitleg over punten`}>
      <div className="level-badge sm"><small>HUIS</small><b>{l.level}</b></div>
      <div className="row-main" style={{ gap: 6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>Huislevel {l.level}</span>
          <span className="row-sub">nog {l.toNext} pt</span>
        </div>
        <div className="progress xp"><div style={{ width: `${Math.max(3, l.progress * 100)}%` }} /></div>
      </div>
      <span className="chev"><Icon name="chevronRight" size={16} stroke={2.5} /></span>
    </button>
  );
}

const MINE_KEY = 'huisprojecten-voor-mij';

const SLOTS: { id: TimeSlot | 'alles'; label: string; empty: string }[] = [
  { id: 'alles', label: 'Alles', empty: '' },
  { id: 'middag', label: 'Middag', empty: 'Er is nu geen klus van een middag.' },
  { id: 'weekend', label: 'Weekend', empty: 'Er is nu geen klus van een weekend.' },
  { id: 'langer', label: 'Langer', empty: 'Er is nu geen klus van langer dan een weekend.' },
];

export function NuScreen({ nav }: { nav: Nav }) {
  const data = useData();
  const d = useDerived();
  const [showAll, setShowAll] = useSticky('nu-alles', false);
  const [slot, setSlot] = useSticky<TimeSlot | 'alles'>('nu-tijd', 'alles');
  const [budgetOpen, setBudgetOpen] = useState(false);
  const shared = useSyncConfig();
  const syncProblem = useSyncStatus().attention;
  const me = shared?.name ?? '';
  const [mine, setMineState] = useState(() => { try { return localStorage.getItem(MINE_KEY) === '1'; } catch { return false; } });
  const setMine = (v: boolean) => { setMineState(v); try { localStorage.setItem(MINE_KEY, v ? '1' : '0'); } catch { /* niet beschikbaar */ } };
  // 'Voor mij' heeft pas zin als er iets is toegewezen aan iemand anders
  const canFilter = !!me && Object.values(data.projects).some((p) => p.who && p.who !== 'Samen' && p.who !== me);
  const filterMine = canFilter && mine;
  const all = Object.values(data.projects).filter((p) => !filterMine || isForMe(p, me));
  const busy = all.filter((p) => d.state[p.id] === 'bezig');
  const available = all
    .filter((p) => d.state[p.id] === 'beschikbaar')
    .sort((a, b) => bestScore(b, d, data.projects) - bestScore(a, d, data.projects));
  // hoeveel tijd heb je? Pas nuttig als er echt iets te kiezen valt
  const canPickTime = slot !== 'alles' || available.length > 3;
  const fitting = slot === 'alles' ? available : available.filter((p) => timeSlots(p).includes(slot));
  const unknown = slot === 'alles' ? 0 : available.filter((p) => !timeSlots(p).length).length;
  const top = showAll ? fitting : fitting.slice(0, 3);
  const nextRouteId = goalInfo(data, d)?.nextId;
  const unlock = data.lastUnlock;
  const unlockTitles = unlock?.ids.map((i) => data.projects[i]).filter((p) => p && d.state[p.id] !== 'klaar' && d.state[p.id] !== 'op_slot') ?? [];

  return (
    <ScreenShell
      title="Nu"
      left={<button className={`icon-btn plain${syncProblem ? ' alert' : ''}`} aria-label={syncProblem ? 'Instellingen, bijwerken lukt niet' : 'Instellingen'} onClick={nav.openSettings}><Icon name="gear" size={19} /></button>}
      right={<SearchAndNew nav={nav} />}
    >
      {budgetOpen && <BudgetSheet nav={nav} onClose={() => setBudgetOpen(false)} />}
      {Object.keys(data.projects).length === 0 ? (
        <div className="empty">
          <div className="level-badge"><small>HUIS</small><b>1</b></div>
          <h2>Welkom thuis</h2>
          <p>Zet hier alles neer wat je aan je huis wilt doen. Geef aan wat eerst moet, en de app zoekt zelf uit wat je nu kunt oppakken.</p>
          <button className="btn primary" style={{ marginTop: 8 }} onClick={() => nav.openNew()}>Eerste project toevoegen</button>
          {!shared && <button className="btn secondary" onClick={() => {
            const undo = replaceAll(sampleData());
            if (data.ideas.length) toast('Voorbeeldhuis geladen', { label: 'Herstel', onClick: undo });
          }}>Bekijk een voorbeeldhuis</button>}
        </div>
      ) : (
        <div className="stack" style={{ marginTop: 14, gap: 22 }}>
          <GoalCard nav={nav} />
          <LevelCard d={d} onOpen={nav.openLevel} />
          <BudgetCard onOpen={() => setBudgetOpen(true)} />
          {canFilter && (
            <div className="segmented" style={{ margin: '-6px 0' }}>
              <button className={!mine ? 'on' : ''} onClick={() => setMine(false)}>Iedereen</button>
              <button className={mine ? 'on' : ''} onClick={() => setMine(true)}>Voor mij</button>
            </div>
          )}

          {unlock && unlockTitles.length > 0 && (
            <div className="banner">
              <span className="round"><Icon name="unlock" size={16} stroke={2.2} /></span>
              <button className="row-main" style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', color: 'inherit', cursor: 'pointer' }} onClick={() => nav.openProject(unlockTitles[0].id)}>
                <span style={{ fontSize: 15, fontWeight: 600 }}>Je kunt nu beginnen aan</span>
                <span style={{ fontSize: 13 }}>{unlockTitles.map((p) => nameWithRoom(p)).join(' en ')}</span>
              </button>
              <button className="del-btn" aria-label="Melding sluiten" onClick={dismissUnlock} style={{ color: 'inherit' }}><Icon name="close" size={16} /></button>
            </div>
          )}

          {busy.length > 0 && (
            <div className="section">
              <div className="section-head"><span className="section-label">Bezig</span></div>
              <div className="stack" style={{ gap: 10 }}>
                {busy.map((p) => {
                  const done = p.steps.filter((s) => s.done).length;
                  return (
                    <div key={p.id} className="card project-card">
                      <button className="card-main column tappable" onClick={() => nav.openProject(p.id)}>
                      <div className="title-row">
                        <ProjectIcon p={p} size={40} />
                        <span className="row-main">
                          <span className="title">{p.title}</span>
                          <span className="row-sub" style={{ fontSize: 13 }}>
                            {[roomOf(p), whoLabel(p.who, me), p.steps.length ? `${done} van ${p.steps.length} stappen gedaan` : ''].filter(Boolean).join(' · ') || p.room}
                          </span>
                        </span>
                        <span className="chev"><Icon name="chevronRight" size={16} stroke={2.5} /></span>
                      </div>
                      {p.steps.length > 0 && <div className="progress"><div style={{ width: `${(done / p.steps.length) * 100}%` }} /></div>}
                      </button>
                      <NextStep p={p} state="bezig" nav={nav} />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="section">
            <div className="section-head">
              <span className="section-label">Kan nu</span>
              {available.length > 0 && <span className="section-meta">beste keuze eerst</span>}
            </div>
            {canPickTime && (
              <div className="segmented" role="radiogroup" aria-label="Hoeveel tijd heb je?" style={{ marginBottom: 4 }}>
                {SLOTS.map((s) => <button key={s.id} role="radio" aria-checked={slot === s.id} className={slot === s.id ? 'on' : ''} onClick={() => setSlot(s.id)}>{s.label}</button>)}
              </div>
            )}
            {available.length === 0 ? (
              <div className="card pad row-sub" style={{ fontSize: 14 }}>Er is nu niets wat je kunt oppakken. Rond eerst een lopend project af of voeg een nieuw project toe.</div>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {top.map((p) => <ProjectCard key={p.id} p={p} d={d} nav={nav} nextOnRoute={p.id === nextRouteId} />)}
                {fitting.length === 0 && <div className="card pad row-sub" style={{ fontSize: 14 }}>{SLOTS.find((s) => s.id === slot)!.empty}</div>}
                {unknown > 0 && <span className="row-sub" style={{ fontSize: 13, padding: '0 4px' }}>Bij {unknown} {unknown === 1 ? 'project' : 'projecten'} is nog geen moeite ingevuld.</span>}
                {fitting.length > 3 && (
                  <button className="link-btn" style={{ fontSize: 15, padding: '4px 4px' , textAlign: 'left' }} onClick={() => setShowAll(!showAll)}>
                    {showAll ? 'Toon minder' : `Toon alle ${fitting.length}`}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </ScreenShell>
  );
}
