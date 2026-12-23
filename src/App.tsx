import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { completeProject, removeIdea, useIsEmpty, useLoadState, type CompletionResult } from './store';
import { Icon, ToastHost } from './ui';
import { NuScreen } from './screens/Nu';
import { PlanScreen, RuimtesScreen } from './screens/Plan';
import { IdeeenScreen } from './screens/Ideeen';
import { DetailScreen } from './screens/Detail';
import { ProjectSheet, type SheetPrefill } from './screens/ProjectSheet';
import { CompletionSheet, LevelSheet, SettingsSheet } from './screens/Sheets';
import { SearchSheet } from './screens/Search';
import { PairSheet, SyncSheet } from './screens/Sync';
import { Welcome } from './screens/Welcome';
import { useHouseKnown } from './sync';

type Tab = 'nu' | 'plan' | 'ruimtes' | 'ideeen';

export interface Nav {
  openProject: (id: string) => void;
  openNew: (prefill?: SheetPrefill) => void;
  /** `estimate`: meteen naar de inschatting (moeite, impact, kosten) */
  openEdit: (id: string, estimate?: boolean) => void;
  complete: (id: string) => void;
  openSettings: () => void;
  openLevel: () => void;
  openSearch: () => void;
  /** de uitleg, of meteen het kiezen van je eerste klussen */
  openWelcome: (from?: 'uitleg' | 'start') => void;
}

type SheetState =
  | { kind: 'new'; prefill?: SheetPrefill }
  | { kind: 'edit'; id: string; estimate?: boolean }
  | { kind: 'done'; id: string; result: CompletionResult }
  | { kind: 'settings' }
  | { kind: 'level' }
  | { kind: 'search' }
  | { kind: 'sync' }
  | { kind: 'pair'; code: string };

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'nu', label: 'Nu', icon: 'bolt' },
  { id: 'plan', label: 'Plan', icon: 'tree' },
  { id: 'ruimtes', label: 'Ruimtes', icon: 'house' },
  { id: 'ideeen', label: 'Ideeën', icon: 'bulb' },
];

export function App() {
  const loadState = useLoadState();
  const loaded = loadState === 'klaar';
  const [tab, setTab] = useState<Tab>('nu');
  const [stack, setStack] = useState<string[]>([]);
  const [sheet, setSheet] = useState<SheetState>();

  const nav: Nav = {
    openProject: (id) => setStack((s) => (s[s.length - 1] === id ? s : [...s, id])),
    openNew: (prefill) => setSheet({ kind: 'new', prefill }),
    openEdit: (id, estimate) => setSheet({ kind: 'edit', id, estimate }),
    complete: (id) => setSheet({ kind: 'done', id, result: completeProject(id) }),
    openSettings: () => setSheet({ kind: 'settings' }),
    openLevel: () => setSheet({ kind: 'level' }),
    openSearch: () => setSheet({ kind: 'search' }),
    openWelcome: (from = 'uitleg') => setWelcome(from),
  };

  // koppellink geopend (QR-code gescand)? Dan meteen het koppelscherm tonen.
  useEffect(() => {
    if (!loaded || !location.hash.startsWith('#koppel=')) return;
    const code = location.hash;
    history.replaceState(null, '', location.pathname + location.search);
    setSheet({ kind: 'pair', code });
  }, [loaded]);

  // leeg huis bij het openen? Dan eerst laten zien hoe het werkt (of na het koppelscherm, als daar niets uit kwam)
  const empty = useIsEmpty();
  const known = useHouseKnown();
  const [welcome, setWelcome] = useState<'uitleg' | 'start'>();
  const [arriving, setArriving] = useState(false);
  const decided = useRef(false);
  useLayoutEffect(() => {
    if (!loaded || !known || decided.current || sheet || location.hash.startsWith('#koppel=')) return;
    decided.current = true;
    if (empty) setWelcome('uitleg');
  }, [loaded, known, sheet, empty]);
  useEffect(() => {
    if (!arriving) return;
    const t = window.setTimeout(() => setArriving(false), 1600);
    return () => window.clearTimeout(t);
  }, [arriving]);

  if (loadState === 'fout') {
    return (
      <div className="app">
        <div className="screen empty" style={{ justifyContent: 'center' }} role="alert">
          <h2>Je huis kon niet worden geopend</h2>
          <p>De opslag van je telefoon reageert even niet. Je projecten zijn niet weg. Probeer het opnieuw; helpt dat niet, sluit de app dan helemaal af en open hem weer.</p>
          <button className="btn primary" style={{ marginTop: 8 }} onClick={() => location.reload()}>Probeer opnieuw</button>
        </div>
      </div>
    );
  }
  if (!loaded) return <div className="app" />;

  const top = stack[stack.length - 1];
  // nog een keer op het tabblad waar je al bent: terug naar boven, zoals in iOS
  const pickTab = (id: Tab) => {
    if (id === tab) document.querySelector('.screen.shell')?.scrollTo({ top: 0, behavior: 'smooth' });
    else setTab(id);
  };

  return (
    <div className={`app${arriving ? ' arrive' : ''}`}>
      {tab === 'nu' && <NuScreen nav={nav} />}
      {tab === 'plan' && <PlanScreen nav={nav} />}
      {tab === 'ruimtes' && <RuimtesScreen nav={nav} />}
      {tab === 'ideeen' && <IdeeenScreen nav={nav} />}

      {stack.map((id, i) => (
        <DetailScreen key={`${i}-${id}`} id={id} nav={nav} depth={i} onBack={() => setStack((s) => s.slice(0, i))} />
      ))}

      {!top && (
        <nav className="tabbar" aria-label="Hoofdmenu">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => pickTab(t.id)}>
              <Icon name={t.icon} size={26} />
              {t.label}
            </button>
          ))}
        </nav>
      )}

      {sheet?.kind === 'new' && <ProjectSheet prefill={sheet.prefill} onClose={() => setSheet(undefined)} onCreated={(id) => { if (sheet.prefill?.ideaId) removeIdea(sheet.prefill.ideaId); nav.openProject(id); }} />}
      {sheet?.kind === 'edit' && <ProjectSheet editId={sheet.id} toEstimate={sheet.estimate} onClose={() => setSheet(undefined)} />}
      {sheet?.kind === 'done' && <CompletionSheet id={sheet.id} result={sheet.result} nav={nav} onClose={() => setSheet(undefined)} />}
      {sheet?.kind === 'settings' && <SettingsSheet onHelp={() => setWelcome('uitleg')} onClose={() => setSheet(undefined)} />}
      {sheet?.kind === 'level' && <LevelSheet onClose={() => setSheet(undefined)} />}
      {sheet?.kind === 'search' && <SearchSheet onClose={() => setSheet(undefined)} onOpen={nav.openProject} />}
      {sheet?.kind === 'pair' && <PairSheet code={sheet.code} onClose={() => setSheet(undefined)} />}

      {sheet?.kind === 'sync' && <SyncSheet onClose={() => setSheet(undefined)} />}

      {welcome && <Welcome from={welcome} onClose={() => setWelcome(undefined)} onStarted={() => { setTab('nu'); setArriving(true); }} onPair={() => setSheet({ kind: 'sync' })} />}

      <ToastHost />
    </div>
  );
}
