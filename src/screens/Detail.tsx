import { Fragment, useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { chosenVariant, dueText, estimate, formatEuro, formatRange, isRecurring, nameWithRoom, pointsFor, pointsRange, repeatLabel, roomOf, waitingFor, whoLabel } from '../logic';
import {
  addQuote, chooseAlternative, chooseVariant, deleteProject, redoNow, reopenProject, setCompletionCost, setGoal, startProject, updateProject, useData, useDerived,
} from '../store';
import { ActionSheet, formatDate, Icon, parseEuro, ProjectIcon, STATE_CHIP, STATE_LABEL, SwipeRow, toast, useClosing, useDraft } from '../ui';
import type { Nav } from '../App';
import { letter, VariantsSection } from './Variants';
import { useExperimental } from '../flags';
import { useSyncConfig } from '../sync';
import { useLayer } from '../back';
import { deleteQuote, QuoteSheet, validityText } from './Quote';
import { PhotosSection } from './Photos';
import { StepsSection } from './Steps';

/** Balk bovenin die blijft staan. Zodra de grote titel uit beeld is, staat de naam in de balk. */
function DetailBar({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const bar = ref.current!;
    const screen = bar.closest<HTMLElement>('.screen')!;
    const onScroll = () => {
      const h1 = screen.querySelector('.detail-title');
      setSmall(!!h1 && h1.getBoundingClientRect().bottom < bar.getBoundingClientRect().bottom);
    };
    screen.addEventListener('scroll', onScroll, { passive: true });
    return () => screen.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <div ref={ref} className={`navbar stay${small ? ' small' : ''}`}>
      <button className="nav-btn" onClick={onBack}><Icon name="chevronLeft" size={22} stroke={2.4} />Terug</button>
      <span className="nav-title" aria-hidden="true">{title}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{children}</span>
    </div>
  );
}

export function DetailScreen({ id, nav, onBack, depth = 0 }: { id: string; nav: Nav; onBack: () => void; depth?: number }) {
  const data = useData();
  const d = useDerived();
  const p = data.projects[id];
  const { leaving, close } = useClosing(onBack, 230);
  useLayer(!leaving, close);
  const exp = useExperimental();
  const [menu, setMenu] = useState(false);
  const [openQuote, setOpenQuote] = useState<string>();
  const me = useSyncConfig()?.name ?? '';
  const [choosing, setChoosing] = useState(false);
  const [addingQuote, setAddingQuote] = useState(false);
  const [qParty, setQParty] = useState('');
  const [qAmount, setQAmount] = useState('');
  const notes = useDraft(p?.notes ?? '', (text) => updateProject(id, { notes: text }));
  const [notesOpen, setNotesOpen] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!p) onBack();
  }, [p]);
  if (!p) return null;

  const state = d.state[id];
  const traject = d.trajecten.find((t) => t.id === d.trajectOf[id]);
  const est = estimate(p);
  const cv = chosenVariant(p);
  const fromVariant = cv && (cv.costMin != null || cv.costMax != null) ? cv : undefined;
  const pr = pointsRange(p);
  const pointsText = pr && pr.min !== pr.max ? `+${pr.min}–${pr.max} punten` : `+${pointsFor(p)} punten`;
  // eerst kiezen welke variant je gaat doen, dan pas starten
  const needsChoice = p.variants.length >= 2 && !p.chosenVariantId;
  const altRootId = d.alt.rootOf[id];
  const altGroup = exp ? d.alt.members[altRootId] : undefined;
  const altChosen = altGroup ? d.alt.chosen[altRootId] : undefined;
  // starten = kiezen: bij een keuzepunt vallen de andere alternatieven dan af
  const claim = () => { if (altGroup && !altChosen) chooseAlternative(id, id); };
  const start = () => { claim(); startProject(id); if (altGroup && !altChosen) toast('Gestart; de andere keuze valt af'); };
  const waitingOn = p.deps.filter((x) => data.projects[x.id]);
  const blockers = waitingFor(p, data.projects, d); // in groepjes: van elk groepje moet er één klaar zijn
  const deadDeps = waitingOn.filter((x) => x.kind === 'hard' && d.alt.dead.has(x.id));
  const otherDeps = waitingOn.filter((x) => !blockers.some((g) => g.includes(x.id)));
  const dependents = d.dependents[id];
  const isGoal = data.goalId === id;
  const showActual = state === 'bezig' || state === 'klaar';

  // kostenbalk alleen als er iets te vergelijken valt
  const values = [est?.min, est?.max, ...p.quotes.map((q) => q.amount), p.actualCost].filter((v): v is number => v != null);
  const showBar = !!est && (p.quotes.length > 0 || p.actualCost != null);
  const scaleMax = values.length ? Math.max(...values) * 1.15 : 0;
  const pct = (v: number) => `${(v / scaleMax) * 100}%`;

  let costHint = '';
  if (est && p.actualCost != null) costHint = p.actualCost <= est.max ? 'Binnen je schatting' : `${formatEuro(p.actualCost - est.max)} boven je schatting`;
  else if (est && p.quotes.length) {
    const inside = p.quotes.filter((q) => q.amount <= est.max).length;
    costHint = inside === p.quotes.length ? (p.quotes.length === 1 ? 'De offerte valt binnen je schatting' : 'Alle offertes vallen binnen je schatting') : `${p.quotes.length - inside} van ${p.quotes.length} offertes boven je schatting`;
  }

  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    touch.current = t.clientX < 28 ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!touch.current) return;
    const t = e.changedTouches[0];
    if (t.clientX - touch.current.x > 80 && Math.abs(t.clientY - touch.current.y) < 60) close();
    touch.current = null;
  };

  const depRow = (depId: string, sub: string, dashed?: boolean) => (
    <button key={depId} className="row tappable" onClick={() => nav.openProject(depId)}>
      <span style={{ opacity: dashed ? 0.6 : 1, display: 'flex' }}><ProjectIcon p={data.projects[depId]} size={30} state={d.state[depId]} /></span>
      <span className="row-main">
        <span style={{ fontSize: 15 }}>{data.projects[depId].title}</span>
        <span className="row-sub">{[roomOf(data.projects[depId]), sub].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="chev"><Icon name="chevronRight" size={14} stroke={2.5} /></span>
    </button>
  );

  const ontwerp = <VariantsSection p={p} compact={state === 'bezig' || state === 'klaar'} />;
  const kosten = (
        <div className="section">
          <div className="section-head"><span className="section-label">Kosten</span></div>
          <div className="list">
            <div className="form-row">
              <span className="label" style={{ display: 'flex', flexDirection: 'column' }}>Schatting{fromVariant && <span className="row-sub">volgens variant {letter(p.variants.indexOf(fromVariant))}</span>}</span>
              {est ? <span style={{ fontSize: 16, fontWeight: 600 }}>{formatRange(est)}</span> : <button className="link-btn" style={{ fontSize: 15 }} onClick={() => nav.openEdit(id, true)}>Toevoegen</button>}
            </div>
            {p.quotes.map((q) => {
              const isChosen = p.chosenQuoteId === q.id;
              const valid = validityText(q.validUntil);
              const sub = [isChosen ? 'Gekozen' : '', valid && (valid.warn || !isChosen) ? valid.text : ''].filter(Boolean).join(' · ');
              return (
                <SwipeRow key={q.id} className="form-row" actions={[{ label: 'Verwijder', onClick: () => deleteQuote(id, q.id) }]}>
                  <button className="quote-row" onClick={() => setOpenQuote(q.id)}>
                    <span className="label" style={{ display: 'flex', flexDirection: 'column' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{isChosen && <span style={{ color: 'var(--green)', display: 'flex' }}><Icon name="check" size={15} stroke={3} /></span>}{q.party || 'Offerte'}{q.photo && <span style={{ color: 'var(--text-3)', display: 'flex' }}><Icon name="camera" size={13} /></span>}</span>
                      {sub && <span className="row-sub" style={{ color: valid?.warn && !isChosen ? 'var(--orange)' : undefined }}>{sub}</span>}
                    </span>
                    <span style={{ fontSize: 16, fontWeight: isChosen ? 600 : 400 }}>{formatEuro(q.amount)}</span>
                    <span className="chev"><Icon name="chevronRight" size={14} stroke={2.5} /></span>
                  </button>
                </SwipeRow>
              );
            })}
            {addingQuote ? (
              <div className="stack fade-in" style={{ gap: 8, padding: '10px 0' }}>
                <input className="search" placeholder="Van wie? Bijvoorbeeld een tegelzetter" value={qParty} onChange={(e) => setQParty(e.target.value)} autoFocus />
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="search" placeholder="Bedrag in €" inputMode="numeric" value={qAmount} onChange={(e) => setQAmount(e.target.value)} />
                  <button className="btn primary" style={{ width: 110, height: 40, fontSize: 15 }} disabled={parseEuro(qAmount) == null}
                    onClick={() => { addQuote(id, qParty.trim(), parseEuro(qAmount)!); setQParty(''); setQAmount(''); setAddingQuote(false); }}>Bewaar</button>
                </div>
              </div>
            ) : (
              <div className="form-row">
                <button className="link-btn" style={{ fontSize: 15 }} onClick={() => setAddingQuote(true)}>Offerte toevoegen</button>
              </div>
            )}
            {showActual && (
              <div className="form-row">
                <label className="label" htmlFor={`werkelijk-${id}`}>Werkelijk betaald</label>
                <input
                  id={`werkelijk-${id}`} className="num-input" style={{ width: 120 }}
                  inputMode="numeric" placeholder="Optioneel"
                  defaultValue={p.actualCost != null ? formatEuro(p.actualCost) : ''}
                  key={p.actualCost ?? 'leeg'}
                  onBlur={(e) => setCompletionCost(id, parseEuro(e.target.value))}
                />
              </div>
            )}
          </div>
          {showBar && (
            <div style={{ padding: '6px 4px 0' }}>
              <div className="cost-bar" aria-hidden="true">
                <div className="track" />
                {est && <div className="range" style={{ left: pct(est.min), width: `calc(${pct(est.max)} - ${pct(est.min)})` }} />}
                {p.quotes.map((q) => <div key={q.id} className="mark" style={{ left: pct(q.amount) }} />)}
                {p.actualCost != null && <div className="mark actual" style={{ left: pct(p.actualCost) }} />}
              </div>
              {costHint && <span className="row-sub">{costHint}</span>}
            </div>
          )}
        </div>
  );
  const stappen = <StepsSection p={p} state={state} nav={nav} />;
  // Wat je nodig hebt staat bovenaan: eerst bedenken, dan uitvoeren, dan terugkijken.
  const sections = state === 'bezig' ? ['stappen', 'fotos', 'kosten', 'ontwerp'] : state === 'klaar' ? ['fotos', 'kosten', 'ontwerp', 'stappen'] : ['ontwerp', 'kosten', 'fotos', 'stappen'];

  return (
    <div className={`screen pushed${leaving ? ' leaving' : ''}`} style={{ zIndex: 20 + depth }} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <DetailBar title={p.title} onBack={close}>
        <button className="nav-btn" onClick={() => nav.openEdit(id)}>Wijzig</button>
        <button className="icon-btn plain" aria-label="Meer opties" onClick={() => setMenu(true)}><Icon name="more" size={20} /></button>
      </DetailBar>

      <div className="stack">
        <div className="stack" style={{ gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 6 }}>
            <ProjectIcon p={p} size={56} />
            <h1 className="detail-title" style={{ margin: 0 }}>{p.title}</h1>
          </div>
          <p className="row-sub" style={{ fontSize: 15, margin: 0 }}>
            {[p.room, whoLabel(p.who, me), p.doer === 'zelf' ? 'Zelf doen' : p.doer === 'vakman' ? 'Vakman' : '', pointsText].filter(Boolean).join(' · ')}
          </p>
          <div className="chips">
            <span className={`chip ${STATE_CHIP[state]}`}>{STATE_LABEL[state]}</span>
            {isGoal ? <span className="chip blue">Jouw doel</span> : d.route.has(id) ? <span className="chip blue">Op weg naar je doel</span> : null}
            {isRecurring(p) && <span className="chip on-bg">Onderhoud · {repeatLabel(p.repeatMonths)}</span>}
            {traject && <span className="chip on-bg">{traject.name} · stap {d.depth[id]} van {traject.steps}</span>}
          </div>
        </div>

        {state === 'beschikbaar' && <button className="btn primary" onClick={() => (needsChoice ? setChoosing(true) : start())}>Project starten</button>}
        {state === 'bezig' && <button className="btn green" onClick={() => nav.complete(id)}><Icon name="check" size={20} stroke={2.8} />Afronden</button>}
        {state === 'op_slot' && (
          <div className="card status-card wait">
            <div className="status-title"><Icon name="lock" size={16} stroke={2.4} />{blockers.length === 1 && blockers[0].length > 1 ? 'Kan beginnen als één hiervan klaar is' : 'Kan pas beginnen als dit klaar is'}</div>
            <div className="alt-card">{blockers.map((g) => (
              <Fragment key={g[0]}>{g.map((x, i) => (
                <Fragment key={x}>{i > 0 && <div className="alt-or"><span className="or-pill">OF</span></div>}{depRow(x, STATE_LABEL[d.state[x]])}</Fragment>
              ))}</Fragment>
            ))}</div>
          </div>
        )}
        {state === 'afgevallen' && (
          <div className="card status-card wait">
            {altGroup && altChosen && altChosen !== id ? (
              <div className="status-title" style={{ justifyContent: 'space-between' }}>
                <span>Afgevallen · je koos {nameWithRoom(data.projects[altChosen])}</span>
                <button className="link-btn" style={{ fontSize: 14, fontWeight: 600 }} onClick={() => chooseAlternative(id, id)}>Toch dit kiezen</button>
              </div>
            ) : (
              <>
                <div className="status-title">Valt af, want dit hoort bij een keuze die je niet maakte</div>
                <div>{deadDeps.map((x) => depRow(x.id, 'Afgevallen'))}</div>
              </>
            )}
          </div>
        )}
        {state === 'klaar' && (
          <div className="card status-card done">
            <div className="status-title" style={{ justifyContent: 'space-between' }}>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Icon name="check" size={16} stroke={3} />Klaar{p.completedAt ? ` op ${formatDate(p.completedAt)}` : ''}{p.completedBy ? ` · ${p.completedBy}` : ''}</span>
                {isRecurring(p) && p.dueAt && <span style={{ fontWeight: 400, fontSize: 14 }}>Volgende keer {dueText(p.dueAt)}</span>}
              </span>
              <button className="link-btn" style={{ fontSize: 14, fontWeight: 600 }} onClick={() => reopenProject(id)}>Niet klaar</button>
            </div>
          </div>
        )}

        {altGroup && (
          <div className="section">
            <div className="section-head"><span className="section-label">Keuzepunt</span></div>
            <div className="list alt-card">
              {altGroup.map((m, i) => {
                const mp = data.projects[m];
                const isMe = m === id;
                return (
                  <Fragment key={m}>
                    {i > 0 && <div className="alt-or"><span className="or-pill">OF</span></div>}
                    <button className={`row${isMe ? '' : ' tappable'}${d.state[m] === 'afgevallen' ? ' gone' : ''}`} onClick={() => !isMe && nav.openProject(m)}>
                      <ProjectIcon p={mp} size={30} state={d.state[m]} />
                      <span className="row-main">
                        <span style={{ fontSize: 15, fontWeight: isMe ? 600 : 400 }}>{mp.title}</span>
                        {(() => { const sub = [roomOf(mp) && mp.room !== p.room ? mp.room : '', altChosen === m ? 'Gekozen' : altChosen ? 'Afgevallen' : ''].filter(Boolean).join(' · '); return sub ? <span className="row-sub">{sub}</span> : null; })()}
                      </span>
                      {altChosen === m && <span style={{ color: 'var(--green)' }}><Icon name="check" size={18} stroke={3} /></span>}
                      {!isMe && <span className="chev"><Icon name="chevronRight" size={14} stroke={2.5} /></span>}
                    </button>
                  </Fragment>
                );
              })}
            </div>
            {!altChosen ? (
              <button className="btn secondary" style={{ height: 44, fontSize: 15 }} onClick={() => chooseAlternative(id, id)}>Kies {p.title}</button>
            ) : altChosen === id && p.status === 'open' ? (
              <button className="link-btn" style={{ fontSize: 14, alignSelf: 'flex-start', padding: '0 4px' }} onClick={() => chooseAlternative(id, undefined)}>Keuze ongedaan maken</button>
            ) : null}
          </div>
        )}

        {isRecurring(p) && (p.log?.length ?? 0) > 0 && (
          <div className="section">
            <div className="section-head"><span className="section-label">Eerdere keren</span><span className="section-meta">{p.log!.length}× gedaan</span></div>
            <div className="list">
              {[...p.log!].sort((a, b) => b.doneAt - a.doneAt).slice(0, 8).map((e) => (
                <div key={e.id} className="form-row">
                  <span className="label">{new Date(e.doneAt).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })}{e.by ? <span className="row-sub"> · {e.by}</span> : null}</span>
                  <span className="row-sub">{e.cost != null ? formatEuro(e.cost) : ''}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {sections.map((k) => <Fragment key={k}>{k === 'ontwerp' ? ontwerp : k === 'kosten' ? kosten : k === 'fotos' ? <PhotosSection p={p} /> : stappen}</Fragment>)}

        {(otherDeps.length > 0 || dependents.length > 0) && (
          <div className="section">
            <div className="section-head"><span className="section-label">Gekoppelde projecten</span></div>
            <div className="list">
              {otherDeps.map((x) => depRow(x.id, data.projects[x.id].status === 'klaar' ? 'Klaar · moest eerst' : 'Liefst eerst · niet verplicht', x.kind === 'soft' && data.projects[x.id].status !== 'klaar'))}
              {dependents.map((dep) => depRow(dep, d.state[dep] === 'op_slot' ? (d.unlocks[id].includes(dep) ? 'Wacht · kan na dit project' : 'Wacht · ook op een ander project') : `${STATE_LABEL[d.state[dep]]} · volgt hierop`))}
            </div>
          </div>
        )}

        <div className="section">
          <div className="section-head"><span className="section-label">Notities</span></div>
          {notes.value || notesOpen ? (
            <div className="card pad">
              <textarea className="notes" placeholder="Maten, ideeën, links…" {...notes} autoFocus={notesOpen && !notes.value} onBlur={() => { notes.onBlur(); setNotesOpen(false); }} />
            </div>
          ) : (
            <button className="card pad link-btn" style={{ fontSize: 15, textAlign: 'left' }} onClick={() => setNotesOpen(true)}>Notitie toevoegen</button>
          )}
        </div>
      </div>

      {openQuote && <QuoteSheet projectId={id} quoteId={openQuote} onClose={() => setOpenQuote(undefined)} />}
      {choosing && (
        <ActionSheet
          onClose={() => setChoosing(false)}
          title="Welke variant ga je doen?"
          actions={[
            ...p.variants.map((v, i) => ({ label: `${letter(i)} · ${v.title || 'Nog zonder naam'}`, onClick: () => { claim(); chooseVariant(id, v.id); startProject(id); toast(`Gestart met variant ${letter(i)}`); } })),
            { label: 'Later kiezen', onClick: start },
          ]}
        />
      )}
      {menu && (
        <ActionSheet
          onClose={() => setMenu(false)}
          actions={[
            ...(exp ? [{ label: altGroup ? 'Nog een alternatief toevoegen' : 'Alternatief toevoegen', onClick: () => nav.openNew({ alternativeOf: id, room: p.room, deps: p.deps }) }] : []),
            ...(isGoal ? [{ label: 'Niet meer als doel', onClick: () => setGoal(undefined) }] : state !== 'afgevallen' && state !== 'klaar' && !isRecurring(p) ? [{ label: 'Instellen als doel', onClick: () => setGoal(id) }] : []),
            ...(state === 'klaar' && isRecurring(p) ? [{ label: 'Nu al opnieuw doen', onClick: () => redoNow(id) }] : []),
            ...(state === 'klaar' ? [{ label: 'Markeer als niet klaar', onClick: () => reopenProject(id) }] : []),
            { label: 'Verwijderen', destructive: true, onClick: () => { const undo = deleteProject(id); toast(`${p.title} verwijderd`, { label: 'Herstel', onClick: undo }); } },
          ]}
        />
      )}
    </div>
  );
}
