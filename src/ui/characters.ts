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
  const s = look.skin + look.hair + look.body + look.trim + (look.item ?? '') + (look.outfit ?? '') + (look.hairdo ?? '') + (look.woman ? 'w' : '') + (look.tie ? 't' : '');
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
function torsoPoly(tb: number, tf: number, belly: number, fem = false): Poly {
  const k = `t${tb.toFixed(2)}|${tf.toFixed(2)}|${belly.toFixed(2)}|${fem ? 1 : 0}`;
  const hit = polyCache.get(k);
  if (hit) return hit;
  const L = (P: Poly) => P[P.length - 1];
  let P: Poly;
  if (fem) {
    // fitted: fuller hip, narrow waist, bust line
    P = [{ x: -tb - 0.2, y: 2.5 }, { x: -tb - 0.9, y: -5 }];
    sampleQuad(P, L(P), { x: -tb + 0.6, y: -14 }, { x: -tb + 0.5, y: -22 });
    sampleQuad(P, L(P), { x: -tb + 0.1, y: -30 }, { x: -tb + 1.6, y: -32.6 });
    sampleQuad(P, L(P), { x: -tb + 2.4, y: -33.8 }, { x: -2, y: -33.8 });
    P.push({ x: 2.4, y: -33.8 });
    sampleQuad(P, L(P), { x: tf, y: -33 }, { x: tf + 0.5, y: -28 });
    sampleQuad(P, L(P), { x: tf + 2.6, y: -24.6 }, { x: tf + 0.6, y: -20.2 });
    sampleQuad(P, L(P), { x: tf - 1.2, y: -16 }, { x: tf - 0.9, y: -11 });
    sampleQuad(P, L(P), { x: tf + 0.6, y: -4.5 }, { x: tf + 0.3, y: -0.5 });
    sampleQuad(P, L(P), { x: tf, y: 2.5 }, { x: tf - 1, y: 3 });
  } else {
    P = [{ x: -tb, y: 2.5 }, { x: -tb - 0.4, y: -8 }];
    sampleQuad(P, L(P), { x: -tb - 1.3, y: -20 }, { x: -tb + 0.3, y: -28 });
    sampleQuad(P, L(P), { x: -tb + 1.2, y: -33.6 }, { x: -2, y: -33.8 });
    P.push({ x: 2.6, y: -33.8 });
    sampleQuad(P, L(P), { x: tf + 0.4, y: -32.4 }, { x: tf + 0.8, y: -24 });
    sampleQuad(P, L(P), { x: tf + belly + 0.6, y: -14 }, { x: tf + belly * 0.75, y: -6 });
    sampleQuad(P, L(P), { x: tf + belly * 0.3, y: 1.5 }, { x: tf - 1, y: 3 });
  }
  polyCache.set(k, P);
  return P;
}
const headPolys: (Poly | null)[] = [null, null];
const headShades: (Poly[] | null)[] = [null, null];
/** Head outline facing right. fem: smaller nose, rounder softer jaw. */
function headPoly(fem: boolean): Poly {
  const i = fem ? 1 : 0;
  const hit = headPolys[i];
  if (hit) return hit;
  const L = (P: Poly) => P[P.length - 1];
  let P: Poly;
  if (fem) {
    P = [{ x: -5.2, y: 4.0 }];
    sampleCubic(P, P[0], { x: -7.4, y: 0.2 }, { x: -7.2, y: -7.6 }, { x: -0.6, y: -7.6 });
    sampleCubic(P, L(P), { x: 4.4, y: -7.6 }, { x: 6.4, y: -4.6 }, { x: 6.1, y: -1.4 });
    P.push({ x: 7.15, y: 1.45 }, { x: 6.2, y: 2.15 }, { x: 6.15, y: 3.4 }, { x: 5.8, y: 4.1 });
    sampleQuad(P, L(P), { x: 5.5, y: 6.3 }, { x: 3.2, y: 6.5 });
    sampleQuad(P, L(P), { x: 0.4, y: 6.6 }, { x: -2.0, y: 5.1 });
  } else {
    P = [{ x: -5.4, y: 4.2 }];
    sampleCubic(P, P[0], { x: -7.5, y: 0.2 }, { x: -7.3, y: -7.7 }, { x: -0.6, y: -7.7 });
    sampleCubic(P, L(P), { x: 4.6, y: -7.7 }, { x: 6.6, y: -4.6 }, { x: 6.3, y: -1.3 });
    P.push({ x: 7.8, y: 1.7 }, { x: 6.4, y: 2.4 }, { x: 6.3, y: 3.7 }, { x: 6.0, y: 4.4 });
    sampleQuad(P, L(P), { x: 6.2, y: 6.8 }, { x: 3.6, y: 7.1 });
    sampleQuad(P, L(P), { x: 0.2, y: 7.1 }, { x: -2.2, y: 5.6 });
  }
  headPolys[i] = P;
  return P;
}
function headShadePolys(fem: boolean): Poly[] {
  const i = fem ? 1 : 0;
  const hit = headShades[i];
  if (hit) return hit;
  const P = headPoly(fem);
  const out = [clipHalf(P, p => -2.0 - p.x + p.y * 0.12), band(P, fem ? 4.9 : 5.3, 9), clipHalf(P, p => -5.6 - p.x + p.y * 0.05)];
  headShades[i] = out;
  return out;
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
  handN?: number;      // near hand angle override (stop: fingers up, palm to the listener)
  cartBehind: boolean; // cleaner: the cart is parked behind her while she talks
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
    nearBusy: false, slump: false, cartBehind: false,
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
      // One open hand out in front at waist height, palm up, the way people explain something.
      // The forearm points forward and away from the chest, so the hand never sits on the body
      // (a hand at the chest reads as hand rubbing). It lifts a little on the stressed words. The other arm hangs still.
      const w0 = TAU / TALK_P;
      const sg = Math.max(0, Math.sin(t * w0 + seed));
      const g = sg * sg * (3 - 2 * sg);
      r.armN = { a1: 0.22 + 0.06 * g, a2: 1.3 + 0.18 * g };
      r.armF = { a1: -0.04, a2: 0.03 };
      r.palmN = true; r.nearBusy = true;
      r.mouth = Math.max(0, Math.sin(t * w0 * 5 + seed)) * (Math.sin(t * w0 + 1 + seed) > -0.6 ? 1 : 0);
      r.headTilt = 0.03 * Math.sin(t * w0 + seed) + 0.03 * g;
      r.hip.y += 0.2 * g;
      break;
    }
    case 'stop': {
      // one forearm out at chest height, palm toward the player, fingers up; the other arm down.
      // The hand stays below the shoulder and well clear of the face.
      r.armN = { a1: 0.78, a2: 1.62 };
      r.handN = Math.PI - 0.05;
      r.armF = { a1: -0.03, a2: 0.03 };
      r.palmN = true; r.nearBusy = true;
      r.lean = -0.03; r.headTilt = -0.04;
      r.mouth = 0.5;
      r.legN = { a1: 0.22, a2: 0.18 }; r.legF = { a1: -0.12, a2: -0.12 };
      r.hip.y = -(Math.max(legExt(r.legN), legExt(r.legF)) + 3);
      break;
    }
    case 'alarm': {
      r.jx = Math.sin(t * 38) * 0.35;
      // pointing at the intruder; the other arm stays down
      r.armN = { a1: 1.2, a2: 1.42 };
      r.armF = { a1: 0.12, a2: 0.4 };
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
      // both hands on the cart handle while she works; when she talks or is stopped
      // the cart is parked behind her and her hands are free, so nothing pokes into the guard
      const handle = { x: 15.5, y: -51 };
      if (pose === 'talk' || pose === 'stop' || pose === 'alarm') {
        r.cartBehind = true;
      } else {
        r.lean = Math.max(r.lean, 0.1);
        const s2 = shoulderAt(r);
        r.armF = ik(s2, { x: handle.x + 0.5, y: handle.y }, UA, FA, 1);
        if (!r.nearBusy) r.armN = ik(s2, handle, UA, FA, 1);
      }
      void s;
    } else if (cover === 'newhire') {
      // folder carried at the side in the near hand; while that hand talks, the far hand holds it
      if (!r.nearBusy && pose !== 'walk' && pose !== 'climb') r.armN = { a1: 0.06, a2: 0.16 };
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
  if (/chair|stool/.test(s)) return 'mug';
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

function drawHead(ctx: CanvasRenderingContext2D, look: Look, r: Rig, t: number) {
  const skin = look.skin, hair = look.hair, fem = !!look.woman;
  // tied hair that sits behind the head goes first
  if (fem && look.cap === 'none') hairBehind(ctx, look);
  const P = headPoly(fem);
  polyPath(ctx, P);
  fillOL(ctx, skin, 1.3);
  // shade the back of the head and under the jaw
  const [backShade, jawShade, rim] = headShadePolys(fem);
  polyFill(ctx, backShade, tone(skin, -0.2));
  polyFill(ctx, jawShade, tone(skin, -0.2));
  ctx.globalAlpha = 0.5; polyFill(ctx, rim, RIM); ctx.globalAlpha = 1;
  ctx.fillStyle = tone(skin, 0.12);
  ctx.beginPath(); ctx.ellipse(4.0, -3.6, 1.9, 1.3, 0.3, 0, TAU); ctx.fill();
  polyPath(ctx, P); ctx.strokeStyle = OL; ctx.lineWidth = 1.3; ctx.stroke();
  // ear
  ctx.beginPath(); ctx.ellipse(-1.3, 0.6, 1.5, 2.2, 0.1, 0, TAU); fillOL(ctx, tone(skin, -0.08), 0.9);
  if (fem && look.hairdo !== 2) { ctx.fillStyle = '#e9dcae'; ctx.beginPath(); ctx.arc(-1.0, 3.2, 0.75, 0, TAU); ctx.fill(); }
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
  if (fem && r.eyes !== 'closed') {
    // lashes
    ctx.strokeStyle = OL; ctx.lineWidth = 0.7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(3.0, eyeY - 1.0); ctx.quadraticCurveTo(4.4, eyeY - 1.8, 5.5, eyeY - 1.0); ctx.lineTo(6.0, eyeY - 1.7); ctx.stroke();
  }
  const lift = r.eyes === 'wide' ? -0.6 : 0;
  ctx.strokeStyle = tone(hair, -0.25); ctx.lineCap = 'round';
  if (fem) {
    ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(2.6, -3.3 + lift); ctx.quadraticCurveTo(4.2, -4.4 + lift, 5.6, -3.6 + lift); ctx.stroke();
  } else {
    ctx.lineWidth = 0.95;
    ctx.beginPath(); ctx.moveTo(2.5, -3.5 + lift); ctx.lineTo(5.6, -3.3 + lift); ctx.stroke();
  }
  // nose shadow
  ctx.strokeStyle = tone(skin, -0.3); ctx.lineWidth = 0.6;
  ctx.beginPath();
  if (fem) { ctx.moveTo(5.9, 1.5); ctx.lineTo(6.4, 1.9); } else { ctx.moveTo(6.3, 1.6); ctx.lineTo(6.9, 2.1); }
  ctx.stroke();
  if (look.beard && !fem) {
    // short beard along the jaw and a moustache
    ctx.globalAlpha = 0.95;
    ctx.beginPath(); ctx.moveTo(-1.4, 0.6); ctx.lineTo(-0.4, 3.8); ctx.quadraticCurveTo(1.6, 7.1, 3.6, 7.15); ctx.quadraticCurveTo(6.1, 7.0, 6.05, 4.6);
    ctx.quadraticCurveTo(4.8, 5.4, 3.6, 5.2); ctx.quadraticCurveTo(1.4, 4.6, 0.4, 0.8); ctx.closePath();
    fillOL(ctx, hair, 0.7);
    ctx.beginPath(); ctx.moveTo(4.3, 3.3); ctx.quadraticCurveTo(5.6, 2.5, 6.6, 2.8); ctx.quadraticCurveTo(6.3, 3.7, 4.5, 3.8); ctx.closePath();
    fillOL(ctx, hair, 0.6);
    ctx.globalAlpha = 1;
  }
  // mouth
  if (r.mouth > 0.1) {
    ctx.fillStyle = '#3a1a1a';
    ctx.beginPath(); ctx.ellipse(fem ? 5.1 : 5.3, fem ? 4.1 : 4.3, 0.9, 0.35 + r.mouth * 0.75, 0, 0, TAU); ctx.fill();
  } else if (fem) {
    ctx.strokeStyle = '#a8434e'; ctx.lineWidth = 1.05; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(4.4, 4.1); ctx.quadraticCurveTo(5.2, 4.45, 5.85, 4.0); ctx.stroke();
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

/** Hair tied behind the head: ponytail or bun. */
function hairBehind(ctx: CanvasRenderingContext2D, look: Look) {
  const hair = look.hair;
  if (look.hairdo === 0) {
    ctx.beginPath(); ctx.moveTo(-5.0, -8.2);
    ctx.bezierCurveTo(-12.6, -9.4, -14.6, 0.4, -11.2, 10.4);
    ctx.bezierCurveTo(-10.4, 6.4, -10.8, 1.0, -9.6, -1.6);
    ctx.quadraticCurveTo(-8.4, -3.2, -6.4, -3.0);
    ctx.closePath(); fillOL(ctx, hair, 1.1);
    ctx.strokeStyle = tone(hair, 0.25); ctx.lineWidth = 0.8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-9.2, -6.6); ctx.quadraticCurveTo(-12.2, -1.6, -11.4, 6.4); ctx.stroke();
    // hair tie
    ctx.beginPath(); ctx.ellipse(-7.6, -5.6, 1.1, 1.7, 0.5, 0, TAU); fillOL(ctx, '#7c2e3c', 0.7);
  } else if (look.hairdo === 1) {
    ctx.beginPath(); ctx.arc(-7.4, -6.6, 4.1, 0, TAU); fillOL(ctx, hair, 1.1);
    ctx.strokeStyle = tone(hair, 0.25); ctx.lineWidth = 0.8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(-7.4, -6.6, 2.3, -2.6, 0.9); ctx.stroke();
  }
}

function napeHair(ctx: CanvasRenderingContext2D, hair: string) {
  ctx.beginPath(); ctx.moveTo(-6.8, -3.5); ctx.quadraticCurveTo(-7.4, 1.5, -5.2, 3.6); ctx.lineTo(-2.6, 0.6); ctx.lineTo(-2.8, -3.5); ctx.closePath();
  fillOL(ctx, hair, 0.9);
}

function drawHair(ctx: CanvasRenderingContext2D, look: Look) {
  const hair = look.hair;
  const hi = () => { ctx.fillStyle = tone(hair, 0.2); ctx.beginPath(); ctx.ellipse(0.5, -7.2, 3.4, 0.9, -0.1, 0, TAU); ctx.fill(); };
  switch (look.cap) {
    case 'beanie': {
      const col = look.kind === 'guard' ? '#1d1f25' : '#2a3140';
      if (look.kind === 'guard') napeHair(ctx, hair);
      ctx.beginPath(); ctx.moveTo(-7.1, -2.4); ctx.bezierCurveTo(-8, -11.5, 6.8, -12.6, 6.6, -3.2); ctx.closePath();
      fillOL(ctx, col, 1.2);
      ctx.beginPath(); ctx.roundRect(-7.5, -4.6, 14.4, 2.8, 1.2); fillOL(ctx, tone(col, 0.12), 1);
      ctx.strokeStyle = tone(col, -0.3); ctx.lineWidth = 0.5;
      ctx.beginPath(); for (let x = -5.5; x < 6; x += 1.8) { ctx.moveTo(x, -4.3); ctx.lineTo(x, -2.1); } ctx.stroke();
      break;
    }
    case 'ball': {
      // plain black baseball cap: round crown, short curved brim
      napeHair(ctx, hair);
      const col = '#202329';
      ctx.beginPath(); ctx.moveTo(-7.3, -2.9); ctx.bezierCurveTo(-7.9, -12.2, 6.7, -12.9, 6.6, -4.3); ctx.closePath();
      fillOL(ctx, col, 1.2);
      ctx.strokeStyle = tone(col, 0.25); ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.moveTo(-0.6, -10.0); ctx.quadraticCurveTo(1.6, -7.4, 1.4, -4.2); ctx.stroke();
      ctx.fillStyle = tone(col, 0.25); ctx.beginPath(); ctx.arc(-0.7, -10.1, 0.6, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(4.4, -4.9); ctx.quadraticCurveTo(9.8, -5.6, 11.8, -3.4); ctx.lineTo(11.0, -2.6); ctx.quadraticCurveTo(8.4, -3.6, 4.8, -3.4); ctx.closePath();
      fillOL(ctx, '#15171b', 1);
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
        break;
      }
      if (look.woman) {
        if (look.hairdo === 2) {
          // chin length bob with a side fringe, covering the ear
          // shoulder length, tucked behind the ear, a side swept fringe
          ctx.beginPath(); ctx.moveTo(-8.6, 9.6);
          ctx.bezierCurveTo(-10.2, 2.0, -9.6, -9.6, -0.6, -9.4);
          ctx.bezierCurveTo(5.0, -9.4, 7.6, -6.4, 6.8, -2.8);
          ctx.quadraticCurveTo(5.4, -4.6, 3.0, -4.9);
          ctx.quadraticCurveTo(0.4, -4.8, -0.6, -2.6);
          ctx.quadraticCurveTo(-3.4, -1.0, -3.0, 3.2);
          ctx.quadraticCurveTo(-2.4, 7.4, -1.6, 9.8);
          ctx.quadraticCurveTo(-5.0, 11.0, -8.6, 9.6);
          ctx.closePath(); fillOL(ctx, hair, 1.1);
          ctx.strokeStyle = tone(hair, 0.22); ctx.lineWidth = 0.7; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(-1.6, -8.4); ctx.quadraticCurveTo(-7.4, -6.4, -7.2, 6.8); ctx.moveTo(-3.6, -6.4); ctx.quadraticCurveTo(-5.4, 0, -4.4, 7.6); ctx.stroke();
          hi();
        } else {
          // swept back to the tie: hairline above the ear, nape bare
          ctx.beginPath(); ctx.moveTo(-6.6, 0.8);
          ctx.bezierCurveTo(-8.4, -3.4, -7.6, -9.0, -0.6, -8.9);
          ctx.bezierCurveTo(4.5, -9.0, 7.0, -6.6, 6.6, -3.0);
          ctx.quadraticCurveTo(5.0, -4.6, 3.0, -4.8);
          ctx.quadraticCurveTo(0.4, -4.8, -1.4, -2.4);
          ctx.lineTo(-2.9, 0.0);
          ctx.quadraticCurveTo(-4.6, 1.4, -6.6, 0.8);
          ctx.closePath(); fillOL(ctx, hair, 1.1);
          ctx.strokeStyle = tone(hair, -0.3); ctx.lineWidth = 0.55; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(4.8, -6.6); ctx.quadraticCurveTo(0, -7.6, -5.6, -5.4); ctx.moveTo(3.4, -5.4); ctx.quadraticCurveTo(-1, -5.8, -5.4, -3.2); ctx.stroke();
          hi();
        }
        break;
      }
      switch (look.hairdo ?? 0) {
        case 1: // buzz cut
          ctx.beginPath(); ctx.moveTo(-5.6, 2.6);
          ctx.bezierCurveTo(-7.9, -1, -7.3, -8.1, -0.6, -8.05); ctx.bezierCurveTo(4, -8.1, 6.6, -6.0, 6.4, -3.5);
          ctx.quadraticCurveTo(4, -4.7, 1.4, -4.3); ctx.quadraticCurveTo(-0.6, -3.4, -1.6, -1.4); ctx.lineTo(-2.4, 1.2); ctx.closePath();
          ctx.globalAlpha = 0.9; fillOL(ctx, hair, 0.8); ctx.globalAlpha = 1;
          break;
        case 2: // receding, hair at the sides only
          ctx.beginPath(); ctx.moveTo(-6, 3.6); ctx.quadraticCurveTo(-7.9, -1.5, -5.8, -5.2); ctx.quadraticCurveTo(-4, -4.6, -2.2, -3.4); ctx.lineTo(-2.4, 2.4); ctx.closePath();
          fillOL(ctx, hair, 0.9);
          ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.beginPath(); ctx.ellipse(0.8, -6.4, 3.3, 0.9, -0.1, 0, TAU); ctx.fill();
          break;
        case 3: { // high top
          ctx.beginPath(); ctx.moveTo(-5.9, 3.0);
          ctx.bezierCurveTo(-8.8, -1.5, -8.8, -12.2, -0.8, -12.3); ctx.bezierCurveTo(5.6, -12.5, 7.2, -8.8, 6.7, -3.6);
          ctx.quadraticCurveTo(4, -4.9, 1.4, -4.4); ctx.quadraticCurveTo(-0.6, -3.4, -1.6, -1.4); ctx.lineTo(-2.4, 1.6); ctx.closePath();
          fillOL(ctx, hair, 1.1);
          ctx.fillStyle = tone(hair, 0.16);
          for (const [x, y] of [[-4, -9], [-1, -10.4], [2.4, -10], [4.6, -8], [-5.6, -5.6], [-2.2, -7.2], [1.2, -7.6], [4, -5.6]]) { ctx.beginPath(); ctx.arc(x, y, 0.55, 0, TAU); ctx.fill(); }
          break;
        }
        case 4: // side part with a lifted front
          ctx.beginPath(); ctx.moveTo(-5.7, 3.2);
          ctx.bezierCurveTo(-8.2, -1, -7.8, -9.4, -1, -9.6); ctx.bezierCurveTo(4.6, -10.4, 8.1, -8.4, 7.2, -4.2);
          ctx.quadraticCurveTo(5.6, -5.6, 3.2, -5.0); ctx.quadraticCurveTo(0.2, -4.2, -1.6, -1.6); ctx.lineTo(-2.4, 1.6); ctx.closePath();
          fillOL(ctx, hair, 1.1);
          ctx.strokeStyle = tone(hair, -0.35); ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(-2.4, -9.2); ctx.quadraticCurveTo(2, -9.6, 5.6, -7.2); ctx.stroke();
          ctx.fillStyle = tone(hair, 0.2); ctx.beginPath(); ctx.ellipse(2.2, -8.4, 3, 0.8, 0.1, 0, TAU); ctx.fill();
          break;
        default:
          ctx.beginPath();
          ctx.moveTo(-5.7, 3.2);
          ctx.bezierCurveTo(-8.1, -1, -7.4, -8.6, -0.6, -8.5);
          ctx.bezierCurveTo(4.2, -8.6, 7, -6.2, 6.6, -3.3);
          ctx.quadraticCurveTo(4, -5.3, 1.4, -4.6);
          ctx.quadraticCurveTo(-0.6, -3.6, -1.6, -1.6);
          ctx.lineTo(-2.4, 1.6);
          ctx.closePath();
          fillOL(ctx, hair, 1.1);
          hi();
      }
    }
  }
}

// ---------- torso ----------

function polyPath(ctx: CanvasRenderingContext2D, P: Poly) {
  ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y);
  for (let i = 1; i < P.length; i++) ctx.lineTo(P[i].x, P[i].y);
  ctx.closePath();
}

interface Palette { top: string; legs: string; shoes: string; hands: string }

function palette(look: Look): Palette {
  const cover = look.kind === 'player' ? look.cover : undefined;
  if (look.kind === 'guard') {
    const legs = look.deep ? tone(look.body, -0.3) : look.outfit === 'blazer' ? '#2b2e36' : '#25282f';
    return { top: look.body, legs, shoes: '#111318', hands: look.skin };
  }
  if (look.kind === 'chief') return { top: look.body, legs: '#2a2a31', shoes: '#1a1410', hands: look.skin };
  if (cover === 'cleaner') return { top: look.body, legs: tone(look.body, -0.06), shoes: '#1d2024', hands: '#e2be35' };
  if (cover === 'tech') return { top: look.body, legs: '#2b3038', shoes: '#3a2a1c', hands: look.skin };
  // new hire: chinos and brown shoes
  return { top: look.body, legs: '#a8885a', shoes: '#4a2f1f', hands: look.skin };
}

function drawTorso(ctx: CanvasRenderingContext2D, look: Look, pal: Palette, tb: number, tf: number, belly: number, t: number) {
  const top = pal.top;
  const cover = look.kind === 'player' ? look.cover : undefined;
  // neck
  ctx.beginPath(); ctx.roundRect(-1.6, -38, 4.8, 6, 1.5); fillOL(ctx, tone(look.skin, -0.12), 1);
  const poly = torsoPoly(tb, tf, belly, !!look.woman);
  polyPath(ctx, poly);
  fillOL(ctx, top, 1.4);
  // shade the back, light the chest
  polyFill(ctx, clipHalf(poly, p => -tb + 3.2 - p.x - (p.y + 16) * 0.02), tone(top, -0.22));
  ctx.fillStyle = tone(top, 0.1);
  ctx.beginPath(); ctx.moveTo(tf - 2.5, -33); ctx.quadraticCurveTo(tf + 1, -28, tf + 0.6, -20); ctx.lineTo(tf - 1.6, -21); ctx.quadraticCurveTo(tf - 1.2, -28, tf - 4, -32.5); ctx.fill();
  // waist: belt and trousers
  if (look.kind === 'guard') guardBody(ctx, look, pal, poly, tb, tf, belly, t);
  else polyFill(ctx, band(poly, -3, (-3) + (8)), pal.legs);
  if (look.kind === 'guard') {
    // drawn in guardBody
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
    // new hire: light blue shirt, no jacket, tucked into chinos with a brown belt
    ctx.strokeStyle = tone(top, -0.3); ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(tf - 1.2, -32.5); ctx.lineTo(tf - 0.9 + belly * 0.5, -5.4); ctx.stroke();
    ctx.fillStyle = '#f4f7fa';
    for (const y of [-29, -23.5, -18, -12.5]) { ctx.beginPath(); ctx.arc(tf - 0.4, y, 0.45, 0, TAU); ctx.fill(); }
    // chest pocket with a pen
    ctx.strokeStyle = tone(top, -0.28); ctx.lineWidth = 0.5; ctx.strokeRect(tf - 6.2, -26.4, 3.6, 3.8);
    ctx.fillStyle = '#2a3a6a'; ctx.fillRect(tf - 5.6, -28, 0.8, 2.4);
    // soft shirt folds at the tuck
    ctx.strokeStyle = tone(top, -0.18); ctx.beginPath(); ctx.moveTo(-1, -8); ctx.quadraticCurveTo(1, -6.6, 3, -7.6); ctx.stroke();
    polyFill(ctx, band(poly, -5.4, -2.9), '#5a3a22');
    ctx.fillStyle = '#c9a24a'; ctx.fillRect(tf - 2.6, -5.1, 1.8, 1.9);
  }
  // cool moonlight rim on the back, warm lamp light across the shoulders
  ctx.globalAlpha = 0.55; polyFill(ctx, clipHalf(poly, p => -tb + 1.4 - p.x - (p.y + 16) * 0.02), RIM); ctx.globalAlpha = 1;
  polyFill(ctx, band(clipHalf(poly, p => p.x + tb - 1.5), -34.5, -31.6), tone(top, 0.2));
  polyPath(ctx, poly); ctx.strokeStyle = OL; ctx.lineWidth = 1.4; ctx.stroke();
  // collar
  if (look.kind === 'guard') {
    guardOver(ctx, look, pal, tf, belly);
  } else if (cover === 'newhire') {
    // open shirt collar
    ctx.beginPath(); ctx.moveTo(-2.4, -35.2); ctx.lineTo(1.6, -34.4); ctx.lineTo(0.6, -31.8); ctx.closePath(); fillOL(ctx, tone(top, 0.12), 0.6);
    ctx.beginPath(); ctx.moveTo(1.4, -34.8); ctx.lineTo(4.8, -34.4); ctx.lineTo(4.2, -31.2); ctx.closePath(); fillOL(ctx, tone(top, 0.16), 0.6);
  } else if (cover === 'tech') {
    ctx.beginPath(); ctx.moveTo(-2, -34.6); ctx.lineTo(4, -34.4); ctx.lineTo(4.4, -31.4); ctx.lineTo(0, -32.6); ctx.closePath();
    fillOL(ctx, tone(top, -0.12), 0.8);
  }
}

// ---------- guard uniforms: building security staff, not police ----------
// blazer: navy or maroon blazer over a white shirt, a plain tie or an open collar, ID on a small lanyard.
// fleece: zip fleece (navy, maroon or slate) with a small round company logo on the chest, ID on a lanyard.
// deep guards are the shift supervisors: light grey blazer, white shirt and tie, an amber supervisor lanyard.
// No patches, no duty belts, no earpieces, no printed SECURITY.

const SHIRT = '#ebe9e3';
/** 1 or -1: the current character's facing, so printed text is never mirrored. */
let textFlip: 1 | -1 = 1;

function guardBody(ctx: CanvasRenderingContext2D, look: Look, pal: Palette, poly: Poly, tb: number, tf: number, belly: number, t: number) {
  const top = pal.top, o = look.outfit === 'blazer' || look.deep ? 'blazer' : 'fleece', fem = !!look.woman;
  const tie = !fem && (look.deep || !!look.tie);
  const fe = tf + belly * 0.6; // front edge near the waist
  void t; void tb;
  ctx.save();
  polyPath(ctx, poly); ctx.clip();
  if (o === 'blazer') {
    // trousers below a longer jacket hem
    polyFill(ctx, band(poly, -1.4, 6), pal.legs);
    // shirt showing in the jacket's V
    const vy = fem ? -21 : tie ? -18.4 : -20;
    ctx.fillStyle = SHIRT;
    ctx.beginPath(); ctx.moveTo(tf - 3.4, -34.6); ctx.lineTo(tf + 6, -34.6); ctx.lineTo(tf + 6, vy); ctx.lineTo(tf + 0.2, vy); ctx.closePath(); ctx.fill();
    if (tie) {
      ctx.fillStyle = look.trim;
      ctx.beginPath(); ctx.moveTo(tf - 0.7, -32.6); ctx.lineTo(tf + 0.6, -32.6); ctx.lineTo(tf + 1.0, -20.4); ctx.lineTo(tf + 0.1, -18.8); ctx.lineTo(tf - 0.6, -20.4); ctx.closePath(); ctx.fill();
    } else {
      // open collar: a little skin at the throat
      ctx.fillStyle = tone(look.skin, -0.08);
      ctx.beginPath(); ctx.moveTo(tf - 2.4, -34.4); ctx.lineTo(tf + 1.4, -34.4); ctx.lineTo(tf - 0.2, -30.2); ctx.closePath(); ctx.fill();
    }
    // lapel and the closed front, one button, a pocket flap
    ctx.strokeStyle = tone(top, -0.45); ctx.lineWidth = 0.7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(tf - 3.6, -34.4); ctx.lineTo(tf - 0.2, vy); ctx.lineTo(fe - 0.8, -1.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tf - 7.5, -9); ctx.lineTo(tf - 2.8, -9); ctx.stroke();
    ctx.fillStyle = tone(top, -0.5); ctx.beginPath(); ctx.arc(tf - 0.9, -14.6, 0.6, 0, TAU); ctx.fill();
    // lapel sheen
    ctx.strokeStyle = tone(top, 0.22); ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(tf - 4.4, -33.6); ctx.lineTo(tf - 1.4, vy + 1); ctx.stroke();
  } else {
    // zip fleece: ribbed hem, zip, a small round logo on the chest
    polyFill(ctx, band(poly, -3, 6), pal.legs);
    polyFill(ctx, band(poly, -5.2, -3), tone(top, -0.22));
    ctx.strokeStyle = tone(top, -0.38); ctx.lineWidth = 0.35;
    ctx.beginPath(); for (let x = -tb - 2; x < fe + 2; x += 1.3) { ctx.moveTo(x, -5.1); ctx.lineTo(x, -3.1); } ctx.stroke();
    ctx.strokeStyle = '#9aa2ac'; ctx.lineWidth = 0.55;
    ctx.beginPath(); ctx.moveTo(tf - 0.7, -34); ctx.lineTo(fe - 0.6, -5.2); ctx.stroke();
    // soft fleece texture: a couple of fold lines
    ctx.strokeStyle = tone(top, -0.18); ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(-2, -14); ctx.quadraticCurveTo(1, -12.4, 3.6, -13.6); ctx.moveTo(-3, -22); ctx.quadraticCurveTo(-0.5, -20.6, 2, -21.4); ctx.stroke();
    // logo: a small gold ring with a dot (the building's mark), embroidered
    const lx = tf - 4.6, ly = -26;
    ctx.strokeStyle = '#d8b25a'; ctx.lineWidth = 0.55;
    ctx.beginPath(); ctx.arc(lx, ly, 1.25, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#d8b25a'; ctx.beginPath(); ctx.arc(lx, ly, 0.45, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/** Collar, ID and lanyard, over the torso outline. */
function guardOver(ctx: CanvasRenderingContext2D, look: Look, pal: Palette, tf: number, belly: number) {
  const top = pal.top, o = look.outfit === 'blazer' || look.deep ? 'blazer' : 'fleece';
  void belly;
  if (o === 'blazer') {
    // shirt collar points
    ctx.beginPath(); ctx.moveTo(1.4, -35); ctx.lineTo(4.6, -34.6); ctx.lineTo(4.8, -32.4); ctx.closePath(); fillOL(ctx, SHIRT, 0.6);
    // jacket collar behind the neck
    ctx.beginPath(); ctx.moveTo(-2.6, -35); ctx.lineTo(1.2, -34.8); ctx.lineTo(0.2, -32.6); ctx.lineTo(-2.4, -33); ctx.closePath(); fillOL(ctx, tone(top, 0.08), 0.7);
  } else {
    // stand up collar with the zip pull
    ctx.beginPath(); ctx.roundRect(-2.2, -37, 6.8, 3.8, 1); fillOL(ctx, tone(top, 0.1), 0.8);
    ctx.fillStyle = '#c4c9cf'; ctx.fillRect(tf - 2.4, -34.2, 0.8, 2.2);
  }
  if (look.deep) {
    // supervisor: amber lanyard and a larger card
    ctx.strokeStyle = '#e6a832'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-1.6, -34.4); ctx.quadraticCurveTo(tf - 4.6, -25, tf - 2.4, -19.6); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(tf - 4.8, -19.8, 5.2, 6.6, 0.6); fillOL(ctx, '#f4f2ea', 0.8);
    ctx.fillStyle = '#e6a832'; ctx.fillRect(tf - 4.4, -19.4, 4.4, 1.8);
    ctx.fillStyle = '#8a93a0'; ctx.fillRect(tf - 4.2, -16.8, 1.7, 2.1); ctx.fillRect(tf - 2.1, -16.6, 1.8, 0.6); ctx.fillRect(tf - 2.1, -15.4, 1.8, 0.6);
  } else {
    // a small staff ID on a thin grey lanyard
    ctx.strokeStyle = '#8f98a6'; ctx.lineWidth = 0.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-1.4, -34.2); ctx.quadraticCurveTo(tf - 4.6, -26, tf - 3, -21.4); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(tf - 4.8, -21.6, 3.6, 4.6, 0.4); fillOL(ctx, '#f1f0ea', 0.6);
    ctx.fillStyle = '#5b7fa8'; ctx.fillRect(tf - 4.5, -21.3, 3.0, 1.0);
    ctx.fillStyle = '#8a93a0'; ctx.fillRect(tf - 4.4, -19.8, 1.3, 1.5);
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

/** The new hire's bright VISITOR lanyard and card, drawn over the folder arm so it always reads. */
function visitorBadge(ctx: CanvasRenderingContext2D, look: Look, tf: number) {
    ctx.strokeStyle = OL; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-1.6, -34); ctx.quadraticCurveTo(tf - 5, -25, tf - 2.4, -19.4); ctx.stroke();
    ctx.strokeStyle = look.trim; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.beginPath(); ctx.roundRect(tf - 5.2, -19.8, 5.8, 7.2, 0.7); fillOL(ctx, '#fbfaf5', 0.8);
    ctx.fillStyle = look.trim; ctx.fillRect(tf - 4.8, -19.4, 5, 2.4);
    ctx.fillStyle = '#20242c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.save(); ctx.translate(tf - 2.3, -18.2); ctx.scale(textFlip, 1);
    ctx.font = `700 1.55px 'Barlow Semi Condensed', sans-serif`; ctx.fillText('VISITOR', 0, 0.05, 4.6);
    ctx.restore();
    ctx.fillStyle = '#8a93a0'; ctx.fillRect(tf - 4.4, -16, 1.7, 2.1); ctx.fillRect(tf - 2.2, -15.8, 2.2, 0.6); ctx.fillRect(tf - 2.2, -14.6, 1.6, 0.6);
}

function drawFolder(ctx: CanvasRenderingContext2D, p: V) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(-0.12);
  ctx.beginPath(); ctx.roundRect(-3.2, -6, 8.4, 12, 0.7); fillOL(ctx, '#d8b468', 1.1);
  ctx.fillStyle = '#f1efe8'; ctx.fillRect(4.4, -5.3, 0.8, 10.4);
  ctx.fillStyle = '#b8924a'; ctx.fillRect(-3.2, -6, 3.4, 1.4);
  ctx.fillStyle = '#ff8a1f'; ctx.fillRect(-2.2, -2.6, 4.4, 1.6);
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
  look: Look, pose: Pose, t: number, facing: 1 | -1, opts?: { bag?: boolean },
): void {
  const k = (heightPx * (look.height || 1)) / 100;
  textFlip = facing;
  const seed = seedOf(look);
  const r = buildRig(look, pose, t, seed);
  const b = Math.max(0, Math.min(1, look.build));
  const pal = palette(look);
  const cover = look.kind === 'player' ? look.cover : undefined;
  const chief = look.kind === 'chief';
  const fem = !!look.woman;
  // women: slimmer shoulders and limbs, no belly
  const tb = fem ? 6.1 + 1.4 * b : 7.0 + 3.0 * b + (chief ? 1.2 : 0), tf = fem ? 5.6 + 1.2 * b : 6.4 + 2.6 * b;
  const belly = chief ? 7.5 : fem ? 0 : 3.6 * b * b;
  const legW = fem ? 7.0 + 1.6 * b : 7.8 + 3.0 * b + (chief ? 1 : 0), armW = fem ? 5.3 + 1.2 * b : 6.3 + 2.3 * b + (chief ? 0.8 : 0);
  const cuffs = look.kind === 'guard' && (look.outfit === 'blazer' || !!look.deep);
  const knit = look.kind === 'guard' && !cuffs;   // fleece: ribbed cuff in the jacket colour
  const rolled = cover === 'newhire';             // shirt sleeves rolled to the elbow
  const bag = !!opts?.bag;

  ctx.save();
  ctx.translate(x, footY);
  // ground shadow (not mirrored, no lean)
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  const shX = cover === 'cleaner' ? (r.cartBehind ? -14 : 16) : r.seated ? 4 : 1;
  ctx.beginPath(); ctx.ellipse(facing * shX * k, 0, (cover === 'cleaner' ? 38 : 15 + 4 * b) * k, 3.2 * k, 0, 0, TAU); ctx.fill();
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
  if (cover === 'cleaner') {
    if (r.cartBehind) { ctx.save(); ctx.scale(-1, 1); ctx.translate(-5, 0); drawCart(ctx, t, false); ctx.restore(); }
    else drawCart(ctx, t, pose === 'walk');
  }

  // far arm (behind the body)
  const farTop = tone(pal.top, -0.25);
  const wF = wristOf(r.armF, sF);
  {
    const eF = elbowOf(r.armF, sF);
    if (rolled) rolledArm(ctx, sF, eF, wF, r.armF.a2, armW, farTop, tone(look.skin, -0.18));
    else limb(ctx, [sF, eF, wF], armW, farTop);
    if (rolled && r.nearBusy) drawFolder(ctx, add(wF, { x: 0.6, y: 5.5 }));
    if (cuffs) sleeveBand(ctx, add(eF, dirv(r.armF.a2, FA - 1.4)), r.armF.a2, armW, tone(SHIRT, -0.18));
    else if (knit) sleeveBand(ctx, add(eF, dirv(r.armF.a2, FA - 1.6)), r.armF.a2, armW + 0.4, tone(pal.top, -0.3));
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
  if (cover === 'newhire') visitorBadge(ctx, look, tf);
  if (bag) duffel(ctx, tb, tf);
  if (look.kind === 'guard' && look.deep) {
    const kind = itemKind(look.item);
    if (kind === 'whistle') {
      ctx.strokeStyle = '#9aa2ab'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(-1, -33.5); ctx.quadraticCurveTo(tf - 6, -22, tf - 5, -12); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(tf - 6.4, -12.6, 4.4, 2.2, 1); fillOL(ctx, '#c4cad1', 0.6);
    } else if (kind === 'earbuds') {
      ctx.strokeStyle = '#e8ebee'; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(-3, -34); ctx.quadraticCurveTo(2, -29, tf - 0.5, -33); ctx.stroke();
      ctx.beginPath(); ctx.arc(tf - 0.6, -32.4, 1.2, 0, TAU); fillOL(ctx, '#f2f4f6', 0.6);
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
  if (cover === 'tech') drawToolbox(ctx, r.nearBusy ? add(wF, { x: 0, y: 2.5 }) : add(wN, { x: 0, y: 2.5 }));
  // sleeve details
  const eN = elbowOf(r.armN, sN);
  if (rolled) rolledArm(ctx, sN, eN, wN, r.armN.a2, armW, sleeve, look.skin);
  else limb(ctx, [sN, eN, wN], armW, sleeve, sleeveHi);
  if (rolled && !r.nearBusy) drawFolder(ctx, add(wN, { x: 0.8, y: 5.5 }));
  if (cuffs) {
    sleeveBand(ctx, add(eN, dirv(r.armN.a2, FA - 1.4)), r.armN.a2, armW, SHIRT);
  } else if (knit) {
    sleeveBand(ctx, add(eN, dirv(r.armN.a2, FA - 1.6)), r.armN.a2, armW + 0.4, tone(pal.top, -0.25));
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
  hand(ctx, wN, r.handN ?? r.armN.a2, pal.hands, r.palmN);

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

/** Shirt sleeve rolled to just past the elbow: bare forearm, a folded cuff. */
function rolledArm(ctx: CanvasRenderingContext2D, s: V, e: V, w: V, a2: number, armW: number, shirt: string, skin: string) {
  limb(ctx, [s, e, w], armW - 0.9, skin, tone(skin, 0.12));
  const e2 = add(e, dirv(a2, 1.6));
  limb(ctx, [s, e, e2], armW + 0.3, shirt, tone(shirt, 0.18));
  ctx.save(); ctx.translate(e2.x, e2.y); ctx.rotate(-a2);
  ctx.beginPath(); ctx.roundRect(-(armW + 1.2) / 2, -1.6, armW + 1.2, 2.6, 0.9); fillOL(ctx, tone(shirt, 0.12), 0.7);
  ctx.restore();
}

/** Loot duffel slung across the body: strap over the chest, the bag at the back hip, a gold bar peeking out. */
function duffel(ctx: CanvasRenderingContext2D, tb: number, tf: number) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = OL; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(tf - 2, -33.5); ctx.quadraticCurveTo(tf - 4, -18, -tb + 1, -6); ctx.stroke();
  ctx.strokeStyle = '#3a4150'; ctx.lineWidth = 1.5; ctx.stroke();
  const cx = -tb - 3, cy = -4;
  ctx.beginPath(); ctx.roundRect(cx - 10, cy - 7, 20, 13, 5.5); fillOL(ctx, '#1d222c', 1.3);
  ctx.fillStyle = '#2b3240'; ctx.beginPath(); ctx.roundRect(cx - 8.6, cy - 5.6, 17.2, 3, 1.5); ctx.fill();
  // zip with a gold bar and a cash bundle showing
  ctx.save(); ctx.translate(cx + 1, cy - 7.2); ctx.rotate(-0.12);
  ctx.beginPath(); ctx.moveTo(-6, 1); ctx.lineTo(-4.8, -1.8); ctx.lineTo(1.6, -1.8); ctx.lineTo(2.8, 1); ctx.closePath(); fillOL(ctx, '#e8b93a', 0.8);
  ctx.fillStyle = '#fff0b0'; ctx.fillRect(-4, -1.2, 4.6, 0.6);
  ctx.beginPath(); ctx.roundRect(3.2, -1.6, 4.4, 2.8, 0.4); fillOL(ctx, '#4f8a5a', 0.7);
  ctx.fillStyle = '#e6e0c8'; ctx.fillRect(4.9, -1.6, 0.9, 2.8);
  ctx.restore();
  ctx.strokeStyle = '#8d95a3'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(cx - 8, cy - 5.6); ctx.lineTo(cx + 8, cy - 5.6); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.beginPath(); ctx.roundRect(cx - 7, cy - 2, 14, 1.4, 0.7); ctx.fill();
  ctx.restore();
}

function sleeveBand(ctx: CanvasRenderingContext2D, p: V, ang: number, w: number, col: string) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(-ang);
  ctx.beginPath(); ctx.roundRect(-w / 2 + 0.2, -0.6, w - 0.4, 1.5, 0.4); ctx.fillStyle = col; ctx.fill();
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
// building security staff, not police: navy or maroon blazers, navy, maroon or slate zip fleeces
const BLAZERS = ['#1f2c4c', '#243560', '#1c2744', '#5a2232', '#4c1d2b'];
const FLEECES = ['#23314f', '#4f2231', '#3e4756', '#2b3b5e', '#47505e'];
const TIES = ['#7a2433', '#1b2236', '#3c4a63', '#5c4a2a', '#2f3b55'];
const SUPERVISOR = ['#6c717a', '#767a83', '#62666f'];

/** A stable look for a guard from its id: outfit, build, height, skin, hair and hairstyle all vary. */
export function guardLook(g: { id: string; deep?: boolean; item?: string; woman?: boolean }): Look {
  let h = 17;
  for (let i = 0; i < g.id.length; i++) h = (h * 131 + g.id.charCodeAt(i)) >>> 0;
  const r = (n: number) => { h = (h * 1103515245 + 12345) >>> 0; return (h >>> 8) % n; };
  const pick = <T,>(a: T[]) => a[r(a.length)];
  const woman = !!g.woman, deep = !!g.deep;
  const roll = r(100);
  const outfit: Look['outfit'] = deep ? 'blazer' : roll < 55 ? 'blazer' : 'fleece';
  const body = deep ? pick(SUPERVISOR) : outfit === 'blazer' ? pick(BLAZERS) : pick(FLEECES);
  const skin = pick(SKINS);
  const DARK = ['#1b1512', '#2e211a', '#4a3324', '#24201c', '#6b4a2e'];
  let hair = woman ? pick([...DARK, '#7a3b22', '#1b1512']) : r(10) === 0 ? pick(['#8c8c8c', '#c9c4bc']) : pick(DARK);
  const hairdo = woman ? r(3) : [0, 0, 1, 1, 2, 3, 3, 4, 4, 0][r(10)];
  // receding hair goes grey more often than not
  if (!woman && hairdo === 2 && r(2) === 0) hair = pick(['#8c8c8c', '#c9c4bc']);
  // a high top in a light brown reads as a helmet: keep it dark
  if (!woman && hairdo === 3) hair = pick(['#1b1512', '#24201c', '#2e211a']);
  r(100); // keep the random stream stable for the fields below
  const cap: Look['cap'] = 'none';
  const tie = !woman && (deep || r(100) < 50);
  return {
    kind: 'guard', skin, hair, body, trim: pick(TIES), cap, tie,
    build: woman ? r(60) / 100 : r(100) / 100,
    height: woman ? 0.92 + r(9) / 100 : 0.95 + r(13) / 100,
    deep, item: g.item, woman, outfit, hairdo, beard: !woman && r(100) < 30,
  };
}

/** The three player covers. */
export function playerLook(cover: 'cleaner' | 'tech' | 'newhire', skin = '#c98d62', hair = '#1b1512', woman = true): Look {
  // The cleaner is tonight's booked cleaner: a woman with her hair in a bun, or a man with short hair.
  // Same teal tunic, gloves and cart either way.
  if (cover === 'cleaner')
    return woman
      ? { kind: 'player', cover, skin, hair, body: '#1f7f7a', trim: '#16524f', cap: 'none', build: 0.3, height: 0.96, woman: true, hairdo: 1 }
      : { kind: 'player', cover, skin, hair, body: '#1f7f7a', trim: '#16524f', cap: 'none', build: 0.45, height: 1.0, woman: false, hairdo: 0 };
  if (cover === 'tech') return { kind: 'player', cover, skin, hair, body: '#e0651f', trim: '#d7dde2', cap: 'hardhat', build: 0.5, height: 1.0 };
  // Jordan, the new hire: light blue shirt, sleeves rolled, chinos, an orange VISITOR lanyard and a folder
  return { kind: 'player', cover, skin, hair, body: '#a9cbe8', trim: '#ff8a1f', cap: 'none', build: 0.25, height: 1.0, hairdo: 4 };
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
  if (!k) { k = [look.kind, look.skin, look.hair, look.body, look.trim, look.cap, look.build, look.height, look.cover ?? '', look.deep ? 1 : 0, look.item ?? '', look.woman ? 1 : 0, look.outfit ?? '', look.hairdo ?? '', look.beard ? 1 : 0, look.tie ? 1 : 0].join('|'); lookKeys.set(look, k); }
  return k;
}
