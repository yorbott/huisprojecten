import { useState } from 'react';
import { useData, useDerived } from '../store';
import type { AppData } from '../types';
import { Icon, ProjectIcon, Sheet, STATE_LABEL } from '../ui';
import type { Nav } from '../App';

/**
 * Zoeken in naam, ruimte, notities, stappen, offertes en varianten; ook afgeronde projecten.
 * Treffers in de naam eerst; anders staat erbij waar het gevonden is.
 */
export function searchProjects(data: AppData, query: string): { id: string; where: string }[] {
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

export function SearchField({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <div className="find-bar">
      <Icon name="search" size={17} />
      <input className="search-field" type="search" placeholder="Zoek in projecten" value={value} onChange={(e) => onChange(e.target.value)} enterKeyHint="search" aria-label="Zoek in projecten" autoFocus={autoFocus} />
      {value && <button className="search-clear" aria-label="Wis zoekopdracht" onClick={() => onChange('')}><Icon name="close" size={12} stroke={3} /></button>}
    </div>
  );
}

function Hits({ list, onOpen }: { list: { id: string; where: string }[]; onOpen: (id: string) => void }) {
  const data = useData();
  const d = useDerived();
  return (
    <div className="list">
      {list.map(({ id, where }) => (
        <button key={id} className="row tappable" onClick={() => onOpen(id)}>
          <ProjectIcon p={data.projects[id]} size={32} state={d.state[id]} />
          <span className="row-main">
            <span className="row-title">{data.projects[id].title}</span>
            <span className="row-sub">{[data.projects[id].room, STATE_LABEL[d.state[id]], where].filter(Boolean).join(' · ')}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function SearchResults({ query, onOpen }: { query: string; onOpen: (id: string) => void }) {
  const list = searchProjects(useData(), query);
  return list.length ? <Hits list={list} onOpen={onOpen} /> : <div className="empty"><p>Niets gevonden voor “{query.trim()}”.</p></div>;
}

/** Rechtsboven op Nu en Plan: zoeken en een nieuw project. */
export function SearchAndNew({ nav }: { nav: Nav }) {
  return (
    <span style={{ display: 'flex', gap: 10 }}>
      <button className="icon-btn plain" aria-label="Zoeken" onClick={nav.openSearch}><Icon name="search" size={18} stroke={2.3} /></button>
      <button className="icon-btn filled" aria-label="Nieuw project" onClick={() => nav.openNew()}><Icon name="plus" size={18} stroke={2.5} /></button>
    </span>
  );
}

/** Zoeken vanaf Nu en Plan. Zolang je niets typt, staan hier de projecten waar je het laatst aan werkte. */
export function SearchSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string) => void }) {
  const data = useData();
  const [query, setQuery] = useState('');
  const recent = Object.values(data.projects).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).slice(0, 6).map((p) => ({ id: p.id, where: '' }));
  return (
    <Sheet onClose={onClose}>
      {(close) => {
        const open = (id: string) => { close(); window.setTimeout(() => onOpen(id), 260); };
        return (
          <>
            <div className="sheet-header">
              <span />
              <span className="title">Zoeken</span>
              <button style={{ textAlign: 'right', fontWeight: 600 }} onClick={close}>Gereed</button>
            </div>
            <div className="sheet-body">
              <SearchField value={query} onChange={setQuery} autoFocus />
              {query.trim() ? <SearchResults query={query} onOpen={open} /> : recent.length > 0 && (
                <div className="section">
                  <div className="section-head"><span className="section-label">Laatst aangepast</span></div>
                  <Hits list={recent} onOpen={open} />
                </div>
              )}
            </div>
          </>
        );
      }}
    </Sheet>
  );
}
