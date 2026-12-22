import { Fragment, useEffect, useRef, useState } from 'react';
import { formatRange, rawPoints, variantEstimate } from '../logic';
import { cachedPhoto, storePhoto } from '../photos';
import { addVariant, chooseVariant, getData, removeVariant, updateVariant, useData } from '../store';
import type { Effort, Project, Variant } from '../types';
import { useLayer } from '../back';
import { EFFORT_HINT, Icon, IMPACT_HINT, parseEuro, Sheet, toast } from '../ui';
import { roomColor } from '../projectIcon';
import { loadPhoto } from '../sync';

/** Foto uit een variant: lokaal, uit de cache of (bij samen gebruiken) van GitHub. */
export function Photo({ src }: { src: string }) {
  const [loaded, setLoaded] = useState(() => ({ src, url: cachedPhoto(src) }));
  const url = loaded.src === src ? loaded.url : cachedPhoto(src);
  useEffect(() => {
    let alive = true;
    void loadPhoto(src).then((u) => { if (alive) setLoaded({ src, url: u }); });
    return () => { alive = false; };
  }, [src]);
  return url ? <img src={url} alt="" /> : <span className="photo-loading" />;
}

export const letter = (i: number) => String.fromCharCode(65 + i);
const isEmpty = (v: Variant) => !v.title.trim() && !v.photos.length && !v.pros.length && !v.cons.length && !v.notes.trim() && v.costMin == null && v.costMax == null && v.effort == null && v.impact == null;
const costOf = (v: Variant) => (v.costMin != null || v.costMax != null ? { min: Math.min(v.costMin ?? v.costMax!, v.costMax ?? v.costMin!), max: Math.max(v.costMin ?? 0, v.costMax ?? 0) } : undefined);

/** Verkleint een foto tot max. 1280 px, bewaart hem en geeft terug waar hij staat. */
export async function addPhoto(file: File): Promise<string> {
  return storePhoto(await shrink(file));
}

async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.78);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Blok 'Ontwerp' op de projectpagina: varianten naast elkaar om te vergelijken. */
export function VariantsSection({ p, compact }: { p: Project; /** klein houden als er nog niets is (tijdens of na de klus) */ compact?: boolean }) {
  const [open, setOpen] = useState<string>();
  const [comparing, setComparing] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // na het sluiten de variant waar je mee bezig was netjes in beeld schuiven
  const closeSheet = () => {
    const vid = open;
    setOpen(undefined);
    window.setTimeout(() => {
      const el = scroller.current;
      const card = el?.querySelector<HTMLElement>(`[data-variant="${vid}"]`) ?? el?.querySelector<HTMLElement>('.variant-card.chosen');
      if (el && card) el.scrollTo({ left: card.offsetLeft - 20, behavior: 'smooth' });
    }, 280);
  };
  const chosen = p.variants.find((v) => v.id === p.chosenVariantId);
  const add = () => setOpen(addVariant(p.id));

  return (
    <div className="section">
      <div className="section-head">
        <span className="section-label">Ontwerp</span>
        {p.variants.length > 1 && (
          <button className="link-btn" style={{ fontSize: 13, marginLeft: 'auto' }} onClick={() => setComparing(true)}>
            {chosen ? `Gekozen: variant ${letter(p.variants.indexOf(chosen))} · Vergelijk` : 'Vergelijk'}
          </button>
        )}
      </div>

      {p.variants.length === 0 && compact ? (
        <button className="card pad link-btn" style={{ fontSize: 15, textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8 }} onClick={add}>
          <Icon name="sparkle" size={17} />Ideeën of varianten toevoegen
        </button>
      ) : p.variants.length === 0 ? (
        <div className="card pad design-empty">
          <span className="design-empty-icon"><Icon name="sparkle" size={22} /></span>
          <span className="row-main" style={{ gap: 3 }}>
            <span style={{ fontSize: 16, fontWeight: 600 }}>Hoe wordt het?</span>
            <span className="row-sub" style={{ fontSize: 14, lineHeight: 1.35 }}>Verzamel foto's en ideeën. Twijfel je? Maak meerdere varianten, vergelijk ze en kies je favoriet.</span>
            <button className="btn primary" style={{ height: 40, fontSize: 15, marginTop: 8, width: 'auto', alignSelf: 'flex-start', padding: '0 16px' }} onClick={add}>
              <Icon name="plus" size={16} stroke={2.6} />Eerste idee toevoegen
            </button>
          </span>
        </div>
      ) : (
        <div className="variant-scroller" ref={scroller}>
          {p.variants.map((v, i) => {
            const cost = costOf(v);
            const isChosen = v.id === p.chosenVariantId;
            return (
              <button key={v.id} data-variant={v.id} className={`card variant-card tappable${isChosen ? ' chosen' : ''}`} onClick={() => setOpen(v.id)}>
                <span className={`variant-photo${v.photos[0] ? '' : ' empty'}`} style={{ background: v.photos[0] ? undefined : `color-mix(in srgb, ${roomColor(p.room)} 18%, var(--card))` }}>
                  {v.photos[0] ? <Photo src={v.photos[0]} /> : <span className="variant-letter" style={{ color: roomColor(p.room) }}>{letter(i)}</span>}
                  {isChosen && <span className="variant-chosen"><Icon name="check" size={12} stroke={3.4} />Gekozen</span>}
                  {v.photos.length > 1 && <span className="variant-count">{v.photos.length} foto's</span>}
                </span>
                <span className="variant-body">
                  {(v.photos[0] || cost) && <span className="row-sub">{[v.photos[0] ? `Variant ${letter(i)}` : '', cost ? formatRange(cost) : ''].filter(Boolean).join(' · ')}</span>}
                  <span className="variant-title" style={{ color: v.title ? undefined : 'var(--text-3)' }}>{v.title || 'Nog zonder naam'}</span>
                  {(v.effort || v.impact) && <span className="row-sub">{[v.effort ? `moeite ${v.effort}` : '', v.impact ? `impact ${v.impact}/5` : ''].filter(Boolean).join(' · ')}</span>}
                  {v.pros.slice(0, 2).map((t, k) => <span key={`p${k}`} className="variant-point pro"><Icon name="thumbUp" size={13} stroke={2.2} />{t}</span>)}
                  {v.cons.slice(0, 2).map((t, k) => <span key={`c${k}`} className="variant-point con"><Icon name="thumbDown" size={13} stroke={2.2} />{t}</span>)}
                  {v.pros.length + v.cons.length > 4 && <span className="row-sub">en nog {v.pros.length + v.cons.length - Math.min(2, v.pros.length) - Math.min(2, v.cons.length)} punten</span>}
                </span>
              </button>
            );
          })}
          <button className="variant-add tappable" onClick={add}>
            <span className="round"><Icon name="plus" size={20} stroke={2.4} /></span>
            Variant {letter(p.variants.length)}
            <span className="row-sub" style={{ fontWeight: 400 }}>Nog een idee</span>
          </button>
        </div>
      )}

      {open && <VariantSheet projectId={p.id} variantId={open} onClose={closeSheet} />}
      {comparing && <CompareSheet p={p} onClose={() => setComparing(false)} onOpen={(vid) => { setComparing(false); window.setTimeout(() => setOpen(vid), 260); }} />}
    </div>
  );
}

function PointList({ items, kind, onChange }: { items: string[]; kind: 'pro' | 'con'; onChange: (items: string[]) => void }) {
  const [text, setText] = useState('');
  return (
    <div className="list">
      {items.map((t, i) => (
        <div key={i} className="form-row" style={{ minHeight: 44 }}>
          <span className={`variant-point ${kind}`} style={{ fontSize: 15 }}><Icon name={kind === 'pro' ? 'thumbUp' : 'thumbDown'} size={15} stroke={2.2} />{t}</span>
          <button className="del-btn" aria-label={`${t} weghalen`} onClick={() => onChange(items.filter((_, k) => k !== i))}><Icon name="close" size={16} /></button>
        </div>
      ))}
      <form className="inline-add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onChange([...items, text.trim()]); setText(''); } }}>
        <span style={{ color: kind === 'pro' ? 'var(--green)' : 'var(--red)', display: 'flex' }}><Icon name="plus" size={20} stroke={2.4} /></span>
        <input className="text-input" style={{ fontSize: 16 }} placeholder={kind === 'pro' ? 'Voordeel toevoegen' : 'Nadeel toevoegen'} value={text} onChange={(e) => setText(e.target.value)} enterKeyHint="done"
          onBlur={() => { if (text.trim()) { onChange([...items, text.trim()]); setText(''); } }} />
      </form>
    </div>
  );
}

function VariantSheet({ projectId, variantId, onClose }: { projectId: string; variantId: string; onClose: () => void }) {
  const [viewing, setViewing] = useState<number>();
  useLayer(viewing != null, () => setViewing(undefined));
  const fileRef = useRef<HTMLInputElement>(null);
  const p = useData().projects[projectId];
  const index = p?.variants.findIndex((v) => v.id === variantId) ?? -1;
  const v = p?.variants[index];

  const set = (patch: Partial<Variant>) => updateVariant(projectId, variantId, patch);
  const finish = () => {
    const cur = getData().projects[projectId]?.variants.find((x) => x.id === variantId);
    if (cur && isEmpty(cur)) removeVariant(projectId, variantId);
    onClose();
  };

  if (!p || !v) return null;
  const isChosen = p.chosenVariantId === variantId;
  const name = `Variant ${letter(index)}`;

  const deletePhoto = (at: number) => {
    const src = v.photos[at];
    set({ photos: v.photos.filter((_, i) => i !== at) });
    toast('Foto verwijderd', { label: 'Herstel', onClick: () => {
      const cur = getData().projects[projectId]?.variants.find((x) => x.id === variantId);
      if (cur && !cur.photos.includes(src)) { const photos = [...cur.photos]; photos.splice(at, 0, src); set({ photos }); }
    } });
  };

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const added: string[] = [];
    for (const f of Array.from(files)) {
      try { added.push(await addPhoto(f)); } catch { toast('Deze foto kon niet worden geladen'); }
    }
    const cur = getData().projects[projectId]?.variants.find((x) => x.id === variantId);
    if (cur && added.length) set({ photos: [...cur.photos, ...added] });
  };

  return (
    <Sheet onClose={finish}>
      {(close) => (
        <>
          <div className="sheet-header">
            <span />
            <span className="title">{name}</span>
            <button style={{ textAlign: 'right', fontWeight: 600 }} onClick={close}>Gereed</button>
          </div>
          <div className="sheet-body">
            <div className="field">
              <label htmlFor="variant-titel">Naam</label>
              <input id="variant-titel" className="text-input big" placeholder="Bijvoorbeeld: glazen wand, zwarte kraan" value={v.title} onChange={(e) => set({ title: e.target.value })} autoFocus={isEmpty(v)} enterKeyHint="done" />
            </div>

            <div className="section">
              <div className="section-head"><span className="section-label">Foto's en inspiratie</span></div>
              <div className="photo-row">
                <button className="photo-add" onClick={() => fileRef.current?.click()}>
                  <Icon name="camera" size={22} />
                  <span>Foto toevoegen</span>
                </button>
                {v.photos.map((src, i) => (
                  <button key={i} className="photo-thumb" onClick={() => setViewing(i)} aria-label={`Foto ${i + 1} bekijken`}><Photo src={src} /></button>
                ))}
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
              </div>
            </div>

            <div className="section">
              <div className="section-head"><span className="section-label">Wat is er goed aan?</span></div>
              <PointList items={v.pros} kind="pro" onChange={(pros) => set({ pros })} />
            </div>
            <div className="section">
              <div className="section-head"><span className="section-label">Wat is minder?</span></div>
              <PointList items={v.cons} kind="con" onChange={(cons) => set({ cons })} />
            </div>

            <div className="section">
              <div className="section-head"><span className="section-label">Inschatting · optioneel</span></div>
              <div className="list">
                <div className="form-row">
                  <span className="label">Moeite</span>
                  <div className="mini-seg">
                    {(['S', 'M', 'L', 'XL'] as Effort[]).map((e) => (
                      <button key={e} className={v.effort === e ? 'on' : ''} onClick={() => set({ effort: v.effort === e ? undefined : e })}>{e}</button>
                    ))}
                  </div>
                </div>
                <div className="form-hint">{v.effort ? `${v.effort} · ongeveer ${EFFORT_HINT[v.effort]}` : `Zoals project${p.effort ? ` (${p.effort})` : ''}`}</div>
                <div className="form-row">
                  <span className="label">Impact</span>
                  <div className="impact-dots" role="radiogroup" aria-label="Impact van deze variant">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} role="radio" aria-checked={v.impact === n} aria-label={`Impact ${n} van 5`} onClick={() => set({ impact: v.impact === n ? undefined : n })}>
                        <span className={v.impact != null && n <= v.impact ? 'on' : ''} />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="form-hint">{v.impact ? `${v.impact} van 5 · ${IMPACT_HINT[v.impact]}` : `Zoals project${p.impact ? ` (${p.impact} van 5)` : ''}`}</div>
                <div className="form-row">
                  <span className="label">Kosten</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input className="num-input" inputMode="numeric" placeholder="€ van" aria-label="Kosten vanaf" defaultValue={v.costMin ?? ''} onChange={(e) => set({ costMin: parseEuro(e.target.value) })} />
                    <span className="row-sub">–</span>
                    <input className="num-input" inputMode="numeric" placeholder="€ tot" aria-label="Kosten tot" defaultValue={v.costMax ?? ''} onChange={(e) => set({ costMax: parseEuro(e.target.value) })} />
                  </div>
                </div>
              </div>
            </div>

            <div className="section">
              <div className="section-head"><span className="section-label">Notities</span></div>
              <div className="card pad">
                <textarea className="notes" placeholder="Maten, merken, links…" value={v.notes} onChange={(e) => set({ notes: e.target.value })} />
              </div>
            </div>

            {isChosen ? (
              <div className="card pad chosen-box">
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}><Icon name="check" size={18} stroke={3} />Dit wordt het</span>
                <button className="link-btn" style={{ fontSize: 15 }} onClick={() => chooseVariant(projectId, undefined)}>Keuze ongedaan maken</button>
              </div>
            ) : (
              <button className="btn green" onClick={() => {
                chooseVariant(projectId, variantId);
                toast(costOf(v) || v.effort || v.impact ? `${name} gekozen. Het project rekent nu met deze inschatting.` : `${name} gekozen`);
                close();
              }}>
                <Icon name="check" size={20} stroke={2.8} />Kies deze variant
              </button>
            )}
            <button className="btn danger" onClick={() => { close(); window.setTimeout(() => toast(`${name} verwijderd`, { label: 'Herstel', onClick: removeVariant(projectId, variantId) }), 260); }}>Verwijder variant</button>
          </div>

          {viewing != null && v.photos[viewing] && (
            <div className="photo-viewer" onClick={() => setViewing(undefined)}>
              <Photo src={v.photos[viewing]} />
              <div className="photo-viewer-bar" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => { deletePhoto(viewing); setViewing(undefined); }}>Verwijder</button>
                <button style={{ fontWeight: 600 }} onClick={() => setViewing(undefined)}>Sluit</button>
              </div>
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Varianten naast elkaar: wat kost het, hoeveel werk is het en wat levert het op. Het beste per regel is groen. */
function CompareSheet({ p, onClose, onOpen }: { p: Project; onClose: () => void; onOpen: (variantId: string) => void }) {
  const EFF = ['S', 'M', 'L', 'XL'];
  const cols = p.variants.map((v, i) => {
    const e = variantEstimate(p, v);
    return { v, i, ...e, points: rawPoints(e.effort, e.impact) };
  });
  const best = {
    effort: Math.min(...cols.map((c) => (c.effort ? EFF.indexOf(c.effort) : 9))),
    impact: Math.max(...cols.map((c) => c.impact ?? 0)),
    cost: Math.min(...cols.map((c) => (c.cost ? (c.cost.min + c.cost.max) / 2 : Infinity))),
    points: Math.max(...cols.map((c) => c.points)),
  };
  const many = cols.length > 1;
  const cell = (good: boolean, text: string) => <span className={`cmp-cell${good && many ? ' best' : ''}`}>{text}</span>;
  return (
    <Sheet top onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-header">
            <span />
            <span className="title">Vergelijk varianten</span>
            <button style={{ textAlign: 'right', fontWeight: 600 }} onClick={close}>Gereed</button>
          </div>
          <div className="sheet-body">
            <div className="cmp-scroll">
              <div className="cmp-grid" style={{ gridTemplateColumns: `88px repeat(${cols.length}, minmax(118px, 1fr))` }}>
                <span />
                {cols.map((c) => (
                  <button key={c.v.id} className={`cmp-head${c.v.id === p.chosenVariantId ? ' chosen' : ''}`} onClick={() => onOpen(c.v.id)}>
                    <span className="row-sub">Variant {letter(c.i)}{c.v.id === p.chosenVariantId ? ' · gekozen' : ''}</span>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{c.v.title || 'Nog zonder naam'}</span>
                  </button>
                ))}
                <span className="cmp-label">Moeite</span>
                {cols.map((c) => <Fragment key={`e${c.i}`}>{cell(!!c.effort && EFF.indexOf(c.effort) === best.effort, c.effort ? `${c.effort} · ${EFFORT_HINT[c.effort]}` : '–')}</Fragment>)}
                <span className="cmp-label">Impact</span>
                {cols.map((c) => <Fragment key={`i${c.i}`}>{cell(!!c.impact && c.impact === best.impact, c.impact ? `${c.impact} van 5` : '–')}</Fragment>)}
                <span className="cmp-label">Kosten</span>
                {cols.map((c) => <Fragment key={`k${c.i}`}>{cell(!!c.cost && (c.cost.min + c.cost.max) / 2 === best.cost, c.cost ? formatRange(c.cost) : '–')}</Fragment>)}
                <span className="cmp-label">Punten</span>
                {cols.map((c) => <Fragment key={`p${c.i}`}>{cell(c.points === best.points, `+${c.points}`)}</Fragment>)}
                <span className="cmp-label">Goed</span>
                {cols.map((c) => <span key={`g${c.i}`} className="cmp-cell cmp-list">{c.v.pros.length ? c.v.pros.map((t, k) => <span key={k} className="variant-point pro"><Icon name="thumbUp" size={12} stroke={2.2} />{t}</span>) : '–'}</span>)}
                <span className="cmp-label">Minder</span>
                {cols.map((c) => <span key={`m${c.i}`} className="cmp-cell cmp-list">{c.v.cons.length ? c.v.cons.map((t, k) => <span key={k} className="variant-point con"><Icon name="thumbDown" size={12} stroke={2.2} />{t}</span>) : '–'}</span>)}
              </div>
            </div>
            <span className="row-sub" style={{ padding: '0 4px', fontSize: 13, lineHeight: 1.4 }}>Groen is het beste per regel.</span>
          </div>
        </>
      )}
    </Sheet>
  );
}
