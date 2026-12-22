import { useEffect, useRef, useState } from 'react';
import { decodeQR, toGray } from '../qrscan';
import { useLayer } from '../back';
import { Icon, toast } from '../ui';

/** Beeld verkleinen (snel genoeg om een paar keer per seconde te lezen) en de QR-code zoeken. */
function readFrom(source: CanvasImageSource, sw: number, sh: number, canvas: HTMLCanvasElement, max: number): string | undefined {
  const scale = Math.min(1, max / Math.max(sw, sh));
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return undefined;
  ctx.drawImage(source, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  return decodeQR(toGray(img.data, w, h));
}

/**
 * Camera op volledig scherm die een QR-code leest. `accept` zegt of de gelezen tekst bruikbaar is;
 * zo niet, dan blijft hij gewoon zoeken.
 */
export function QrScanner({ accept, onClose }: { accept: (text: string) => boolean; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(document.createElement('canvas'));
  const fileRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string>();
  const doneRef = useRef(false);
  useLayer(true, onClose);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    let alive = true;
    const stop = () => { stream?.getTracks().forEach((t) => t.stop()); window.clearTimeout(timer); };
    const tick = () => {
      if (!alive || doneRef.current) return;
      const v = videoRef.current;
      if (v && v.readyState >= 2 && v.videoWidth) {
        const text = readFrom(v, v.videoWidth, v.videoHeight, canvasRef.current, 720);
        if (text && accept(text)) { doneRef.current = true; navigator.vibrate?.(30); stop(); return; }
      }
      timer = window.setTimeout(tick, 120);
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setProblem('Deze browser kan de camera niet gebruiken.'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (!alive) { stop(); return; }
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play().catch(() => {});
        tick();
      } catch {
        setProblem('Geen toegang tot de camera. Sta het toe bij Instellingen › Safari › Camera, of maak hieronder een foto.');
      }
    })();
    return () => { alive = false; stop(); };
  }, []);

  const fromPhoto = async (file: File) => {
    try {
      const bmp = await createImageBitmap(file);
      // een foto is groot: probeer eerst flink verkleind, dan wat groter
      for (const max of [900, 1400]) {
        const text = readFrom(bmp, bmp.width, bmp.height, canvasRef.current, max);
        if (text && accept(text)) { doneRef.current = true; return; }
      }
      toast('Geen koppelcode gevonden op deze foto');
    } catch {
      toast('Deze foto kon niet worden geladen');
    }
  };

  return (
    <div className="scanner" role="dialog" aria-label="QR-code scannen">
      <video ref={videoRef} playsInline muted autoPlay />
      <div className="scanner-frame"><span /><span /><span /><span /></div>
      <button className="scanner-close" onClick={onClose} aria-label="Sluit"><Icon name="close" size={20} stroke={2.4} /></button>
      <div className="scanner-text">
        {problem ?? 'Richt op de QR-code bij Samen gebruiken op de andere telefoon'}
      </div>
      <div className="scanner-bottom">
        <button className="btn secondary" style={{ height: 44, fontSize: 15 }} onClick={() => fileRef.current?.click()}>
          <Icon name="camera" size={18} />Maak een foto
        </button>
      </div>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void fromPhoto(f); }} />
    </div>
  );
}
