// Character art: clean flat vector people with an ink outline and two to three tone shading.
// Drawn in a 100 unit tall rig (feet at 0, top of head near -100), scaled to heightPx.
// Used by the scene (about 140 px tall) and by the character select screen (about 260 px tall).
import type { Look, Pose } from './view.ts';

const OL = '#080b14';
const RIM = '#8fb4ff';
const WALK_HZ = 1.45, TALK_P = 2.4;
const TAU = Math.PI * 2;
type V = { x: number; y: number };
interface Limb { a1: number; a2: number }

// ---------- colour ----------

const toneCache = new Map<string, string>();
/** Darken (f < 0) or lighten (f > 0) a hex colour. */
export function tone(c: string, f: number): string {
  const k = c + '|' + f;
  const hit = toneCache.get(k);
  if (hit) return hit;
  let out = c;
  if (c[0] === '#') {
    let h = c.slice(1);
    if (h.length === 3) h = h.split('').map(x => x + x).join('');
    let r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
    else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
    out = `rgb(${r | 0},${g | 0},${b | 0})`;
  }
  toneCache.set(k, out);
  return out;
}

function seedOf(look: Look): number {
  const s = look.skin + look.hair + look.body + look.trim + (look.item ?? '');
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000 * TAU + look.build * 3.1 + look.height * 5.7;
}

// ---------- rig ----------

const TH = 22.5, SH = 24, UA = 15, FA = 14.5;
const dirv = (a: number, l: number): V => ({ x: Math.sin(a) * l, y: Math.cos(a) * l });
const add = (p: V, q: V): V => ({ x: p.x + q.x, y: p.y + q.y });
type Poly = V[];
function sampleQuad(out: Poly, p0: V, c: V, p1: V, n = 6) {
  for (let i = 1; i <= n; i++) { const u = i / n, a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, d = u * u; out.push({ x: a * p0.x + b * c.x + d * p1.x, y: a * p0.y + b * c.y + d * p1.y }); }
}
function sampleCubic(out: Poly, p0: V, c1: V, c2: V, p1: V, n = 8) {
  for (let i = 1; i <= n; i++) { const u = i / n, m = 1 - u; out.push({ x: m * m * m * p0.x + 3 * m * m * u * c1.x + 3 * m * u * u * c2.x + u * u * u * p1.x, y: m * m * m * p0.y + 3 * m * m * u * c1.y + 3 * m * u * u * c2.y + u * u * u * p1.y }); }
}
/** Keep the part of a polygon where f(p) >= 0 (f linear). */
function clipHalf(poly: Poly, f: (p: V) => number): Poly {
  const out: Poly = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) { const u = fa / (fa - fb); out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }); }
  }
  return out;
}
const band = (poly: Poly, y0: number, y1: number) => clipHalf(clipHalf(poly, p => p.y - y0), p => y1 - p.y);
function polyFill(ctx: CanvasRenderingContext2D, poly: Poly, col: string) {
  if (poly.length < 3) return;
  ctx.beginPath(); ctx.moveTo(poly[0].x, poly[0].y);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
  ctx.closePath(); ctx.fillStyle = col; ctx.fill();
}
const polyCache = new Map<string, Poly>();
function torsoPoly(tb: number, tf: number, belly: number): Poly {
  const k = `t${tb.toFixed(2)}|${tf.toFixed(2)}|${belly.toFixed(2)}`;
  const hit = polyCache.get(k);
  if (hit) return hit;
  const P: Poly = [{ x: -tb, y: 2.5 }, { x: -tb - 0.4, y: -8 }];
  sampleQuad(P, P[P.length - 1], { x: -tb - 1.3, y: -20 }, { x: -tb + 0.3, y: -28 });
  sampleQuad(P, P[P.length - 1], { x: -tb + 1.2, y: -33.6 }, { x: -2, y: -33.8 });
  P.push({ x: 2.6, y: -33.8 });
  sampleQuad(P, P[P.length - 1], { x: tf + 0.4, y: -32.4 }, { x: tf + 0.8, y: -24 });
  sampleQuad(P, P[P.length - 1], { x: tf + belly + 0.6, y: -14 }, { x: tf + belly * 0.75, y: -6 });
  sampleQuad(P, P[P.length - 1], { x: tf + belly * 0.3, y: 1.5 }, { x: tf - 1, y: 3 });
  polyCache.set(k, P);
  return P;
}
let headShades: Poly[] | null = null;
function headShadePolys(): Poly[] {
  if (headShades) return headShades;
  const P: Poly = [{ x: -5.4, y: 4.2 }];
  sampleCubic(P, P[0], { x: -7.5, y: 0.2 }, { x: -7.3, y: -7.7 }, { x: -0.6, y: -7.7 });
  sampleCubic(P, P[P.length - 1], { x: 4.6, y: -7.7 }, { x: 6.6, y: -4.6 }, { x: 6.3, y: -1.3 });
  P.push({ x: 7.8, y: 1.7 }, { x: 6.4, y: 2.4 }, { x: 6.3, y: 3.7 }, { x: 6.0, y: 4.4 });
  sampleQuad(P, P[P.length - 1], { x: 6.2, y: 6.8 }, { x: 3.6, y: 7.1 });
  sampleQuad(P, P[P.length - 1], { x: 0.2, y: 7.1 }, { x: -2.2, y: 5.6 });
  headShades = [clipHalf(P, p => -2.0 - p.x + p.y * 0.12), band(P, 5.3, 9), clipHalf(P, p => -5.6 - p.x + p.y * 0.05)];
  return headShades;
}
const rot = (p: V, a: number): V => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });

/** Two bone reach from s to target. Elbow or knee bends below the line. */
function ik(s: V, tgt: V, l1: number, l2: number, bend = 1): Limb {
  const dx = tgt.x - s.x, dy = tgt.y - s.y;
  const d = Math.max(0.01, Math.min(l1 + l2 - 0.02, Math.hypot(dx, dy)));
  const base = Math.atan2(dx, dy);
  const A = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const a1 = base - bend * A;
  const e = add(s, dirv(a1, l1));
  return { a1, a2: Math.atan2(tgt.x - e.x, tgt.y - e.y) };
}

interface Rig {
  lean: number; hip: V;
  legN: Limb; legF: Limb; armN: Limb; armF: Limb;
  headTilt: number; mouth: number; eyes: 'open' | 'closed' | 'wide';
  seated: boolean; palmN: boolean; palmF: boolean; jx: number;
  nearBusy: boolean; slump: boolean;
}

const legExt = (l: Limb) => Math.cos(l.a1) * TH + Math.cos(l.a2) * SH;
const SHOULDER: V = { x: 0.5, y: -30 };

function shoulderAt(r: Rig): V { return add(r.hip, rot(SHOULDER, r.lean)); }

function buildRig(look: Look, pose: Pose, t: number, seed: number): Rig {
  const r: Rig = {
    lean: 0, hip: { x: 0, y: -49.5 },
    legN: { a1: 0.05, a2: 0.03 }, legF: { a1: -0.05, a2: -0.06 },
    armN: { a1: 0.06, a2: 0.16 }, armF: { a1: -0.05, a2: 0.05 },
    headTilt: 0, mouth: 0, eyes: 'open', seated: false, palmN: false, palmF: false, jx: 0,
    nearBusy: false, slump: false,
  };
  const breathe = Math.sin(t * 1.9 + seed);
  const cover = look.kind === 'player' ? look.cover : undefined;
  // blink every few seconds
  if (((t * 0.31 + seed) % 1) < 0.035) r.eyes = 'closed';

  switch (pose) {
    case 'walk':
    case 'climb': {
      const climb = pose === 'climb';
      const ph = t * TAU * (climb ? 1.05 : WALK_HZ) + seed;
      const leg = (p: number): Limb => {
        const s = Math.sin(p), c = Math.cos(p);
        const a1 = climb ? 0.28 + 0.52 * s : 0.44 * s;
        const flex = c > 0 ? 0.1 + (climb ? 1.35 : 0.9) * Math.pow(c, 1.4) : 0.07;
        return { a1, a2: a1 - flex };
      };
      r.legN = leg(ph); r.legF = leg(ph + Math.PI);
      const sw = Math.sin(ph);
      r.armN = { a1: -0.42 * sw, a2: -0.42 * sw + 0.22 + 0.35 * Math.max(0, -sw) };
      r.armF = { a1: 0.42 * sw, a2: 0.42 * sw + 0.22 + 0.35 * Math.max(0, sw) };
      r.lean = climb ? 0.17 : 0.07;
      const ext = Math.max(legExt(r.legN), legExt(r.legF));
      r.hip = { x: 0, y: -(ext + 3) + (climb ? 0 : 0) };
      if (climb) r.armN = { a1: 0.95, a2: 1.25 };
      break;
    }
    case 'talk': {
      // every motion here repeats every TALK_P seconds so it can be cached
      const w0 = TAU / TALK_P;
      r.armN = { a1: 0.55 + 0.16 * Math.sin(t * w0 * 2 + seed), a2: 1.75 + 0.35 * Math.sin(t * w0 + seed) };
      r.palmN = true; r.nearBusy = true;
      r.mouth = Math.max(0, Math.sin(t * w0 * 5 + seed)) * (Math.sin(t * w0 + 1 + seed) > -0.6 ? 1 : 0);
      r.headTilt = 0.05 * Math.sin(t * w0 + seed);
      break;
    }
    case 'stop': {
      r.armN = { a1: 1.3, a2: 2.75 };
      r.palmN = true; r.nearBusy = true;
      r.lean = -0.06; r.headTilt = -0.06;
      r.mouth = 0.7;
      r.legN = { a1: 0.22, a2: 0.18 }; r.legF = { a1: -0.12, a2: -0.12 };
      r.hip.y = -(Math.max(legExt(r.legN), legExt(r.legF)) + 3);
      break;
    }
    case 'alarm': {
      r.jx = Math.sin(t * 38) * 0.35;
      r.armN = { a1: 1.5, a2: 1.56 };
      r.armF = { a1: 0.55, a2: 2.5 };
      r.nearBusy = true;
      r.eyes = 'wide'; r.mouth = 0.85;
      r.lean = 0.04;
      r.legN = { a1: 0.2, a2: 0.15 }; r.legF = { a1: -0.15, a2: -0.15 };
      r.hip.y = -(Math.max(legExt(r.legN), legExt(r.legF)) + 3);
      break;
    }
    case 'sleep': {
      r.seated = true; r.eyes = 'closed';
      r.hip = { x: -2, y: -27 };
      r.legN = { a1: 1.42, a2: 0.12 }; r.legF = { a1: 1.36, a2: 0.02 };
      if (look.kind === 'chief') {
        r.slump = true;
        r.lean = 0.74 + 0.03 * Math.sin(t * 1.4);
        r.headTilt = 0.62;
        const s = shoulderAt(r);
        r.armN = ik(s, { x: s.x + 15, y: -50 }, UA, FA, -1);
        r.armF = ik(s, { x: s.x + 18, y: -51 }, UA, FA, -1);
        r.nearBusy = true;
      } else {
        r.lean = -0.22 + 0.02 * Math.sin(t * 1.4);
        r.headTilt = 0.42;
        r.armN = { a1: 0.35, a2: 2.15 }; r.armF = { a1: 0.3, a2: 2.0 };
        r.nearBusy = true;
      }
      break;
    }
    default: {
      // idle: breathing, a slow weight shift
      r.hip.y += breathe * 0.3;
      const sway = Math.sin(t * 0.7 + seed) * 0.03;
      r.armN = { a1: 0.07 + sway, a2: 0.2 + sway };
      r.armF = { a1: -0.06 - sway, a2: 0.06 - sway };
    }
  }

  // Props change how the hands sit.
  if (!r.seated) {
    const s = shoulderAt(r);
    if (cover === 'cleaner') {
      // both hands on the cart handle, unless the near hand is busy
      const handle = { x: 15.5, y: -51 };
      if (pose !== 'alarm') {
        r.lean = Math.max(r.lean, 0.1);
        const s2 = shoulderAt(r);
        r.armF = ik(s2, { x: handle.x + 0.5, y: handle.y }, UA, FA, 1);
        if (!r.nearBusy) r.armN = ik(s2, handle, UA, FA, 1);
      }
      void s;
    } else if (cover === 'newhire') {
      r.armF = { a1: 0.28, a2: 1.85 }; // folder pressed to the chest
    } else if (cover === 'tech' && !r.nearBusy) {
      r.armN = { a1: r.armN.a1 * 0.35 + 0.03, a2: r.armN.a1 * 0.35 + 0.05 };
    }
  }
  return r;
}

// ---------- primitives ----------

function strokePath(ctx: CanvasRenderingContext2D, pts: V[], dx = 0, dy = 0) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x + dx, pts[0].y + dy);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x + dx, pts[i].y + dy);
}

function limb(ctx: CanvasRenderingContext2D, pts: V[], w: number, col: string, hi?: string) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  strokePath(ctx, pts);
  ctx.strokeStyle = OL; ctx.lineWidth = w + 2.5; ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
  if (hi) {
    strokePath(ctx, pts, w * 0.22, -w * 0.08);
    ctx.strokeStyle = hi; ctx.lineWidth = w * 0.28; ctx.globalAlpha *= 0.55; ctx.stroke(); ctx.globalAlpha /= 0.55;
  }
}

function fillOL(ctx: CanvasRenderingContext2D, col: string, lw = 1.3) {
  ctx.fillStyle = col; ctx.fill();
  ctx.strokeStyle = OL; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
}

function shoe(ctx: CanvasRenderingContext2D, a: V, ang: number, col: string) {
  ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(-ang);
  ctx.beginPath();
  ctx.moveTo(-3.2, -2.2); ctx.lineTo(1.8, -2.6);
  ctx.quadraticCurveTo(7.6, -1.6, 7.8, 2.4); ctx.lineTo(-3.4, 2.6); ctx.closePath();
  fillOL(ctx, col, 1.2);
  ctx.fillStyle = tone(col, 0.25); ctx.fillRect(-3.1, 1.3, 10.6, 1.1);
  ctx.restore();
}

function hand(ctx: CanvasRenderingContext2D, wrist: V, ang: number, col: string, palm: boolean) {
  ctx.save(); ctx.translate(wrist.x, wrist.y); ctx.rotate(-ang);
  ctx.beginPath();
  if (palm) {
    // open hand, fingers along the forearm, thumb out
    ctx.ellipse(0, 3.4, 2.5, 3.9, 0, 0, TAU);
    fillOL(ctx, col, 1.1);
    ctx.beginPath(); ctx.ellipse(2.2, 1.8, 0.9, 1.9, -0.6, 0, TAU); fillOL(ctx, col, 0.9);
    ctx.strokeStyle = tone(col, -0.3); ctx.lineWidth = 0.45;
    ctx.beginPath(); ctx.moveTo(-0.8, 5); ctx.lineTo(-0.8, 6.6); ctx.moveTo(0.6, 5.2); ctx.lineTo(0.6, 6.9); ctx.stroke();
  } else {
    ctx.ellipse(0, 2.4, 2.6, 2.9, 0, 0, TAU);
    fillOL(ctx, col, 1.1);
  }
  ctx.restore();
}

// ---------- items ----------

type ItemKind = 'walkie' | 'card' | 'thermos' | 'notebook' | 'whistle' | 'earbuds' | 'torch' | 'chair' | 'rose' | 'book' | 'mug';
function itemKind(item?: string): ItemKind {
  const s = (item ?? '').toLowerCase();
  if (/walkie|radio/.test(s)) return 'walkie';
  if (/card|rule|clipboard|badge/.test(s)) return 'card';
  if (/thermos|flask/.test(s)) return 'thermos';
  if (/notebook|diary|log/.test(s)) return 'notebook';
  if (/whistle/.test(s)) return 'whistle';
  if (/earbud|headphone|earphone/.test(s)) return 'earbuds';
  if (/flashlight|torch|lamp/.test(s)) return 'torch';
  if (/chair|stool/.test(s)) return 'chair';
  if (/rose|flower/.test(s)) return 'rose';
  if (/crossword|book|paper|newspaper/.test(s)) return 'book';
  return 'mug';
}

function heldItem(ctx: CanvasRenderingContext2D, kind: ItemKind, p: V, t: number) {
  ctx.save(); ctx.translate(p.x, p.y);
  ctx.lineJoin = 'round';
  switch (kind) {
    case 'walkie':
      ctx.beginPath(); ctx.roundRect(-2.2, -3, 4.4, 9, 1); fillOL(ctx, '#23262d', 1);
      ctx.beginPath(); ctx.moveTo(1, -3); ctx.lineTo(1.4, -9); ctx.strokeStyle = OL; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#7d8a96'; ctx.fillRect(-1.3, -1.5, 2.6, 2.4);
      ctx.fillStyle = (t * 2) % 1 < 0.5 ? '#39FF88' : '#1b5c3a'; ctx.fillRect(-1.4, 3.6, 1.2, 1.2);
      break;
    case 'card':
      ctx.rotate(-0.15);
      ctx.beginPath(); ctx.roundRect(-4.5, -2, 9, 12, 0.8); fillOL(ctx, '#6b4a2b', 1);
      ctx.fillStyle = '#ece6d6'; ctx.fillRect(-3.6, -0.6, 7.2, 9.6);
      ctx.fillStyle = '#9aa3ad'; for (let i = 0; i < 4; i++) ctx.fillRect(-2.8, 1 + i * 2, 5.4 - (i % 2) * 1.6, 0.7);
      ctx.fillStyle = '#c0c6cc'; ctx.fillRect(-1.6, -2.6, 3.2, 1.6);
      break;
    case 'thermos':
      ctx.beginPath(); ctx.roundRect(-2.6, -9, 5.2, 15, 1.6); fillOL(ctx, '#3b6e5a', 1);
      ctx.fillStyle = '#c9d1d6'; ctx.fillRect(-2.6, -9, 5.2, 2.6); ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(-1.6, -6, 1, 11);
      break;
    case 'notebook':
      ctx.rotate(-0.1);
      ctx.beginPath(); ctx.roundRect(-3.8, -1, 7.6, 10, 0.8); fillOL(ctx, '#2f3d63', 1);
      ctx.fillStyle = '#e9e2cf'; ctx.fillRect(3, -0.2, 0.7, 8.6);
      ctx.fillStyle = '#c94b3c'; ctx.fillRect(-1.2, -1, 1, 6);
      break;
    case 'torch':
      ctx.rotate(-1.4);
      ctx.beginPath(); ctx.roundRect(-1.4, -2, 2.8, 12, 0.8); fillOL(ctx, '#1d2026', 1);
      ctx.beginPath(); ctx.roundRect(-2, 8.5, 4, 3, 0.6); fillOL(ctx, '#8b949e', 0.9);
      ctx.fillStyle = '#fff4c2'; ctx.fillRect(-1.4, 11.2, 2.8, 0.9);
      break;
    case 'chair':
      // folded camping chair carried by the top bar
      ctx.beginPath(); ctx.moveTo(-4.5, 1); ctx.lineTo(4.5, 1); ctx.lineTo(3.6, 18); ctx.lineTo(-3.6, 18); ctx.closePath(); fillOL(ctx, '#2f5a3a', 1);
      ctx.fillStyle = '#3f7050'; ctx.fillRect(-3.4, 3, 2, 14);
      ctx.strokeStyle = OL; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-5, -0.5); ctx.lineTo(5, -0.5); ctx.moveTo(-4.5, 0); ctx.lineTo(-4, 21); ctx.moveTo(4.5, 0); ctx.lineTo(4, 21); ctx.stroke();
      ctx.strokeStyle = '#a9b2bb'; ctx.lineWidth = 1; ctx.stroke();
      break;
    case 'rose':
      ctx.strokeStyle = '#2e5c2a'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 6); ctx.quadraticCurveTo(1, -2, 3, -9); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(3.4, -10.5, 2.3, 2, 0.6, 0, TAU); fillOL(ctx, '#9e2433', 0.9);
      ctx.fillStyle = '#c23a4a'; ctx.beginPath(); ctx.arc(3, -11, 0.9, 0, TAU); ctx.fill();
      break;
    case 'book':
      ctx.rotate(-0.2);
      ctx.beginPath(); ctx.roundRect(-4, -1, 8, 10.5, 0.6); fillOL(ctx, '#d9d2bd', 1);
      ctx.fillStyle = '#5c6670'; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) ctx.fillRect(-2.6 + i * 2, 1 + j * 2, 1.6, 1.6);
      ctx.strokeStyle = '#2c6fb0'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(3.2, -3); ctx.lineTo(4.5, 6); ctx.stroke();
      break;
    case 'mug':
    default:
      ctx.beginPath(); ctx.roundRect(-2.8, -2, 5.6, 6.4, 0.8); fillOL(ctx, '#ddd6c8', 1);
      ctx.beginPath(); ctx.arc(3.4, 1.2, 1.7, -1.3, 1.3); ctx.strokeStyle = OL; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#b0453a'; ctx.fillRect(-2.8, 0.2, 5.6, 1.1);
      const st = (t * 0.8) % 1;
      ctx.strokeStyle = `rgba(220,225,235,${0.45 * (1 - st)})`; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(-0.5, -3 - st * 5); ctx.quadraticCurveTo(1, -5 - st * 5, -0.3, -7 - st * 5); ctx.stroke();
  }
  ctx.restore();
}

// ---------- head ----------

function headPath(ctx: CanvasRenderingContext2D) {
  ctx.beginPath();
  ctx.moveTo(-5.4, 4.2);
  ctx.bezierCurveTo(-7.5, 0.2, -7.3, -7.7, -0.6, -7.7);
  ctx.bezierCurveTo(4.6, -7.7, 6.6, -4.6, 6.3, -1.3);
  ctx.lineTo(7.8, 1.7);
  ctx.lineTo(6.4, 2.4);
  ctx.lineTo(6.3, 3.7);
  ctx.lineTo(6.0, 4.4);
  ctx.quadraticCurveTo(6.2, 6.8, 3.6, 7.1);
  ctx.quadraticCurveTo(0.2, 7.1, -2.2, 5.6);
  ctx.closePath();
}

function drawHead(ctx: CanvasRenderingContext2D, look: Look, r: Rig, t: number) {
  const skin = look.skin, hair = look.hair;
  // ear behind the face outline
  headPath(ctx);
  fillOL(ctx, skin, 1.3);
  // shade the back of the head and under the jaw
  const [backShade, jawShade, rim] = headShadePolys();
  polyFill(ctx, backShade, tone(skin, -0.2));
  polyFill(ctx, jawShade, tone(skin, -0.2));
  ctx.globalAlpha = 0.5; polyFill(ctx, rim, RIM); ctx.globalAlpha = 1;
  ctx.fillStyle = tone(skin, 0.12);
  ctx.beginPath(); ctx.ellipse(4.0, -3.6, 1.9, 1.3, 0.3, 0, TAU); ctx.fill();
  headPath(ctx); ctx.strokeStyle = OL; ctx.lineWidth = 1.3; ctx.stroke();
  // ear
  ctx.beginPath(); ctx.ellipse(-1.3, 0.6, 1.5, 2.2, 0.1, 0, TAU); fillOL(ctx, tone(skin, -0.08), 0.9);
  // eye and brow
  const eyeY = -1.3;
  if (r.eyes === 'closed') {
    ctx.strokeStyle = OL; ctx.lineWidth = 0.8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(2.9, eyeY + 0.2); ctx.quadraticCurveTo(3.9, eyeY + 1, 5, eyeY + 0.3); ctx.stroke();
  } else if (r.eyes === 'wide') {
    ctx.fillStyle = '#f2efe6'; ctx.beginPath(); ctx.ellipse(4, eyeY, 1.5, 1.7, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = OL; ctx.beginPath(); ctx.arc(4.5, eyeY, 0.75, 0, TAU); ctx.fill();
  } else {
    ctx.fillStyle = '#f2efe6'; ctx.beginPath(); ctx.ellipse(4, eyeY, 1.25, 1.2, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = OL; ctx.beginPath(); ctx.ellipse(4.5, eyeY + 0.05, 0.75, 1.0, 0, 0, TAU); ctx.fill();
  }
  ctx.strokeStyle = tone(hair, -0.25); ctx.lineWidth = 0.95; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(2.5, -3.5 + (r.eyes === 'wide' ? -0.6 : 0)); ctx.lineTo(5.6, -3.3 + (r.eyes === 'wide' ? -0.6 : 0)); ctx.stroke();
  // nose shadow
  ctx.strokeStyle = tone(skin, -0.3); ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(6.3, 1.6); ctx.lineTo(6.9, 2.1); ctx.stroke();
  // mouth
  if (r.mouth > 0.1) {
    ctx.fillStyle = '#3a1a1a';
    ctx.beginPath(); ctx.ellipse(5.3, 4.3, 0.9, 0.35 + r.mouth * 0.75, 0, 0, TAU); ctx.fill();
  } else {
    ctx.strokeStyle = tone(skin, -0.45); ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(4.4, 4.3); ctx.lineTo(6.0, 4.15); ctx.stroke();
  }
  if (look.kind === 'chief') {
    // heavy grey moustache and side hair
    ctx.beginPath(); ctx.moveTo(4.0, 2.9); ctx.quadraticCurveTo(6.4, 2.2, 7.6, 3.2); ctx.quadraticCurveTo(6.6, 4.1, 4.2, 3.9); ctx.closePath();
    fillOL(ctx, hair, 0.7);
  }
  drawHair(ctx, look);
  void t;
}

function drawHair(ctx: CanvasRenderingContext2D, look: Look) {
  const hair = look.hair;
  switch (look.cap) {
    case 'guard':
    case 'gold': {
      // hair at the nape
      ctx.beginPath(); ctx.moveTo(-6.8, -3.5); ctx.quadraticCurveTo(-7.4, 1.5, -5.2, 3.6); ctx.lineTo(-2.6, 0.6); ctx.lineTo(-2.8, -3.5); ctx.closePath();
      fillOL(ctx, hair, 0.9);
      // crown
      const capCol = '#151d33';
      ctx.beginPath(); ctx.moveTo(-6.9, -4.2); ctx.lineTo(-7.8, -10.6); ctx.quadraticCurveTo(0, -13.4, 7, -10.9); ctx.lineTo(5.8, -4.6); ctx.closePath();
      fillOL(ctx, capCol, 1.3);
      ctx.fillStyle = tone(capCol, 0.2); ctx.beginPath(); ctx.ellipse(0.5, -11.2, 5.4, 0.9, -0.04, 0, TAU); ctx.fill();
      ctx.fillStyle = look.cap === 'gold' ? '#d9a93a' : '#0a0d16';
      ctx.beginPath(); ctx.moveTo(-6.95, -4.3); ctx.lineTo(-7.2, -6.6); ctx.lineTo(6.2, -6.8); ctx.lineTo(5.85, -4.6); ctx.closePath(); ctx.fill();
      if (look.cap === 'gold') { ctx.fillStyle = '#f3d27a'; ctx.fillRect(-6.5, -6.4, 12, 0.6); }
      // visor
      ctx.beginPath(); ctx.moveTo(4.4, -4.8); ctx.quadraticCurveTo(9.6, -4.6, 11.2, -2.6); ctx.lineTo(5.4, -3.4); ctx.closePath();
      fillOL(ctx, '#07090f', 1);
      ctx.strokeStyle = 'rgba(160,180,220,0.4)'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(5.5, -4.5); ctx.quadraticCurveTo(9, -4.3, 10.5, -2.9); ctx.stroke();
      // badge
      ctx.beginPath(); ctx.moveTo(3.1, -10.6); ctx.lineTo(4.9, -9.8); ctx.lineTo(4.6, -7.6); ctx.lineTo(3.4, -7.2); ctx.lineTo(2.4, -8.1); ctx.lineTo(2.3, -9.9); ctx.closePath();
      ctx.fillStyle = look.cap === 'gold' ? '#f3d27a' : '#b8c2cf'; ctx.fill(); ctx.strokeStyle = OL; ctx.lineWidth = 0.5; ctx.stroke();
      break;
    }
    case 'beanie': {
      const col = '#2a3140';
      ctx.beginPath(); ctx.moveTo(-7.1, -2.4); ctx.bezierCurveTo(-8, -11.5, 6.8, -12.6, 6.6, -3.2); ctx.closePath();
      fillOL(ctx, col, 1.2);
      ctx.beginPath(); ctx.roundRect(-7.5, -4.6, 14.4, 2.8, 1.2); fillOL(ctx, tone(col, 0.12), 1);
      ctx.strokeStyle = tone(col, -0.3); ctx.lineWidth = 0.5;
      ctx.beginPath(); for (let x = -5.5; x < 6; x += 1.8) { ctx.moveTo(x, -4.3); ctx.lineTo(x, -2.1); } ctx.stroke();
      break;
    }
    case 'hardhat': {
      const col = '#f0b52b';
      ctx.beginPath(); ctx.moveTo(-7.2, -3.6); ctx.bezierCurveTo(-7.4, -13.4, 7.4, -13.4, 7.2, -3.6); ctx.closePath();
      fillOL(ctx, col, 1.2);
      ctx.strokeStyle = tone(col, 0.4); ctx.lineWidth = 1.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(1.6, -10.4); ctx.quadraticCurveTo(4.6, -9, 5.6, -5); ctx.stroke();
      ctx.strokeStyle = tone(col, -0.25); ctx.beginPath(); ctx.moveTo(-5.6, -5); ctx.quadraticCurveTo(-5.4, -8.6, -3.4, -10); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(-8.4, -4.4, 19, 1.9, 0.9); fillOL(ctx, tone(col, -0.08), 1);
      break;
    }
    default: {
      if (look.kind === 'chief') {
        ctx.beginPath(); ctx.moveTo(-6, 3.6); ctx.quadraticCurveTo(-7.8, -1.5, -5.6, -4.6); ctx.lineTo(-2.2, -3.2); ctx.lineTo(-2.4, 2.4); ctx.closePath();
        fillOL(ctx, hair, 0.9);
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.ellipse(0.5, -6.3, 3.5, 1, -0.1, 0, TAU); ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(-5.7, 3.2);
        ctx.bezierCurveTo(-8.1, -1, -7.4, -8.6, -0.6, -8.5);
        ctx.bezierCurveTo(4.2, -8.6, 7, -6.2, 6.6, -3.3);
        ctx.quadraticCurveTo(4, -5.3, 1.4, -4.6);
        ctx.quadraticCurveTo(-0.6, -3.6, -1.6, -1.6);
        ctx.lineTo(-2.4, 1.6);
        ctx.closePath();
        fillOL(ctx, hair, 1.1);
        ctx.fillStyle = tone(hair, 0.2); ctx.beginPath(); ctx.ellipse(0.5, -7.2, 3.4, 0.9, -0.1, 0, TAU); ctx.fill();
      }
    }
  }
}

// ---------- torso ----------

function torsoPath(ctx: CanvasRenderingContext2D, tb: number, tf: number, belly: number) {
  ctx.beginPath();
  ctx.moveTo(-tb, 2.5);
  ctx.lineTo(-tb - 0.4, -8);
  ctx.quadraticCurveTo(-tb - 1.3, -20, -tb + 0.3, -28);
  ctx.quadraticCurveTo(-tb + 1.2, -33.6, -2, -33.8);
  ctx.lineTo(2.6, -33.8);
  ctx.quadraticCurveTo(tf + 0.4, -32.4, tf + 0.8, -24);
  ctx.quadraticCurveTo(tf + belly + 0.6, -14, tf + belly * 0.75, -6);
  ctx.quadraticCurveTo(tf + belly * 0.3, 1.5, tf - 1, 3);
  ctx.closePath();
}

interface Palette { top: string; legs: string; shoes: string; hands: string }

function palette(look: Look): Palette {
  const cover = look.kind === 'player' ? look.cover : undefined;
  if (look.kind === 'guard') return { top: look.body, legs: tone(look.body, -0.28), shoes: '#111318', hands: look.skin };
  if (look.kind === 'chief') return { top: look.body, legs: '#2a2a31', shoes: '#1a1410', hands: look.skin };
  if (cover === 'cleaner') return { top: look.body, legs: tone(look.body, -0.06), shoes: '#1d2024', hands: '#e2be35' };
  if (cover === 'tech') return { top: look.body, legs: '#2b3038', shoes: '#3a2a1c', hands: look.skin };
  return { top: look.body, legs: '#24272f', shoes: '#14161b', hands: look.skin };
}

function drawTorso(ctx: CanvasRenderingContext2D, look: Look, pal: Palette, tb: number, tf: number, belly: number, t: number) {
  const top = pal.top;
  const cover = look.kind === 'player' ? look.cover : undefined;
  // neck
  ctx.beginPath(); ctx.roundRect(-1.6, -38, 4.8, 6, 1.5); fillOL(ctx, tone(look.skin, -0.12), 1);
  torsoPath(ctx, tb, tf, belly);
  fillOL(ctx, top, 1.4);
  const poly = torsoPoly(tb, tf, belly);
  // shade the back, light the chest
  polyFill(ctx, clipHalf(poly, p => -tb + 3.2 - p.x - (p.y + 16) * 0.02), tone(top, -0.22));
  ctx.fillStyle = tone(top, 0.1);
  ctx.beginPath(); ctx.moveTo(tf - 2.5, -33); ctx.quadraticCurveTo(tf + 1, -28, tf + 0.6, -20); ctx.lineTo(tf - 1.6, -21); ctx.quadraticCurveTo(tf - 1.2, -28, tf - 4, -32.5); ctx.fill();
  // waist: belt and trousers
  polyFill(ctx, band(poly, -3, (-3) + (8)), pal.legs);
  if (look.kind === 'guard') {
    polyFill(ctx, band(poly, -5.6, (-5.6) + (3)), '#0c0e13');
    ctx.fillStyle = '#b8c0c8'; ctx.fillRect(tf + belly * 0.6 - 2.6, -5.4, 2.2, 2.6);
    // shirt pocket flap and seam
    ctx.strokeStyle = tone(top, -0.3); ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(tf - 6, -25); ctx.lineTo(tf - 1.5, -25); ctx.moveTo(-tb + 2, -31.5); ctx.lineTo(2, -32); ctx.stroke();
    // badge on the chest
    ctx.fillStyle = look.deep ? '#e4b84a' : '#c4ccd6';
    ctx.beginPath(); ctx.moveTo(tf - 4.6, -28.6); ctx.lineTo(tf - 2.8, -28); ctx.lineTo(tf - 3, -25.8); ctx.lineTo(tf - 4.4, -25.4); ctx.lineTo(tf - 5.6, -26.2); ctx.lineTo(tf - 5.6, -28); ctx.closePath(); ctx.fill();
  } else if (look.kind === 'chief') {
    // ribbed jumper hem and collar
    polyFill(ctx, band(poly, -8, (-8) + (4)), tone(top, -0.15));
    ctx.strokeStyle = tone(top, -0.3); ctx.lineWidth = 0.4;
    ctx.beginPath(); for (let x = -tb; x < tf + belly; x += 1.4) { ctx.moveTo(x, -8); ctx.lineTo(x, -4); } ctx.stroke();
    ctx.fillStyle = '#d9d4c8'; ctx.beginPath(); ctx.moveTo(-0.5, -34); ctx.lineTo(3.6, -34); ctx.lineTo(2.6, -30.5); ctx.closePath(); ctx.fill();
  } else if (cover === 'cleaner') {
    // coverall: zip, chest pocket, name tag, a darker apron panel
    ctx.strokeStyle = tone(top, -0.35); ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(tf - 0.8, -32); ctx.lineTo(tf + belly * 0.6, -2); ctx.stroke();
    ctx.beginPath(); ctx.rect(tf - 6, -27, 4.6, 4.2); ctx.stroke();
    ctx.fillStyle = '#e8ebe9'; ctx.fillRect(tf - 5.6, -29.6, 3.8, 1.6);
    polyFill(ctx, band(poly, -6.5, (-6.5) + (2.2)), look.trim);
  } else if (cover === 'tech') {
    // hi vis bands
    for (const y of [-17, -11]) {
      polyFill(ctx, band(poly, y, (y) + (2.3)), '#d7dde2');
      polyFill(ctx, band(poly, y + 0.3, (y + 0.3) + (0.6)), 'rgba(255,255,255,0.6)');
    }
    ctx.strokeStyle = tone(top, -0.35); ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(tf - 0.6, -32); ctx.lineTo(tf + belly * 0.6, -4); ctx.stroke();
    polyFill(ctx, band(poly, -5, (-5) + (3)), '#2b3038');
    ctx.fillStyle = '#6d4a2a'; ctx.fillRect(-tb + 1, -5.5, 3, 5);
  } else {
    // new hire: open blazer over a white shirt, dark tie
    ctx.fillStyle = '#e9e7e0';
    ctx.beginPath(); ctx.moveTo(tf - 3.4, -33.5); ctx.lineTo(tf + 1, -32); ctx.quadraticCurveTo(tf + belly + 0.6, -14, tf + 0.6, -6); ctx.lineTo(tf - 2, -6); ctx.quadraticCurveTo(tf - 0.4, -20, tf - 3.4, -33.5); ctx.fill();
    ctx.fillStyle = '#2a3346'; ctx.beginPath(); ctx.moveTo(tf - 0.6, -31); ctx.lineTo(tf + 0.6, -31); ctx.lineTo(tf + 0.9, -15); ctx.lineTo(tf - 0.2, -13.5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = tone(top, -0.38); ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(tf - 3.6, -33.5); ctx.lineTo(tf - 1.6, -21); ctx.lineTo(tf - 2.4, -6); ctx.stroke();
    polyFill(ctx, band(poly, -5, (-5) + (2.4)), '#1f222a');
  }
  // cool moonlight rim on the back, warm lamp light across the shoulders
  ctx.globalAlpha = 0.55; polyFill(ctx, clipHalf(poly, p => -tb + 1.4 - p.x - (p.y + 16) * 0.02), RIM); ctx.globalAlpha = 1;
  polyFill(ctx, band(clipHalf(poly, p => p.x + tb - 1.5), -34.5, -31.6), tone(top, 0.2));
  torsoPath(ctx, tb, tf, belly); ctx.strokeStyle = OL; ctx.lineWidth = 1.4; ctx.stroke();
  // collar
  if (look.kind === 'guard') {
    ctx.beginPath(); ctx.moveTo(-1.5, -34.4); ctx.lineTo(3.8, -34.2); ctx.lineTo(4.6, -31.2); ctx.lineTo(1.6, -32.4); ctx.closePath();
    fillOL(ctx, tone(top, 0.08), 0.8);
    // radio clipped to the chest with a coiled mic lead
    ctx.strokeStyle = OL; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(tf - 0.5, -21); for (let i = 0; i < 6; i++) ctx.lineTo(tf - 1.6 + (i % 2) * 1.4, -22.5 - i * 1.4); ctx.lineTo(0.5, -32); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(tf - 2.8, -22, 4, 7, 0.8); fillOL(ctx, '#1b1e24', 1);
    ctx.beginPath(); ctx.moveTo(tf - 0.4, -22); ctx.lineTo(tf - 0.2, -26); ctx.strokeStyle = OL; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = (t * 1.3) % 1 < 0.12 ? '#9dffc4' : '#39FF88'; ctx.fillRect(tf - 2, -20.6, 1, 1);
    ctx.fillStyle = '#5a6470'; ctx.fillRect(tf - 2, -18.8, 2.4, 2.4);
  } else if (cover === 'newhire') {
    // lanyard and badge
    ctx.strokeStyle = look.trim; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-1.5, -33.5); ctx.quadraticCurveTo(tf - 4, -24, tf - 1.5, -19); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(tf - 3.6, -19.4, 4.6, 6, 0.6); fillOL(ctx, '#f4f3ee', 0.8);
    ctx.fillStyle = look.trim; ctx.fillRect(tf - 3.2, -19, 3.8, 1.6);
    ctx.fillStyle = '#8a93a0'; ctx.fillRect(tf - 3, -16.6, 1.6, 2); ctx.fillRect(tf - 1, -16.4, 1.6, 0.6); ctx.fillRect(tf - 1, -15.2, 1.6, 0.6);
  } else if (cover === 'tech') {
    ctx.beginPath(); ctx.moveTo(-2, -34.6); ctx.lineTo(4, -34.4); ctx.lineTo(4.4, -31.4); ctx.lineTo(0, -32.6); ctx.closePath();
    fillOL(ctx, tone(top, -0.12), 0.8);
  }
}

// ---------- props held by the player covers ----------

function drawCart(ctx: CanvasRenderingContext2D, t: number, moving: boolean) {
  const wob = moving ? Math.sin(t * 18) * 0.25 : 0;
  ctx.save(); ctx.translate(0, wob);
  // frame and handle
  ctx.strokeStyle = OL; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(16, -52); ctx.lineTo(19, -6); ctx.lineTo(56, -6); ctx.stroke();
  ctx.strokeStyle = '#7d8893'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(19, -22); ctx.lineTo(56, -22); ctx.strokeStyle = OL; ctx.lineWidth = 2.4; ctx.stroke(); ctx.strokeStyle = '#7d8893'; ctx.lineWidth = 1.1; ctx.stroke();
  // grey bin with a black bag
  ctx.beginPath(); ctx.moveTo(21, -42); ctx.lineTo(37, -42); ctx.lineTo(36, -7); ctx.lineTo(22, -7); ctx.closePath(); fillOL(ctx, '#3d4651', 1.1);
  ctx.fillStyle = '#4b5562'; ctx.fillRect(22.5, -40, 3, 32);
  ctx.beginPath(); ctx.moveTo(20, -42); ctx.quadraticCurveTo(29, -47, 38, -42); ctx.lineTo(38, -40); ctx.lineTo(20, -40); ctx.closePath(); fillOL(ctx, '#15171b', 1);
  // yellow bucket with a mop
  ctx.strokeStyle = OL; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(48, -16); ctx.lineTo(42, -72); ctx.stroke();
  ctx.strokeStyle = '#a3794a'; ctx.lineWidth = 1.3; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(39, -21); ctx.lineTo(55, -21); ctx.lineTo(53.5, -7); ctx.lineTo(40.5, -7); ctx.closePath(); fillOL(ctx, '#e0b52c', 1.1);
  ctx.fillStyle = '#b88e1c'; ctx.fillRect(40.5, -12, 13, 1.4);
  ctx.beginPath(); ctx.ellipse(48, -21.5, 6, 2.2, 0, 0, TAU); fillOL(ctx, '#cfd3d6', 0.9);
  // spray bottle on the top shelf
  ctx.beginPath(); ctx.roundRect(40, -33, 5, 10, 1); fillOL(ctx, '#2e8fd1', 1);
  ctx.beginPath(); ctx.moveTo(40.6, -33); ctx.lineTo(41, -37); ctx.lineTo(46, -37); ctx.lineTo(45, -35); ctx.lineTo(44.4, -33); ctx.closePath(); fillOL(ctx, '#e9ecef', 0.8);
  ctx.beginPath(); ctx.roundRect(47, -30, 7, 7, 1); fillOL(ctx, '#e9ecef', 0.9);
  ctx.fillStyle = '#39a86b'; ctx.fillRect(48.2, -28, 4.6, 2.5);
  // wheels
  for (const x of [23, 52]) { ctx.beginPath(); ctx.arc(x, -3.2, 3.2, 0, TAU); fillOL(ctx, '#1b1d22', 1); ctx.fillStyle = '#6b737c'; ctx.beginPath(); ctx.arc(x, -3.2, 1.1, 0, TAU); ctx.fill(); }
  ctx.restore();
}

function drawToolbox(ctx: CanvasRenderingContext2D, p: V) {
  ctx.save(); ctx.translate(p.x, p.y);
  ctx.strokeStyle = OL; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(-3.5, 3); ctx.lineTo(-3.5, -0.5); ctx.lineTo(3.5, -0.5); ctx.lineTo(3.5, 3); ctx.stroke();
  ctx.strokeStyle = '#8f99a3'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.beginPath(); ctx.roundRect(-8, 2.6, 16, 9.5, 1.2); fillOL(ctx, '#b8312b', 1.2);
  ctx.fillStyle = '#8b211d'; ctx.fillRect(-8, 6.2, 16, 1.4);
  ctx.fillStyle = '#d8dde1'; ctx.fillRect(-1.5, 5.6, 3, 2.6);
  ctx.restore();
}

function drawFolder(ctx: CanvasRenderingContext2D, p: V) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(-0.12);
  ctx.beginPath(); ctx.roundRect(-3.2, -6, 8.4, 12, 0.7); fillOL(ctx, '#2d5d8a', 1.1);
  ctx.fillStyle = '#f1efe8'; ctx.fillRect(4.4, -5.3, 0.8, 10.4);
  ctx.fillStyle = '#4a7aa8'; ctx.fillRect(-2.4, -4, 3.6, 1);
  ctx.restore();
}

function drawChair(ctx: CanvasRenderingContext2D, big: boolean) {
  const w = big ? 1.15 : 1;
  ctx.save(); ctx.scale(w, 1);
  ctx.strokeStyle = OL; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-3, -22); ctx.lineTo(-3, -6); ctx.moveTo(-12, -2); ctx.lineTo(6, -2); ctx.stroke();
  ctx.strokeStyle = '#4b525c'; ctx.lineWidth = 1.3; ctx.stroke();
  for (const x of [-12, -3, 6]) { ctx.beginPath(); ctx.arc(x, -1.6, 1.6, 0, TAU); fillOL(ctx, '#15171b', 0.8); }
  ctx.beginPath(); ctx.roundRect(-16, -27, 22, 5, 2); fillOL(ctx, '#2a2223', 1.2);
  ctx.beginPath(); ctx.moveTo(-15, -26); ctx.quadraticCurveTo(-19, -46, -15, -66); ctx.quadraticCurveTo(-11, -69, -8, -66); ctx.quadraticCurveTo(-11, -46, -10, -26); ctx.closePath();
  fillOL(ctx, '#2f2526', 1.3);
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(-12.5, -62, 1.4, 32);
  ctx.restore();
}

// ---------- main entry ----------

/**
 * Draw one person. x and footY in the caller's pixel space; heightPx is the standing height
 * before the look's own height multiplier. facing 1 faces right, -1 faces left.
 */
export function drawCharacter(
  ctx: CanvasRenderingContext2D, x: number, footY: number, heightPx: number,
  look: Look, pose: Pose, t: number, facing: 1 | -1,
): void {
  const k = (heightPx * (look.height || 1)) / 100;
  const seed = seedOf(look);
  const r = buildRig(look, pose, t, seed);
  const b = Math.max(0, Math.min(1, look.build));
  const pal = palette(look);
  const cover = look.kind === 'player' ? look.cover : undefined;
  const chief = look.kind === 'chief';
  const tb = 7.0 + 3.0 * b + (chief ? 1.2 : 0), tf = 6.4 + 2.6 * b, belly = chief ? 7.5 : 3.6 * b * b;
  const legW = 7.8 + 3.0 * b + (chief ? 1 : 0), armW = 6.3 + 2.3 * b + (chief ? 0.8 : 0);

  ctx.save();
  ctx.translate(x, footY);
  // ground shadow (not mirrored, no lean)
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath(); ctx.ellipse(facing * (cover === 'cleaner' ? 16 : r.seated ? 4 : 1) * k, 0, (cover === 'cleaner' ? 38 : 15 + 4 * b) * k, 3.2 * k, 0, 0, TAU); ctx.fill();
  ctx.scale(facing * k, k);
  ctx.translate(r.jx, 0);

  const hip = r.hip;
  const S = shoulderAt(r);
  const kneeOf = (l: Limb, h: V) => add(h, dirv(l.a1, TH));
  const ankleOf = (l: Limb, h: V) => add(kneeOf(l, h), dirv(l.a2, SH));
  const elbowOf = (l: Limb, s: V) => add(s, dirv(l.a1, UA));
  const wristOf = (l: Limb, s: V) => add(elbowOf(l, s), dirv(l.a2, FA));
  const hipN = add(hip, rot({ x: 1.2, y: 0 }, r.lean)), hipF = add(hip, rot({ x: -1, y: 0 }, r.lean));
  const sN = add(S, { x: 0.6, y: 0.8 }), sF = add(S, { x: -1.8, y: 0.4 });

  if (r.seated) drawChair(ctx, look.kind === 'chief');
  if (cover === 'cleaner') drawCart(ctx, t, pose === 'walk');

  // far arm (behind the body)
  const farTop = tone(pal.top, -0.25);
  const wF = wristOf(r.armF, sF);
  if (!(cover === 'newhire')) {
    limb(ctx, [sF, elbowOf(r.armF, sF), wF], armW, farTop);
    hand(ctx, wF, r.armF.a2, tone(pal.hands, -0.18), r.palmF);
  }
  // legs
  const legSet: [Limb, V, string][] = [[r.legF, hipF, tone(pal.legs, -0.25)], [r.legN, hipN, pal.legs]];
  for (const [l, h, col] of legSet) {
    const kn = kneeOf(l, h), an = ankleOf(l, h);
    limb(ctx, [h, kn, an], legW, col, col === pal.legs ? tone(pal.legs, 0.14) : undefined);
    const footAng = r.seated ? 0 : Math.max(-0.35, Math.min(0.5, -(l.a2) * 0.6));
    shoe(ctx, an, footAng, col === pal.legs ? pal.shoes : tone(pal.shoes, -0.2));
  }

  // torso and head in the leaning frame
  ctx.save();
  ctx.translate(hip.x, hip.y); ctx.rotate(r.lean);
  drawTorso(ctx, look, pal, tb, tf, belly, t);
  if (look.kind === 'guard' && look.deep) {
    const kind = itemKind(look.item);
    if (kind === 'whistle') {
      ctx.strokeStyle = '#c9a23a'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(-1, -33.5); ctx.quadraticCurveTo(tf - 3, -22, tf - 1.5, -17); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(tf - 3, -17.5, 4.4, 2.2, 1); fillOL(ctx, '#d9b24a', 0.6);
    } else if (kind === 'earbuds') {
      ctx.strokeStyle = '#d9b24a'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(-3, -34); ctx.quadraticCurveTo(2, -29, tf - 0.5, -33); ctx.stroke();
      ctx.beginPath(); ctx.arc(tf - 0.6, -32.4, 1.4, 0, TAU); fillOL(ctx, '#e6c25a', 0.6);
    }
  }
  const headPos = { x: 2.3, y: -41.6 };
  const drawHeadNow = () => {
    ctx.save(); ctx.translate(headPos.x, headPos.y); ctx.rotate(r.headTilt - (r.slump ? r.lean * 0.2 : 0)); ctx.scale(1.08, 1.08);
    drawHead(ctx, look, r, t);
    ctx.restore();
  };
  if (!r.slump) drawHeadNow();
  ctx.restore();

  // near arm, items in hand
  const wN = wristOf(r.armN, sN);
  const sleeve = pal.top, sleeveHi = tone(pal.top, 0.14);
  if (cover === 'newhire') {
    // folder held to the chest by the far arm, drawn in front of the body
    const sFolder = add(S, { x: 0.2, y: 0.5 });
    const wFf = wristOf(r.armF, sFolder);
    drawFolder(ctx, add(wFf, { x: -1, y: 3 }));
    limb(ctx, [sFolder, elbowOf(r.armF, sFolder), wFf], armW, tone(pal.top, -0.12));
    hand(ctx, wFf, r.armF.a2, look.skin, false);
  }
  if (cover === 'tech') drawToolbox(ctx, r.nearBusy ? add(wF, { x: 0, y: 2.5 }) : add(wN, { x: 0, y: 2.5 }));
  limb(ctx, [sN, elbowOf(r.armN, sN), wN], armW, sleeve, sleeveHi);
  // sleeve details
  const eN = elbowOf(r.armN, sN);
  if (look.kind === 'guard') {
    const p = add(sN, dirv(r.armN.a1, 4.2));
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 2.1, 2.5, -r.armN.a1, 0, TAU); fillOL(ctx, look.trim, 0.7);
    ctx.fillStyle = '#f3e6b8'; ctx.beginPath(); ctx.arc(p.x, p.y, 0.7, 0, TAU); ctx.fill();
  } else if (cover === 'tech') {
    const p1 = add(eN, dirv(r.armN.a2, 7.5));
    ctx.save(); ctx.translate(p1.x, p1.y); ctx.rotate(-r.armN.a2);
    ctx.fillStyle = '#d7dde2'; ctx.fillRect(-armW / 2, -1, armW, 2); ctx.restore();
  } else if (cover === 'cleaner') {
    // glove cuff
    const p1 = add(eN, dirv(r.armN.a2, 12));
    ctx.save(); ctx.translate(p1.x, p1.y); ctx.rotate(-r.armN.a2);
    ctx.beginPath(); ctx.roundRect(-armW / 2 - 0.3, -1, armW + 0.6, 3, 0.8); fillOL(ctx, '#d6ae2a', 0.7); ctx.restore();
  }
  hand(ctx, wN, r.armN.a2, pal.hands, r.palmN);

  if (look.kind === 'guard' && look.deep) {
    const kind = itemKind(look.item);
    if (kind !== 'whistle' && kind !== 'earbuds') {
      // held in the near hand unless it is busy, then in the far hand
      const p = r.nearBusy ? wF : wN;
      const a = r.nearBusy ? r.armF.a2 : r.armN.a2;
      heldItem(ctx, kind, add(p, dirv(a, 2.6)), t);
      if (!r.nearBusy) hand(ctx, wN, r.armN.a2, pal.hands, false);
    }
  }
  if (r.slump) {
    // the Chief: head down on his folded arms
    ctx.save(); ctx.translate(hip.x, hip.y); ctx.rotate(r.lean); drawHeadNow(); ctx.restore();
    const w2 = wristOf(r.armF, sF);
    hand(ctx, w2, r.armF.a2, pal.hands, false);
  }
  ctx.restore();
}

/** Rough box around a character, relative to (x, footY), for hit tests. */
export function characterBox(heightPx: number, look: Look, facing: 1 | -1): { x0: number; x1: number; y0: number; y1: number } {
  const h = heightPx * (look.height || 1);
  const front = look.kind === 'player' && look.cover === 'cleaner' ? 0.56 : 0.22;
  const x0 = facing === 1 ? -0.22 * h : -front * h;
  const x1 = facing === 1 ? front * h : 0.22 * h;
  return { x0, x1, y0: -1.08 * h, y1: 0.04 * h };
}

// ---------- ready made looks (optional helpers for the controller and the select screen) ----------

const SKINS = ['#f1c7a5', '#e0ac85', '#c98d62', '#a86d47', '#8a5434', '#6b3f26', '#4f2e1c'];
const HAIRS = ['#1b1512', '#2e211a', '#4a3324', '#6b4a2e', '#8c8c8c', '#c9c4bc', '#24201c'];
const BODY_GUARD = ['#1f2c4a', '#22304f', '#1c2844', '#25314d'];
const TRIMS = ['#c9a24a', '#5d8fc9', '#c9a24a', '#8fa2c4'];

/** A stable look for a guard from its id: varied build, height, skin and hair. */
export function guardLook(g: { id: string; deep?: boolean; item?: string }): Look {
  let h = 17;
  for (let i = 0; i < g.id.length; i++) h = (h * 131 + g.id.charCodeAt(i)) >>> 0;
  const r = (n: number) => { h = (h * 1103515245 + 12345) >>> 0; return (h >>> 8) % n; };
  return {
    kind: 'guard', skin: SKINS[r(SKINS.length)], hair: HAIRS[r(HAIRS.length)], body: BODY_GUARD[r(BODY_GUARD.length)],
    trim: TRIMS[r(TRIMS.length)], cap: g.deep ? 'gold' : 'guard', build: r(100) / 100, height: 0.93 + r(15) / 100,
    deep: !!g.deep, item: g.item,
  };
}

/** The three player covers. */
export function playerLook(cover: 'cleaner' | 'tech' | 'newhire', skin = '#c98d62', hair = '#1b1512'): Look {
  if (cover === 'cleaner') return { kind: 'player', cover, skin, hair, body: '#1f7f7a', trim: '#16524f', cap: 'beanie', build: 0.35, height: 0.98 };
  if (cover === 'tech') return { kind: 'player', cover, skin, hair, body: '#e0651f', trim: '#d7dde2', cap: 'hardhat', build: 0.5, height: 1.0 };
  return { kind: 'player', cover, skin, hair, body: '#5b6270', trim: '#c23a3a', cap: 'none', build: 0.25, height: 1.0 };
}

/** The Chief. */
export function chiefLook(): Look {
  return { kind: 'chief', skin: '#d9a585', hair: '#a9a39a', body: '#6e1d22', trim: '#d9a93a', cap: 'none', build: 1, height: 1.08 };
}

// ---------- sprite frames (lets a renderer cache common poses as bitmaps) ----------

/**
 * For poses worth caching, the frame to draw at time t: a stable key and the time to render it at.
 * Returns null for poses that should be drawn live.
 */
export function spriteFrame(look: Look, pose: Pose, t: number): { key: string; t: number } | null {
  const seed = seedOf(look);
  const spec: Partial<Record<Pose, [number, number]>> = {
    walk: [1 / WALK_HZ, 10], climb: [1 / 1.05, 10], talk: [TALK_P, 24], alarm: [TAU / 38, 4], sleep: [TAU / 1.4, 8], stop: [1, 1],
  };
  const sp = spec[pose];
  if (sp) {
    const [P, N] = sp;
    const f = Math.floor((((t / P) % 1) + 1) % 1 * N) % N;
    return { key: pose[0] + pose[1] + f, t: f * P / N };
  }
  if (pose === 'idle') {
    const blink = (((t * 0.31 + seed) % 1) + 1) % 1 < 0.035;
    const u = (((blink ? 0.017 : 0.5) - seed) % 1 + 1) % 1;
    return { key: blink ? 'ib' : 'i', t: u / 0.31 };
  }
  return null;
}

/** A stable string for a look, for cache keys. */
const lookKeys = new WeakMap<Look, string>();
export function lookKey(look: Look): string {
  let k = lookKeys.get(look);
  if (!k) { k = [look.kind, look.skin, look.hair, look.body, look.trim, look.cap, look.build, look.height, look.cover ?? '', look.deep ? 1 : 0, look.item ?? ''].join('|'); lookKeys.set(look, k); }
  return k;
}
