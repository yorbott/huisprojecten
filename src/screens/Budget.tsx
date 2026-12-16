import { budgetInfo, expectedCost, formatEuro, formatRange, nameWithRoom, paidThisYear } from '../logic';
import { setBudget, useData, useDerived } from '../store';
import { Icon, parseEuro, Sheet } from '../ui';
import type { Nav } from '../App';

/** Balk: betaald (groen), bezig (oranje), vrij (grijs). */
function BudgetBar({ budget, spent, planned }: { budget: number; spent: number; planned: number }) {
  const total = Math.max(budget, spent + planned, 1);
  const pct = (n: number) => `${Math.max(0, (n / total) * 100)}%`;
  const over = spent + planned > budget;
  return (
    <div className="budget-bar" aria-hidden="true">
      <span style={{ width: pct(spent), background: 'var(--green)' }} />
      <span style={{ width: pct(planned), background: over ? 'var(--red)' : 'var(--orange)' }} />
    </div>
  );
}

/** Kaartje op het Nu-scherm, alleen als er een budget is. */
export function BudgetCard({ onOpen }: { onOpen: () => void }) {
  const data = useData();
  const d = useDerived();
  const b = budgetInfo(data, d);
  if (b.budget == null) return null;
  const planned = b.planned?.max ?? 0;
  return (
    <button className="card pad tappable budget-card" onClick={onOpen}>
      <span className="row-main" style={{ gap: 8 }}>
        <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>Budget {b.year}</span>
          <span className="row-sub" style={{ color: b.left! < 0 ? 'var(--red)' : undefined }}>{b.left! < 0 ? `${formatEuro(-b.left!)} te veel` : `${formatEuro(b.left!)} over`}</span>
        </span>
        <BudgetBar budget={b.budget} spent={b.spent} planned={planned} />
      </span>
      <span className="chev"><Icon name="chevronRight" size={16} stroke={2.5} /></span>
    </button>
  );
}

export function BudgetSheet({ onClose, nav, top }: { onClose: () => void; nav?: Nav; top?: boolean }) {
  const data = useData();
  const d = useDerived();
  const b = budgetInfo(data, d);
  const planned = b.planned?.max ?? 0;
  const open = (id: string, close: () => void) => { if (!nav) return; close(); window.setTimeout(() => nav.openProject(id), 260); };

  return (
    <Sheet top={top} onClose={onClose}>
      {(close) => {
        const row = (id: string, right: string) => {
          const p = data.projects[id];
          return (
            <button key={id} className={`row${nav ? ' tappable' : ''}`} onClick={() => open(id, close)}>
              <span className="row-main"><span style={{ fontSize: 15 }}>{nameWithRoom(p)}</span></span>
              <span className="row-sub" style={{ whiteSpace: 'nowrap' }}>{right}</span>
            </button>
          );
        };
        return (
          <>
            <div className="sheet-header">
              <span />
              <span className="title">Budget {b.year}</span>
              <button style={{ textAlign: 'right', fontWeight: 600 }} onClick={close}>Gereed</button>
            </div>
            <div className="sheet-body">
              <div className="list">
                <div className="form-row">
                  <label className="label" htmlFor="budget-bedrag">Budget voor {b.year}</label>
                  <input id="budget-bedrag" className="num-input" style={{ width: 130 }} inputMode="numeric" placeholder="€ bedrag"
                    defaultValue={b.budget != null ? formatEuro(b.budget) : ''} key={b.budget ?? 'leeg'}
                    onBlur={(e) => setBudget(b.year, parseEuro(e.target.value))} />
                </div>
              </div>

              {b.budget != null && (
                <div className="card pad stack" style={{ gap: 10 }}>
                  <span style={{ fontSize: 28, fontWeight: 700, color: b.left! < 0 ? 'var(--red)' : undefined }}>
                    {b.left! < 0 ? `${formatEuro(-b.left!)} te veel` : `${formatEuro(b.left!)} over`}
                  </span>
                  <BudgetBar budget={b.budget} spent={b.spent} planned={planned} />
                  <div className="budget-legend">
                    <span><i style={{ background: 'var(--green)' }} />Betaald {formatEuro(b.spent)}</span>
                    {b.planned && <span><i style={{ background: 'var(--orange)' }} />Bezig {formatRange(b.planned)}</span>}
                  </div>
                </div>
              )}

              {b.spentIds.length + b.unknownIds.length > 0 && (
                <div className="section">
                  <div className="section-head"><span className="section-label">Klaar in {b.year}</span><span className="section-meta">{formatEuro(b.spent)}</span></div>
                  <div className="list">
                    {b.spentIds.map((id) => row(id, formatEuro(paidThisYear(data.projects[id])!)))}
                    {b.unknownIds.map((id) => row(id, 'Bedrag onbekend'))}
                  </div>
                </div>
              )}

              {b.plannedIds.length > 0 && (
                <div className="section">
                  <div className="section-head"><span className="section-label">Bezig</span></div>
                  <div className="list">{b.plannedIds.map((id) => row(id, formatRange(expectedCost(data.projects[id])) || 'Nog geen prijs'))}</div>
                </div>
              )}

              {b.left != null && b.left > 0 && (
                <div className="section">
                  <div className="section-head"><span className="section-label">Past nog in je budget</span></div>
                  {b.fits.length ? (
                    <div className="list">{b.fits.slice(0, 6).map((id) => row(id, formatRange(expectedCost(data.projects[id]))))}</div>
                  ) : (
                    <div className="card pad row-sub" style={{ fontSize: 14 }}>Geen project met een prijs dat er nog in past.</div>
                  )}
                </div>
              )}
            </div>
          </>
        );
      }}
    </Sheet>
  );
}
