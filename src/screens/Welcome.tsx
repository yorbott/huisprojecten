import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react';
import { useLayer } from '../back';
import { canInstall, install, isAndroid, isIOS, isStandalone } from '../device';
import { roomColor } from '../projectIcon';
import { sampleData } from '../sample';
import { createProject, getData, replaceAll } from '../store';
import { useSyncConfig } from '../sync';
import type { Effort, ProjectState } from '../types';
import { Icon, ProjectIcon, toast, useClosing, useQuickAdd } from '../ui';

/**
 * 'Zo werkt de app': één verhaal zonder veel tekst. Dezelfde blokjes vallen eerst in een huis, komen dan in
 * volgorde te staan (die vink je zelf af) en worden daarna de vier plekken in de app. Aan het eind kies je je
 * eerste klussen, zodat je in je eigen huis uitkomt en niet in een lege app.
 */

type Panel = 'huis' | 'volgorde' | 'plekken' | 'installeer' | 'start';
/** wat er op het toneel te zien is; `eigen` = het slot, met je zelf gekozen klussen in huis */
type Scene = Panel | 'eigen';

export function loadExample() {
  const hadIdeas = getData().ideas.length > 0;
  const undo = replaceAll(sampleData());
  if (hadIdeas) toast('Voorbeeldhuis geladen', { label: 'Herstel', onClick: undo });
}

/* ---------- Het toneel: een vast vlak van 320 bij 300, dat meeschaalt met het scherm ---------- */

const W = 320;
const H = 300;

interface Actor { title: string; room: string; icon?: string; /** plek in het huis */ home: [number, number]; /** plek in de volgorde; wie er geen heeft, stapt opzij */ chain?: number }
const ACTORS: Actor[] = [
  { title: 'Leidingen', room: 'Heel het huis', icon: 'Droplets', home: [103, 246], chain: 0 },
  { title: 'Tegels', room: 'Badkamer', icon: 'Grid3X3', home: [103, 150], chain: 1 },
  { title: 'Douche', room: 'Badkamer', icon: 'ShowerHead', home: [217, 150], chain: 2 },
  { title: 'Verven', room: 'Woonkamer', icon: 'PaintRoller', home: [217, 246] },
  { title: 'Zolder', room: 'Zolder', icon: 'Archive', home: [160, 66] },
];
const chainY = (i: number) => 42 + i * 108;

/** Plekken in huis, van beneden naar boven, voor de klussen die je zelf koos. */
const ROOMS: [number, number][] = [[103, 246], [217, 246], [103, 150], [217, 150], [160, 66]];

function Stage({ panel, done = 0, onTick, actors = ACTORS }: { panel: Scene; done?: number; onTick?: () => void; actors?: Actor[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setScale(Math.max(0.5, Math.min(1.2, el.clientHeight / (H + 16), el.clientWidth / (W + 16))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const chain = panel === 'volgorde';
  const inside = panel === 'huis' || panel === 'eigen';
  return (
    <div className="ob-fit" ref={ref}>
      <div className={`ob-stage ${inside ? 'huis' : panel}`} style={{ width: W, height: H, transform: `scale(${scale})` }}>
        <svg className="ob-house" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <path className="fill" d="M160 12L28 112h18v180h228V112h18z" />
          <path className="line" pathLength={1} d="M46 292V104M46 292h228V104M22 118L160 12l138 106" />
          <path className="line thin" pathLength={1} d="M46 104h228M46 198h228M160 104v188" />
        </svg>
        <svg className="ob-lines" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          {[0, 1].map((i) => <path key={i} pathLength={1} className={done > i ? 'done' : ''} style={{ transitionDelay: chain ? `${0.45 + i * 0.2}s` : '0s' }} d={`M160 ${chainY(i) + 41}V${chainY(i + 1) - 41}`} />)}
        </svg>

        {actors.map((a, i) => {
          const at = a.chain;
          const state: ProjectState | undefined = !chain || at == null ? undefined : at < done ? 'klaar' : at === done ? 'beschikbaar' : 'op_slot';
          const now = state === 'beschikbaar';
          const [x, y] = inside ? a.home : at != null ? [160, chainY(at)] : [a.home[0] < 200 ? -40 : W + 40, a.home[1]];
          const gone = panel === 'plekken' || (chain && at == null);
          const to = panel === 'plekken' ? [160, 140] : [x, y];
          return (
            <div key={a.title} className={`ob-actor${gone ? ' gone' : ''}`} style={{ transform: `translate(${to[0] - 52}px, ${to[1] - 41}px) scale(${gone ? 0.4 : 1})`, transitionDelay: `${i * 0.05}s` }}>
              <button className={`ob-node ${state ?? 'plain'}`} style={{ animationDelay: `${0.5 + i * 0.13}s` }} disabled={!now} tabIndex={now ? 0 : -1} aria-hidden={!now} aria-label={`${a.title} afvinken`} onClick={onTick}>
                <ProjectIcon p={a} size={36} state={state} />
                <span className="ob-name">{a.title}</span>
                {now && <span className="tree-tag also" key={`tag${done}`}>Kan nu</span>}
              </button>
              {now && done === 0 && <span className="ob-hand" aria-hidden="true"><Icon name="pointer" size={34} stroke={1.8} /></span>}
              {state === 'klaar' && <span className="ob-plus" aria-hidden="true">+30</span>}
            </div>
          );
        })}
        {chain && done > 0 && <div className="level-badge sm ob-level" key={done} aria-hidden="true"><small>HUIS</small><b>{done + 1}</b></div>}

        <div className="ob-tiles" aria-hidden={panel !== 'plekken'}>
          {PLACES.map((p, i) => (
            <div key={p.name} className="ob-tile" style={{ transitionDelay: panel === 'plekken' ? `${0.12 + i * 0.09}s` : '0s' }}>
              <svg viewBox="0 0 120 60" aria-hidden="true">{p.art}</svg>
              <b><Icon name={p.icon} size={18} />{p.name}</b>
              <span>{p.hint}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** De vier tabbladen, met hetzelfde icoon als onderin de app en een klein tekeningetje van wat je er ziet. */
const PLACES: { name: string; icon: string; hint: string; art: ReactNode }[] = [
  { name: 'Nu', icon: 'bolt', hint: 'wat kan ik doen?', art: (<>
    <rect className="a-card" x="10" y="8" width="100" height="44" rx="10" />
    <circle className="a-ring" cx="30" cy="30" r="9" /><circle className="a-dot" cx="30" cy="30" r="9.5" /><path className="a-check" d="M25.5 30l3.2 3.2 6-6.2" />
    <rect className="a-ink" x="48" y="21" width="48" height="6" rx="3" /><rect className="a-soft" x="48" y="33" width="32" height="5" rx="2.5" />
  </>) },
  { name: 'Plan', icon: 'tree', hint: 'wat moet eerst?', art: (<>
    <path className="a-line" d="M60 20v8M32 40v-4a8 8 0 0 1 8-8h40a8 8 0 0 1 8 8v4" />
    <rect x="48" y="4" width="24" height="17" rx="5" style={{ fill: 'var(--green)' }} /><path className="a-check" d="M55 12.5l3.4 3.4 6-6.4" />
    <rect x="20" y="39" width="24" height="17" rx="5" style={{ fill: 'var(--accent)' }} /><rect x="76" y="39" width="24" height="17" rx="5" style={{ fill: 'var(--text-3)' }} />
  </>) },
  { name: 'Ruimtes', icon: 'house', hint: 'per kamer', art: (<>
    <path d="M60 2L24 26h72z" style={{ fill: 'var(--fill)' }} />
    {['Badkamer', 'Slaapkamer', 'Keuken', 'Woonkamer'].map((r, i) => <rect key={r} x={31 + (i % 2) * 30} y={28 + Math.floor(i / 2) * 15} width="28" height="13" rx="3" style={{ fill: roomColor(r) }} />)}
  </>) },
  { name: 'Ideeën', icon: 'bulb', hint: 'voor later', art: (<>
    <path className="a-glow" d="M60 6a16 16 0 0 0-9 29v5h18v-5a16 16 0 0 0-9-29z" /><path className="a-line" d="M53 46h14M55 52h10" />
    <path className="a-rays" d="M30 22h-7M97 22h-7M37 6l-5-4M83 6l5-4" />
  </>) },
];

/* ---------- Op het beginscherm zetten ---------- */

function InstallSteps() {
  const steps: [ReactNode, ReactNode][] = isIOS
    ? [[<Icon key="i" name="share" size={26} />, 'Tik op Deel'], [<Icon key="i" name="plusSquare" size={26} />, 'Zet op beginscherm'], [<img key="i" src="./icon.svg" alt="" width={44} height={44} />, 'Open Huis']]
    : [[<Icon key="i" name="moreVertical" size={26} />, 'Tik op het menu'], [<Icon key="i" name="plusSquare" size={26} />, 'App installeren'], [<img key="i" src="./icon.svg" alt="" width={44} height={44} />, 'Open Huis']];
  return (
    <div className="ob-fit">
      <ol className="ob-install">
        {steps.map(([icon, text], i) => <li key={i} style={{ animationDelay: `${i * 0.8}s` }}><span className="ob-install-icon">{icon}</span><b>{text}</b></li>)}
      </ol>
    </div>
  );
}

/* ---------- Je eerste klussen ---------- */

interface Starter { title: string; room: string; effort?: Effort; impact?: number }
const STARTERS: Starter[] = [
  { title: 'Muren verven', room: 'Woonkamer', effort: 'M', impact: 4 },
  { title: 'Kraan maken', room: 'Badkamer', effort: 'S', impact: 3 },
  { title: 'Vloer leggen', room: 'Woonkamer', effort: 'L', impact: 5 },
  { title: 'Lamp ophangen', room: 'Slaapkamer', effort: 'S', impact: 2 },
  { title: 'Nieuwe keuken', room: 'Keuken', effort: 'XL', impact: 5 },
  { title: 'Kast ophangen', room: 'Slaapkamer', effort: 'S', impact: 3 },
  { title: 'Tuin opknappen', room: 'Tuin', effort: 'L', impact: 4 },
  { title: 'Zolder opruimen', room: 'Zolder', effort: 'M', impact: 3 },
];

export function Welcome({ from, onClose, onStarted, onPair }: {
  /** `start`: meteen naar het kiezen van je eerste klussen */
  from: 'uitleg' | 'start';
  onClose: () => void;
  /** er staat nu iets in huis: laat het zien */
  onStarted: () => void;
  onPair: () => void;
}) {
  const shared = !!useSyncConfig();
  const [empty] = useState(() => !Object.keys(getData().projects).length);
  const [panels] = useState<Panel[]>(() => [
    'huis', 'volgorde', 'plekken',
    // in de browser eerst installeren: op iOS heeft de app op het beginscherm een eigen, lege opslag
    ...((isIOS || isAndroid) && !isStandalone() ? ['installeer' as const] : []),
    ...(empty ? ['start' as const] : []),
  ]);
  const [at, setAt] = useState(() => (from === 'start' ? panels.length - 1 : 0));
  const { leaving, close } = useClosing(onClose, 320);
  const panel = panels[at];
  const last = at === panels.length - 1;
  const go = (n: number) => { (document.activeElement as HTMLElement | null)?.blur?.(); setAt(Math.max(0, Math.min(panels.length - 1, n))); };
  useLayer(!leaving, () => (at > 0 ? go(at - 1) : close()));

  // de volgorde: zelf afvinken. Doe je niets, dan doet het voorbeeld de eerste voor
  const [done, setDone] = useState(0);
  useEffect(() => {
    if (panel !== 'volgorde' || done) return;
    const t = window.setTimeout(() => setDone(1), 6000);
    return () => window.clearTimeout(t);
  }, [panel, done]);

  const [own, setOwn] = useState<Starter[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const toggle = (t: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(t)) n.add(t); return n; });
  const { value: typed, add, field } = useQuickAdd((title) => { setOwn((l) => (l.some((x) => x.title === title) ? l : [{ title, room: '' }, ...l])); setPicked((s) => new Set(s).add(title)); });
  const choices = [...own, ...STARTERS];
  const count = picked.size + (typed.trim() && !picked.has(typed.trim()) ? 1 : 0);
  const finish = () => { onStarted(); close(); };
  // het slot: je klussen vallen in je eigen huis, en daarna sta je op Nu. Tikken slaat het over
  const [moved, setMoved] = useState<Starter[]>();
  useEffect(() => {
    if (!moved) return;
    const t = window.setTimeout(finish, 1500 + Math.min(5, moved.length) * 130);
    return () => window.clearTimeout(t);
  }, [moved]);
  const start = () => {
    const extra = typed.trim() && !own.some((x) => x.title === typed.trim()) ? [{ title: typed.trim(), room: '' } as Starter] : [];
    const list = [...choices.filter((c) => picked.has(c.title)), ...extra];
    for (const c of list) createProject({ ...c, deps: [] });
    (document.activeElement as HTMLElement | null)?.blur?.();
    setMoved(list);
  };

  const [installable, setInstallable] = useState(canInstall);
  const text: Record<Panel, [string, ReactNode]> = {
    huis: ['Welkom thuis', 'Al je klussen op één plek.'],
    volgorde: ['Eerst dit, dan dat', ['Tik op Leidingen om af te vinken.', 'Slot eraf: Tegels kan nu.', 'En nu de Douche!', 'Klaar! Je huis groeit mee.'][done]],
    plekken: ['Hier vind je alles', <>Met <span className="ob-inline-plus"><Icon name="plus" size={13} stroke={3} /></span> zet je er een klus bij.</>],
    installeer: ['Zet Huis op je beginscherm', isIOS ? 'Doe dit eerst. Wat je hier invult, gaat niet mee.' : 'Dan opent hij als een echte app.'],
    start: ['Waar begin je mee?', 'Tik aan wat je wilt doen.'],
  };

  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => { touch.current = (e.target as HTMLElement).closest('input') ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY }; };
  const onTouchEnd = (e: TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s) return;
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) go(at + (dx < 0 ? 1 : -1));
  };

  if (moved) {
    return (
      <div className={`welcome${leaving ? ' leaving' : ''}`} role="dialog" aria-modal="true" aria-label="Jouw huis" onClick={finish}>
        <div className="ob-top" />
        <Stage panel="eigen" actors={moved.slice(0, ROOMS.length).map((m, i) => ({ ...m, home: ROOMS[i] }))} />
        <div className="ob-text" role="status">
          <h1>Jouw huis</h1>
          <p>{moved.length === 1 ? 'Je eerste klus staat klaar.' : `${moved.length} klussen staan klaar.`}</p>
        </div>
        <div className="ob-bottom still" />
      </div>
    );
  }

  return (
    <div className={`welcome${leaving ? ' leaving' : ''}`} role="dialog" aria-modal="true" aria-label="Zo werkt de app" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="ob-top">
        {at > 0 ? <button className="icon-btn plain" aria-label="Vorige" onClick={() => go(at - 1)}><Icon name="chevronLeft" size={20} stroke={2.4} /></button> : <span />}
        <button className="link-btn" onClick={close}>{empty ? 'Overslaan' : 'Sluit'}</button>
      </div>

      {panel === 'start' ? (
        <div className="ob-start" key="start">
          <div className="ob-text left"><h1>{text.start[0]}</h1><p>{text.start[1]}</p></div>
          <div className="ob-choices">
            {choices.map((c, i) => {
              const on = picked.has(c.title);
              return (
                <button key={c.title} className={`ob-choice${on ? ' on' : ''}`} aria-pressed={on} style={{ '--i': i } as CSSProperties} onClick={() => toggle(c.title)}>
                  <ProjectIcon p={c} size={34} />
                  <span>{c.title}</span>
                  <span className={`check${on ? ' on' : ''}`}>{on && <Icon name="check" size={12} stroke={3.5} />}</span>
                </button>
              );
            })}
          </div>
          <form className="idea-input ob-own" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <input className="text-input" placeholder="Of typ je eigen klus…" aria-label="Eigen klus" enterKeyHint="done" {...field} />
            <button type="submit" className="icon-btn filled" aria-label="Eigen klus toevoegen" disabled={!typed.trim()} style={{ opacity: typed.trim() ? 1 : 0.35 }}><Icon name="plus" size={18} stroke={2.5} /></button>
          </form>
        </div>
      ) : (
        <>
          {panel === 'installeer' ? <InstallSteps /> : <Stage panel={panel} done={done} onTick={() => setDone((n) => n + 1)} />}
          <div className="ob-text" aria-live="polite">
            <h1 key={`titel-${panel}`}>{text[panel][0]}</h1>
            <p key={`tekst-${panel}${panel === 'volgorde' ? done : ''}`}>{text[panel][1]}</p>
          </div>
        </>
      )}

      <div className="ob-bottom">
        <div className="ob-dots" role="tablist" aria-label="Schermen">
          {panels.map((p, i) => <button key={p} role="tab" aria-selected={i === at} aria-label={`Scherm ${i + 1} van ${panels.length}`} className={i === at ? 'on' : ''} onClick={() => go(i)} />)}
        </div>
        {panel === 'start' ? (
          <>
            <button className="btn primary" disabled={!count} onClick={start}>{count ? `Zet ${count} ${count === 1 ? 'klus' : 'klussen'} in mijn huis` : 'Kies een klus'}</button>
            {!shared && (
              <div className="ob-links">
                <button className="link-btn" onClick={() => { loadExample(); finish(); }}>Voorbeeldhuis</button>
                <button className="link-btn" onClick={() => { close(); window.setTimeout(onPair, 330); }}>Ik heb een code</button>
              </div>
            )}
          </>
        ) : panel === 'installeer' ? (
          <>
            {installable && <button className="btn primary" onClick={async () => { const ok = await install(); setInstallable(false); if (ok) { if (last) close(); else go(at + 1); } }}>Installeer Huis</button>}
            <button className="btn secondary" onClick={() => (last ? close() : go(at + 1))}>{last ? 'Klaar' : 'Verder in de browser'}</button>
          </>
        ) : (
          <button className="btn primary" onClick={() => (last ? close() : go(at + 1))}>{last ? 'Klaar' : 'Verder'}</button>
        )}
      </div>
    </div>
  );
}
