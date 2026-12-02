import { useEffect, useMemo, useState } from 'react';
import { ICON_CATEGORIES } from '../icons';
import { roomColor, suggestIcon } from '../projectIcon';
import { Glyph, Icon, loadAllIcons, Sheet } from '../ui';

/** Iconenkiezer: eerst een overzichtelijke set met Nederlandse namen, daarna alle 1500+ iconen. */
export function IconPicker({ value, title, room, onPick, onClose }: { value?: string; title: string; room: string; onPick: (icon: string | undefined) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState<string[]>();
  const [showAll, setShowAll] = useState(false);
  const color = roomColor(room);
  const auto = suggestIcon(title, room);
  const query = q.trim().toLowerCase();

  useEffect(() => {
    if (query || showAll) loadAllIcons().then((icons) => setAll(Object.keys(icons)));
  }, [query, showAll]);

  const sections = useMemo(() => {
    if (!query) return ICON_CATEGORIES;
    const hit = ICON_CATEGORIES.flatMap((c) => c.items).filter((i) => `${i.label} ${i.tags} ${i.name}`.toLowerCase().includes(query));
    const seen = new Set<string>();
    return [{ cat: 'Gevonden', items: hit.filter((i) => !seen.has(i.name) && seen.add(i.name)) }];
  }, [query]);
  const known = new Set(ICON_CATEGORIES.flatMap((c) => c.items.map((i) => i.name)));
  const extra = (all ?? []).filter((n) => !known.has(n) && (!query || n.toLowerCase().includes(query.replace(/\s/g, ''))));

  const tile = (close: () => void) => (name: string, label?: string, key = name) => (
    <button key={key} className={`icon-tile${value === name ? ' on' : ''}`} onClick={() => { onPick(name); close(); }} aria-label={label ?? name}>
      <span className="icon-tile-glyph" style={{ background: value === name ? color : undefined, color: value === name ? '#fff' : undefined }}><Glyph name={name} size={24} /></span>
      {label && <span className="icon-tile-label">{label}</span>}
    </button>
  );

  return (
    <Sheet top onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-header">
            <button style={{ textAlign: 'left' }} onClick={close}>Annuleer</button>
            <span className="title">Kies een icoon</span>
            <span />
          </div>
          <div className="sheet-body" style={{ gap: 12 }}>
            <button className={`card auto-icon tappable${!value ? ' on' : ''}`} onClick={() => { onPick(undefined); close(); }}>
              <span className="p-icon" style={{ width: 44, height: 44, borderRadius: 12, background: color, color: '#fff' }}><Glyph name={auto} size={26} /></span>
              <span className="row-main">
                <span style={{ fontSize: 16, fontWeight: 600 }}>Automatisch</span>
                <span className="row-sub" style={{ fontSize: 13 }}>Kiest zelf een icoon dat bij de naam past</span>
              </span>
              {!value && <span style={{ color: 'var(--accent)' }}><Icon name="check" size={20} stroke={2.6} /></span>}
            </button>
            <div className="search-wrap">
              <Icon name="search" size={17} />
              <input className="search" placeholder="Zoek, bijvoorbeeld douche of tuin" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" aria-label="Zoek een icoon" />
            </div>
            {sections.map((s) => s.items.length > 0 && (
              <div className="section" key={s.cat}>
                <div className="section-head"><span className="section-label">{s.cat}</span></div>
                <div className="icon-grid card">{s.items.map((i) => tile(close)(i.name, i.label, `${s.cat}-${i.name}`))}</div>
              </div>
            ))}
            {query && sections[0].items.length === 0 && extra.length === 0 && all && (
              <p className="row-sub" style={{ textAlign: 'center', fontSize: 14 }}>Geen icoon gevonden voor ‘{q.trim()}’.</p>
            )}
            {(query ? extra.length > 0 : showAll) ? (
              <div className="section">
                <div className="section-head"><span className="section-label">Meer iconen</span>{all && <span className="section-meta">{extra.length}</span>}</div>
                <div className="icon-grid card compact">{extra.slice(0, query ? 120 : 2000).map((n) => tile(close)(n))}</div>
              </div>
            ) : !query && (
              <button className="btn secondary" onClick={() => setShowAll(true)}>Toon alle iconen</button>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}
