import { useMemo, useState } from 'react';
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js';
import QRErrorCorrectLevel from 'qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js';
import { connect, disconnect, pairCode, pairLink, readPairCode, setName, SyncError, syncNow, timeAgo, useSyncConfig, useSyncStatus } from '../sync';
import { Icon, Sheet, toast } from '../ui';
import { getData, resetLocal } from '../store';
import { QrScanner } from './Scanner';

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** QR-code als SVG: altijd zwart op wit, ook in donkere modus, zodat elke camera hem leest. */
export function QR({ text, size = 200 }: { text: string; size?: number }) {
  const path = useMemo(() => {
    const qr = new QRCode(-1, QRErrorCorrectLevel.L);
    qr.addData(text);
    qr.make();
    const n: number = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { d, n: n + 8 };
  }, [text]);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${path.n} ${path.n}`} role="img" aria-label="Koppelcode als QR-code" shapeRendering="crispEdges" style={{ background: '#fff', borderRadius: 12 }}>
      <path d={path.d} fill="#000" />
    </svg>
  );
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Gekopieerd');
  } catch {
    toast('Kopiëren lukte niet');
  }
}

/** Status in één regel, voor in Instellingen. */
export function useSyncLine() {
  const cfg = useSyncConfig();
  const st = useSyncStatus();
  if (!cfg) return 'Uit · alles staat alleen op deze telefoon';
  if (st.state === 'bezig') return 'Bezig met bijwerken…';
  if (st.state === 'fout') return st.error ?? 'Bijwerken lukte niet';
  return `Aan · bijgewerkt ${timeAgo(st.last) || 'zojuist'}`;
}

function SetupForm({ onDone }: { onDone: () => void }) {
  const [name, setNameInput] = useState('');
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [help, setHelp] = useState(false);
  const valid = name.trim() && /^[\w.-]+\/[\w.-]+$/.test(repo.trim()) && token.trim().length > 20;

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await connect({ repo, token, name });
      toast('Samen gebruiken staat aan');
      onDone();
    } catch (e) {
      setError(e instanceof SyncError ? e.message : 'Verbinden lukte niet.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="list">
        <div className="form-row"><label className="label" htmlFor="sync-naam">Jouw naam</label><input id="sync-naam" className="text-input" style={{ textAlign: 'right', width: '55%' }} placeholder="Bijvoorbeeld Sam" value={name} onChange={(e) => setNameInput(e.target.value)} /></div>
        <div className="form-row"><label className="label" htmlFor="sync-repo">Repository</label><input id="sync-repo" className="text-input" style={{ textAlign: 'right', width: '62%' }} placeholder="naam/huisprojecten-data" autoCapitalize="none" autoCorrect="off" value={repo} onChange={(e) => setRepo(e.target.value)} /></div>
        <div className="form-row"><label className="label" htmlFor="sync-token">Token</label><input id="sync-token" className="text-input" type="password" style={{ textAlign: 'right', width: '62%' }} placeholder="github_pat_…" autoCapitalize="none" autoCorrect="off" value={token} onChange={(e) => setToken(e.target.value)} /></div>
      </div>
      <button className="link-btn" style={{ fontSize: 15, textAlign: 'left', padding: '0 4px' }} onClick={() => setHelp(!help)}>{help ? 'Verberg uitleg' : 'Hoe maak ik een token?'}</button>
      {help && (
        <div className="card pad fade-in" style={{ fontSize: 14, lineHeight: 1.45 }}>
          <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <li>Open <a href={TOKEN_URL} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>nieuw token op GitHub</a> en log in.</li>
            <li>Geef het een naam, bijvoorbeeld <b>Huisprojecten</b>, en kies een vervaldatum (bijvoorbeeld over een jaar).</li>
            <li>Bij <b>Repository access</b> kies je <b>Only select repositories</b> en dan je data-repository.</li>
            <li>Bij <b>Permissions › Repository permissions</b> zet je <b>Contents</b> op <b>Read and write</b>.</li>
            <li>Tik op <b>Generate token</b>, kopieer het en plak het hierboven.</li>
          </ol>
          <p className="row-sub" style={{ margin: '10px 0 0', fontSize: 13 }}>Het token geeft alleen toegang tot die ene repository en staat alleen op jullie telefoons.</p>
        </div>
      )}
      {error && <p style={{ color: 'var(--red)', fontSize: 14, margin: '0 4px' }}>{error}</p>}
      <button className="btn primary" disabled={!valid || busy} onClick={submit}>{busy ? 'Verbinden…' : 'Verbinden'}</button>
    </div>
  );
}

function PasteCode({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('');
  const parsed = readPairCode(code);
  if (parsed) return <JoinForm code={parsed} onDone={onDone} />;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="card" style={{ display: 'flex', gap: 8, padding: 6, alignItems: 'center' }}>
        <input className="text-input" style={{ padding: '6px 8px', fontSize: 16 }} placeholder="Plak de koppelcode" autoCapitalize="none" autoCorrect="off" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Koppelcode" />
        <button className="btn secondary on-grey" style={{ width: 'auto', height: 36, fontSize: 15, padding: '0 14px' }}
          onClick={async () => { try { setCode(await navigator.clipboard.readText()); } catch { toast('Plakken lukte niet; houd het veld ingedrukt en kies Plak'); } }}>Plak</button>
      </div>
      {code.trim() && <p style={{ color: 'var(--red)', fontSize: 14, margin: '0 4px' }}>Deze code herken ik niet. Kopieer hem opnieuw.</p>}
    </div>
  );
}

/** Koppelen met een code of link van de ander: alleen nog je naam invullen. */
function JoinForm({ code, onDone }: { code: { repo: string; token: string; from: string }; onDone: () => void }) {
  const [name, setNameInput] = useState('');
  const local = Object.values(getData().projects);
  // alleen voorbeeldprojecten? Dan standaard weggooien, anders standaard meenemen
  const onlySample = local.length > 0 && local.every((p) => p.id.startsWith('s-'));
  const [keep, setKeep] = useState(!onlySample);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      if (local.length && !keep) resetLocal();
      await connect({ repo: code.repo, token: code.token, name });
      toast(code.from ? `Gekoppeld met ${code.from}` : 'Gekoppeld');
      onDone();
    } catch (e) {
      setError(e instanceof SyncError ? e.message : 'Koppelen lukte niet.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="list">
        <div className="form-row"><label className="label" htmlFor="join-naam">Jouw naam</label><input id="join-naam" className="text-input" style={{ textAlign: 'right', width: '55%' }} placeholder="Bijvoorbeeld Lisa" autoFocus value={name} onChange={(e) => setNameInput(e.target.value)} /></div>
      </div>
      {local.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="row-sub" style={{ padding: '0 4px', fontSize: 13 }}>Op deze telefoon {local.length === 1 ? 'staat al 1 project' : `staan al ${local.length} projecten`}{onlySample ? ' uit het voorbeeldhuis' : ''}.</span>
          <div className="segmented">
            <button className={!keep ? 'on' : ''} onClick={() => setKeep(false)}>Weggooien</button>
            <button className={keep ? 'on' : ''} onClick={() => setKeep(true)}>Meenemen</button>
          </div>
          <span className="row-sub" style={{ padding: '0 4px', fontSize: 13 }}>{keep ? `Ze komen erbij, ook op de telefoon van ${code.from || 'de ander'}.` : `Je krijgt alleen de projecten van ${code.from || 'de ander'}.`}</span>
        </div>
      )}
      {error && <p style={{ color: 'var(--red)', fontSize: 14, margin: '0 4px' }}>{error}</p>}
      <button className="btn primary" disabled={!name.trim() || busy} onClick={submit}>{busy ? 'Koppelen…' : 'Koppel'}</button>
    </div>
  );
}

function Connected() {
  const cfg = useSyncConfig()!;
  const st = useSyncStatus();
  const [name, setNameInput] = useState(cfg.name);
  const [confirm, setConfirm] = useState(false);
  const link = pairLink(cfg);
  return (
    <>
      <div className="card pad sync-status">
        <span className={`sync-dot ${st.state}`}>{st.state === 'fout' ? <Icon name="close" size={14} stroke={3} /> : <Icon name="check" size={14} stroke={3} />}</span>
        <span className="row-main">
          <span style={{ fontSize: 16, fontWeight: 600 }}>{st.state === 'fout' ? 'Bijwerken lukte niet' : st.state === 'bezig' ? 'Bezig met bijwerken…' : 'Alles is bijgewerkt'}</span>
          <span className="row-sub" style={{ fontSize: 13, color: st.state === 'fout' ? 'var(--red)' : undefined }}>{st.state === 'fout' ? st.error : `${cfg.repo} · ${timeAgo(st.last) || 'zojuist'}`}</span>
        </span>
        <button className="link-btn" style={{ fontSize: 15 }} onClick={() => void syncNow()} disabled={st.state === 'bezig'}>Nu</button>
      </div>

      <div className="section">
        <div className="section-head"><span className="section-label">Koppel je partner</span></div>
        <div className="card pad" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
          <QR text={link} size={210} />
          <span style={{ fontSize: 14, lineHeight: 1.4 }}>Op de andere telefoon: Instellingen › Samen gebruiken › Scan QR-code. Daar hoeft dan alleen nog een naam ingevuld te worden.</span>
          <div style={{ display: 'flex', gap: 8, width: '100%' }}>
            <button className="btn secondary on-grey" style={{ height: 42, fontSize: 15 }} onClick={() => copy(pairCode(cfg))}>Kopieer code</button>
            {'share' in navigator && <button className="btn secondary on-grey" style={{ height: 42, fontSize: 15 }} onClick={() => navigator.share({ title: 'Huisprojecten koppelen', url: link }).catch(() => {})}>Deel link</button>}
          </div>
        </div>
        <span className="row-sub" style={{ padding: '0 4px', fontSize: 13, lineHeight: 1.4 }}>Met deze code kan iemand bij jullie projecten. Deel hem alleen met elkaar.</span>
      </div>

      <div className="section">
        <div className="section-head"><span className="section-label">Op deze telefoon</span></div>
        <div className="list">
          <div className="form-row">
            <label className="label" htmlFor="eigen-naam">Jouw naam</label>
            <input id="eigen-naam" className="text-input" style={{ textAlign: 'right', width: '55%' }} value={name} onChange={(e) => setNameInput(e.target.value)} onBlur={() => { if (name.trim() && name.trim() !== cfg.name) { setName(name); toast('Naam bewaard'); } }} />
          </div>
          <button className="row tappable" onClick={() => { if (!confirm) { setConfirm(true); return; } disconnect(); toast('Ontkoppeld'); }}>
            <span className="row-main"><span style={{ fontSize: 16, color: 'var(--red)' }}>{confirm ? 'Tik nogmaals om te ontkoppelen' : 'Ontkoppelen'}</span><span className="row-sub">Je projecten blijven op deze telefoon staan</span></span>
          </button>
        </div>
      </div>
    </>
  );
}

/** Instellingen › Samen gebruiken. */
export function SyncSheet({ onClose }: { onClose: () => void }) {
  const cfg = useSyncConfig();
  const [mode, setMode] = useState<'code' | 'zelf'>('code');
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<ReturnType<typeof readPairCode>>();
  return (
    <Sheet top onClose={onClose}>
      {(close) => (
        <>
          {scanning && (
            <QrScanner onClose={() => setScanning(false)} accept={(text) => {
              const parsed = readPairCode(text);
              if (!parsed) return false;
              setScanned(parsed);
              setScanning(false);
              return true;
            }} />
          )}
          <div className="sheet-header">
            <span />
            <span className="title">Samen gebruiken</span>
            <button style={{ textAlign: 'right', fontWeight: 600 }} onClick={close}>Gereed</button>
          </div>
          <div className="sheet-body">
            {cfg ? <Connected /> : (
              <>
                <div className="card pad" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <span className="sync-hero"><Icon name="house" size={22} /></span>
                  <span style={{ fontSize: 14, lineHeight: 1.45 }}>Gebruik de app samen met je partner. Jullie projecten blijven op beide telefoons gelijk, en je ziet wie wat heeft gedaan.</span>
                </div>
                <div className="segmented">
                  <button className={mode === 'code' ? 'on' : ''} onClick={() => setMode('code')}>Ik heb een code</button>
                  <button className={mode === 'zelf' ? 'on' : ''} onClick={() => setMode('zelf')}>Zelf instellen</button>
                </div>
                {mode === 'code' ? (
                  <>
                    {scanned ? (
                      <>
                        <span className="row-sub" style={{ padding: '0 4px', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--green)' }}><Icon name="check" size={14} stroke={3} />{scanned.from ? `Code van ${scanned.from} gescand` : 'Code gescand'}</span>
                        <JoinForm code={scanned} onDone={() => {}} />
                      </>
                    ) : (
                      <>
                        <span className="row-sub" style={{ padding: '0 4px', fontSize: 13, lineHeight: 1.4 }}>Heeft je partner het al ingesteld? Scan de QR-code op diens telefoon, of plak de koppelcode.</span>
                        <button className="btn primary" onClick={() => setScanning(true)}><Icon name="camera" size={19} />Scan QR-code</button>
                        <PasteCode onDone={() => {}} />
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <span className="row-sub" style={{ padding: '0 4px', fontSize: 13, lineHeight: 1.4 }}>De projecten worden bewaard in een privé-repository op GitHub. Dit doet één van jullie, één keer.</span>
                    <SetupForm onDone={() => {}} />
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}

/** Opent als iemand een koppellink of QR-code heeft geopend. */
export function PairSheet({ code, onClose }: { code: string; onClose: () => void }) {
  const parsed = readPairCode(code);
  const cfg = useSyncConfig();
  const standalone = isStandalone();
  return (
    <Sheet onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet-header">
            <button style={{ textAlign: 'left' }} onClick={close}>{cfg ? 'Gereed' : 'Annuleer'}</button>
            <span className="title">Koppelen</span>
            <span />
          </div>
          <div className="sheet-body">
            {!parsed ? (
              <p style={{ fontSize: 15 }}>Deze koppelcode is niet compleet. Vraag de ander om de code opnieuw te delen.</p>
            ) : cfg ? (
              <div className="card pad" style={{ fontSize: 15 }}>Deze telefoon is al gekoppeld. Klaar om samen te klussen.</div>
            ) : (
              <>
                <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '6px 0' }}>
                  <span className="sync-hero big"><Icon name="house" size={30} /></span>
                  <span style={{ fontSize: 22, fontWeight: 700 }}>{parsed.from ? `Het huis van ${parsed.from}` : 'Samen gebruiken'}</span>
                  <span className="row-sub" style={{ fontSize: 15 }}>Vul je naam in, dan blijven jullie projecten op beide telefoons gelijk.</span>
                </div>
                {!standalone && (
                  <div className="card pad" style={{ fontSize: 14, lineHeight: 1.45, background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>
                    Staat Huisprojecten op je beginscherm? Dan is dat een aparte app. Kopieer de code, open de app en plak hem bij Instellingen › Samen gebruiken.
                    <button className="btn secondary" style={{ height: 40, fontSize: 15, marginTop: 10 }} onClick={() => copy(code.replace(/^.*#koppel=/, ''))}>Kopieer koppelcode</button>
                  </div>
                )}
                <JoinForm code={parsed} onDone={close} />
              </>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}
