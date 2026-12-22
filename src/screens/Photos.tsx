import { useRef, useState } from 'react';
import { addProjectPhotos, getData, removeProjectPhoto, updateProjectPhoto } from '../store';
import type { Project, ProjectPhoto } from '../types';
import { useLayer } from '../back';
import { Icon, toast } from '../ui';
import { addPhoto, Photo } from './Variants';

const PHASES: ProjectPhoto['phase'][] = ['voor', 'tijdens', 'na'];
const PHASE_LABEL: Record<ProjectPhoto['phase'], string> = { voor: 'Voor', tijdens: 'Tijdens', na: 'Na' };

/** Foto's kiezen of maken, verkleinen en bij het project bewaren. */
export function usePhotoPicker(projectId: string) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input ref={ref} type="file" accept="image/*" multiple hidden onChange={async (e) => {
      const files = Array.from(e.target.files ?? []);
      e.target.value = '';
      const added: string[] = [];
      for (const f of files) {
        try { added.push(await addPhoto(f)); } catch { toast('Deze foto kon niet worden geladen'); }
      }
      if (getData().projects[projectId]) addProjectPhotos(projectId, added);
    }} />
  );
  return { input, pick: () => ref.current?.click() };
}

/** Schuif heen en weer tussen hoe het was en hoe het werd. */
export function BeforeAfter({ before, after }: { before: string; after: string }) {
  const [pos, setPos] = useState(50);
  return (
    <div className="before-after">
      <div className="ba-layer"><Photo src={after} /></div>
      <div className="ba-layer" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}><Photo src={before} /></div>
      <span className="ba-line" style={{ left: `${pos}%` }}><span className="ba-knob"><Icon name="chevronLeft" size={12} stroke={3} /><Icon name="chevronRight" size={12} stroke={3} /></span></span>
      <span className="ba-tag left">Voor</span>
      <span className="ba-tag right">Na</span>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Schuif tussen voor en na" />
    </div>
  );
}

/** Blok 'Foto's' op de projectpagina: voor, tijdens en na. */
export function PhotosSection({ p }: { p: Project }) {
  const photos = p.photos ?? [];
  const { input, pick } = usePhotoPicker(p.id);
  const [viewing, setViewing] = useState<string>();
  const before = photos.find((x) => x.phase === 'voor');
  const after = [...photos].reverse().find((x) => x.phase === 'na');
  const shown = photos.find((x) => x.id === viewing);
  useLayer(!!shown, () => setViewing(undefined));

  return (
    <div className="section">
      <div className="section-head"><span className="section-label">Foto's</span></div>
      {before && after && <BeforeAfter before={before.src} after={after.src} />}
      {photos.length === 0 ? (
        <button className="card pad link-btn" style={{ fontSize: 15, textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8 }} onClick={pick}>
          <Icon name="camera" size={17} />{p.status === 'klaar' ? 'Foto van het resultaat toevoegen' : 'Foto van hoe het nu is'}
        </button>
      ) : (
        <div className="photo-row">
          <button className="photo-add" onClick={pick}><Icon name="camera" size={22} /><span>Foto toevoegen</span></button>
          {photos.map((x) => (
            <button key={x.id} className="photo-thumb tagged" onClick={() => setViewing(x.id)} aria-label={`Foto ${PHASE_LABEL[x.phase].toLowerCase()} bekijken`}>
              <Photo src={x.src} />
              <span className="photo-phase">{PHASE_LABEL[x.phase]}</span>
            </button>
          ))}
        </div>
      )}
      {input}
      {shown && (
        <div className="photo-viewer" onClick={() => setViewing(undefined)}>
          <Photo src={shown.src} />
          <div className="photo-phase-bar" onClick={(e) => e.stopPropagation()}>
            <div className="segmented dark">
              {PHASES.map((ph) => <button key={ph} className={shown.phase === ph ? 'on' : ''} onClick={() => updateProjectPhoto(p.id, shown.id, { phase: ph })}>{PHASE_LABEL[ph]}</button>)}
            </div>
          </div>
          <div className="photo-viewer-bar" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => { toast('Foto verwijderd', { label: 'Herstel', onClick: removeProjectPhoto(p.id, shown.id) }); setViewing(undefined); }}>Verwijder</button>
            <button style={{ fontWeight: 600 }} onClick={() => setViewing(undefined)}>Sluit</button>
          </div>
        </div>
      )}
    </div>
  );
}
