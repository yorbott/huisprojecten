/**
 * QR-codes lezen uit een camerabeeld, zonder externe bibliotheek (Safari op iOS heeft geen BarcodeDetector).
 * Stappen: grijs → zwart/wit → drie hoekmarkeringen zoeken → perspectief rechttrekken → modules aflezen
 * → formaat-informatie → codewoorden → Reed-Solomon-foutcorrectie → tekst.
 * Voor de vaste patronen en tabellen gebruiken we de QR-generator (Kazuhiko Arase, MIT) die de app al heeft.
 */
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js';
import QRRSBlock from 'qrcode-terminal/vendor/QRCode/QRRSBlock.js';
import QRUtil from 'qrcode-terminal/vendor/QRCode/QRUtil.js';

export interface Gray { data: Uint8Array; width: number; height: number }
interface Pt { x: number; y: number }

/* ---------- Beeld ---------- */

export function toGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Gray {
  const data = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return { data, width, height };
}

/** Zwart/wit met een plaatselijke drempel (Bradley), zodat schaduw en schittering weinig uitmaken. */
function binarize(g: Gray): Uint8Array {
  const { data, width: w, height: h } = g;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const s = Math.max(8, Math.round(Math.min(w, h) / 10));
  const half = s >> 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half), y1 = Math.min(h, y + half + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half), x1 = Math.min(w, x + half + 1);
      const sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      out[y * w + x] = data[y * w + x] < mean * 0.88 ? 1 : 0; // 1 = donker
    }
  }
  return out;
}

/* ---------- Hoekmarkeringen ---------- */

interface Finder extends Pt { size: number; count: number }

function ratioOk(r: number[], unitsCenter = 3): boolean {
  const total = r[0] + r[1] + r[2] + r[3] + r[4];
  if (total < 7) return false;
  const m = total / (4 + unitsCenter);
  const v = m * 0.7;
  return Math.abs(r[0] - m) < v && Math.abs(r[1] - m) < v && Math.abs(r[2] - unitsCenter * m) < unitsCenter * v && Math.abs(r[3] - m) < v && Math.abs(r[4] - m) < v;
}

/** Telt de looplengtes donker-licht-donker-licht-donker door (x, y) in richting (dx, dy). */
function crossCheck(bin: Uint8Array, w: number, h: number, x: number, y: number, dx: number, dy: number, maxCount: number): { center: number; total: number } | undefined {
  const r = [0, 0, 0, 0, 0];
  const at = (i: number) => { const px = Math.round(x + dx * i), py = Math.round(y + dy * i); return px >= 0 && py >= 0 && px < w && py < h ? bin[py * w + px] : -1; };
  let i = 0;
  while (at(i) === 1) { r[2]++; i--; }
  while (at(i) === 0 && r[1] <= maxCount) { r[1]++; i--; }
  while (at(i) === 1 && r[0] <= maxCount) { r[0]++; i--; }
  i = 1;
  while (at(i) === 1) { r[2]++; i++; }
  while (at(i) === 0 && r[3] <= maxCount) { r[3]++; i++; }
  while (at(i) === 1 && r[4] <= maxCount) { r[4]++; i++; }
  if (!ratioOk(r)) return undefined;
  return { center: i - r[4] - r[3] - r[2] / 2, total: r.reduce((a, b) => a + b, 0) };
}

function findFinders(bin: Uint8Array, w: number, h: number): Finder[] {
  const found: Finder[] = [];
  const step = Math.max(1, Math.floor(h / 300));
  for (let y = 0; y < h; y += step) {
    const r = [0, 0, 0, 0, 0];
    let state = 0;
    for (let x = 0; x <= w; x++) {
      const dark = x < w && bin[y * w + x] === 1;
      if (dark === (state % 2 === 0)) { r[state]++; continue; }
      // kleurwissel
      if (state < 4) { state++; r[state] = 1; continue; }
      if (ratioOk(r)) {
        const total = r.reduce((a, b) => a + b, 0);
        const cx = x - r[4] - r[3] - r[2] / 2;
        const v = crossCheck(bin, w, h, cx, y, 0, 1, total);
        if (v) {
          const cy = y + v.center;
          const hz = crossCheck(bin, w, h, cx, cy, 1, 0, total);
          if (hz) {
            const fx = cx + hz.center;
            const size = (total + v.total + hz.total) / 3 / 7;
            const near = found.find((f) => Math.abs(f.x - fx) < f.size * 2.5 && Math.abs(f.y - cy) < f.size * 2.5);
            if (near) {
              near.x = (near.x * near.count + fx) / (near.count + 1);
              near.y = (near.y * near.count + cy) / (near.count + 1);
              near.size = (near.size * near.count + size) / (near.count + 1);
              near.count++;
            } else found.push({ x: fx, y: cy, size, count: 1 });
          }
        }
      }
      // schuif twee runs op: het patroon kan in de volgende beginnen
      r[0] = r[2]; r[1] = r[3]; r[2] = r[4]; r[3] = 1; r[4] = 0; state = 3;
    }
  }
  return found;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Kies de drie markeringen die het best een rechte hoek vormen, en zet ze op volgorde. */
function pickThree(fs: Finder[]): { tl: Finder; tr: Finder; bl: Finder } | undefined {
  // echte hoekmarkeringen worden op veel beeldregels gevonden; losse treffers in het patroon maar op een paar
  const strong = fs.filter((f) => f.count >= 2);
  const cands = (strong.length >= 3 ? strong : fs).sort((a, b) => b.count - a.count).slice(0, 12);
  let best: { tl: Finder; tr: Finder; bl: Finder; score: number } | undefined;
  for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) for (let k = j + 1; k < cands.length; k++) {
    const p = [cands[i], cands[j], cands[k]];
    const sizes = p.map((f) => f.size);
    const sizeVar = (Math.max(...sizes) - Math.min(...sizes)) / Math.min(...sizes);
    if (sizeVar > 0.6) continue;
    // de hoek (linksboven) ligt tegenover de langste zijde
    const d = [dist(p[1], p[2]), dist(p[0], p[2]), dist(p[0], p[1])];
    const a = d.indexOf(Math.max(...d));
    const tl = p[a], o = p.filter((_, n) => n !== a);
    const l1 = dist(tl, o[0]), l2 = dist(tl, o[1]);
    const hyp = d[a];
    const right = Math.abs(hyp * hyp - (l1 * l1 + l2 * l2)) / (hyp * hyp);
    const legs = Math.abs(l1 - l2) / Math.max(l1, l2);
    if (right > 0.35 || legs > 0.5 || Math.min(l1, l2) < tl.size * 10) continue;
    const score = right + legs * 0.5 + sizeVar * 0.5 + 0.5 * (1 / p[0].count + 1 / p[1].count + 1 / p[2].count);
    const cross = (o[0].x - tl.x) * (o[1].y - tl.y) - (o[0].y - tl.y) * (o[1].x - tl.x);
    const [tr, bl] = cross > 0 ? [o[0], o[1]] : [o[1], o[0]];
    if (!best || score < best.score) best = { tl, tr, bl, score };
  }
  return best;
}

/* ---------- Perspectief ---------- */

/** Homografie via kleinste kwadraten uit 4 of meer puntparen (module → beeld). */
function fitHomography(src: Pt[], dst: Pt[]): ((x: number, y: number) => Pt) | undefined {
  const A: number[][] = Array.from({ length: 8 }, () => new Array(9).fill(0));
  for (let k = 0; k < src.length; k++) {
    const { x, y } = src[k], { x: u, y: v } = dst[k];
    const rows = [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]];
    for (const r of rows) for (let i = 0; i < 8; i++) for (let j = 0; j < 9; j++) A[i][j] += r[i] * r[j];
  }
  // Gauss-eliminatie
  for (let c = 0; c < 8; c++) {
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return undefined;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let j = c; j < 9; j++) A[r][j] -= f * A[c][j]; }
  }
  const h = A.map((row, i) => row[8] / row[i]);
  return (x, y) => { const den = h[6] * x + h[7] * y + 1; return { x: (h[0] * x + h[1] * y + h[2]) / den, y: (h[3] * x + h[4] * y + h[5]) / den }; };
}

/**
 * Zoek een klein uitlijnpatroon (5×5 modules: donkere rand, lichte ring, donker midden) rond de verwachte plek.
 * ax en ay zijn één module naar rechts en naar beneden in beeldpunten, zodat het ook schuin en gedraaid klopt.
 */
function findAlignment(bin: Uint8Array, w: number, h: number, guess: Pt, ax: Pt, ay: Pt, rangeModules: number): Pt | undefined {
  const at = (x: number, y: number) => { const px = Math.round(x), py = Math.round(y); return px >= 0 && py >= 0 && px < w && py < h ? bin[py * w + px] : 0; };
  const ms = (Math.hypot(ax.x, ax.y) + Math.hypot(ay.x, ay.y)) / 2;
  const range = ms * rangeModules;
  const step = Math.max(1, ms / 3);
  let best: { p: Pt; score: number } | undefined;
  for (let y = guess.y - range; y <= guess.y + range; y += step) {
    for (let x = guess.x - range; x <= guess.x + range; x += step) {
      if (!at(x, y)) continue;
      let score = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const want = Math.max(Math.abs(i), Math.abs(j)) !== 1 ? 1 : 0;
        if (at(x + i * ax.x + j * ay.x, y + i * ax.y + j * ay.y) === want) score++;
      }
      const s2 = score - Math.hypot(x - guess.x, y - guess.y) / range;
      if (score >= 22 && (!best || s2 > best.score)) best = { p: { x, y }, score: s2 };
    }
  }
  if (!best) return undefined;
  // midden verfijnen: zwaartepunt van het donkere middenvlak
  let sx = 0, sy = 0, k = 0;
  for (let y = best.p.y - ms; y <= best.p.y + ms; y += 0.5) for (let x = best.p.x - ms; x <= best.p.x + ms; x += 0.5) {
    if (at(x, y) && Math.hypot(x - best.p.x, y - best.p.y) < ms * 0.75) { sx += x; sy += y; k++; }
  }
  return k ? { x: sx / k, y: sy / k } : best.p;
}

/* ---------- Reed-Solomon (GF(256), polynoom 0x11d) ---------- */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const div = (a: number, b: number) => (a ? EXP[(LOG[a] + 255 - LOG[b]) % 255] : 0);
const pow2 = (p: number) => EXP[((p % 255) + 255) % 255];
const inv = (a: number) => EXP[255 - LOG[a]];
const pEval = (p: number[], x: number) => { let y = p[0]; for (let i = 1; i < p.length; i++) y = mul(y, x) ^ p[i]; return y; };
const pScale = (p: number[], s: number) => p.map((c) => mul(c, s));
function pAdd(p: number[], q: number[]) {
  const r = new Array(Math.max(p.length, q.length)).fill(0);
  for (let i = 0; i < p.length; i++) r[i + r.length - p.length] = p[i];
  for (let i = 0; i < q.length; i++) r[i + r.length - q.length] ^= q[i];
  return r;
}
function pMul(p: number[], q: number[]) {
  const r = new Array(p.length + q.length - 1).fill(0);
  for (let j = 0; j < q.length; j++) for (let i = 0; i < p.length; i++) r[i + j] ^= mul(p[i], q[j]);
  return r;
}

/** Corrigeert een blok (data + controlecodes); geeft undefined als er te veel fouten in zitten. */
export function rsCorrect(msg: number[], nsym: number): number[] | undefined {
  const synd = [0, ...Array.from({ length: nsym }, (_, i) => pEval(msg, pow2(i)))];
  if (synd.every((s) => s === 0)) return msg;
  // Berlekamp-Massey
  let errLoc = [1], oldLoc = [1];
  for (let i = 0; i < nsym; i++) {
    const K = i + 1;
    let delta = synd[K];
    for (let j = 1; j < errLoc.length; j++) delta ^= mul(errLoc[errLoc.length - 1 - j], synd[K - j]);
    oldLoc = [...oldLoc, 0];
    if (delta) {
      if (oldLoc.length > errLoc.length) { const n = pScale(oldLoc, delta); oldLoc = pScale(errLoc, inv(delta)); errLoc = n; }
      errLoc = pAdd(errLoc, pScale(oldLoc, delta));
    }
  }
  while (errLoc.length && errLoc[0] === 0) errLoc.shift();
  const errs = errLoc.length - 1;
  if (errs * 2 > nsym) return undefined;
  // Chien: posities zoeken
  const rev = [...errLoc].reverse();
  const pos: number[] = [];
  for (let i = 0; i < msg.length; i++) if (pEval(rev, pow2(i)) === 0) pos.push(msg.length - 1 - i);
  if (pos.length !== errs) return undefined;
  // Forney: grootte van de fouten
  const coef = pos.map((p) => msg.length - 1 - p);
  let eLoc = [1];
  for (const c of coef) eLoc = pMul(eLoc, pAdd([1], [pow2(c), 0]));
  // foutwaarde-polynoom: rest van (syndromen omgekeerd × locator) gedeeld door x^(aantal+1)
  const prod = pMul([...synd].reverse(), eLoc);
  const divisorLen = eLoc.length + 1;
  const remainder = prod.slice(prod.length - (divisorLen - 1));
  const X = coef.map((c) => pow2(c));
  const out = [...msg];
  for (let i = 0; i < X.length; i++) {
    const xi = inv(X[i]);
    let prime = 1;
    for (let j = 0; j < X.length; j++) if (j !== i) prime = mul(prime, 1 ^ mul(xi, X[j]));
    const y = mul(X[i], pEval(remainder, xi));
    if (!prime) return undefined;
    out[pos[i]] ^= div(y, prime);
  }
  // controle
  return Array.from({ length: nsym }, (_, i) => pEval(out, pow2(i))).every((s) => s === 0) ? out : undefined;
}

/* ---------- Modules aflezen en ontcijferen ---------- */

const LEVELS = [1, 0, 3, 2]; // L, M, Q, H (zoals de generator ze nummert)

interface Ref { reserved: boolean[][]; q: InstanceType<typeof QRCode> & Record<string, unknown> }

function reference(type: number): Ref {
  const q = new QRCode(type, 1) as unknown as Ref['q'];
  const n = type * 4 + 17;
  (q as Record<string, unknown>).moduleCount = n;
  (q as Record<string, unknown>).modules = Array.from({ length: n }, () => new Array(n).fill(null));
  const call = (f: string, ...a: unknown[]) => (q[f] as (...x: unknown[]) => void).apply(q, a);
  call('setupPositionProbePattern', 0, 0);
  call('setupPositionProbePattern', n - 7, 0);
  call('setupPositionProbePattern', 0, n - 7);
  call('setupPositionAdjustPattern');
  call('setupTimingPattern');
  call('setupTypeInfo', true, 0);
  if (type >= 7) call('setupTypeNumber', true);
  const modules = (q as Record<string, unknown>).modules as (boolean | null)[][];
  return { q, reserved: modules.map((row) => row.map((c) => c !== null)) };
}

/** Welke foutcorrectie en welk masker? Vergelijk de formaat-bits met alle 32 mogelijkheden. */
function readFormat(grid: boolean[][], type: number): { level: number; mask: number } | undefined {
  const n = grid.length;
  let best: { level: number; mask: number; err: number } | undefined;
  for (const level of LEVELS) for (let mask = 0; mask < 8; mask++) {
    const q = new QRCode(type, level) as unknown as Record<string, unknown>;
    q.moduleCount = n;
    q.modules = Array.from({ length: n }, () => new Array(n).fill(null));
    (q.setupTypeInfo as (t: boolean, m: number) => void).call(q, false, mask);
    const mods = q.modules as (boolean | null)[][];
    let err = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (mods[r][c] !== null && mods[r][c] !== grid[r][c]) err++;
    if (!best || err < best.err) best = { level, mask, err };
  }
  return best && best.err <= 8 ? best : undefined;
}

function decodeGrid(grid: boolean[][]): string | undefined {
  const n = grid.length;
  const type = (n - 17) / 4;
  if (!Number.isInteger(type) || type < 1 || type > 40) return undefined;
  const fmt = readFormat(grid, type);
  if (!fmt) return undefined;
  const { reserved } = reference(type);
  // bits in dezelfde zigzag-volgorde als de generator
  const bytes: number[] = [];
  let cur = 0, bits = 0, row = n - 1, inc = -1;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (;;) {
      for (let c = 0; c < 2; c++) {
        if (!reserved[row][col - c]) {
          let dark = grid[row][col - c];
          if (QRUtil.getMask(fmt.mask, row, col - c)) dark = !dark;
          cur = (cur << 1) | (dark ? 1 : 0);
          if (++bits === 8) { bytes.push(cur); cur = 0; bits = 0; }
        }
      }
      row += inc;
      if (row < 0 || row >= n) { row -= inc; inc = -inc; break; }
    }
  }
  // blokken terugzetten en corrigeren
  const blocks = QRRSBlock.getRSBlocks(type, fmt.level) as { totalCount: number; dataCount: number }[];
  const maxDc = Math.max(...blocks.map((b) => b.dataCount));
  const maxEc = Math.max(...blocks.map((b) => b.totalCount - b.dataCount));
  const dc = blocks.map(() => [] as number[]);
  const ec = blocks.map(() => [] as number[]);
  let k = 0;
  for (let i = 0; i < maxDc; i++) blocks.forEach((b, s) => { if (i < b.dataCount) dc[s].push(bytes[k++] ?? 0); });
  for (let i = 0; i < maxEc; i++) blocks.forEach((b, s) => { if (i < b.totalCount - b.dataCount) ec[s].push(bytes[k++] ?? 0); });
  const data: number[] = [];
  for (let s = 0; s < blocks.length; s++) {
    const fixed = rsCorrect([...dc[s], ...ec[s]], ec[s].length);
    if (!fixed) return undefined;
    data.push(...fixed.slice(0, dc[s].length));
  }
  return parseData(data, type);
}

function parseData(data: number[], type: number): string | undefined {
  let pos = 0;
  const read = (n: number) => { let v = 0; for (let i = 0; i < n; i++, pos++) v = (v << 1) | ((data[pos >> 3] >> (7 - (pos & 7))) & 1); return v; };
  const total = data.length * 8;
  const out: number[] = [];
  const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  while (pos + 4 <= total) {
    const mode = read(4);
    if (mode === 0) break;
    if (mode === 4) {
      const len = read(type < 10 ? 8 : 16);
      for (let i = 0; i < len; i++) out.push(read(8));
    } else if (mode === 2) {
      let len = read(type < 10 ? 9 : type < 27 ? 11 : 13);
      for (; len >= 2; len -= 2) { const v = read(11); out.push(ALNUM.charCodeAt(Math.floor(v / 45)), ALNUM.charCodeAt(v % 45)); }
      if (len === 1) out.push(ALNUM.charCodeAt(read(6)));
    } else if (mode === 1) {
      let len = read(type < 10 ? 10 : type < 27 ? 12 : 14);
      for (; len >= 3; len -= 3) out.push(...String(read(10)).padStart(3, '0').split('').map((c) => c.charCodeAt(0)));
      if (len === 2) out.push(...String(read(7)).padStart(2, '0').split('').map((c) => c.charCodeAt(0)));
      if (len === 1) out.push(String(read(4)).charCodeAt(0));
    } else if (mode === 7) {
      read(8);
    } else return undefined;
  }
  try { return new TextDecoder().decode(new Uint8Array(out)); } catch { return String.fromCharCode(...out); }
}

/* ---------- Alles samen ---------- */

const SAMPLE = [[0, 0], [-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]];

export function decodeQR(g: Gray): string | undefined {
  const bin = binarize(g);
  const { width: w, height: h } = g;
  const three = pickThree(findFinders(bin, w, h));
  if (!three) return undefined;
  const { tl, tr, bl } = three;
  const ms = (tl.size + tr.size + bl.size) / 3;
  // per richting met de modulegrootte van die twee markeringen (bij schuin houden verschillen ze)
  const est = Math.round((dist(tl, tr) / ((tl.size + tr.size) / 2) + dist(tl, bl) / ((tl.size + bl.size) / 2)) / 2) + 7;
  // een QR-code is altijd 4·versie + 17 modules breed
  const base = est + [1, 0, -1, -2][est % 4];
  const dims = [base, base - 4, base + 4, base - 8, base + 8].filter((d) => d >= 21 && d <= 177);
  for (const n of dims) {
    // begin met alleen de drie hoekmarkeringen (parallellogram) en verfijn stap voor stap met de
    // uitlijnpatronen, van dichtbij linksboven naar ver weg: elke gevonden markering maakt de volgende voorspelling beter
    const ps: Pt[] = [{ x: 3.5, y: 3.5 }, { x: n - 3.5, y: 3.5 }, { x: 3.5, y: n - 3.5 }];
    const pd: Pt[] = [tl, tr, bl];
    const affine = (x: number, y: number): Pt => {
      const u = (x - 3.5) / (n - 7), v = (y - 3.5) / (n - 7);
      return { x: tl.x + u * (tr.x - tl.x) + v * (bl.x - tl.x), y: tl.y + u * (tr.y - tl.y) + v * (bl.y - tl.y) };
    };
    let map: (x: number, y: number) => Pt = affine;
    const type = (n - 17) / 4;
    const pos = (QRUtil as unknown as { PATTERN_POSITION_TABLE: number[][] }).PATTERN_POSITION_TABLE[type - 1] ?? [];
    const last = pos[pos.length - 1];
    const centers = pos.flatMap((r) => pos.map((c) => ({ r, c })))
      .filter(({ r, c }) => !((r === 6 && c === 6) || (r === 6 && c === last) || (r === last && c === 6)))
      .sort((p1, p2) => p1.r + p1.c - (p2.r + p2.c));
    for (const { r, c } of centers) {
      const guess = map(c + 0.5, r + 0.5);
      const right = map(c + 1.5, r + 0.5), down = map(c + 0.5, r + 1.5);
      const ax = { x: right.x - guess.x, y: right.y - guess.y }, ay = { x: down.x - guess.x, y: down.y - guess.y };
      // zolang we alleen het parallellogram hebben, ruim zoeken; daarna nauwkeurig
      const found = findAlignment(bin, w, h, guess, ax, ay, ps.length < 4 ? 8 : 2.5);
      if (!found) continue;
      ps.push({ x: c + 0.5, y: r + 0.5 });
      pd.push(found);
      if (ps.length >= 4) map = fitHomography(ps, pd) ?? map;
    }
    const grid: boolean[][] = [];
    for (let r = 0; r < n; r++) {
      const line: boolean[] = [];
      for (let c = 0; c < n; c++) {
        // een paar punten in het midden van de module; de meerderheid beslist
        let dark = 0;
        for (const [ox, oy] of SAMPLE) {
          const p = map(c + 0.5 + ox, r + 0.5 + oy);
          const px = Math.round(p.x), py = Math.round(p.y);
          if (px >= 0 && py >= 0 && px < w && py < h && bin[py * w + px] === 1) dark++;
        }
        line.push(dark * 2 > SAMPLE.length);
      }
      grid.push(line);
    }
    const text = decodeGrid(grid);
    if (text) return text;
  }
  return undefined;
}
