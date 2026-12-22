import { useRef, useState } from 'react';
import { formatEuro } from '../logic';
import { chooseQuote, removeQuote, updateQuote, useData } from '../store';
import { useLayer } from '../back';
import { Icon, parseEuro, Sheet, toast } from '../ui';
import { addPhoto, Photo } from './Variants';

/** Telefoonnummer of e-mail als link om meteen te bellen of te mailen. */
function contactHref(c: string): string | undefined {
  const t = c.trim();
  if (/^\S+@\S+\.\S+$/.test(t)) return `mailto:${t}`;
  const digits = t.replace(/[^\d+]/g, '');
  return digits.length >= 8 ? `tel:${digits}` : undefined;
}

/** Is de offerte (bijna) verlopen? */
export function validityText(validUntil?: string): { text: string; warn: boolean } | undefined {
  if (!validUntil) return undefined;
  const end = new Date(`${validUntil}T23:59:59`);
  if (Number.isNaN(end.getTime())) return undefined;
  const days = Math.ceil((end.getTime() - Date.now()) / 86_400_000);
  const date = end.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
  if (days < 0) return { text: `Verlopen op ${date}`, warn: true };
  if (days <= 14) return { text: `Nog ${days} ${days === 1 ? 'dag' : 'dagen'} geldig`, warn: true };
  return { text: `Geldig tot ${date}`, warn: false };
}

export const deleteQuote = (projectId: string, quoteId: string) => toast('Offerte verwijderd', { label: 'Herstel', onClick: removeQuote(projectId, quoteId) });

export function QuoteSheet({ projectId, quoteId, onClose }: { projectId: string; quoteId: string; onClose: () => void }) {
  const p = useData().projects[projectId];
  const q = p?.quotes.find((x) => x.id === quoteId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [viewing, setViewing] = useState(false);
  useLayer(viewing, () => setViewing(false));
  if (!p || !q) return null;
  const set = (patch: Parameters<typeof updateQuote>[2]) => updateQuote(projectId, quoteId, patch);
  const chosen = p.chosenQuoteId === quoteId;
  const href = q.contact ? contactHref(q.contact) : undefined;

  return (
    <Sheet onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-header">
            <span />
            <span className="title">Offerte</span>
            <button style={{ textAlign: 'right', fontWeight: 600 }} onClick={close}>Gereed</button>
          </div>
          <div className="sheet-body">
            <div className="list">
              <div className="form-row">
                <label className="label" htmlFor="q-van">Van</label>
                <input id="q-van" className="text-input" style={{ textAlign: 'right', width: '62%' }} placeholder="Bijvoorbeeld een tegelzetter" defaultValue={q.party} onBlur={(e) => set({ party: e.target.value.trim() })} />
              </div>
              <div className="form-row">
                <label className="label" htmlFor="q-bedrag">Bedrag</label>
                <input id="q-bedrag" className="num-input" style={{ width: 130 }} inputMode="numeric" defaultValue={formatEuro(q.amount)} onBlur={(e) => { const n = parseEuro(e.target.value); if (n != null) set({ amount: n }); }} />
              </div>
              <div className="form-row">
                <label className="label" htmlFor="q-contact">Contact</label>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, width: '62%' }}>
                  <input id="q-contact" className="text-input" style={{ textAlign: 'right' }} placeholder="Telefoon of e-mail" defaultValue={q.contact ?? ''} onBlur={(e) => set({ contact: e.target.value.trim() || undefined })} />
                  {href && <a className="icon-btn filled" style={{ width: 32, height: 32, flexShrink: 0 }} href={href} aria-label={href.startsWith('tel') ? 'Bellen' : 'Mailen'}><Icon name={href.startsWith('tel') ? 'phone' : 'mail'} size={15} /></a>}
                </span>
              </div>
              <div className="form-row">
                <label className="label" htmlFor="q-geldig">Geldig tot</label>
                <input id="q-geldig" type="date" className="num-input" style={{ width: 150 }} defaultValue={q.validUntil ?? ''} onChange={(e) => set({ validUntil: e.target.value || undefined })} />
              </div>
            </div>
            {validityText(q.validUntil)?.warn && <span className="row-sub" style={{ padding: '0 4px', color: 'var(--orange)' }}>{validityText(q.validUntil)!.text}</span>}

            <div className="section">
              <div className="section-head"><span className="section-label">Foto of scan</span></div>
              <div className="photo-row">
                {q.photo ? (
                  <button className="photo-thumb" onClick={() => setViewing(true)} aria-label="Offerte bekijken"><Photo src={q.photo} /></button>
                ) : (
                  <button className="photo-add" onClick={() => fileRef.current?.click()}><Icon name="camera" size={22} /><span>Foto toevoegen</span></button>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try { set({ photo: await addPhoto(f) }); } catch { toast('Deze foto kon niet worden geladen'); }
              }} />
            </div>

            <div className="section">
              <div className="section-head"><span className="section-label">Notitie</span></div>
              <div className="card pad">
                <textarea className="notes" placeholder="Wat zit erin, wat niet, levertijd…" defaultValue={q.note ?? ''} onBlur={(e) => set({ note: e.target.value || undefined })} />
              </div>
            </div>

            {chosen ? (
              <div className="card pad chosen-box">
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}><Icon name="check" size={18} stroke={3} />Hier gaan we mee in zee</span>
                <button className="link-btn" style={{ fontSize: 15 }} onClick={() => chooseQuote(projectId, undefined)}>Keuze ongedaan maken</button>
              </div>
            ) : (
              <button className="btn green" onClick={() => { chooseQuote(projectId, quoteId); close(); }}>
                <Icon name="check" size={20} stroke={2.8} />Kies deze offerte
              </button>
            )}
            <button className="btn danger" onClick={() => { close(); window.setTimeout(() => deleteQuote(projectId, quoteId), 260); }}>Verwijder offerte</button>
          </div>

          {viewing && q.photo && (
            <div className="photo-viewer" onClick={() => setViewing(false)}>
              <Photo src={q.photo} />
              <div className="photo-viewer-bar" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => { const { photo } = q; set({ photo: undefined }); setViewing(false); toast('Foto verwijderd', { label: 'Herstel', onClick: () => set({ photo }) }); }}>Verwijder</button>
                <button style={{ fontWeight: 600 }} onClick={() => setViewing(false)}>Sluit</button>
              </div>
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}
