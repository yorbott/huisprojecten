import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type ReactNode, type TouchEvent as ReactTouchEvent } from 'react';
import { useLayer } from './back';
import type { Project, ProjectState } from './types';
import { ICON_SVG } from './icons';
import { iconOf, roomColor } from './projectIcon';

const paths: Record<string, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  tree: (<><rect x="9" y="2" width="6" height="5" rx="1" /><rect x="2" y="17" width="6" height="5" rx="1" /><rect x="16" y="17" width="6" height="5" rx="1" /><path d="M12 7v5M5 17v-5h14v5" /></>),
  house: <path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z" />,
  bulb: <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V16h8v-1.3A7 7 0 0 0 12 2z" />,
  check: <path d="M5 12l5 5 9-10" />,
  lock: (<><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>),
  unlock: (<><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.5-2" /></>),
  chevronRight: <path d="M9 5l7 7-7 7" />,
  chevronLeft: <path d="M15 5l-7 7 7 7" />,
  chevronDown: <path d="M5 9l7 7 7-7" />,
  more: (<><circle cx="5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="19" cy="12" r="1.6" fill="currentColor" /></>),
  flag: <path d="M4 22V3M4 4h13l-2 4 2 4H4" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  gear: (<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  sparkle: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  pencil: <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />,
  search: (<><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>),
  camera: (<><path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="4" /></>),
  thumbUp: <path d="M7 10v11M3 10h4v11H3zM7 10l4-8a3 3 0 0 1 3 3v4h5.5a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.1 21H7" />,
  thumbDown: <path d="M17 14V3M21 14h-4V3h4zM17 14l-4 8a3 3 0 0 1-3-3v-4H4.5a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 5.9 3H17" />,
  filter: (<><circle cx="12" cy="12" r="9" /><path d="M7.5 9h9M9.5 12.5h5M11 16h2" /></>),
  phone: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />,
  mail: (<><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M22 7l-10 6L2 7" /></>),
  repeat: <path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" />,
  grip: <path d="M4 8.5h16M4 15.5h16" />,
  share: <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13" />,
  plusSquare: (<><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M8 12h8M12 8v8" /></>),
  moreVertical: (<><circle cx="12" cy="5" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="19" r="1.6" fill="currentColor" /></>),
  pointer: <path d="M22 14a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L6 14.200V4a2 2 0 0 1 4 0v5.500V9a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v1a2 2 0 1 1 4 0zM10 9.500V11M14 10v1.500M18 11v1" />,
  clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  star: <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" />,
};

export function Icon({ name, size = 20, stroke = 2 }: { name: keyof typeof paths | string; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export function StateNode({ state, route }: { state: ProjectState; route?: boolean }) {
  return (
    <span className={`node ${state}${route ? ' route' : ''}`}>
      {state === 'klaar' && <Icon name="check" size={13} stroke={3} />}
      {state === 'op_slot' && <Icon name="lock" size={12} stroke={2.5} />}
      {(state === 'beschikbaar' || state === 'bezig') && <span className="dot" />}
    </span>
  );
}

/** De vier vaste woorden voor de staat van een project. Overal dezelfde. */
export const STATE_LABEL: Record<ProjectState, string> = {
  beschikbaar: 'Kan nu',
  bezig: 'Bezig',
  op_slot: 'Wacht',
  klaar: 'Klaar',
  afgevallen: 'Afgevallen',
};

export const EFFORT_HINT: Record<string, string> = {
  S: 'een middag',
  M: 'een weekend',
  L: 'een paar weekenden',
  XL: 'weken, of een vakman',
};

/** Hetzelfde, maar kort genoeg voor op een kaart. */
export const EFFORT_SHORT: Record<string, string> = { S: 'middag', M: 'weekend', L: 'weekenden', XL: 'weken' };

export const IMPACT_HINT = ['', 'nauwelijks merkbaar', 'klein verschil', 'merkbaar verschil', 'groot verschil', 'merk je elke dag'];

export const STATE_CHIP: Record<ProjectState, string> = {
  klaar: 'green',
  bezig: 'orange',
  beschikbaar: 'blue',
  op_slot: 'grey',
  afgevallen: 'grey',
};

/** Animatie bij het sluiten: zet `leaving`, roep na de animatie onDone aan. */
export function useClosing(onDone: () => void, ms = 240) {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(t);
  }, [leaving]);
  // eerst het invoerveld loslaten, zodat wat je net typte nog bewaard wordt
  return { leaving, close: () => { (document.activeElement as HTMLElement | null)?.blur?.(); setLeaving(true); } };
}

/* ---------- Onthouden waar je was ---------- */

const sticky = new Map<string, unknown>();
/** Als useState, maar blijft bewaard als je naar een ander tabblad gaat (tot je de app sluit). */
export function useSticky<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => (sticky.has(key) ? (sticky.get(key) as T) : initial));
  return [value, (v) => { sticky.set(key, v); setValue(v); }];
}

const drafts = new Set<() => void>();
/** Bewaart alles wat nog in een open tekstveld staat. */
export const flushDrafts = () => drafts.forEach((flush) => flush());

/**
 * Tekstveld dat zichzelf bewaart: even na het typen, bij het verlaten van het veld en als de pagina
 * sluit. Past de ander de tekst aan, dan zie je dat meteen, behalve terwijl je zelf typt.
 */
export function useDraft(value: string, save: (text: string) => void, delay = 400) {
  const [text, setText] = useState(value);
  const ref = useRef({ text: value, saved: value, latest: value, focus: false, timer: 0, save });
  ref.current.save = save;
  ref.current.latest = value;
  const flush = () => {
    const r = ref.current;
    window.clearTimeout(r.timer);
    if (r.text === r.saved) return;
    r.saved = r.text;
    r.save(r.text);
  };
  const adopt = () => {
    const r = ref.current;
    if (r.focus || r.text !== r.saved || r.latest === r.text) return;
    r.text = r.saved = r.latest;
    setText(r.latest);
  };
  useEffect(adopt, [value]);
  useEffect(() => { drafts.add(flush); return () => { drafts.delete(flush); flush(); }; }, []);
  return {
    value: text,
    onChange: (e: { target: { value: string } }) => {
      const r = ref.current;
      r.text = e.target.value;
      r.focus = true;
      setText(r.text);
      window.clearTimeout(r.timer);
      r.timer = window.setTimeout(flush, delay);
    },
    onFocus: () => { ref.current.focus = true; },
    onBlur: () => { ref.current.focus = false; flush(); window.setTimeout(adopt); },
  };
}

/**
 * Veld waarmee je iets aan een lijst toevoegt (een stap, een idee). Wat je typt komt er altijd in: met enter,
 * maar ook als je ernaast tikt, naar een ander scherm gaat of de app sluit. Zo raakt er niets kwijt.
 */
export function useQuickAdd(save: (text: string) => void) {
  const [value, setValue] = useState('');
  const ref = useRef({ text: '', timer: 0, save });
  ref.current.save = save;
  const type = (text: string) => { ref.current.text = text; setValue(text); };
  const add = () => {
    const r = ref.current;
    window.clearTimeout(r.timer);
    const text = r.text.trim();
    type('');
    if (text) r.save(text);
  };
  useEffect(() => add, []);
  return {
    value,
    add,
    field: {
      value,
      onChange: (e: { target: { value: string } }) => type(e.target.value),
      onFocus: () => window.clearTimeout(ref.current.timer),
      onBlur: (e: ReactFocusEvent) => {
        // tikte je op iets eronder, dan mag dat niet wegschuiven onder je vinger: eerst de tik, dan de nieuwe regel
        if (e.nativeEvent.isTrusted) ref.current.timer = window.setTimeout(add, 150);
        else add(); // de app gaat naar de achtergrond (zie main.tsx): nu meteen
      },
    },
  };
}

interface SheetProps {
  /** `close` sluit meteen (na bewaren), `cancel` vraagt eerst of je wilt weggooien wat je invulde */
  children: (close: () => void, cancel: () => void) => ReactNode;
  onClose: () => void;
  white?: boolean;
  /** boven een andere sheet */
  top?: boolean;
  /** er is iets ingevuld dat bij sluiten verloren gaat: de vraag die je dan krijgt */
  unsaved?: string;
}

export function Sheet({ children, onClose, white, top, unsaved }: SheetProps) {
  const { leaving, close } = useClosing(onClose);
  const [asking, setAsking] = useState(false);
  const cancel = () => {
    if (!unsaved) { close(); return; }
    (document.activeElement as HTMLElement | null)?.blur?.();
    setAsking(true);
  };
  useLayer(!leaving, cancel);
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  const unsavedRef = useRef(unsaved);
  unsavedRef.current = unsaved;

  // Naar beneden vegen om te sluiten, zoals in iOS: vanaf de hendel en de kop altijd,
  // vanuit de inhoud alleen als die helemaal bovenaan staat.
  useEffect(() => {
    const el = sheetRef.current;
    const bd = backdropRef.current;
    if (!el) return;
    let startX = 0, startY = 0, lastY = 0, lastT = 0, speed = 0, dy = 0;
    let state: 'idle' | 'maybe' | 'drag' = 'idle';
    const onStart = (e: TouchEvent) => {
      const target = e.target as HTMLElement;
      const body = el.querySelector<HTMLElement>('.sheet-body');
      if (target.closest('input, textarea, select, [contenteditable], .no-sheet-drag')) { state = 'idle'; return; }
      // in een scrollende lijst binnen de sheet (bijv. foto's opzij) niet
      const inner = target.closest<HTMLElement>('.sheet-body *');
      let scroller: HTMLElement | null = inner;
      while (scroller && scroller !== body) { if (scroller.scrollTop > 0) { state = 'idle'; return; } scroller = scroller.parentElement; }
      if (body?.contains(target) && body.scrollTop > 0) { state = 'idle'; return; }
      const t = e.touches[0];
      startX = t.clientX; startY = lastY = t.clientY; lastT = performance.now(); speed = 0; dy = 0;
      state = 'maybe';
    };
    const onMove = (e: TouchEvent) => {
      if (state === 'idle') return;
      const t = e.touches[0];
      const ddy = t.clientY - startY;
      if (state === 'maybe') {
        if (Math.abs(ddy) < 6 && Math.abs(t.clientX - startX) < 6) return;
        if (ddy <= 0 || Math.abs(t.clientX - startX) > Math.abs(ddy)) { state = 'idle'; return; }
        state = 'drag';
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
      e.preventDefault();
      const now = performance.now();
      speed = (t.clientY - lastY) / Math.max(1, now - lastT);
      lastY = t.clientY; lastT = now;
      dy = Math.max(0, ddy);
      el.style.animation = 'none';
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      if (bd) { bd.style.animation = 'none'; bd.style.transition = 'none'; bd.style.opacity = String(Math.max(0, 1 - dy / el.offsetHeight)); }
    };
    const onEnd = () => {
      if (state !== 'drag') { state = 'idle'; return; }
      state = 'idle';
      const far = dy > el.offsetHeight * 0.3 || (speed > 0.5 && dy > 30);
      if (far && !unsavedRef.current) {
        el.style.transition = 'transform 0.24s cubic-bezier(0.3, 0, 0.8, 0.6)';
        el.style.transform = 'translateY(100%)';
        if (bd) { bd.style.transition = 'opacity 0.24s'; bd.style.opacity = '0'; }
        cancelRef.current();
      } else {
        el.style.transition = 'transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1)';
        el.style.transform = 'translateY(0)';
        if (bd) { bd.style.transition = 'opacity 0.35s'; bd.style.opacity = '1'; }
        if (far) cancelRef.current(); // eerst vragen; de sheet veert intussen terug
      }
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  return (
    <>
      <div ref={backdropRef} className={`sheet-backdrop${top ? ' top' : ''}${leaving ? ' leaving' : ''}`} onClick={cancel} />
      <div ref={sheetRef} className={`sheet${white ? ' white' : ''}${top ? ' top' : ''}${leaving ? ' leaving' : ''}`} role="dialog" aria-modal="true">
        <div className="sheet-grabber"><span /></div>
        {children(close, cancel)}
      </div>
      {asking && (
        <ActionSheet over title={unsaved} cancelLabel="Verder invullen" onClose={() => setAsking(false)}
          actions={[{ label: 'Weggooien', destructive: true, onClick: close }]} />
      )}
    </>
  );
}

export interface Action {
  label: string;
  onClick: () => void;
  destructive?: boolean;
}

export function ActionSheet({ actions, onClose, title, cancelLabel = 'Annuleer', over }: { actions: Action[]; onClose: () => void; title?: string; cancelLabel?: string; /** boven een open sheet */ over?: boolean }) {
  const { leaving, close } = useClosing(onClose, 200);
  useLayer(!leaving, close);
  return (
    <>
      <div className={`sheet-backdrop${over ? ' over' : ''}${leaving ? ' leaving' : ''}`} onClick={close} />
      <div className={`action-sheet${over ? ' over' : ''}`} role="dialog" aria-modal="true" aria-label={title} style={leaving ? { animation: 'sheet-down 0.2s ease-in forwards' } : undefined}>
        <div className="action-group">
          {title && <div className="action-title">{title}</div>}
          {actions.map((a) => (
            <button key={a.label} className={a.destructive ? 'destructive' : ''} onClick={() => { close(); window.setTimeout(a.onClick, 200); }}>
              {a.label}
            </button>
          ))}
        </div>
        <div className="action-group">
          <button className="bold" onClick={close}>{cancelLabel}</button>
        </div>
      </div>
    </>
  );
}

interface ToastMsg { text: string; action?: { label: string; onClick: () => void }; key: number }
let toastSetter: ((s: ToastMsg | undefined) => void) | undefined;
let toastKey = 0;
let toastNow: ToastMsg | undefined;
let toastNext: ToastMsg | undefined;
const showToast = (m: ToastMsg | undefined) => { toastNow = m; toastSetter?.(m); };
/**
 * Korte melding onderin. Met een actie (zoals Herstel) blijft hij wat langer staan; een gewone melding
 * (bijvoorbeeld dat de ander iets aanpaste) wacht dan even, zodat je Herstel niet kwijtraakt.
 */
export function toast(text: string, action?: { label: string; onClick: () => void }) {
  const m = { text, action, key: ++toastKey };
  if (toastNow?.action && !action) toastNext = m; else showToast(m);
}
export function ToastHost() {
  const [msg, setMsg] = useState<ToastMsg>();
  toastSetter = setMsg;
  const done = () => { const next = toastNext; toastNext = undefined; showToast(next); };
  useEffect(() => {
    if (!msg) return;
    const t = window.setTimeout(done, msg.action ? 6000 : 2200);
    return () => window.clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <div key={msg.key} className={`toast${msg.action ? ' with-action' : ''}`} role="status">
      <span>{msg.text}</span>
      {msg.action && <button className="toast-action" onClick={() => { const { onClick } = msg.action!; done(); onClick(); }}>{msg.action.label}</button>}
    </div>
  );
}

/** Leest een bedrag: 1.500, 1500, 12,50 en 12.50 (een punt of komma met één of twee cijfers erachter is voor centen). */
export function parseEuro(s: string): number | undefined {
  const clean = s.replace(/[^\d,.-]/g, '').replace(/[.,](?=\d{1,2}$)/, '#').replace(/[.,]/g, '').replace('#', '.');
  if (!clean) return undefined;
  const n = Math.round(Number(clean));
  return Number.isFinite(n) ? n : undefined;
}

export interface SwipeAction {
  label: string;
  onClick: () => void;
  color?: string;
}

/** Rij die je naar links veegt om acties te tonen, zoals in Herinneringen en Mail. */
export function SwipeRow({ children, actions, className = 'row' }: { children: ReactNode; actions: SwipeAction[]; className?: string }) {
  const width = actions.length * 80;
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; base: number; horizontal?: boolean } | null>(null);

  const onTouchStart = (e: ReactTouchEvent) => {
    const t = e.touches[0];
    start.current = { x: t.clientX, y: t.clientY, base: x };
  };
  const onTouchMove = (e: ReactTouchEvent) => {
    const s = start.current;
    if (!s) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (s.horizontal == null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) s.horizontal = Math.abs(dx) > Math.abs(dy);
    if (!s.horizontal) return;
    setDragging(true);
    setX(Math.max(-width - 30, Math.min(0, s.base + dx)));
  };
  const onTouchEnd = () => {
    setDragging(false);
    setX((cur) => (cur < -width / 2 ? -width : 0));
    start.current = null;
  };

  return (
    <div className="swipe">
      <div className="swipe-actions" style={{ width, visibility: x < 0 ? 'visible' : 'hidden' }}>
        {actions.map((a) => (
          <button key={a.label} style={{ background: a.color ?? 'var(--red)' }} onClick={() => { setX(0); a.onClick(); }}>{a.label}</button>
        ))}
      </div>
      <div
        className={`swipe-front ${className}`}
        style={{ transform: `translateX(${x}px)`, transition: dragging ? 'none' : 'transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)' }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onClickCapture={(e) => { if (x !== 0) { e.stopPropagation(); e.preventDefault(); setX(0); } }}
      >
        {children}
      </div>
    </div>
  );
}

/** Schakelaar zoals in iOS Instellingen. */
export function Switch({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

export function formatDate(ts: number) {
  return new Date(ts).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: new Date(ts).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

/** Dezelfde curve als in de CSS (--title-curve), voor browsers zonder scroll-animaties. */
const CURVE = [0.2, 0.6, 0.35, 1] as const;
function bezier(t: number) {
  const [x1, y1, x2, y2] = CURVE;
  const f = (a: number, b: number, u: number) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 20; i++) { u = (lo + hi) / 2; if (f(x1, x2, u) < t) lo = u; else hi = u; }
  return f(y1, y2, u);
}
const TITLE_TRAVEL = 45.5; // pixels scrollen van grote naar kleine titel
const SCROLL_TIMELINE = typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline: scroll()');

/**
 * Hoofdscherm met grote titel zoals in iOS. De titel staat in de scrollende pagina,
 * dus hij beweegt exact mee met je vinger. Krimpen en naar het midden schuiven is
 * direct gekoppeld aan de scrollpositie (CSS scroll-animatie), zonder vertraging.
 *
 * De balk erachter gaat bewust niet via een scroll-animatie. Op de iPhone verscheen hij na het uitklappen van
 * een groot traject veel te laat. Vermoedelijk rekent Safari de grenzen om naar een deel van de paginahoogte en
 * werkt het dat niet bij als de pagina langer wordt. Zo hangt de balk alleen af van hoe ver je gescrold bent.
 */
export function ScreenShell({ title, subtitle, left, right, children }: { title: string; subtitle?: string; left?: ReactNode; right?: ReactNode; children: ReactNode }) {
  const shellRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const bgRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLParagraphElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = shellRef.current;
    const t = titleRef.current;
    if (!el || !t) return;
    let tx = 0;
    const measure = () => {
      tx = (el.clientWidth - t.offsetWidth * 0.5) / 2 - 20;
      el.style.setProperty('--title-tx', `${tx}px`);
    };
    const onScroll = () => {
      const y = el.scrollTop;
      // omlaag trekken: titel wordt net iets groter, zoals in iOS
      t.style.scale = y < 0 ? String(1 + Math.min(0.08, -y / 700)) : '';
      if (bgRef.current) bgRef.current.style.opacity = String(Math.min(1, Math.max(0, (y - 30) / 16)));
      if (subRef.current) subRef.current.style.opacity = String(1 - Math.min(1, Math.max(0, y / 30)));
      if (!SCROLL_TIMELINE) t.style.transform = titleAt(y);
    };
    const titleAt = (y: number) => {
      const p = bezier(Math.min(1, Math.max(0, y / TITLE_TRAVEL)));
      return `translateX(${tx * p}px) scale(${1 - 0.5 * p})`;
    };
    // De titel-animatie opnieuw koppelen, zodat hij met de nieuwe paginahoogte rekent. De losse transform
    // geldt alleen tot de animatie weer loopt, zodat de titel intussen niet verspringt.
    const relink = () => {
      const h1 = t.parentElement;
      if (!SCROLL_TIMELINE || !h1) return;
      h1.style.transform = titleAt(el.scrollTop);
      h1.style.animationName = 'none';
      void h1.offsetWidth;
      h1.style.animationName = '';
    };
    measure();
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure);
    // Wordt de pagina korter (bijvoorbeeld 'Toon minder'), dan schuift de browser terug zonder dat
    // Safari de titel-animatie bijwerkt. Even heen en weer schuiven zet hem weer goed.
    // De pagina moet altijd een stukje kunnen scrollen, anders staat de titel-animatie stil
    // (bijvoorbeeld klein gebleven nadat de pagina korter werd). Net als in iOS zelf.
    const spacer = spacerRef.current;
    const pad = () => {
      if (!spacer) return;
      const content = spacer.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      const padBottom = parseFloat(getComputedStyle(el).paddingBottom) || 0;
      const need = Math.max(0, Math.ceil(el.clientHeight + TITLE_TRAVEL + 2 - content - padBottom));
      if (spacer.offsetHeight !== need) spacer.style.height = `${need}px`;
    };
    pad();
    // terug op dit tabblad? Dan verder waar je was
    const scrollKey = `scroll:${title}`;
    const back = sticky.get(scrollKey) as number | undefined;
    if (back) el.scrollTop = back;
    onScroll();
    const remember = () => { sticky.set(scrollKey, Math.max(0, el.scrollTop)); };
    el.addEventListener('scroll', remember, { passive: true });
    let lastH = el.scrollHeight;
    const ro = new ResizeObserver(() => {
      pad();
      const h = el.scrollHeight;
      if (h !== lastH) relink();
      if (h < lastH) {
        const y = el.scrollTop;
        el.scrollTop = y + 1;
        el.scrollTop = y;
        requestAnimationFrame(onScroll);
      }
      lastH = h;
    });
    for (const child of Array.from(el.children)) if (child !== spacer) ro.observe(child);
    ro.observe(el);
    return () => { el.removeEventListener('scroll', onScroll); el.removeEventListener('scroll', remember); window.removeEventListener('resize', measure); ro.disconnect(); };
  }, [title]);

  return (
    <div ref={shellRef} className="screen shell fade-in">
      <div className="shell-bar">
        <div ref={bgRef} className="shell-bar-bg" />
        <div className="shell-bar-row">{left ?? <span />}{right ?? <span />}</div>
      </div>
      <h1 className="shell-title"><span ref={titleRef}>{title}</span></h1>
      {subtitle && <p ref={subRef} className="subtitle shell-sub">{subtitle}</p>}
      {children}
      <div ref={spacerRef} aria-hidden="true" style={{ flexShrink: 0 }} />
    </div>
  );
}

/* ---------- Projecticonen ---------- */

let allIcons: Record<string, string> | undefined;
let allIconsPromise: Promise<Record<string, string>> | undefined;
const iconListeners = new Set<() => void>();

/** Laadt de volledige Lucide-set (los bestand, offline beschikbaar via de service worker). */
export function loadAllIcons() {
  allIconsPromise ??= fetch('./icons-all.json')
    .then((r) => r.json() as Promise<Record<string, string>>)
    .then((icons) => { allIcons = icons; iconListeners.forEach((l) => l()); return icons; })
    .catch(() => { allIconsPromise = undefined; return {}; });
  return allIconsPromise;
}

function useIconSvg(name: string): string | undefined {
  const [, force] = useState(0);
  const svg = ICON_SVG[name] ?? allIcons?.[name];
  useEffect(() => {
    if (svg) return;
    const l = () => force((n) => n + 1);
    iconListeners.add(l);
    loadAllIcons();
    return () => { iconListeners.delete(l); };
  }, [svg]);
  return svg;
}

export function Glyph({ name, size = 20, stroke = 2 }: { name: string; size?: number; stroke?: number }) {
  const svg = useIconSvg(name);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg ?? '' }} />
  );
}

/** Gekleurd tegeltje met icoon, zoals in Instellingen. Optioneel met statusbolletje rechtsonder. */
export function ProjectIcon({ p, size = 32, state }: { p: Pick<Project, 'icon' | 'title' | 'room'>; size?: number; state?: ProjectState }) {
  const done = state === 'klaar' || state === 'afgevallen';
  return (
    <span className={`p-icon${state === 'afgevallen' ? ' gone' : ''}`} style={{ width: size, height: size, borderRadius: size * 0.27, background: done ? 'var(--fill)' : roomColor(p.room), color: done ? 'var(--text-2)' : '#fff' }}>
      <Glyph name={iconOf(p)} size={Math.round(size * 0.58)} stroke={size >= 44 ? 1.9 : 2.1} />
      {state && state !== 'beschikbaar' && state !== 'afgevallen' && (
        <span className={`p-badge ${state}`}>
          {state === 'klaar' && <Icon name="check" size={9} stroke={4} />}
          {state === 'op_slot' && <Icon name="lock" size={8} stroke={3} />}
          {state === 'bezig' && <span className="p-badge-dot" />}
        </span>
      )}
    </span>
  );
}
