import { useState } from 'react';
import { addIdea, removeIdea, updateIdea, useData } from '../store';
import type { Idea } from '../types';
import { formatDate, Icon, ScreenShell, Sheet, SwipeRow, toast, useDraft } from '../ui';
import type { Nav } from '../App';

const deleteIdea = (id: string) => toast('Idee verwijderd', { label: 'Herstel', onClick: removeIdea(id) });

/** Eén idee: tekst aanpassen, er een project van maken of verwijderen. */
function IdeaSheet({ idea, onProject, onClose }: { idea: Idea; onProject: (text: string) => void; onClose: () => void }) {
  const draft = useDraft(idea.text, (t) => updateIdea(idea.id, t));
  return (
    <Sheet onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-header">
            <span />
            <span className="title">Idee</span>
            <button style={{ textAlign: 'right', fontWeight: 600 }} onClick={close}>Gereed</button>
          </div>
          <div className="sheet-body">
            <div className="card pad"><textarea className="notes" aria-label="Tekst van het idee" {...draft} /></div>
            <button className="btn primary" onClick={() => { close(); window.setTimeout(() => onProject(draft.value.trim() || idea.text), 260); }}>Maak er een project van</button>
            <button className="btn danger" onClick={() => { close(); window.setTimeout(() => deleteIdea(idea.id), 260); }}>Verwijder idee</button>
          </div>
        </>
      )}
    </Sheet>
  );
}

export function IdeeenScreen({ nav }: { nav: Nav }) {
  const data = useData();
  const [text, setText] = useState('');
  const [openId, setOpenId] = useState<string>();
  const open = data.ideas.find((i) => i.id === openId);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    addIdea(t);
    setText('');
  };

  return (
    <ScreenShell title="Ideeën" subtitle="Snel vastleggen, later uitwerken">

      <form className="idea-input" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input className="text-input" placeholder="Nieuw idee…" value={text} onChange={(e) => setText(e.target.value)} enterKeyHint="done" aria-label="Nieuw idee" />
        <button type="submit" className="icon-btn filled" aria-label="Idee bewaren" disabled={!text.trim()} style={{ opacity: text.trim() ? 1 : 0.35 }}>
          <Icon name="plus" size={18} stroke={2.5} />
        </button>
      </form>

      {data.ideas.length === 0 ? (
        <div className="empty" style={{ paddingTop: 30 }}>
          <span style={{ color: 'var(--accent)' }}><Icon name="bulb" size={36} stroke={1.6} /></span>
          <p>Zie je iets moois bij iemand thuis of schiet je iets te binnen? Zet het hier neer. Wil je er werk van maken, kies dan Maak project.</p>
        </div>
      ) : (
        <div className="stack" style={{ marginTop: 16, gap: 8 }}>
          <div className="list" style={{ padding: 0, overflow: 'hidden' }}>
            {data.ideas.map((i) => (
              <SwipeRow key={i.id} className="" actions={[{ label: 'Verwijder', onClick: () => deleteIdea(i.id) }]}>
                <div className="idea-row">
                  <button className="idea-text tappable" onClick={() => setOpenId(i.id)} aria-label={`${i.text} openen`}>
                  <span className="row-main">
                    <span style={{ fontSize: 16, fontWeight: 600 }}>{i.text}</span>
                    <span className="row-sub">{formatDate(i.createdAt)}</span>
                  </span>
                  </button>
                  <button className="idea-make" onClick={() => nav.openNew({ title: i.text, ideaId: i.id })}>Maak project</button>
                </div>
              </SwipeRow>
            ))}
          </div>
        </div>
      )}
      {open && <IdeaSheet key={open.id} idea={open} onClose={() => setOpenId(undefined)} onProject={(t) => nav.openNew({ title: t, ideaId: open.id })} />}
    </ScreenShell>
  );
}
