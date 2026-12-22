import { useEffect, useRef, useState, type FormEvent, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { addStep, getData, moveStep, removeStep, renameStep, reopenProject, startProject, toggleStep } from '../store';
import type { Project, ProjectState, Step } from '../types';
import { Icon, SwipeRow, toast, useDraft } from '../ui';
import type { Nav } from '../App';

/**
 * Stap af- of uitvinken. Stappen sturen het project: eerste vinkje = gestart, alle vinkjes = klaar,
 * vinkje weg bij een klaar project = weer bezig. Geeft terug of het project hiermee afgerond wordt.
 */
export function tickStep(id: string, stepId: string, state: ProjectState, nav: Nav): boolean {
  const step = getData().projects[id]?.steps.find((x) => x.id === stepId);
  if (!step) return false;
  const checking = !step.done;
  toggleStep(id, stepId);
  if (checking && state === 'beschikbaar') startProject(id);
  if (!checking && state === 'klaar') { reopenProject(id); toast('Project staat weer op Bezig'); }
  const complete = () => { const p = getData().projects[id]; return !!p && p.status !== 'klaar' && p.steps.length > 0 && p.steps.every((x) => x.done); };
  if (!checking || !complete() || (state !== 'beschikbaar' && state !== 'bezig')) return false;
  // even het laatste vinkje laten zien; intussen weer uitgevinkt? Dan niet afronden
  window.setTimeout(() => { if (complete()) nav.complete(id); }, 450);
  return true;
}

const deleteStep = (id: string, step: Step) => toast(`${step.title} verwijderd`, { label: 'Herstel', onClick: removeStep(id, step.id) });

/** Eén stap in de bewerkstand: verwijderen, hernoemen en verslepen. */
function EditRow({ p, step, focus, onGrab, onMove, onDone, style, lifted }: {
  p: Project; step: Step; focus: boolean; onGrab: (e: PointerEvent<HTMLButtonElement>) => void; onMove: (by: number) => void; onDone: () => void; style?: React.CSSProperties; lifted: boolean;
}) {
  const draft = useDraft(step.title, (t) => renameStep(p.id, step.id, t));
  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    onMove(e.key === 'ArrowUp' ? -1 : 1);
  };
  return (
    <div className={`row step-edit${lifted ? ' lifted' : ''}`} style={style}>
      <button className="step-del" aria-label={`${step.title} verwijderen`} onClick={() => deleteStep(p.id, step)}><Icon name="trash" size={18} /></button>
      <input className="text-input" style={{ fontSize: 16 }} aria-label="Naam van de stap" autoFocus={focus} enterKeyHint="done" {...draft}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); onDone(); } }} />
      <button className="step-grip" aria-label={`${step.title} verplaatsen, met de pijltjestoetsen of door te slepen`} onPointerDown={onGrab} onKeyDown={keys}><Icon name="grip" size={20} /></button>
    </div>
  );
}

/**
 * Veld om een stap toe te voegen. Wat je typt wordt altijd een stap: met enter, maar ook als je ernaast tikt,
 * teruggaat of de app sluit. Zo raakt er niets kwijt en hoef je niet te weten dat enter nodig is.
 */
function NewStep({ id, first }: { id: string; first: boolean }) {
  const [text, setText] = useState('');
  const latest = useRef('');
  const timer = useRef<number>(undefined);
  const type = (v: string) => { latest.current = v; setText(v); };
  const add = () => {
    window.clearTimeout(timer.current);
    const title = latest.current.trim();
    type('');
    if (title) addStep(id, title);
  };
  const onBlur = (e: FocusEvent) => {
    // tikte je op iets eronder, dan mag dat niet wegschuiven onder je vinger: eerst de tik, dan de nieuwe regel
    if (e.nativeEvent.isTrusted) timer.current = window.setTimeout(add, 150);
    else add(); // de app gaat naar de achtergrond (zie main.tsx): nu meteen
  };
  useEffect(() => () => { window.clearTimeout(timer.current); if (latest.current.trim()) addStep(id, latest.current.trim()); }, []);
  return (
    <form className={`inline-add${first ? '' : ' after'}`} onSubmit={(e: FormEvent) => { e.preventDefault(); add(); }}>
      <span style={{ color: 'var(--accent)', display: 'flex' }}><Icon name="plus" size={20} stroke={2.4} /></span>
      <input className="text-input" style={{ fontSize: 16 }} placeholder="Stap toevoegen" value={text} onChange={(e) => type(e.target.value)} onFocus={() => window.clearTimeout(timer.current)} onBlur={onBlur} enterKeyHint="done" />
    </form>
  );
}

/** Blok 'Stappen' op de projectpagina: afvinken, en met Wijzig ook hernoemen, verslepen en verwijderen. */
export function StepsSection({ p, state, nav }: { p: Project; state: ProjectState; nav: Nav }) {
  // false = afvinken; true of het id van een stap = bewerken (met de cursor in die stap)
  const [editing, setEditing] = useState<boolean | string>(false);
  const rowsRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; from: number; to: number; dy: number; h: number }>();
  const done = p.steps.filter((s) => s.done).length;
  const edit = !!editing && p.steps.length > 0;

  const grab = (step: Step, from: number) => (e: PointerEvent<HTMLButtonElement>) => {
    const rows = Array.from(rowsRef.current?.children ?? []).map((el) => el.getBoundingClientRect());
    if (!rows[from]) return;
    e.preventDefault();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const mids = rows.map((r) => r.top + r.height / 2);
    const place = (y: number) => {
      const mid = mids[from] + y - startY;
      return mids.filter((m, i) => (i < from ? m < mid : i > from ? m <= mid : false)).length;
    };
    const next = (y: number) => ({ id: step.id, from, to: place(y), dy: y - startY, h: rows[from].height });
    setDrag(next(startY));
    const move = (ev: globalThis.PointerEvent) => setDrag(next(ev.clientY));
    const end = (ev: globalThis.PointerEvent) => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      if (ev.type === 'pointerup' && place(ev.clientY) !== from) moveStep(p.id, step.id, place(ev.clientY));
      setDrag(undefined);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  };
  /** Tijdens het slepen schuiven de andere stappen opzij. */
  const shift = (i: number): React.CSSProperties | undefined => {
    if (!drag) return undefined;
    if (i === drag.from) return { transform: `translateY(${drag.dy}px)` };
    const by = drag.from < i && i <= drag.to ? -drag.h : drag.to <= i && i < drag.from ? drag.h : 0;
    return { transform: `translateY(${by}px)`, transition: 'transform 0.18s ease' };
  };

  return (
    <div className="section">
      <div className="section-head">
        <span className="section-label">Stappen{p.steps.length ? ` · ${done} van ${p.steps.length}` : ''}</span>
        {p.steps.length > 0 && <button className="link-btn head-btn" onClick={() => setEditing(!edit)}>{edit ? 'Gereed' : 'Wijzig'}</button>}
      </div>
      <div className="list" style={{ overflow: 'hidden' }}>
        <div ref={rowsRef}>
          {edit ? p.steps.map((s, i) => (
            <EditRow key={s.id} p={p} step={s} focus={editing === s.id} lifted={drag?.id === s.id} style={shift(i)}
              onGrab={grab(s, i)} onMove={(by) => moveStep(p.id, s.id, i + by)} onDone={() => { if (editing === s.id) setEditing(false); }} />
          )) : p.steps.map((s) => (
            <SwipeRow key={s.id} actions={[{ label: 'Verwijder', onClick: () => deleteStep(p.id, s) }]}>
              <button className={`check${s.done ? ' on' : ''}`} aria-label={s.done ? `${s.title} niet klaar` : `${s.title} klaar`} onClick={() => tickStep(p.id, s.id, state, nav)}>
                {s.done && <Icon name="check" size={12} stroke={3.5} />}
              </button>
              <button className={`step-title${s.done ? ' done' : ''}`} aria-label={`${s.title} wijzigen`} onClick={() => setEditing(s.id)}>{s.title}</button>
            </SwipeRow>
          ))}
        </div>
        <NewStep id={p.id} first={!p.steps.length} />
      </div>
      {p.steps.length === 0 && state !== 'klaar' && (
        <span className="row-sub" style={{ padding: '0 4px', fontSize: 13 }}>Vink je de laatste stap af, dan is het project vanzelf klaar.</span>
      )}
    </div>
  );
}

/** De eerstvolgende stap van een lopend project, om direct op Nu af te vinken. */
export function NextStep({ p, state, nav }: { p: Project; state: ProjectState; nav: Nav }) {
  // de stap die je net afvinkte blijft even staan met een vinkje, daarna verschijnt de volgende
  const [just, setJust] = useState<string>();
  const step = p.steps.find((s) => s.id === just) ?? p.steps.find((s) => !s.done);
  if (!step) return null;
  const tick = () => {
    if (just) return;
    setJust(step.id);
    window.setTimeout(() => setJust(undefined), 700);
    if (tickStep(p.id, step.id, state, nav)) return;
    toast(`${step.title} gedaan`, { label: 'Herstel', onClick: () => { if (getData().projects[p.id]?.steps.find((s) => s.id === step.id)?.done) toggleStep(p.id, step.id); } });
  };
  return (
    <div className="next-step">
      <button className="next-check" aria-label={`${step.title} afvinken`} onClick={tick}>
        <span className={`check${step.done ? ' on' : ''}`}>{step.done && <Icon name="check" size={12} stroke={3.5} />}</span>
      </button>
      <button className={`step-title${step.done ? ' done' : ''}`} onClick={() => nav.openProject(p.id)}>{!step.done && <span className="next-label">Volgende: </span>}{step.title}</button>
    </div>
  );
}
