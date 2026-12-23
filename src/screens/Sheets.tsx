import { useEffect, useRef, useState } from 'react';
import { chosenQuote, isRecurring, EFFORT_POINTS, estimate, formatEuro, formatRange, levelFor, levelThreshold, nameWithRoom, pointsFor, roomOf, type LevelInfo } from '../logic';
import { allPhotos, makeBackup, restorePhotos } from '../photos';
import { emptyData, readBackup, reopenProject, replaceAll, restoreBackup, setCompletionCost, useData, useDerived, type CompletionResult } from '../store';
import { loadPhoto, useSyncConfig } from '../sync';
import { BudgetSheet } from './Budget';
import { BeforeAfter, usePhotoPicker } from './Photos';
import { sampleData } from '../sample';
import type { AppData } from '../types';
import { ActionSheet, EFFORT_HINT, formatDate, Icon, parseEuro, ProjectIcon, Sheet, toast } from '../ui';
import type { Nav } from '../App';
import { SyncSheet, useSyncLine } from './Sync';

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

/** Punten tellen op, de balk loopt vol en bij een nieuw level springt de badge. */
function PointsCelebration({ points, before, after }: { points: number; before: LevelInfo; after: LevelInfo }) {
  const levelUp = after.level > before.level;
  const [t, setT] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now() + 450; // eerst het vinkje laten landen
    const dur = levelUp ? 1600 : 1100;
    const tick = (now: number) => {
      const v = Math.min(1, Math.max(0, (now - start) / dur));
      setT(v);
      if (v < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const e = ease(t);
  const shown = Math.round(points * e);
  let width: number;
  let level: number;
  if (levelUp) {
    // eerst vol tot het oude level af is, dan opnieuw vullen in het nieuwe level
    if (t < 0.55) { width = before.progress + (1 - before.progress) * ease(t / 0.55); level = before.level; }
    else { width = after.progress * ease((t - 0.55) / 0.45); level = after.level; }
  } else {
    width = before.progress + (after.progress - before.progress) * e;
    level = after.level;
  }
  const done = t >= 1;
  const bumped = levelUp && t >= 0.55;

  return (
    <div className="points-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <div className={`level-badge sm${bumped ? ' bump' : ''}`} key={level}><small>HUIS</small><b>{level}</b></div>
        <div className="row-main" style={{ gap: 2 }}>
          <span className={`big${done ? ' landed' : ''}`}>+{shown} punten</span>
          <span style={{ fontSize: 13 }}>
            {bumped ? `Huislevel ${after.level} bereikt!` : done ? `Huislevel ${after.level} · nog ${after.toNext} punten tot level ${after.level + 1}` : `Huislevel ${level}`}
          </span>
        </div>
      </div>
      <div className="progress xp" style={{ background: 'color-mix(in srgb, var(--orange) 20%, transparent)' }}>
        <div style={{ width: `${Math.max(3, width * 100)}%`, transition: 'none' }} />
      </div>
      {done && (
        <div className="confetti" aria-hidden="true">
          {Array.from({ length: levelUp ? 36 : 18 }, (_, i) => {
            const angle = (i / (levelUp ? 36 : 18)) * Math.PI * 2;
            const dist = 70 + ((i * 37) % 60);
            const colors = ['#ffb547', '#f07a1a', '#0a5fc9', '#1e8e3e', '#8e44ad'];
            return <span key={i} style={{ ['--dx' as string]: `${Math.cos(angle) * dist}px`, ['--dy' as string]: `${Math.sin(angle) * dist - 30}px`, ['--r' as string]: `${(i * 47) % 360}deg`, background: colors[i % colors.length], animationDelay: `${(i % 6) * 15}ms` }} />;
          })}
        </div>
      )}
    </div>
  );
}

export function CompletionSheet({ id, result, nav, onClose }: { id: string; result: CompletionResult; nav: Nav; onClose: () => void }) {
  const data = useData();
  const d = useDerived();
  const p = data.projects[id];
  // werkelijk bedrag; anders alvast het bedrag van de gekozen offerte
  const quote = p ? chosenQuote(p) : undefined;
  const [cost, setCost] = useState(p?.actualCost != null ? formatEuro(p.actualCost) : quote ? formatEuro(quote.amount) : '');
  const { input: photoInput, pick: pickPhoto } = usePhotoPicker(id);
  if (!p) return null;
  const photos = p.photos ?? [];
  const beforePhoto = photos.find((x) => x.phase === 'voor');
  const afterPhoto = [...photos].reverse().find((x) => x.phase === 'na');
  const est = estimate(p);
  const traject = d.trajecten.find((t) => t.id === d.trajectOf[id]);
  const after = d.level;
  const parsed = parseEuro(cost);

  // het bedrag telt ook als je de sheet wegveegt; alleen niet als het project toch nog niet klaar is
  const leave = () => {
    if (p.status === 'klaar' && parsed !== p.actualCost) setCompletionCost(id, parsed);
    onClose();
  };

  return (
    <Sheet white onClose={leave}>
      {(close) => (
        <div className="sheet-body" style={{ paddingTop: 20 }}>
          <div className="celebrate">
            <div className="big-check"><Icon name="check" size={38} stroke={3} /></div>
            <h1 style={{ margin: '4px 0 0', fontSize: 26, fontWeight: 700, letterSpacing: -0.3 }}>{nameWithRoom(p)} is klaar</h1>
            {traject && <span className="row-sub" style={{ fontSize: 15 }}>{traject.name} · stap {d.depth[id]} van {traject.steps} afgerond</span>}
            {isRecurring(p) && p.dueAt && <span className="row-sub" style={{ fontSize: 15 }}>Volgende keer: {new Date(p.dueAt).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })}</span>}
          </div>

          <PointsCelebration points={result.points} before={levelFor(after.points - result.points)} after={after} />

          <div className="section">
            <div className="section-head"><span className="section-label">Wat heeft het gekost?</span></div>
            <div className="card" style={{ background: 'var(--card-2)', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 12 }}>
              <label htmlFor="kosten" style={{ flex: 1, fontSize: 16 }}>Werkelijke kosten</label>
              <input id="kosten" className="num-input" style={{ background: 'var(--card)', width: 120 }} inputMode="numeric" placeholder="Optioneel" value={cost} onChange={(e) => setCost(e.target.value)} />
            </div>
            {est && parsed != null && (
              <span className="row-sub" style={{ padding: '0 4px', color: parsed <= est.max ? 'var(--green-text)' : 'var(--orange-text)' }}>
                {parsed <= est.max ? `Binnen je schatting van ${formatRange(est)}` : `${formatEuro(parsed - est.max)} boven je schatting van ${formatRange(est)}`}
              </span>
            )}
          </div>

          {beforePhoto && afterPhoto ? (
            <BeforeAfter before={beforePhoto.src} after={afterPhoto.src} />
          ) : (
            <button className="card pad link-btn" style={{ background: 'var(--card-2)', fontSize: 15, textAlign: 'left', display: 'flex', alignItems: 'center', gap: 10 }} onClick={pickPhoto}>
              <Icon name="camera" size={18} />{beforePhoto ? 'Maak een na-foto, dan zie je het verschil' : 'Foto van het resultaat toevoegen'}
            </button>
          )}
          {photoInput}

          {result.unlocked.length > 0 && (
            <div className="section">
              <div className="section-head"><span className="section-label">Je kunt nu beginnen aan</span></div>
              <div className="list" style={{ background: 'var(--card-2)' }}>
                {result.unlocked.map((u) => {
                  const up = data.projects[u];
                  if (!up) return null;
                  const onRoute = d.route.has(u);
                  return (
                    <button key={u} className="row tappable" onClick={() => { close(); window.setTimeout(() => nav.openProject(u), 260); }}>
                      <ProjectIcon p={up} size={32} />
                      <span className="row-main">
                        <span className="row-title">{up.title}</span>
                        <span className="row-sub">{roomOf(up) && `${roomOf(up)} · `}{data.goalId === u ? 'Dit is je doel!' : onRoute ? 'Op weg naar je doel' : [up.effort ? `Moeite ${up.effort}` : '', formatRange(estimate(up))].filter(Boolean).join(' · ')}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button className="btn primary" onClick={close}>Klaar</button>
          <button className="link-btn" style={{ fontSize: 15, padding: '4px 0 10px' }} onClick={() => { reopenProject(id); close(); }}>Toch nog niet klaar</button>
        </div>
      )}
    </Sheet>
  );
}

export function SettingsSheet({ onClose, onHelp }: { onClose: () => void; onHelp: () => void }) {
  const data = useData();
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; label: string; run: () => void }>();
  const [syncOpen, setSyncOpen] = useState(false);
  const syncLine = useSyncLine();
  const shared = useSyncConfig();
  const [budgetOpen, setBudgetOpen] = useState(false);
  const year = new Date().getFullYear();
  const budget = data.budgets?.[year];
  const count = Object.keys(data.projects).length;

  const replace = (next: AppData, done: string) => toast(done, { label: 'Herstel', onClick: replaceAll(next) });
  /** Vraagt eerst of het mag, als er iets is dat vervangen wordt. */
  const askReplace = (what: string, label: string, run: () => void) => {
    const now = [count ? `${count} ${count === 1 ? 'project' : 'projecten'}` : '', data.ideas.length ? `${data.ideas.length} ${data.ideas.length === 1 ? 'idee' : 'ideeën'}` : ''].filter(Boolean).join(' en ');
    if (!now) { run(); return; }
    setConfirm({ title: `${what} vervangt wat er nu in de app staat: ${now}.`, label, run });
  };

  const photoCount = new Set(allPhotos(data)).size;
  // het bestand maken kan even duren (foto's laden). Mag het deelscherm daarna niet meer vanzelf open, dan volgt een tweede tik
  const [backup, setBackup] = useState<'bezig' | File>();
  const share = async (file: File) => {
    const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'Huisprojecten back-up' });
        setBackup(undefined);
        return;
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') { setBackup(undefined); return; } // zelf geannuleerd
        if ((e as DOMException).name === 'NotAllowedError' && backup !== file) { setBackup(file); return; }
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setBackup(undefined);
  };
  const doExport = async () => {
    if (backup === 'bezig') return;
    if (backup) { await share(backup); return; }
    setBackup('bezig');
    const { text, missing } = await makeBackup(loadPhoto);
    if (missing) toast(`${missing} ${missing === 1 ? 'foto kon' : "foto's konden"} niet mee; probeer het later met internet`);
    await share(new File([text], `huisprojecten-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' }));
  };

  return (
    <Sheet onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-header">
            <span />
            <span className="title">Instellingen</span>
            <button style={{ textAlign: 'right', fontWeight: 600 }} onClick={close}>Gereed</button>
          </div>
          {syncOpen && <SyncSheet onClose={() => setSyncOpen(false)} />}
          {budgetOpen && <BudgetSheet top onClose={() => setBudgetOpen(false)} />}
          {confirm && <ActionSheet over title={confirm.title} onClose={() => setConfirm(undefined)} actions={[{ label: confirm.label, destructive: true, onClick: confirm.run }]} />}
          <div className="sheet-body">
            <button className="card pad tappable help-card" onClick={() => { close(); window.setTimeout(onHelp, 240); }}>
              <span className="help-icon"><Icon name="sparkle" size={19} /></span>
              <span className="row-main"><span style={{ fontSize: 16, fontWeight: 600 }}>Zo werkt de app</span><span className="row-sub">In een halve minuut</span></span>
              <span className="chev"><Icon name="chevronRight" size={16} stroke={2.5} /></span>
            </button>
            <div className="section">
              <div className="section-head"><span className="section-label">Samen</span></div>
              <div className="list">
                <button className="row tappable" onClick={() => setSyncOpen(true)}>
                  <span className="sync-hero small"><Icon name="house" size={16} /></span>
                  <span className="row-main"><span style={{ fontSize: 16 }}>Samen gebruiken</span><span className="row-sub">{syncLine}</span></span>
                  <span className="chev"><Icon name="chevronRight" size={16} stroke={2.5} /></span>
                </button>
              </div>
            </div>

            <div className="section">
              <div className="section-head"><span className="section-label">Geld</span></div>
              <div className="list">
                <button className="row tappable" onClick={() => setBudgetOpen(true)}>
                  <span className="row-main"><span style={{ fontSize: 16 }}>Budget {year}</span><span className="row-sub">{budget != null ? formatEuro(budget) : 'Nog niet ingesteld'}</span></span>
                  <span className="chev"><Icon name="chevronRight" size={16} stroke={2.5} /></span>
                </button>
              </div>
            </div>

            <div className="section">
              <div className="section-head"><span className="section-label">Back-up</span></div>
              <div className="list">
                <button className="row tappable" onClick={doExport}>
                  <span className="row-main"><span style={{ fontSize: 16, color: 'var(--accent)' }}>{backup === 'bezig' ? 'Back-up maken…' : backup ? 'Back-up staat klaar · tik om te bewaren' : 'Back-up exporteren'}</span><span className="row-sub">{count} {count === 1 ? 'project' : 'projecten'}{photoCount ? ` en ${photoCount} ${photoCount === 1 ? 'foto' : "foto's"}` : ''} als bestand bewaren</span></span>
                </button>
                <button className="row tappable" onClick={() => fileRef.current?.click()}>
                  <span className="row-main"><span style={{ fontSize: 16, color: 'var(--accent)' }}>Back-up terugzetten</span><span className="row-sub">{shared ? 'Zet ontbrekende projecten terug; niets wordt overschreven' : 'Vervangt alles wat nu in de app staat'}</span></span>
                </button>
              </div>
              <input ref={fileRef} type="file" accept="application/json,.json" style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const text = await f.text();
                  const found = readBackup(text);
                  if (!found) toast('Dit bestand kan ik niet lezen');
                  else if (shared) {
                    // samen: alleen aanvullen, zodat nieuwer werk van jullie allebei blijft staan
                    await restorePhotos(found.photos);
                    const n = restoreBackup(found.data);
                    toast(n ? `${n} ${n === 1 ? 'project' : 'projecten'} teruggezet` : 'Alles uit deze back-up staat er al');
                  } else {
                    const n = Object.keys(found.data.projects).length;
                    askReplace(`Deze back-up met ${n} ${n === 1 ? 'project' : 'projecten'}`, 'Zet back-up terug', async () => { await restorePhotos(found.photos); replace(found.data, 'Back-up teruggezet'); });
                  }
                  e.target.value = '';
                }} />
              <span className="row-sub" style={{ padding: '0 4px' }}>Een back-up is een los bestand met al je projecten en foto's, handig om te bewaren of naar een nieuwe telefoon over te zetten.</span>
            </div>

            <div className="section">
              <div className="section-head"><span className="section-label">{shared ? 'Opnieuw beginnen' : 'Uitproberen'}</span></div>
              <div className="list">
                {!shared && (
                  <button className="row tappable" onClick={() => askReplace('Het voorbeeldhuis', 'Laad voorbeeldhuis', () => { replace(sampleData(), 'Voorbeeldhuis geladen'); close(); })}>
                    <span className="row-main"><span style={{ fontSize: 16, color: 'var(--accent)' }}>Voorbeeldhuis laden</span><span className="row-sub">Vervangt je huidige projecten</span></span>
                  </button>
                )}
                <button className="row tappable" onClick={() => {
                  if (!confirmWipe) { setConfirmWipe(true); return; }
                  replace(emptyData(), 'Alles gewist'); close();
                }}>
                  <span className="row-main">
                    <span style={{ fontSize: 16, color: 'var(--red)' }}>{confirmWipe ? 'Tik nogmaals om alles te wissen' : 'Alles wissen'}</span>
                    {shared && <span className="row-sub">{confirmWipe ? 'Weet je het zeker? Ook op de andere telefoon is dan alles weg.' : 'Ook op de telefoon waarmee je samen gebruikt'}</span>}
                  </span>
                </button>
              </div>
            </div>

            <p className="row-sub" style={{ textAlign: 'center', fontSize: 12 }}>Huisprojecten · versie {(document.querySelector<HTMLScriptElement>('script[src*="app.js"]')?.src.split('v=')[1] ?? '').slice(0, 6) || 'dev'}</p>
          </div>
        </>
      )}
    </Sheet>
  );
}

/** Uitleg bij het huis-level: hoe punten werken en wat je laatst verdiende. */
export function LevelSheet({ onClose }: { onClose: () => void }) {
  const data = useData();
  const d = useDerived();
  const l = d.level;
  const recent = Object.values(data.projects)
    .filter((p) => p.status === 'klaar')
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
    .slice(0, 5);
  return (
    <Sheet onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-header">
            <span />
            <span className="title">Huislevel</span>
            <button style={{ textAlign: 'right', fontWeight: 600 }} onClick={close}>Gereed</button>
          </div>
          <div className="sheet-body">
            <div className="card pad" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
              <div className="level-badge"><small>HUIS</small><b>{l.level}</b></div>
              <span style={{ fontSize: 20, fontWeight: 700 }}>Huislevel {l.level}</span>
              <div className="progress xp" style={{ width: '100%' }}><div style={{ width: `${Math.max(3, l.progress * 100)}%` }} /></div>
              <span className="row-sub" style={{ fontSize: 14 }}>{l.points} punten · nog {l.toNext} tot level {l.level + 1}</span>
            </div>

            <div className="section">
              <div className="section-head"><span className="section-label">Zo verdien je punten</span></div>
              <div className="list">
                {(['S', 'M', 'L', 'XL'] as const).map((e) => (
                  <div className="form-row" key={e}>
                    <span className="label">{e} <span className="row-sub" style={{ fontSize: 14 }}>· {EFFORT_HINT[e]}</span></span>
                    <span style={{ fontWeight: 600 }}>{EFFORT_POINTS[e]} pt</span>
                  </div>
                ))}
              </div>
              <span className="row-sub" style={{ padding: '0 4px', fontSize: 13, lineHeight: 1.4 }}>
                Elk afgerond project telt mee. Hoe meer je merkt van een klus (impact), hoe meer punten: van 80% bij 1 bolletje tot 120% bij 5.
              </span>
            </div>

            {recent.length > 0 && (
              <div className="section">
                <div className="section-head"><span className="section-label">Laatst verdiend</span></div>
                <div className="list">
                  {recent.map((p) => (
                    <div className="form-row" key={p.id}>
                      <ProjectIcon p={p} size={30} />
                      <span className="row-main">
                        <span style={{ fontSize: 15 }}>{p.title}</span>
                        {(roomOf(p) || p.completedAt) && <span className="row-sub">{[roomOf(p), p.completedAt ? formatDate(p.completedAt) : ''].filter(Boolean).join(' · ')}</span>}
                      </span>
                      <span style={{ fontWeight: 600, color: 'var(--orange-text)' }}>+{pointsFor(p)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="section">
              <div className="section-head"><span className="section-label">Volgende levels</span></div>
              <div className="list">
                {[1, 2, 3].map((k) => (
                  <div className="form-row" key={k}>
                    <span className="label">Level {l.level + k}</span>
                    <span className="row-sub" style={{ fontSize: 15 }}>bij {levelThreshold(l.level + k)} punten</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </Sheet>
  );
}
