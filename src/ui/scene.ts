// The tower at 3 am: a side cutaway drawn on canvas. A pure renderer. Every position,
// pose, bubble and trail arrives in a ViewState each frame; nothing here changes the game.
import '@fontsource/anton/400.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import '@fontsource/barlow-semi-condensed/600-italic.css';
import '@fontsource/share-tech-mono/400.css';
import * as E from '../engine/index.ts';
import type { ViewState, SceneAPI, SceneHit, ActorView, BubbleView, BubbleKind, Floor } from './view.ts';
import { drawCharacter, characterBox, tone, spriteFrame, lookKey } from './characters.ts';

// ---------- palette and fonts ----------

const NAVY = '#0E1424', LAMP = '#FFB347', RADIO = '#39FF88', ALARM = '#FF3B3B', SHARP = '#b38cff';
const OL = '#080b14';
const MONO = "'Share Tech Mono', monospace";
const SPEECH = "'Barlow Semi Condensed', sans-serif";
const TITLE = "Anton, 'Barlow Semi Condensed', sans-serif";

// ---------- building geometry (world units) ----------

const RW = 300;            // room width
const FH = 240;            // floor to floor
const SLAB = 18;
const INNER = FH - SLAB;   // room interior height
const WALL = 26;           // outer wall thickness
const CH = 158;            // standing character height
const BW = RW * 5;
const X0 = -330, X1 = 1830, Y0 = -215, Y1 = 830; // cached world rectangle
const floorY = (f: number) => (4 - f) * FH;        // floor surface line (front edge)
const footY = (f: number) => floorY(f) - 7;
const ceilY = (f: number) => floorY(f) - INNER;
const ROOM_KIND: Record<string, string> = {
  'f1-lobby': 'lobby', 'f1-desk': 'desk', 'f1-hall': 'hall1', 'f1-mail': 'mail', 'f1-elevator': 'elevator',
  'f2-break': 'break', 'f2-hall': 'hall2', 'f2-server': 'server', 'f2-office': 'office', 'f2-supply': 'supply',
  'f3-hall': 'hall3', 'f3-chief': 'chief', 'f3-vault': 'vault', 'f3-archive': 'archive', 'f3-stairs': 'stairs',
};
const WALLS: Record<string, string> = {
  lobby: '#2a3550', desk: '#243049', hall1: '#2a3148', mail: '#36302b', elevator: '#2b323f',
  break: '#27393a', hall2: '#2b3148', server: '#1a2131', office: '#29324a', supply: '#322d27',
  hall3: '#2e2a40', chief: '#3a2820', vault: '#262d37', archive: '#302b24', stairs: '#2a2f37',
};
const FLOORS: Record<string, string> = {
  lobby: '#4a4f5c', desk: '#2f3542', hall1: '#363c4a', mail: '#3d3833', elevator: '#3a3f48',
  break: '#3b4442', hall2: '#353b4a', server: '#252b36', office: '#30374a', supply: '#3a352f',
  hall3: '#4a2b2e', chief: '#4b2a26', vault: '#2c323b', archive: '#3a332b', stairs: '#363a42',
};
type LampStyle = 'pendant' | 'tube';
const LAMPS: Record<string, { xs: number[]; style: LampStyle }> = {
  lobby: { xs: [95, 225], style: 'pendant' }, desk: { xs: [160], style: 'tube' }, hall1: { xs: [150], style: 'pendant' },
  mail: { xs: [150], style: 'tube' }, elevator: { xs: [80, 215], style: 'tube' }, break: { xs: [90, 220], style: 'pendant' },
  hall2: { xs: [150], style: 'pendant' }, server: { xs: [150], style: 'tube' }, office: { xs: [80, 220], style: 'tube' },
  supply: { xs: [65], style: 'tube' }, hall3: { xs: [150], style: 'pendant' }, chief: { xs: [70], style: 'pendant' },
  vault: { xs: [150], style: 'tube' }, archive: { xs: [110], style: 'tube' }, stairs: { xs: [70, 230], style: 'tube' },
};

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutBack = (x: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };

function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = lerp((pa >> 16) & 255, (pb >> 16) & 255, t), g = lerp((pa >> 8) & 255, (pb >> 8) & 255, t), bl = lerp(pa & 255, pb & 255, t);
  return `rgb(${r | 0},${g | 0},${bl | 0})`;
}

// ---------- drawing helpers for the static art ----------

type C2 = CanvasRenderingContext2D;

function box(c: C2, x: number, y: number, w: number, h: number, col: string, ol = true) {
  c.fillStyle = col; c.fillRect(x, y, w, h);
  c.fillStyle = tone(col, 0.16); c.fillRect(x, y, w, Math.min(2.2, h));
  c.fillStyle = tone(col, -0.28); c.fillRect(x + w - Math.min(3, w * 0.2), y, Math.min(3, w * 0.2), h);
  if (ol) { c.strokeStyle = OL; c.lineWidth = 1.3; c.strokeRect(x, y, w, h); }
}
function rr(c: C2, x: number, y: number, w: number, h: number, r: number, col: string, ol = true) {
  c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = col; c.fill();
  if (ol) { c.strokeStyle = OL; c.lineWidth = 1.3; c.stroke(); }
}
function line(c: C2, x1: number, y1: number, x2: number, y2: number, col: string, w: number) {
  c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
}
function text(c: C2, s: string, x: number, y: number, font: string, col: string, align: CanvasTextAlign = 'left') {
  c.font = font; c.fillStyle = col; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(s, x, y);
}
function hazard(c: C2, x: number, y: number, w: number, h: number) {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.fillStyle = '#d9a514'; c.fillRect(x, y, w, h);
  c.fillStyle = '#121212';
  for (let i = -h; i < w + h; i += 12) { c.beginPath(); c.moveTo(x + i, y + h); c.lineTo(x + i + 6, y + h); c.lineTo(x + i + 6 + h, y); c.lineTo(x + i + h, y); c.fill(); }
  c.restore();
}
function plant(c: C2, x: number, fy: number, s = 1) {
  rr(c, x - 11 * s, fy - 24 * s, 22 * s, 24 * s, 3, '#3a3f47');
  c.fillStyle = '#4a515b'; c.fillRect(x - 11 * s, fy - 24 * s, 22 * s, 4 * s);
  const leaves = [[-0.9, 40], [-0.45, 52], [0, 58], [0.4, 50], [0.85, 42], [-0.2, 44], [0.2, 38]];
  for (const [a, l] of leaves) {
    c.save(); c.translate(x, fy - 22 * s); c.rotate(a);
    c.beginPath(); c.ellipse(0, -l * s / 2, 5.5 * s, l * s / 2, 0, 0, Math.PI * 2);
    c.fillStyle = a < 0 ? '#1f4a33' : '#2a6143'; c.fill(); c.strokeStyle = OL; c.lineWidth = 1; c.stroke();
    c.strokeStyle = '#173826'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -l * s + 4); c.stroke();
    c.restore();
  }
}
function exitSign(c: C2, x: number, y: number) {
  rr(c, x - 22, y - 8, 44, 16, 2, '#0f3a22');
  text(c, 'EXIT', x + 3, y + 0.5, `12px ${MONO}`, '#5dffa0', 'center');
  c.fillStyle = '#5dffa0'; c.beginPath(); c.moveTo(x - 17, y); c.lineTo(x - 11, y - 4); c.lineTo(x - 11, y + 4); c.fill();
}
function frame(c: C2, x: number, y: number, w: number, h: number, inner: (c: C2) => void) {
  rr(c, x - 4, y - 4, w + 8, h + 8, 1, '#6b5a3a');
  c.fillStyle = '#4b3f28'; c.fillRect(x - 4, y + h, w + 8, 4);
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); inner(c); c.restore();
  c.strokeStyle = OL; c.lineWidth = 1; c.strokeRect(x, y, w, h);
}

/** Night skyline seen through a window, consistent across windows by world x. */
function cityView(c: C2, x: number, y: number, w: number, h: number) {
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#0a1020'); g.addColorStop(0.65, '#1a2240'); g.addColorStop(1, '#3a2c38');
  c.fillStyle = g; c.fillRect(x, y, w, h);
  for (let layer = 0; layer < 2; layer++) {
    const base = y + h;
    let bx = Math.floor((x - 40) / 23) * 23;
    while (bx < x + w + 20) {
      const n = bx * 0.37 + layer * 91;
      const bwid = 16 + hash(n) * 28;
      const bh = (layer === 0 ? 0.35 : 0.2) * h + hash(n + 3) * h * (layer === 0 ? 0.45 : 0.4);
      c.fillStyle = layer === 0 ? '#121a2e' : '#0b1122';
      c.fillRect(bx, base - bh, bwid, bh);
      if (layer === 1) {
        for (let wy = base - bh + 5; wy < base - 3; wy += 7) for (let wx = bx + 3; wx < bx + bwid - 3; wx += 6) {
          const v = hash(wx * 1.3 + wy * 7.1);
          if (v > 0.72) { c.fillStyle = v > 0.93 ? '#a8c4ff' : '#ffcf80'; c.globalAlpha = 0.5 + (v - 0.72); c.fillRect(wx, wy, 2.4, 3); c.globalAlpha = 1; }
        }
      }
      bx += bwid + 2;
    }
  }
}
function windowPane(c: C2, x: number, y: number, w: number, h: number, blinds = 0.3) {
  rr(c, x - 6, y - 6, w + 12, h + 12, 2, '#1b2130');
  cityView(c, x, y, w, h);
  // blinds
  const bh = h * blinds;
  for (let yy = y; yy < y + bh; yy += 5) { c.fillStyle = '#4a5268'; c.fillRect(x, yy, w, 3.2); c.fillStyle = '#5c657c'; c.fillRect(x, yy, w, 1); }
  c.fillStyle = '#2b3142'; c.fillRect(x, y + bh, w, 2);
  // reflection
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.fillStyle = 'rgba(160,190,255,0.07)';
  c.beginPath(); c.moveTo(x + w * 0.2, y + h); c.lineTo(x + w * 0.45, y); c.lineTo(x + w * 0.58, y); c.lineTo(x + w * 0.33, y + h); c.fill();
  c.restore();
  c.fillStyle = '#1b2130'; c.fillRect(x + w / 2 - 2, y, 4, h);
  c.strokeStyle = OL; c.lineWidth = 1.3; c.strokeRect(x - 6, y - 6, w + 12, h + 12);
  c.fillStyle = '#3a4254'; c.fillRect(x - 9, y + h + 4, w + 18, 5);
}
function door(c: C2, x: number, fy: number, w = 54, h = 150, col = '#3c4152', sign = '') {
  rr(c, x - 4, fy - h - 4, w + 8, h + 4, 1, '#20242f');
  box(c, x, fy - h, w, h, col);
  c.fillStyle = tone(col, -0.12); c.fillRect(x + 7, fy - h + 10, w - 14, 50); c.fillRect(x + 7, fy - h + 70, w - 14, h - 84);
  c.fillStyle = '#c8ccd2'; c.beginPath(); c.arc(x + w - 9, fy - h * 0.48, 2.6, 0, Math.PI * 2); c.fill();
  if (sign) { rr(c, x + 8, fy - h + 18, w - 16, 14, 1, '#d9dde3'); text(c, sign, x + w / 2, fy - h + 25.5, `9px ${MONO}`, '#20242f', 'center'); }
}
function stairs(c: C2, x0: number, x1: number, fy: number, top: number) {
  // a flight rising toward x0 from the floor at x1 up to the ceiling
  const steps = 12, run = (x1 - x0) / steps, rise = (fy - top) / steps;
  c.beginPath(); c.moveTo(x1, fy);
  for (let i = 0; i < steps; i++) { const sx = x1 - i * run, sy = fy - i * rise; c.lineTo(sx, sy - rise); c.lineTo(sx - run, sy - rise); }
  c.lineTo(x0, fy); c.closePath();
  c.fillStyle = '#4a505c'; c.fill();
  // step nosings
  for (let i = 0; i < steps; i++) { const sx = x1 - i * run, sy = fy - (i + 1) * rise; c.fillStyle = '#6a7180'; c.fillRect(sx - run, sy, run, 2.4); c.fillStyle = '#c9a227'; c.fillRect(sx - run, sy, 4, 2.4); }
  c.strokeStyle = OL; c.lineWidth = 1.3; c.stroke();
  // stringer underside shadow
  c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.moveTo(x1, fy); c.lineTo(x0, top); c.lineTo(x0, fy); c.fill();
  // rail
  c.strokeStyle = OL; c.lineWidth = 4; c.beginPath(); c.moveTo(x1 + 4, fy - 56); c.lineTo(x0 + 4, top - 56 + 40); c.stroke();
  c.strokeStyle = '#9aa3b0'; c.lineWidth = 2; c.stroke();
  for (let i = 1; i < steps; i += 3) { const sx = x1 - i * run, sy = fy - i * rise; line(c, sx, sy - rise, sx + 1, sy - rise - 52, '#7a8290', 1.6); }
}

// ---------- room art ----------

function drawRoom(c: C2, room: E.Room) {
  const kind = ROOM_KIND[room.id] ?? 'hall1';
  const x0 = room.x * RW, y0 = ceilY(room.floor);
  c.save(); c.translate(x0, y0);
  c.beginPath(); c.rect(0, 0, RW, INNER); c.clip();
  const wall = WALLS[kind], floor = FLOORS[kind];
  const FB = 200; // back edge of the floor band
  // back wall with a subtle vertical gradient
  const g = c.createLinearGradient(0, 0, 0, FB);
  g.addColorStop(0, tone(wall, -0.25)); g.addColorStop(0.5, wall); g.addColorStop(1, tone(wall, -0.08));
  c.fillStyle = g; c.fillRect(0, 0, RW, FB);
  // wall texture by kind
  if (kind === 'chief') {
    for (let x = 0; x < RW; x += 37) { c.fillStyle = tone(wall, x % 74 ? -0.06 : 0.04); c.fillRect(x, 0, 36, FB); c.fillStyle = tone(wall, -0.3); c.fillRect(x + 36, 0, 1, FB); }
  } else if (kind === 'vault' || kind === 'server') {
    for (let x = 0; x < RW; x += 60) for (let y = 8; y < FB; y += 48) {
      c.strokeStyle = tone(wall, 0.12); c.lineWidth = 1; c.strokeRect(x + 2, y, 56, 46);
      c.fillStyle = tone(wall, 0.2); for (const [a, b] of [[6, 4], [52, 4], [6, 42], [52, 42]]) { c.beginPath(); c.arc(x + 2 + a, y + b, 1.2, 0, 7); c.fill(); }
    }
  } else if (kind === 'stairs' || kind === 'supply' || kind === 'archive') {
    for (let y = 10; y < FB; y += 22) for (let x = (y / 22) % 2 ? 0 : -24; x < RW; x += 48) { c.strokeStyle = tone(wall, -0.18); c.lineWidth = 1; c.strokeRect(x, y, 48, 22); }
  }
  // wainscot and rail
  if (kind !== 'server' && kind !== 'vault' && kind !== 'stairs') {
    c.fillStyle = tone(wall, kind === 'chief' ? -0.25 : -0.16); c.fillRect(0, 136, RW, FB - 136);
    c.fillStyle = tone(wall, 0.12); c.fillRect(0, 134, RW, 3); c.fillStyle = tone(wall, -0.35); c.fillRect(0, 137, RW, 1.5);
  }
  // cornice
  c.fillStyle = tone(wall, -0.4); c.fillRect(0, 0, RW, 7);
  c.fillStyle = tone(wall, 0.05); c.fillRect(0, 7, RW, 2);

  roomProps(c, kind, room);

  // floor band
  const fg = c.createLinearGradient(0, FB, 0, INNER);
  fg.addColorStop(0, tone(floor, -0.25)); fg.addColorStop(1, floor);
  c.fillStyle = fg; c.fillRect(0, FB, RW, INNER - FB);
  c.fillStyle = tone(floor, 0.18); c.fillRect(0, INNER - 2, RW, 2);
  if (kind === 'lobby' || kind === 'elevator') { for (let x = 0; x < RW; x += 50) { c.fillStyle = tone(floor, -0.15); c.fillRect(x, FB, 1.2, INNER - FB); } }
  if (kind === 'office' || kind === 'hall2' || kind === 'hall1') { for (let x = 0; x < RW; x += 30) { c.fillStyle = tone(floor, -0.1); c.fillRect(x, FB, 1, INNER - FB); } }
  c.fillStyle = tone(wall, -0.5); c.fillRect(0, FB - 5, RW, 5); // skirting
  if (kind === 'hall3' || kind === 'chief') { c.fillStyle = tone(floor, 0.1); c.fillRect(30, FB + 6, RW - 60, INNER - FB - 9); c.fillStyle = '#a07a3a'; c.fillRect(30, FB + 6, RW - 60, 1.2); }
  if (room.restricted) { hazard(c, 6, FB + 4, RW - 12, 6); }
  if (kind === 'lobby') { rr(c, 34, FB + 6, 90, 9, 1, '#2a2321', false); text(c, 'WELCOME', 79, FB + 10.5, `7px ${MONO}`, '#6b5f55', 'center'); }

  // room name
  const label = room.name.toUpperCase();
  c.font = `12px ${MONO}`;
  const lw = c.measureText(label).width + 14 + (room.restricted ? 74 : 0);
  rr(c, 10, 13, lw, 18, 2, 'rgba(6,9,16,0.72)', false);
  c.fillStyle = room.restricted ? '#c0392b' : 'rgba(255,179,71,0.8)'; c.fillRect(10, 13, 2.5, 18);
  text(c, label, 18, 22.5, `12px ${MONO}`, room.restricted ? '#ff9a8e' : 'rgba(214,222,238,0.85)');
  if (room.restricted) {
    const w = c.measureText(label).width;
    rr(c, 24 + w, 16, 64, 12, 2, '#a02222', false);
    text(c, 'STAFF ONLY', 56 + w, 22.5, `8px ${MONO}`, '#ffe3de', 'center');
  }
  c.restore();
}

function roomProps(c: C2, kind: string, room: E.Room) {
  const FB = 200, fy = 206;
  switch (kind) {
    case 'lobby': {
      // glass entrance with the street beyond
      rr(c, 22, 32, 116, 172, 2, '#1a1f2a');
      cityView(c, 28, 38, 104, 160);
      c.fillStyle = 'rgba(255,179,71,0.08)'; c.fillRect(28, 150, 104, 48);
      c.fillStyle = 'rgba(170,200,255,0.10)'; c.beginPath(); c.moveTo(40, 198); c.lineTo(70, 38); c.lineTo(84, 38); c.lineTo(54, 198); c.fill();
      c.fillStyle = '#1a1f2a'; c.fillRect(78, 38, 4, 160);
      line(c, 62, 120, 62, 150, '#b9c0c9', 3); line(c, 98, 120, 98, 150, '#b9c0c9', 3);
      text(c, 'PUSH', 46, 108, `7px ${MONO}`, 'rgba(220,230,240,0.6)', 'center'); text(c, 'PUSH', 114, 108, `7px ${MONO}`, 'rgba(220,230,240,0.6)', 'center');
      text(c, 'ENTRANCE', 80, 26, `9px ${MONO}`, 'rgba(220,230,240,0.55)', 'center');
      // directory board
      rr(c, 152, 54, 44, 64, 2, '#14181f');
      for (let i = 0; i < 7; i++) { c.fillStyle = i === 0 ? '#c9a24a' : '#8c96a6'; c.fillRect(158, 62 + i * 8, i === 0 ? 30 : 22 + hash(i) * 10, 2.4); }
      plant(c, 152, fy, 1.1);
      // reception counter
      box(c, 178, 138, 118, 8, '#8c8f98');
      box(c, 182, 146, 112, 58, '#3d4456');
      c.fillStyle = '#2c3242'; c.fillRect(190, 156, 96, 38);
      rr(c, 210, 166, 56, 16, 1, '#c9a24a');
      text(c, 'RECEPTION', 238, 174.5, `8px ${MONO}`, '#2a2010', 'center');
      // monitor and bell on the counter
      box(c, 268, 112, 18, 14, '#1b1f27'); c.fillStyle = '#20304a'; c.fillRect(270, 114, 14, 10); line(c, 277, 126, 277, 138, OL, 2);
      c.fillStyle = '#c9a24a'; c.beginPath(); c.arc(196, 136, 4, Math.PI, 0); c.fill();
      break;
    }
    case 'desk': {
      // key cabinet
      box(c, 16, 62, 50, 64, '#4a4436');
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) { c.fillStyle = '#c9b27a'; c.beginPath(); c.arc(25 + j * 11, 76 + i * 16, 1.6, 0, 7); c.fill(); line(c, 25 + j * 11, 78 + i * 16, 25 + j * 11, 84 + i * 16, '#b5a06c', 1); }
      text(c, 'KEYS', 41, 120, `7px ${MONO}`, '#cfc6a8', 'center');
      // CCTV bank (screens are drawn live)
      rr(c, 112, 36, 172, 98, 3, '#141820');
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) rr(c, 118 + i * 55, 42 + j * 45, 50, 40, 2, '#0a0d12');
      line(c, 198, 134, 198, 148, '#1a1e26', 4);
      // desk
      box(c, 104, 146, 190, 9, '#5a5f6b');
      box(c, 110, 155, 178, 49, '#2c3240');
      for (let i = 0; i < 3; i++) { c.fillStyle = '#232837'; c.fillRect(120 + i * 58, 163, 48, 34); c.fillStyle = '#9aa3b0'; c.fillRect(140 + i * 58, 168, 8, 2); }
      text(c, 'SECURITY', 199, 151, `8px ${MONO}`, '#1c2029', 'center');
      // phone and logbook on top
      box(c, 120, 138, 20, 8, '#1b1e24'); box(c, 240, 140, 26, 6, '#7a2a2a');
      break;
    }
    case 'hall1':
    case 'hall2':
    case 'hall3': {
      if (kind === 'hall1') {
        door(c, 28, FB, 54, 150, '#3a4150', 'OFFICE');
        windowPane(c, 112, 52, 70, 70, 0.35);
        rr(c, 200, 62, 62, 46, 2, '#6b4e33');
        c.fillStyle = '#a77d52'; c.fillRect(204, 66, 54, 38);
        for (const [x, y, col] of [[208, 70, '#e8e2cf'], [226, 74, '#f0d36a'], [242, 69, '#cfe3ff'], [212, 86, '#f5c2b8'], [234, 88, '#e8e2cf']] as const) { c.fillStyle = col; c.fillRect(x, y, 12, 13); c.fillStyle = '#c23a3a'; c.beginPath(); c.arc(x + 6, y + 1, 1.4, 0, 7); c.fill(); }
        // extinguisher and cooler
        rr(c, 272, 120, 12, 30, 4, '#b8302a'); c.fillStyle = '#e0e0e0'; c.fillRect(274, 128, 8, 6); line(c, 278, 118, 284, 112, OL, 2);
        box(c, 200, 150, 30, 50, '#cfd5dc'); rr(c, 203, 114, 24, 36, 4, '#5d8fc9'); c.fillStyle = 'rgba(255,255,255,0.3)'; c.fillRect(207, 118, 4, 26);
        exitSign(c, 250, 44);
      } else if (kind === 'hall2') {
        windowPane(c, 30, 50, 90, 80, 0.25);
        frame(c, 150, 60, 50, 36, cc => { cc.fillStyle = '#2b4a5a'; cc.fillRect(150, 60, 50, 36); cc.fillStyle = '#d98f3a'; cc.beginPath(); cc.arc(185, 72, 6, 0, 7); cc.fill(); cc.fillStyle = '#1b3240'; cc.beginPath(); cc.moveTo(150, 96); cc.lineTo(170, 74); cc.lineTo(200, 96); cc.fill(); });
        frame(c, 218, 66, 38, 28, cc => { cc.fillStyle = '#5a3a4a'; cc.fillRect(218, 66, 38, 28); cc.fillStyle = '#c9a24a'; cc.fillRect(230, 72, 14, 16); });
        // bench and plant
        box(c, 150, 166, 90, 7, '#5e4a36'); line(c, 158, 173, 158, 200, OL, 3); line(c, 232, 173, 232, 200, OL, 3);
        plant(c, 270, fy, 1);
        rr(c, 22, 148, 20, 52, 2, '#6b7280'); c.fillStyle = '#9aa3b0'; c.fillRect(25, 152, 14, 6);
      } else {
        // executive floor
        windowPane(c, 24, 50, 76, 76, 0.3);
        frame(c, 122, 44, 62, 80, cc => {
          cc.fillStyle = '#3a2a24'; cc.fillRect(122, 44, 62, 80);
          cc.fillStyle = '#6b1f24'; cc.beginPath(); cc.ellipse(153, 120, 26, 24, 0, Math.PI, 0); cc.fill();
          cc.fillStyle = '#c58f6a'; cc.beginPath(); cc.ellipse(153, 82, 12, 15, 0, 0, 7); cc.fill();
          cc.fillStyle = '#9c9c9c'; cc.beginPath(); cc.ellipse(153, 91, 9, 3, 0, 0, 7); cc.fill();
          cc.fillStyle = '#2a1e1a'; cc.fillRect(147, 79, 3, 2); cc.fillRect(156, 79, 3, 2);
        });
        rr(c, 130, 130, 46, 9, 1, '#c9a24a'); text(c, 'THE CHIEF', 153, 134.5, `7px ${MONO}`, '#2a2010', 'center');
        box(c, 200, 166, 70, 7, '#4a2e22'); line(c, 206, 173, 206, 200, OL, 3); line(c, 264, 173, 264, 200, OL, 3);
        plant(c, 290, fy, 0.9);
      }
      break;
    }
    case 'mail': {
      // pigeonholes
      box(c, 16, 40, 150, 110, '#5a4632');
      for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) {
        const x = 21 + i * 24, y = 45 + j * 20;
        c.fillStyle = '#2a2018'; c.fillRect(x, y, 20, 16);
        const v = hash(i * 7 + j * 13);
        if (v > 0.35) { c.fillStyle = v > 0.8 ? '#d9c7a0' : '#ece6d6'; c.fillRect(x + 2, y + 6, 16, 10); c.fillStyle = 'rgba(0,0,0,0.2)'; c.fillRect(x + 2, y + 6, 16, 2); }
        c.fillStyle = '#c9b27a'; c.fillRect(x + 6, y + 16.5, 8, 2);
      }
      // sorting table with parcels
      box(c, 172, 140, 118, 7, '#6a5a44'); line(c, 178, 147, 178, 200, OL, 4); line(c, 284, 147, 284, 200, OL, 4);
      box(c, 180, 116, 34, 24, '#a77d52'); c.fillStyle = '#d9c7a0'; c.fillRect(193, 116, 6, 24);
      box(c, 220, 124, 26, 16, '#8f6a45'); box(c, 250, 106, 30, 34, '#b38a5c'); c.fillStyle = '#e8e2cf'; c.fillRect(256, 116, 14, 9);
      box(c, 196, 168, 40, 32, '#9c7550'); box(c, 240, 176, 30, 24, '#8a6644'); box(c, 204, 150, 26, 18, '#b38a5c');
      c.fillStyle = '#e8e2cf'; c.fillRect(208, 180, 14, 8);
      text(c, 'OUTGOING', 230, 100, `8px ${MONO}`, 'rgba(230,210,170,0.5)', 'center');
      break;
    }
    case 'elevator': {
      // lift doors
      rr(c, 18, 40, 108, 164, 2, '#565d6a');
      c.fillStyle = '#20242c'; c.fillRect(24, 54, 96, 150);
      const dg = c.createLinearGradient(26, 0, 118, 0);
      dg.addColorStop(0, '#8b93a0'); dg.addColorStop(0.5, '#b7bec8'); dg.addColorStop(1, '#7b8390');
      c.fillStyle = dg; c.fillRect(26, 56, 45, 148); c.fillRect(73, 56, 45, 148);
      c.fillStyle = 'rgba(255,255,255,0.12)'; for (let x = 30; x < 118; x += 6) c.fillRect(x, 56, 1, 148);
      line(c, 72, 56, 72, 204, OL, 2);
      rr(c, 52, 40, 40, 13, 2, '#0a0c10'); // indicator (lit live)
      rr(c, 128, 110, 10, 22, 2, '#2a2f38'); c.fillStyle = '#c9a24a'; c.beginPath(); c.arc(133, 116, 2.4, 0, 7); c.arc(133, 126, 2.4, 0, 7); c.fill();
      stairs(c, 150, 292, FB + 6, -6);
      text(c, 'STAIRS UP', 236, 30, `10px ${MONO}`, 'rgba(200,230,210,0.6)', 'center');
      c.fillStyle = 'rgba(93,255,160,0.7)'; c.beginPath(); c.moveTo(206, 31); c.lineTo(198, 24); c.lineTo(198, 38); c.fill();
      break;
    }
    case 'break': {
      // fridge
      box(c, 12, 66, 56, 138, '#c9cfd6');
      line(c, 12, 116, 68, 116, '#8a929c', 2); line(c, 60, 78, 60, 104, '#7a828c', 3); line(c, 60, 126, 60, 160, '#7a828c', 3);
      for (const [x, y, col] of [[20, 80, '#e46a5a'], [32, 88, '#f0d36a'], [24, 128, '#7ac0e6']] as const) { c.fillStyle = col; c.fillRect(x, y, 9, 7); }
      // vending machine (front glow is live)
      box(c, 78, 52, 64, 152, '#7a1e26');
      rr(c, 84, 60, 40, 100, 2, '#0e1218');
      for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) { c.fillStyle = ['#e0b040', '#4aa0e0', '#e05a4a', '#6ac070', '#d070c0'][(i + j * 2) % 5]; c.fillRect(88 + i * 9, 66 + j * 19, 6, 12); c.fillStyle = '#5a5f68'; c.fillRect(86, 79 + j * 19, 36, 1.5); }
      rr(c, 128, 70, 10, 40, 1, '#20242c'); rr(c, 90, 170, 30, 12, 1, '#141820');
      text(c, 'SNACKS', 104, 56 + 0, `7px ${MONO}`, '#ffd9b0', 'center');
      // cabinets, counter, coffee machine, microwave
      box(c, 160, 40, 132, 44, '#4a5a56'); line(c, 204, 40, 204, 84, OL, 1.2); line(c, 248, 40, 248, 84, OL, 1.2);
      box(c, 156, 142, 140, 8, '#8c8f98'); box(c, 160, 150, 132, 54, '#3e504c'); line(c, 204, 150, 204, 204, OL, 1); line(c, 248, 150, 248, 204, OL, 1);
      box(c, 166, 106, 26, 36, '#1d2026'); c.fillStyle = '#3a3f48'; c.fillRect(172, 126, 14, 12); c.fillStyle = '#ff5a4a'; c.fillRect(186, 112, 2, 2);
      box(c, 248, 112, 40, 30, '#d5d9de'); c.fillStyle = '#20242c'; c.fillRect(252, 116, 24, 22); c.fillStyle = '#39FF88'; c.font = `7px ${MONO}`; c.fillText('3:07', 279, 124);
      // clock face (hands are live)
      c.fillStyle = '#e8e6df'; c.beginPath(); c.arc(226, 104, 12, 0, 7); c.fill(); c.strokeStyle = OL; c.lineWidth = 2; c.stroke();
      break;
    }
    case 'server': {
      for (let i = 0; i < 3; i++) {
        const x = 18 + i * 92;
        box(c, x, 40, 74, 164, '#151a23');
        for (let u = 0; u < 12; u++) { c.fillStyle = u % 3 === 0 ? '#202734' : '#1a202b'; c.fillRect(x + 5, 48 + u * 12.5, 64, 10.5); c.fillStyle = '#0c0f15'; for (let v = 0; v < 8; v++) c.fillRect(x + 30 + v * 4.5, 51 + u * 12.5, 2.5, 5); }
        c.fillStyle = 'rgba(120,170,255,0.06)'; c.fillRect(x + 3, 42, 6, 160);
      }
      // cable tray
      box(c, 0, 14, RW, 8, '#2c3240'); for (let x = 6; x < RW; x += 16) { line(c, x, 22, x + 4, 40, ['#2a5ab0', '#c94b3c', '#d9c03a'][(x / 16 | 0) % 3], 1.4); }
      // badge reader
      rr(c, 286, 100, 9, 16, 1, '#20242c');
      break;
    }
    case 'office': {
      windowPane(c, 22, 46, 112, 76, 0.2);
      windowPane(c, 168, 46, 112, 76, 0.4);
      // two desks with sleeping monitors and chairs
      for (const x of [30, 168]) {
        box(c, x, 142, 104, 7, '#6b6f7a'); line(c, x + 6, 149, x + 6, 200, OL, 3.5); line(c, x + 98, 149, x + 98, 200, OL, 3.5);
        box(c, x + 70, 150, 26, 40, '#4a4f5a');
        box(c, x + 22, 106, 44, 30, '#14171d'); c.fillStyle = '#0f1726'; c.fillRect(x + 25, 109, 38, 24);
        line(c, x + 44, 136, x + 44, 142, OL, 3); box(c, x + 34, 140, 20, 2.5, '#2a2f38');
        box(c, x + 6, 138, 14, 4, '#d9d4c8');
        // chair
        rr(c, x - 4, 112, 12, 46, 4, '#232833'); box(c, x - 8, 158, 30, 6, '#2a303c'); line(c, x + 7, 164, x + 7, 192, OL, 3); line(c, x - 6, 196, x + 20, 196, OL, 3);
      }
      // partition, printer
      box(c, 140, 126, 18, 78, '#3d4a62');
      plant(c, 150, 128, 0.55);
      break;
    }
    case 'supply': {
      // metal shelving with stock
      line(c, 14, 34, 14, 204, '#6b7280', 3.5); line(c, 118, 34, 118, 204, '#6b7280', 3.5);
      for (let s = 0; s < 4; s++) {
        const y = 66 + s * 40; box(c, 10, y, 112, 4, '#7a828e');
        let x = 18;
        while (x < 112) { const w = 14 + hash(x + s * 31) * 18, h = 12 + hash(x * 3 + s) * 20; const col = ['#a77d52', '#d9d4c8', '#8f6a45', '#5d8fc9', '#e8e2cf'][Math.floor(x * 7 + s) % 5]; if (x + w < 116) box(c, x, y - h, w, h, col); x += w + 3; }
      }
      // mop bucket and ladder
      rr(c, 124, 176, 22, 26, 2, '#e0b52c'); line(c, 136, 176, 128, 104, '#a3794a', 2.5);
      stairs(c, 150, 292, FB + 6, -6);
      text(c, 'STAIRS UP', 236, 30, `10px ${MONO}`, 'rgba(200,230,210,0.6)', 'center');
      c.fillStyle = 'rgba(93,255,160,0.7)'; c.beginPath(); c.moveTo(206, 31); c.lineTo(198, 24); c.lineTo(198, 38); c.fill();
      break;
    }
    case 'chief': {
      windowPane(c, 106, 38, 150, 96, 0.22);
      // heavy curtains
      for (const x of [92, 258]) { c.fillStyle = '#5a1a20'; c.beginPath(); c.moveTo(x - 10, 26); c.lineTo(x + 12, 26); c.quadraticCurveTo(x + 4, 90, x + 14, 150); c.lineTo(x - 12, 150); c.quadraticCurveTo(x - 2, 90, x - 10, 26); c.fill(); c.strokeStyle = OL; c.lineWidth = 1.2; c.stroke(); c.fillStyle = '#7a2a30'; c.fillRect(x - 2, 30, 3, 110); }
      box(c, 74, 22, 214, 6, '#4a3020');
      // bookcase
      box(c, 10, 34, 62, 170, '#4a2e1e');
      for (let s = 0; s < 4; s++) {
        const y = 46 + s * 38; c.fillStyle = '#2a1a12'; c.fillRect(15, y, 52, 32);
        let x = 17; while (x < 64) { const w = 4 + hash(x + s * 9) * 4, h = 20 + hash(x * 5 + s) * 10; c.fillStyle = ['#6b1f24', '#2a4a6b', '#3a5a3a', '#8a6a2a', '#4a3a5a'][Math.floor(x + s) % 5]; c.fillRect(x, y + 32 - h, w, h); x += w + 1; }
      }
      // certificates
      frame(c, 270, 150, 20, 26, cc => { cc.fillStyle = '#e8e2cf'; cc.fillRect(270, 150, 20, 26); cc.fillStyle = '#c9a24a'; cc.beginPath(); cc.arc(280, 170, 3, 0, 7); cc.fill(); });
      // coat stand with his hat
      line(c, 90, 200, 90, 96, '#3a2418', 4); line(c, 80, 200, 100, 200, '#3a2418', 4);
      c.fillStyle = '#1b2033'; c.beginPath(); c.ellipse(90, 98, 12, 3, 0, 0, 7); c.fill(); c.beginPath(); c.roundRect(83, 86, 14, 12, 3); c.fill();
      c.fillStyle = '#d9a93a'; c.fillRect(83, 94, 14, 2);
      c.fillStyle = '#3a3f52'; c.beginPath(); c.moveTo(82, 104); c.lineTo(98, 104); c.lineTo(102, 150); c.lineTo(78, 150); c.fill();
      break;
    }
    case 'vault': {
      // recess for the round door (the door itself is drawn live)
      c.fillStyle = '#12161d'; c.beginPath(); c.arc(140, 112, 84, 0, 7); c.fill();
      c.strokeStyle = '#3e4652'; c.lineWidth = 8; c.beginPath(); c.arc(140, 112, 80, 0, 7); c.stroke();
      c.strokeStyle = OL; c.lineWidth = 1.5; c.beginPath(); c.arc(140, 112, 84.5, 0, 7); c.stroke();
      // keypad housing
      rr(c, 246, 78, 34, 56, 3, '#2a3038');
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) rr(c, 251 + i * 9.5, 96 + j * 9, 7, 7, 1, '#4a525e', false);
      text(c, 'VAULT', 263, 146, `9px ${MONO}`, 'rgba(255,150,140,0.6)', 'center');
      // warning sign
      c.fillStyle = '#d9a514'; c.beginPath(); c.moveTo(263, 160); c.lineTo(276, 182); c.lineTo(250, 182); c.closePath(); c.fill(); c.strokeStyle = OL; c.lineWidth = 1.2; c.stroke();
      text(c, '!', 263, 175, `bold 13px ${SPEECH}`, '#121212', 'center');
      break;
    }
    case 'archive': {
      for (let i = 0; i < 4; i++) {
        const x = 12 + i * 48;
        box(c, x, 52, 44, 152, '#5a5f52');
        for (let d = 0; d < 4; d++) { box(c, x + 4, 58 + d * 36, 36, 32, '#6b7062'); rr(c, x + 15, 66 + d * 36, 14, 8, 1, '#e8e2cf'); line(c, x + 16, 82 + d * 36, x + 28, 82 + d * 36, '#2a2d26', 2.5); }
        if (i % 2 === 0) { box(c, x + 4, 32, 30, 20, '#a77d52'); c.fillStyle = '#e8e2cf'; c.fillRect(x + 12, 38, 12, 7); }
      }
      // rolling ladder, reading desk
      line(c, 212, 204, 232, 40, '#6b5a3a', 3); line(c, 230, 204, 250, 40, '#6b5a3a', 3);
      for (let y = 60; y < 200; y += 24) { const f = (204 - y) / 164 * 20; line(c, 212 + f, y, 230 + f, y, '#6b5a3a', 2.5); }
      box(c, 248, 150, 46, 6, '#4a3a2a'); line(c, 252, 156, 252, 200, OL, 3); line(c, 290, 156, 290, 200, OL, 3);
      box(c, 256, 140, 24, 10, '#e8e2cf');
      break;
    }
    case 'stairs': {
      line(c, 20, 0, 20, FB, '#3a404a', 6);
      stairs(c, 150, 292, FB + 6, -6);
      door(c, 40, FB, 64, 150, '#5a2a2a', 'ROOF');
      text(c, 'ROOF', 236, 30, `10px ${MONO}`, 'rgba(200,230,210,0.6)', 'center');
      c.fillStyle = 'rgba(93,255,160,0.7)'; c.beginPath(); c.moveTo(206, 31); c.lineTo(198, 24); c.lineTo(198, 38); c.fill();
      text(c, '3', 128, 60, `38px ${TITLE}`, 'rgba(230,220,200,0.18)', 'center');
      break;
    }
  }
  // lamp fixtures
  const lamp = LAMPS[kind];
  for (const lx of lamp.xs) {
    if (lamp.style === 'pendant') {
      line(c, lx, 7, lx, 22, '#14171d', 1.5);
      c.beginPath(); c.moveTo(lx - 15, 34); c.lineTo(lx - 6, 22); c.lineTo(lx + 6, 22); c.lineTo(lx + 15, 34); c.closePath();
      c.fillStyle = room.restricted ? '#5a2020' : '#3d3a33'; c.fill(); c.strokeStyle = OL; c.lineWidth = 1.2; c.stroke();
      c.fillStyle = room.restricted ? '#ff8a7a' : '#ffe3b0'; c.beginPath(); c.ellipse(lx, 34, 13, 2.6, 0, 0, Math.PI * 2); c.fill();
    } else {
      box(c, lx - 34, 9, 68, 6, '#2a2e36');
      c.fillStyle = room.restricted ? '#ff9a8a' : '#fff1d6'; c.fillRect(lx - 31, 15, 62, 2.6);
    }
  }
}

// ---------- the building shell ----------

function drawBuilding(c: C2, rooms: E.Room[]) {
  // ground and street
  const street = c.createLinearGradient(0, 742, 0, Y1);
  street.addColorStop(0, '#1a1e26'); street.addColorStop(1, '#0b0d12');
  c.fillStyle = street; c.fillRect(X0, 742, X1 - X0, Y1 - 742);
  c.fillStyle = '#2a2f39'; c.fillRect(X0, 720, X1 - X0, 22);
  c.fillStyle = '#3a404c'; c.fillRect(X0, 720, X1 - X0, 2.5);
  c.fillStyle = '#4a505c'; c.fillRect(X0, 740, X1 - X0, 3);
  for (let x = X0; x < X1; x += 90) { c.fillStyle = '#6b6a58'; c.fillRect(x, 790, 46, 4); }
  // wet street reflections of the lobby and lamps
  c.fillStyle = 'rgba(255,179,71,0.07)'; c.fillRect(-180, 746, 70, 70); c.fillRect(1590, 746, 70, 70);
  // getaway van parked out front
  drawVan(c, -318, 742);
  for (const sx of [-150, 1680]) {
    line(c, sx, 720, sx, 440, '#14171d', 6); line(c, sx, 444, sx + (sx < 0 ? 40 : -40), 436, '#14171d', 5);
    const hx = sx + (sx < 0 ? 40 : -40);
    rr(c, hx - 14, 432, 28, 8, 3, '#22262e'); c.fillStyle = '#ffd59a'; c.fillRect(hx - 11, 439, 22, 3);
  }
  // rooftop
  c.fillStyle = '#141924'; c.fillRect(-WALL, -40, BW + WALL * 2, 40);
  c.fillStyle = '#262d3c'; c.fillRect(-WALL - 6, -46, BW + WALL * 2 + 12, 8);
  // roof door housing over the stairwell
  box(c, 1240, -110, 180, 70, '#1e2431'); door(c, 1300, -40, 44, 62, '#3a2a2a');
  // water tower
  for (const lx of [1020, 1100]) line(c, lx, -40, lx + (lx < 1060 ? 10 : -10), -112, '#14171d', 4);
  line(c, 1022, -76, 1098, -76, '#14171d', 2);
  rr(c, 1012, -176, 96, 66, 6, '#3a2e26'); for (let x = 1020; x < 1106; x += 12) line(c, x, -172, x, -112, '#2a201a', 1.5);
  c.fillStyle = '#2a201a'; c.beginPath(); c.moveTo(1006, -176); c.lineTo(1060, -206); c.lineTo(1114, -176); c.fill();
  // AC units
  box(c, 90, -78, 90, 38, '#2c3240'); c.fillStyle = '#1a1e28'; c.beginPath(); c.arc(135, -59, 13, 0, 7); c.fill();
  box(c, 196, -66, 50, 26, '#2c3240');
  // antenna
  line(c, 720, -40, 720, -200, '#14171d', 3); line(c, 708, -130, 732, -130, '#14171d', 2); line(c, 712, -164, 728, -164, '#14171d', 2);
  // rooftop sign (letters are lit live)
  box(c, 330, -110, 360, 64, '#10141e'); line(c, 360, -46, 360, -40, '#10141e', 4); line(c, 660, -46, 660, -40, '#10141e', 4);

  // outer walls and facade piers
  for (const wx of [-WALL, BW]) {
    c.fillStyle = '#2b3243'; c.fillRect(wx, -40, WALL, 760);
    c.fillStyle = '#3a4357'; c.fillRect(wx + (wx < 0 ? 0 : WALL - 4), -40, 4, 760);
    c.fillStyle = '#1a1f2b'; c.fillRect(wx + (wx < 0 ? WALL - 3 : 0), -40, 3, 760);
    for (let y = -30; y < 720; y += 9) { const v = hash(y * 0.7 + wx); if (v > 0.5) { c.fillStyle = '#232a39'; c.fillRect(wx + 4 + v * 14, y, 2, 2); } }
  }
  const ext = c.createLinearGradient(0, -40, 0, 720);
  ext.addColorStop(0, '#161b28'); ext.addColorStop(1, '#10141d');
  // slabs
  for (let f = 0; f <= 3; f++) {
    const y = f === 3 ? 720 : floorY(f + 1) - FH + INNER; // slab under each floor
    void y;
  }
  for (const f of [1, 2, 3]) {
    const y = floorY(f);
    c.fillStyle = '#2b3243'; c.fillRect(-WALL, y, BW + WALL * 2, SLAB);
    c.fillStyle = '#4a5368'; c.fillRect(-WALL, y, BW + WALL * 2, 2.5);
    c.fillStyle = '#1a1f2b'; c.fillRect(-WALL, y + SLAB - 3, BW + WALL * 2, 3);
    for (let x = -WALL; x < BW + WALL; x += 7) { const v = hash(x + f * 99); if (v > 0.55) { c.fillStyle = '#222838'; c.fillRect(x, y + 5 + v * 8, 2, 2); } }
  }
  // roof slab
  c.fillStyle = '#2b3243'; c.fillRect(-WALL, 0, BW + WALL * 2, SLAB);
  c.fillStyle = '#4a5368'; c.fillRect(-WALL, 0, BW + WALL * 2, 2.5);
  c.fillStyle = '#1a1f2b'; c.fillRect(-WALL, SLAB - 3, BW + WALL * 2, 3);

  for (const room of rooms) drawRoom(c, room);

  // partitions with door frames between rooms
  for (const f of [1, 2, 3] as Floor[]) {
    for (let i = 1; i < 5; i++) {
      const x = i * RW, top = ceilY(f), fy = floorY(f);
      const right = rooms.find(r => r.floor === f && r.x === i), left = rooms.find(r => r.floor === f && r.x === i - 1);
      c.fillStyle = '#2b3243'; c.fillRect(x - 7, top, 14, 34);
      c.fillStyle = '#4a5368'; c.fillRect(x - 7, top + 32, 14, 2);
      // door frame trim
      c.fillStyle = '#3a4152'; c.fillRect(x - 9, top + 34, 3, fy - top - 40); c.fillRect(x + 6, top + 34, 3, fy - top - 40);
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(x - 6, top + 35, 12, fy - top - 41);
      if (right?.restricted || left?.restricted) {
        const side = right?.restricted ? 1 : -1;
        rr(c, x + side * 14 - 4, top + 96, 8, 14, 1, '#20242c');
        c.fillStyle = '#8a1f1f'; c.fillRect(x - 10, top + 26, 20, 6);
      }
    }
  }
  // floor numbers on the outer walls
  for (const f of [1, 2, 3]) {
    text(c, String(f), -WALL / 2, ceilY(f) + 40, `26px ${TITLE}`, 'rgba(255,179,71,0.55)', 'center');
    text(c, String(f), BW + WALL / 2, ceilY(f) + 40, `26px ${TITLE}`, 'rgba(255,179,71,0.55)', 'center');
  }
  // foundation and lobby canopy
  c.fillStyle = '#20263a'; c.fillRect(-WALL - 10, 720, BW + WALL * 2 + 20, 10);
  box(c, -WALL - 70, 520, 70, 10, '#2a3142');
  c.fillStyle = 'rgba(255,200,130,0.5)'; c.fillRect(-WALL - 66, 530, 62, 2);
}

function drawVan(c: C2, x: number, gy: number) {
  c.save(); c.translate(x, gy);
  c.fillStyle = 'rgba(0,0,0,0.45)'; c.beginPath(); c.ellipse(100, 2, 100, 6, 0, 0, 7); c.fill();
  c.beginPath(); c.moveTo(8, -14); c.lineTo(8, -88); c.quadraticCurveTo(10, -96, 20, -96); c.lineTo(150, -96); c.lineTo(178, -62); c.lineTo(194, -56); c.quadraticCurveTo(200, -54, 200, -44); c.lineTo(200, -14); c.closePath();
  c.fillStyle = '#2a2f38'; c.fill(); c.strokeStyle = OL; c.lineWidth = 1.5; c.stroke();
  c.fillStyle = '#323843'; c.fillRect(10, -94, 136, 6);
  c.fillStyle = '#121620'; c.beginPath(); c.moveTo(152, -90); c.lineTo(174, -62); c.lineTo(152, -62); c.closePath(); c.fill();
  c.fillStyle = 'rgba(120,150,200,0.15)'; c.beginPath(); c.moveTo(156, -86); c.lineTo(160, -86); c.lineTo(166, -66); c.lineTo(162, -66); c.fill();
  line(c, 110, -90, 110, -16, '#1c2029', 1.5); line(c, 148, -90, 148, -16, '#1c2029', 1.5);
  text(c, 'BRIGHTCLEAN', 60, -58, `12px ${TITLE}`, 'rgba(160,200,200,0.35)', 'center');
  c.fillStyle = '#ffcf80'; c.fillRect(194, -46, 5, 6);
  c.fillStyle = '#8a1f1f'; c.fillRect(8, -50, 4, 10);
  for (const wx of [44, 162]) { c.fillStyle = '#0c0e12'; c.beginPath(); c.arc(wx, -12, 14, 0, 7); c.fill(); c.fillStyle = '#4a505c'; c.beginPath(); c.arc(wx, -12, 6, 0, 7); c.fill(); }
  c.restore();
}

// ---------- the city behind ----------

function drawSkyline(c: C2, w: number, h: number) {
  for (let layer = 0; layer < 3; layer++) {
    let x = -20;
    const col = ['#0d1324', '#10172a', '#141c33'][layer];
    while (x < w + 20) {
      const n = x * 0.17 + layer * 57;
      const bw = 40 + hash(n) * 90;
      const bh = h * (0.18 + layer * 0.1) + hash(n + 1) * h * (0.35 - layer * 0.06);
      c.fillStyle = col; c.fillRect(x, h - bh, bw, bh);
      if (hash(n + 4) > 0.75) { c.fillRect(x + bw * 0.4, h - bh - 30, 4, 30); c.fillStyle = '#ff3b3b'; c.globalAlpha = 0.7; c.fillRect(x + bw * 0.4, h - bh - 32, 4, 3); c.globalAlpha = 1; }
      for (let wy = h - bh + 8; wy < h - 6; wy += 11) for (let wx = x + 6; wx < x + bw - 6; wx += 9) {
        const v = hash(wx * 0.91 + wy * 3.7 + layer);
        if (v > 0.8 - layer * 0.04) { c.globalAlpha = 0.2 + layer * 0.15 + (v - 0.8) * 1.5; c.fillStyle = v > 0.96 ? '#9dbbff' : '#ffc070'; c.fillRect(wx, wy, 3.5, 4.5); c.globalAlpha = 1; }
      }
      x += bw + 4 + hash(n + 2) * 10;
    }
  }
}

// ---------- the scene ----------

interface Cam { x: number; y: number; s: number }
interface Placed { a: ActorView; sx: number; sy: number; h: number; box: { x0: number; x1: number; y0: number; y1: number } }

export class Scene implements SceneAPI {
  private ctx: C2;
  private W = 0; H = 0; private dpr = 1;
  /** CSS pixels per layout pixel (below 1 on short screens). */
  private k = 1;
  private cam: Cam = { x: BW / 2, y: 400, s: 0.8 };
  private camReady = false;
  private base: HTMLCanvasElement | null = null;
  private dark: HTMLCanvasElement | null = null;
  private glow: HTMLCanvasElement | null = null;
  private sky: HTMLCanvasElement | null = null;
  private skyline: HTMLCanvasElement | null = null;
  private vignette: HTMLCanvasElement | null = null;
  private res = 0;
  private dirty = true;
  private rooms: E.Room[] = E.ROOMS;
  private placed: Placed[] = [];
  private mouse: { x: number; y: number } | null = null;
  private sprites = new Map<string, HTMLCanvasElement>();
  private tmpB = document.createElement('canvas');
  private tmpR = document.createElement('canvas');
  private wrapCache = new Map<string, string[]>();
  private lastFocusFloor = 1;
  private v: ViewState | null = null;
  private lastTagFont = '';

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('mousemove', e => { const r = canvas.getBoundingClientRect(); this.mouse = { x: e.clientX - r.left, y: e.clientY - r.top }; });
    canvas.addEventListener('mouseleave', () => { this.mouse = null; });
    const fonts = (document as any).fonts as FontFaceSet | undefined;
    if (fonts) {
      Promise.all([`13px ${MONO}`, `26px ${TITLE}`, `600 15px ${SPEECH}`, `700 15px ${SPEECH}`, `500 15px ${SPEECH}`, `italic 600 15px ${SPEECH}`]
        .map(f => fonts.load(f).catch(() => null))).then(() => { this.dirty = true; this.wrapCache.clear(); this.widths.clear(); });
      fonts.addEventListener?.('loadingdone', () => { this.dirty = true; this.wrapCache.clear(); this.widths.clear(); });
    }
    this.resize();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    // Short screens (phones held sideways): lay the scene out as if the screen were taller, then draw it
    // shrunk to fit, so bubbles, tags and the minimap keep their size relative to the world.
    const k = r.height < 600 ? Math.max(0.6, r.height / 640) : 1;
    this.k = k;
    const dpr = Math.min(2, window.devicePixelRatio || 1) * k;
    const W = Math.max(1, r.width / k), H = Math.max(1, r.height / k);
    if (W === this.W && H === this.H && dpr === this.dpr) return;
    this.W = W; this.H = H; this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(H * dpr);
    this.sky = null; this.vignette = null;
    const want = Math.min(2.2, Math.max(this.normalScale(), this.H / (2.2 * FH)) * dpr * 1.05);
    if (!this.base || Math.abs(want - this.res) / this.res > 0.2) this.dirty = true;
    this.camReady = false;
  }

  // ---------- camera ----------

  private normalScale() { return clamp(Math.min(this.W / 1580, this.H / 430), 0.35, 2); }

  private camTarget(v: ViewState): Cam {
    if (v.camera) {
      const s = this.H / (v.camera.span * FH);
      return { x: v.camera.x * RW, y: floorY(v.camera.floor) - INNER / 2 - 18, s };
    }
    if (v.overview) {
      const s = Math.min(this.W / 2150, this.H / 1060);
      return { x: BW / 2, y: (Y0 + 40 + 790) / 2, s };
    }
    const s = v.span ? Math.max(this.H / (v.span * FH), Math.min(this.W / 1580, this.H / 430)) : this.normalScale();
    const focus = v.actors.find(a => a.id === v.focus) ?? v.actors.find(a => a.id === 'you');
    const f = focus?.floor ?? this.lastFocusFloor;
    this.lastFocusFloor = f;
    let y = floorY(f) - INNER / 2 - 18;
    const halfH = this.H / 2 / s;
    // the top of the view sits just above the floor 3 ceiling (the HUD covers about the top 100 px),
    // so the roof and its sign never eat the screen during play
    const top = ceilY(3) - 96 / s, bottom = 800;
    if (halfH * 2 >= bottom - top) y = top + halfH; else y = clamp(y, top + halfH, bottom - halfH);
    let x = BW / 2;
    const halfW = this.W / 2 / s;
    if (halfW * 2 < BW + 60 && focus) x = clamp(focus.x * RW, -40 + halfW, BW + 40 - halfW);
    return { x, y, s };
  }

  private sx(wx: number) { return (wx - this.cam.x) * this.cam.s + this.W / 2; }
  private sy(wy: number) { return (wy - this.cam.y) * this.cam.s + this.H / 2; }

  // ---------- caches ----------

  private build() {
    this.dirty = false;
    this.res = Math.min(2.2, Math.max(this.normalScale(), this.H / (2.2 * FH)) * this.dpr * 1.05);
    const res = this.res;
    const w = Math.ceil((X1 - X0) * res), h = Math.ceil((Y1 - Y0) * res);
    const base = this.base ?? document.createElement('canvas');
    base.width = w; base.height = h;
    const c = base.getContext('2d')!;
    c.setTransform(res, 0, 0, res, -X0 * res, -Y0 * res);
    c.clearRect(X0, Y0, X1 - X0, Y1 - Y0);
    drawBuilding(c, this.rooms);
    this.base = base;

    // light maps at half resolution
    const lr = res * 0.5;
    const lw = Math.ceil((X1 - X0) * lr), lh = Math.ceil((Y1 - Y0) * lr);
    const dark = this.dark ?? document.createElement('canvas'); dark.width = lw; dark.height = lh;
    const glow = this.glow ?? document.createElement('canvas'); glow.width = lw; glow.height = lh;
    const d = dark.getContext('2d')!, gl = glow.getContext('2d')!;
    d.setTransform(lr, 0, 0, lr, -X0 * lr, -Y0 * lr); gl.setTransform(lr, 0, 0, lr, -X0 * lr, -Y0 * lr);
    d.clearRect(X0, Y0, X1 - X0, Y1 - Y0); gl.clearRect(X0, Y0, X1 - X0, Y1 - Y0);
    const cone = this.sprite('cone', '#ffffff'), pool = this.sprite('pool', '#ffffff');
    for (const room of this.rooms) {
      const kind = ROOM_KIND[room.id];
      const x0 = room.x * RW, top = ceilY(room.floor);
      d.fillStyle = room.restricted ? 'rgba(2,3,9,0.68)' : 'rgba(3,5,12,0.56)';
      d.fillRect(x0, top, RW, INNER);
      d.save(); d.beginPath(); d.rect(x0, top, RW, INNER); d.clip();
      gl.save(); gl.beginPath(); gl.rect(x0, top, RW, INNER); gl.clip();
      d.globalCompositeOperation = 'destination-out';
      gl.globalCompositeOperation = 'lighter';
      const warm = room.restricted ? '#ff4636' : kind === 'server' ? '#6aa8ff' : LAMP;
      const warmCone = this.sprite('cone', warm), warmPool = this.sprite('pool', warm);
      for (const lx of LAMPS[kind].xs) {
        const cx = x0 + lx, cy = top + 30;
        const cw = room.restricted ? 220 : 270;
        d.globalAlpha = room.restricted ? 0.7 : 0.85;
        d.drawImage(cone, cx - cw / 2, cy - 10, cw, INNER + 20);
        d.drawImage(cone, cx - cw * 0.35, cy - 10, cw * 0.7, INNER + 20);
        d.drawImage(pool, cx - cw * 0.55, top + 170, cw * 1.1, 70);
        gl.globalAlpha = room.restricted ? 0.34 : 0.2;
        gl.drawImage(warmCone, cx - cw / 2, cy - 10, cw, INNER + 20);
        gl.globalAlpha = room.restricted ? 0.4 : 0.42;
        gl.drawImage(warmPool, cx - cw * 0.45, top + 178, cw * 0.9, 56);
        gl.globalAlpha = 0.8;
        gl.drawImage(warmPool, cx - 40, cy - 22, 80, 30);
      }
      // windows and screens let in a little cold light
      const cold = this.sprite('pool', '#5a7ac0');
      if (['office', 'hall1', 'hall2', 'hall3', 'chief', 'lobby'].includes(kind)) {
        d.globalAlpha = 0.35; d.drawImage(pool, x0 + 10, top + 30, RW - 20, 120);
        gl.globalAlpha = 0.25; gl.drawImage(cold, x0 + 20, top + 30, RW - 40, 110);
      }
      if (kind === 'break') { const vg = this.sprite('pool', '#ff6a5a'); gl.globalAlpha = 0.55; gl.drawImage(vg, x0 + 60, top + 40, 100, 170); d.globalAlpha = 0.6; d.drawImage(pool, x0 + 60, top + 50, 100, 160); }
      if (kind === 'desk') { const mg = this.sprite('pool', '#6ac0ff'); gl.globalAlpha = 0.3; gl.drawImage(mg, x0 + 90, top + 20, 220, 150); d.globalAlpha = 0.55; d.drawImage(pool, x0 + 90, top + 20, 220, 160); }
      if (kind === 'server') { const sg = this.sprite('pool', '#39FF88'); gl.globalAlpha = 0.18; gl.drawImage(sg, x0, top + 40, RW, 170); }
      if (kind === 'vault') { d.globalAlpha = 0.5; d.drawImage(pool, x0 + 40, top + 20, 200, 190); }
      d.restore(); gl.restore();
      d.globalCompositeOperation = 'source-over'; gl.globalCompositeOperation = 'source-over';
      d.globalAlpha = 1; gl.globalAlpha = 1;
    }
    // street lamps and the lobby spill outside
    gl.globalCompositeOperation = 'lighter';
    const sl = this.sprite('cone', LAMP), sp = this.sprite('pool', LAMP);
    for (const sx of [-150 + 40, 1680 - 40]) { gl.globalAlpha = 0.22; gl.drawImage(sl, sx - 120, 436, 240, 300); gl.globalAlpha = 0.45; gl.drawImage(sp, sx - 130, 700, 260, 60); gl.globalAlpha = 0.9; gl.drawImage(sp, sx - 30, 424, 60, 30); }
    gl.globalAlpha = 0.4; gl.drawImage(sp, -60, 690, 120, 50);
    gl.globalAlpha = 1; gl.globalCompositeOperation = 'source-over';
    this.dark = dark; this.glow = glow;
  }

  /** Soft light sprites, made once per colour. */
  private sprite(kind: 'cone' | 'pool' | 'dot', col: string): HTMLCanvasElement {
    const key = kind + col;
    let s = this.sprites.get(key);
    if (s) return s;
    s = document.createElement('canvas');
    const c = s.getContext('2d')!;
    if (kind === 'cone') {
      s.width = 128; s.height = 256;
      // a soft cone: a radial falloff from the lamp, faded hard toward the sides
      const g = c.createRadialGradient(64, 0, 2, 64, 0, 256);
      g.addColorStop(0, col); g.addColorStop(0.25, col + 'b0'); g.addColorStop(0.7, col + '30'); g.addColorStop(1, col + '00');
      c.fillStyle = g;
      c.beginPath(); c.moveTo(46, 0); c.lineTo(82, 0); c.lineTo(128, 256); c.lineTo(0, 256); c.closePath();
      c.save(); c.clip(); c.fillRect(0, 0, 128, 256); c.restore();
      for (let pass = 0; pass < 2; pass++) {
        c.globalCompositeOperation = 'destination-in';
        const e = c.createLinearGradient(0, 0, 128, 0);
        e.addColorStop(0, '#0000'); e.addColorStop(0.42, '#000f'); e.addColorStop(0.58, '#000f'); e.addColorStop(1, '#0000');
        c.fillStyle = e; c.fillRect(0, 0, 128, 256);
      }
      c.globalCompositeOperation = 'source-over';
    } else {
      s.width = 128; s.height = 128;
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, col); g.addColorStop(0.4, col + '88'); g.addColorStop(1, col + '00');
      c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    }
    this.sprites.set(key, s);
    return s;
  }

  private buildSky() {
    const W = this.W, H = this.H, dpr = this.dpr;
    const sky = document.createElement('canvas'); sky.width = Math.ceil(W * dpr); sky.height = Math.ceil(H * dpr);
    const c = sky.getContext('2d')!; c.scale(dpr, dpr);
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#05070f'); g.addColorStop(0.55, '#0c1224'); g.addColorStop(0.85, '#1c1a2c'); g.addColorStop(1, '#2a2030');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(200,210,255,${0.1 + hash(i) * 0.35})`; c.fillRect(hash(i * 3) * W, hash(i * 7) * H * 0.4, 1.2, 1.2); }
    // moon
    const mx = W * 0.82, my = H * 0.13;
    const mg = c.createRadialGradient(mx, my, 10, mx, my, 120); mg.addColorStop(0, 'rgba(200,215,255,0.22)'); mg.addColorStop(1, 'rgba(200,215,255,0)');
    c.fillStyle = mg; c.fillRect(mx - 120, my - 120, 240, 240);
    c.fillStyle = '#dfe5f2'; c.beginPath(); c.arc(mx, my, 18, 0, 7); c.fill();
    c.fillStyle = '#c4cbdc'; c.beginPath(); c.arc(mx - 5, my - 4, 4, 0, 7); c.arc(mx + 6, my + 5, 3, 0, 7); c.fill();
    this.sky = sky;
    if (!this.skyline) {
      const sl = document.createElement('canvas'); sl.width = 2600; sl.height = 520;
      drawSkyline(sl.getContext('2d')!, 2600, 520);
      this.skyline = sl;
    }
    const vg = document.createElement('canvas'); vg.width = Math.ceil(W / 2); vg.height = Math.ceil(H / 2);
    const vc = vg.getContext('2d')!;
    const rg = vc.createRadialGradient(W / 4, H / 4, Math.min(W, H) * 0.25, W / 4, H / 4, Math.max(W, H) * 0.42);
    rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, 'rgba(0,0,0,0.55)');
    vc.fillStyle = rg; vc.fillRect(0, 0, vg.width, vg.height);
    this.vignette = vg;
  }

  // ---------- frame ----------

  render(v: ViewState, dt: number) {
    this.v = v;
    if (this.W < 2 || this.H < 2) return;
    if (this.dirty || !this.base) this.build();
    if (!this.sky) this.buildSky();
    const tgt = this.camTarget(v);
    if (!this.camReady) { this.cam = { ...tgt }; this.camReady = true; }
    else {
      const k = 1 - Math.exp(-Math.min(0.1, Math.max(0, dt)) * 4.2);
      // ease the scale in log space so zooming feels even
      this.cam.s = Math.exp(lerp(Math.log(this.cam.s), Math.log(tgt.s), k));
      this.cam.x = lerp(this.cam.x, tgt.x, k); this.cam.y = lerp(this.cam.y, tgt.y, k);
    }
    const ctx = this.ctx, dpr = this.dpr, W = this.W, H = this.H, t = v.t;
    const s = this.cam.s;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;

    // sky, skyline with parallax, rain
    ctx.drawImage(this.sky!, 0, 0, W, H);
    const sl = this.skyline!;
    const ps = s * 0.75;
    const slX = W / 2 - (this.cam.x * 0.35) * ps - 1300 * ps;
    const slY = this.sy(742) - 520 * ps * 0.95 + (this.cam.y - 400) * s * 0.25;
    ctx.globalAlpha = 0.95;
    const tile = 2600 * ps;
    for (let x = slX - Math.ceil(slX / tile) * tile; x < W; x += tile) ctx.drawImage(sl, x, slY, tile + 1, 520 * ps);
    ctx.globalAlpha = 1;
    this.rain(t);

    // the building
    const wx0 = this.sx(X0), wy0 = this.sy(Y0), ww = (X1 - X0) * s, wh = (Y1 - Y0) * s;
    ctx.drawImage(this.base!, wx0, wy0, ww, wh);
    if (wy0 + wh < H) { ctx.fillStyle = '#0b0d12'; ctx.fillRect(0, wy0 + wh - 1, W, H - wy0 - wh + 1); }
    if (wx0 > 0) { ctx.fillStyle = '#0b0d12'; ctx.fillRect(0, this.sy(742), wx0 + 1, H); }
    if (wx0 + ww < W) { ctx.fillStyle = '#0b0d12'; ctx.fillRect(wx0 + ww - 1, this.sy(742), W, H); }
    this.worldLayer(() => this.liveProps(v));

    // people
    this.placed = [];
    const settled = Math.abs(this.cam.s - tgt.s) / tgt.s < 0.002;
    // draw order on a floor: guards, then the Chief and his desk (so nobody hides him), then the guard
    // you talk to, then you (always in front of every guard, so a crowd never hides you)
    const isYou = (a: ActorView) => a.id === 'you' || a.look.kind === 'player';
    const rank = (a: ActorView) => isYou(a) || a.id === v.focus ? 3 : a.selected ? 2 : (a.id === 'chief' || a.look.kind === 'chief') ? 1 : 0;
    const sorted = [...v.actors].sort((a, b) => (b.floor - a.floor) || rank(a) - rank(b) || a.x - b.x);
    for (const a of sorted) {
      const px = this.sx(a.x * RW), py = this.sy(footY(a.floor));
      const h = CH * s;
      const bx = characterBox(h, a.look, a.facing);
      if (px + bx.x1 < -40 || px + bx.x0 > W + 40 || py + bx.y0 > H + 40 || py < -20) continue;
      this.placed.push({ a, sx: px, sy: py, h, box: bx });
      if (a.sharp) this.glowAt(px, py - h * 0.5, h * 0.75, '#b38cff', 0.55 + 0.15 * Math.sin(t * 4));
      if (a.id === 'chief' && v.chiefAwake) this.glowAt(px, py - h * 0.5, h * 1.1, '#ff3b3b', 0.6 + 0.2 * Math.sin(t * 6));
      if (a.selected) this.outlined(a, px, py, h, t, settled);
      else this.drawActor(a, px, py, h, t, settled);
      if (a.id === 'chief' || a.look.kind === 'chief') this.chiefDesk(a, px, py, h, v);
    }

    // light and shadow over everyone
    ctx.drawImage(this.dark!, wx0, wy0, ww, wh);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = v.alarm ? 0.45 : 1;
    ctx.drawImage(this.glow!, wx0, wy0, ww, wh);
    ctx.globalAlpha = 1;
    this.liveLights(v);
    ctx.globalCompositeOperation = 'source-over';
    if (v.alarm) this.alarmPulse(v);
    // a thin green rim on the player, drawn over the shadows, so you can always find yourself
    const yp = this.placed.find(p => p.a.id === 'you');
    if (yp && !v.camera) this.rim(yp, t, settled, RADIO, 0.5);

    // over the world: trails, tags, Zs, bubbles, marker, hint. None of it once the run has ended.
    const ended = !!v.ended || !!v.g?.outcome;
    if (!ended) {
      for (const tr of v.trails) this.trail(tr.from, tr.to, tr.age, tr.bad, false);
      this.lastTagFont = '';
      const named = this.nameGuard(v);
      for (const p of this.placed) this.tags(p, v, named);
    }
    this.chiefZs(v);
    if (!ended) {
      this.keypadCue(v);
      this.marker(v);
      this.hint(v);
      this.bubbles(v);
    }
    ctx.drawImage(this.vignette!, 0, 0, W, H);
    if (!v.overview && !v.camera) this.minimap(v);
    if (v.letterbox && v.letterbox > 0) {
      const bh = Math.round(H * 0.11 * Math.min(1, v.letterbox));
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, bh); ctx.fillRect(0, H - bh, W, bh);
    }
    this.hover();
  }

  private worldLayer(fn: () => void) {
    const c = this.ctx, s = this.cam.s, dpr = this.dpr;
    c.save();
    c.setTransform(dpr * s, 0, 0, dpr * s, dpr * (this.W / 2 - this.cam.x * s), dpr * (this.H / 2 - this.cam.y * s));
    fn();
    c.restore();
  }

  private rain(t: number) {
    const c = this.ctx, W = this.W, H = this.H;
    c.strokeStyle = 'rgba(160,180,220,0.13)'; c.lineWidth = 1;
    c.beginPath();
    for (let i = 0; i < 140; i++) {
      const x = (hash(i) * W * 1.2 + t * 90) % (W * 1.2) - W * 0.1;
      const y = (hash(i * 3.3) * H + t * (520 + hash(i) * 200)) % (H + 40) - 20;
      c.moveTo(x, y); c.lineTo(x - 4, y + 16);
    }
    c.stroke();
  }

  private glowAt(x: number, y: number, r: number, col: string, a: number) {
    const c = this.ctx;
    c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = clamp(a, 0, 1);
    c.drawImage(this.sprite('pool', col), x - r, y - r, r * 2, r * 2);
    c.restore();
  }

  private spr = new Map<string, HTMLCanvasElement>();
  private sprPx = 0;
  /** Idle and walking people come from a bitmap cache; rarer poses are drawn live. */
  private drawActor(a: ActorView, px: number, py: number, h: number, t: number, settled: boolean) {
    const sp = this.sprite4(a, h, t, settled);
    if (!sp) { drawCharacter(this.ctx, px, py, h, a.look, a.pose, t, a.facing, { bag: a.bag }); return; }
    const br = a.pose === 'idle' ? 1 + 0.007 * Math.sin(t * 1.9 + a.x * 7.3) : 1;
    this.ctx.drawImage(sp.c, px - sp.ox * sp.k, py - sp.oy * sp.k * br, sp.c.width * sp.k, sp.c.height * sp.k * br);
  }

  private sprite4(a: ActorView, h: number, t: number, settled: boolean): { c: HTMLCanvasElement; ox: number; oy: number; k: number } | null {
    const fr = spriteFrame(a.look, a.pose, t);
    if (!fr) return null;
    const dpr = this.dpr;
    const ctx = this.ctx; void ctx;
    // exact size when the camera is still, a size ladder while it zooms
    const hq = settled ? Math.round(h * dpr) : Math.round(Math.pow(1.08, Math.round(Math.log(h * dpr) / Math.log(1.08))));
    const key = lookKey(a.look) + '|' + a.pose + fr.key + '|' + a.facing + '|' + hq + (a.bag ? '|b' : '');
    let c = this.spr.get(key);
    const hh = hq; // device pixels
    // the cleaner's cart is in front while she walks and parked behind her while she talks
    const cart = a.look.kind === 'player' && a.look.cover === 'cleaner';
    const front = cart ? 0.7 : 0.46, back = cart ? 0.62 : 0.42;
    const x0 = a.facing === 1 ? -back : -front, x1 = a.facing === 1 ? front : back;
    const lh = hh * (a.look.height || 1);
    const w = Math.ceil((x1 - x0) * lh) + 4, H = Math.ceil(1.3 * lh) + 4;
    const ox = Math.round(-x0 * lh) + 2, oy = Math.round(1.22 * lh) + 2;
    if (!c) {
      c = document.createElement('canvas'); c.width = w; c.height = H;
      drawCharacter(c.getContext('2d')!, ox, oy, hh, a.look, a.pose, fr.t, a.facing, { bag: a.bag });
      this.sprPx += w * H;
      while (this.sprPx > 9e6 && this.spr.size) {
        const [k0, c0] = this.spr.entries().next().value as [string, HTMLCanvasElement];
        this.spr.delete(k0); this.sprPx -= c0.width * c0.height;
      }
    } else this.spr.delete(key);
    this.spr.set(key, c);
    return { c, ox, oy, k: h / hh };
  }

  private outlined(a: ActorView, px: number, py: number, h: number, t: number, settled: boolean) {
    // white silhouette outline around the guard you are talking to, built from the cached frame
    const sp = this.sprite4(a, h, t, settled);
    if (!sp) { drawCharacter(this.ctx, px, py, h, a.look, a.pose, t, a.facing, { bag: a.bag }); return; }
    const B = this.tmpB;
    if (B.width !== sp.c.width || B.height !== sp.c.height) { B.width = sp.c.width; B.height = sp.c.height; }
    const bc = B.getContext('2d')!;
    bc.globalCompositeOperation = 'source-over'; bc.clearRect(0, 0, B.width, B.height);
    bc.drawImage(sp.c, 0, 0); bc.globalCompositeOperation = 'source-in'; bc.fillStyle = '#ffffff'; bc.fillRect(0, 0, B.width, B.height);
    bc.globalCompositeOperation = 'source-over';
    const c = this.ctx, x = px - sp.ox * sp.k, y = py - sp.oy * sp.k, w = sp.c.width * sp.k, hh = sp.c.height * sp.k;
    const d = 2.2;
    for (const [dx, dy] of [[-d, 0], [d, 0], [0, -d], [0, d], [-d * 0.7, -d * 0.7], [d * 0.7, -d * 0.7], [-d * 0.7, d * 0.7], [d * 0.7, d * 0.7]]) c.drawImage(B, x + dx, y + dy, w, hh);
    c.drawImage(sp.c, x, y, w, hh);
  }

  /** Only the outline of an actor (no body), in a colour, so it shows over the shadow layer. */
  private rim(p: Placed, t: number, settled: boolean, col: string, alpha: number) {
    const sp = this.sprite4(p.a, p.h, t, settled);
    if (!sp) { this.glowAt(p.sx, p.sy - p.h * 0.5, p.h * 0.5, col, 0.12); return; }
    const d = 1.7 / sp.k, pad = Math.ceil(d) + 2;
    const R = this.tmpR, W = sp.c.width + pad * 2, H = sp.c.height + pad * 2;
    if (R.width !== W || R.height !== H) { R.width = W; R.height = H; }
    const rc = R.getContext('2d')!;
    rc.globalCompositeOperation = 'source-over'; rc.clearRect(0, 0, W, H);
    for (const [dx, dy] of [[-d, 0], [d, 0], [0, -d], [0, d], [-d * 0.7, -d * 0.7], [d * 0.7, -d * 0.7], [-d * 0.7, d * 0.7], [d * 0.7, d * 0.7]]) rc.drawImage(sp.c, pad + dx, pad + dy);
    rc.globalCompositeOperation = 'source-in'; rc.fillStyle = col; rc.fillRect(0, 0, W, H);
    rc.globalCompositeOperation = 'destination-out'; rc.drawImage(sp.c, pad, pad);
    rc.globalCompositeOperation = 'source-over';
    const c = this.ctx;
    c.save(); c.globalAlpha = alpha;
    c.drawImage(R, p.sx - (sp.ox + pad) * sp.k, p.sy - (sp.oy + pad) * sp.k, W * sp.k, H * sp.k);
    c.restore();
  }

  /** The vault room the player is standing in, or null. */
  private vaultRoomIfIn(v: ViewState): E.Room | null {
    const vr = this.rooms.find(r => r.id === (v.g?.world?.vault?.roomId ?? 'f3-vault')) ?? this.rooms.find(r => r.id === 'f3-vault');
    const you = v.actors.find(a => a.id === 'you');
    if (!vr || !you || v.vaultOpen || v.g?.looted) return null;
    if (v.g?.playerRoom !== vr.id || you.floor !== vr.floor) return null;
    return vr;
  }

  /** In the vault room: the keypad pulses green with a KEYPAD label over it. */
  private keypadCue(v: ViewState) {
    const vr = this.vaultRoomIfIn(v);
    if (!vr) return;
    const c = this.ctx, s = this.cam.s, t = v.t;
    const x0 = this.sx(vr.x * RW + 246), y0 = this.sy(ceilY(vr.floor) + 78), w = 34 * s, h = 56 * s;
    const pulse = 0.5 + 0.5 * Math.sin(t * 4.5);
    this.glowAt(x0 + w / 2, y0 + h / 2, Math.max(w, h) * (0.9 + pulse * 0.35), RADIO, 0.35 + pulse * 0.35);
    c.save();
    c.strokeStyle = RADIO; c.globalAlpha = 0.55 + pulse * 0.45; c.lineWidth = 2;
    c.beginPath(); c.roundRect(x0 - 3, y0 - 3, w + 6, h + 6, 4); c.stroke();
    c.globalAlpha = 1;
    const font = `700 12px ${MONO}`;
    c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle';
    const tw = this.tw(font, 'KEYPAD'), lx = x0 + w / 2, ly = y0 - 16 - Math.sin(t * 2.2) * 2;
    c.beginPath(); c.roundRect(lx - tw / 2 - 7, ly - 9, tw + 14, 18, 4); c.fillStyle = 'rgba(4,20,10,0.92)'; c.fill();
    c.strokeStyle = RADIO; c.lineWidth = 1.2; c.stroke();
    c.fillStyle = RADIO; c.fillText('KEYPAD', lx, ly + 0.5);
    c.restore();
  }

  // ---------- live props ----------

  private liveProps(v: ViewState) {
    const c = this.ctx, t = v.t;
    const room = (id: string) => this.rooms.find(r => r.id === id)!;
    const at = (id: string) => { const r = room(id); return { x: r.x * RW, y: ceilY(r.floor) }; };
    // CCTV screens
    {
      const o = at('f1-desk');
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const x = o.x + 121 + i * 55, y = o.y + 45 + j * 45, k = i + j * 3;
        // dim night monitors; a rare glitch is a few grey scan lines, never a white screen
        const n = hash(k * 13 + Math.floor(t * 8));
        const lit = n > 0.03;
        c.fillStyle = ['#0f2536', '#12291f', '#172236', '#122133', '#1a2131', '#11292a'][k];
        c.fillRect(x, y, 44, 34);
        if (!lit) {
          c.fillStyle = 'rgba(160,180,200,0.22)';
          for (let yy = 3; yy < 34; yy += 4) c.fillRect(x, y + yy + (hash(yy + k) * 2 | 0), 44, 1);
        }
        if (lit) {
          c.fillStyle = 'rgba(150,220,255,0.16)';
          c.fillRect(x + 4, y + 24, 36, 2); c.fillRect(x + 8 + (k * 7) % 20, y + 8, 10, 16);
          if (k === (Math.floor(t / 3) % 6)) { c.fillStyle = 'rgba(200,240,255,0.3)'; c.fillRect(x + 4 + ((t * 6) % 30), y + 12, 4, 12); }
          c.fillStyle = 'rgba(255,255,255,0.05)'; c.fillRect(x, y + ((t * 30 + k * 9) % 34), 44, 3);
          c.fillStyle = '#ff3b3b'; if ((t * 1.5) % 1 < 0.5) c.fillRect(x + 38, y + 3, 3, 3);
          c.font = `6px ${MONO}`; c.fillStyle = 'rgba(200,240,255,0.45)'; c.textAlign = 'left'; c.fillText('CAM ' + (k + 1), x + 3, y + 6);
        }
      }
    }
    // elevator floor indicator follows the focus floor
    {
      const o = at('f1-elevator');
      const f = v.actors.find(a => a.id === v.focus)?.floor ?? 1;
      c.font = `11px ${MONO}`; c.fillStyle = '#ff8a3a'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(f) + (Math.sin(t * 2) > 0 ? ' ' : ''), o.x + 72, o.y + 47);
    }
    // server LEDs
    {
      const o = at('f2-server');
      for (let i = 0; i < 3; i++) for (let u = 0; u < 12; u++) for (let l = 0; l < 3; l++) {
        const n = hash(i * 100 + u * 7 + l * 3 + Math.floor(t * (2 + l * 3) + u));
        c.fillStyle = n > 0.85 ? '#ffb347' : n > 0.3 ? '#39FF88' : '#0f3a22';
        c.fillRect(o.x + 25 + i * 92 + l * 5, o.y + 52 + u * 12.5, 2.6, 2.6);
      }
      c.fillStyle = (t % 2) < 1 ? '#ff3b3b' : '#5a1010'; c.fillRect(o.x + 288, o.y + 104, 4, 3);
    }
    // vending machine glow and clock hands
    {
      const o = at('f2-break');
      c.fillStyle = `rgba(255,220,180,${0.08 + 0.03 * Math.sin(t * 3)})`; c.fillRect(o.x + 84, o.y + 60, 40, 100);
      const mins = (7 + (v.g?.t ?? 0) / 4) % 60, hrs = 3 + mins / 60;
      const cx = o.x + 226, cy = o.y + 104;
      c.strokeStyle = OL; c.lineCap = 'round';
      c.lineWidth = 2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(hrs / 12 * Math.PI * 2) * 6, cy - Math.cos(hrs / 12 * Math.PI * 2) * 6); c.stroke();
      c.lineWidth = 1.3; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(mins / 60 * Math.PI * 2) * 9, cy - Math.cos(mins / 60 * Math.PI * 2) * 9); c.stroke();
    }
    // office monitors on standby
    {
      const o = at('f2-office');
      for (const x of [30, 168]) { c.fillStyle = (t * 0.5 + x) % 3 < 1.5 ? '#ffb347' : '#5a3a10'; c.fillRect(o.x + x + 61, o.y + 131, 2, 2); }
    }
    this.vault(v);
    // rooftop sign letters with one dead letter
    {
      const word = 'MERIDIAN';
      c.font = `40px ${TITLE}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (let i = 0; i < word.length; i++) {
        const dead = i === 5 && Math.sin(t * 13) + Math.sin(t * 7.3) > 0.6;
        c.fillStyle = dead ? '#3a2a1a' : v.alarm ? '#ff5a4a' : '#ffb347';
        c.globalAlpha = dead ? 1 : 0.92;
        c.fillText(word[i], 362 + i * 42, -76);
      }
      c.globalAlpha = 1;
      c.fillStyle = (t % 1.6) < 0.3 ? '#ff3b3b' : '#4a1010'; c.beginPath(); c.arc(720, -202, 3.5, 0, 7); c.fill();
    }
  }

  private vault(v: ViewState) {
    const c = this.ctx, t = v.t;
    const r = this.rooms.find(x => x.id === (v.g?.world?.vault?.roomId ?? 'f3-vault')) ?? this.rooms.find(x => x.id === 'f3-vault')!;
    const ox = r.x * RW, oy = ceilY(r.floor);
    const cx = ox + 140, cy = oy + 112, R = 76;
    const open = v.vaultOpen;
    if (open) {
      // the vault interior: warm light on stacked gold bars and bundles of cash (bare shelves once looted)
      c.fillStyle = '#1a130b'; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
      c.save(); c.beginPath(); c.arc(cx, cy, R - 2, 0, 7); c.clip();
      const ig = c.createRadialGradient(cx + 6, cy - 8, 6, cx, cy, R);
      ig.addColorStop(0, 'rgba(255,214,130,0.55)'); ig.addColorStop(0.6, 'rgba(200,140,60,0.22)'); ig.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = ig; c.fillRect(cx - R, cy - R, R * 2, R * 2);
      // back wall panels
      c.strokeStyle = 'rgba(255,220,160,0.08)'; c.lineWidth = 1;
      for (let x = cx - R; x < cx + R; x += 22) { c.beginPath(); c.moveTo(x, cy - R); c.lineTo(x, cy + R); c.stroke(); }
      const looted = !!v.g?.looted;
      const bar = (x: number, y: number) => {
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + 2.5, y - 6); c.lineTo(x + 11.5, y - 6); c.lineTo(x + 14, y); c.closePath();
        c.fillStyle = '#e2ac2c'; c.fill(); c.strokeStyle = '#6b4a10'; c.lineWidth = 0.9; c.stroke();
        c.fillStyle = '#fff0b0'; c.fillRect(x + 3.5, y - 5.2, 7, 1.3);
      };
      const cash = (x: number, y: number) => {
        c.fillStyle = '#3f7a4a'; c.fillRect(x, y - 5, 17, 5); c.strokeStyle = '#1f3d25'; c.lineWidth = 0.8; c.strokeRect(x, y - 5, 17, 5);
        c.fillStyle = '#6bb07a'; c.fillRect(x, y - 5, 17, 1.2);
        c.fillStyle = '#e6e0c8'; c.fillRect(x + 7, y - 5, 3, 5);
      };
      const shelves = [cy - 26, cy + 14, cy + 52];
      shelves.forEach((sy, si) => {
        const half = Math.sqrt(Math.max(0, (R - 4) ** 2 - (sy - cy) ** 2));
        c.fillStyle = '#5a4630'; c.fillRect(cx - half, sy, half * 2, 4);
        c.fillStyle = '#7a6040'; c.fillRect(cx - half, sy, half * 2, 1.2);
        c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(cx - half, sy + 4, half * 2, 3);
        if (looted) { if (si === 1) { c.fillStyle = '#3f7a4a'; c.save(); c.translate(cx + 10, sy - 1); c.rotate(-0.2); c.fillRect(0, -2, 12, 3); c.restore(); } return; }
        if (si === 1) {
          // gold: three pyramids of bars
          for (const gx of [cx - 50, cx - 8, cx + 34]) {
            for (let i = 0; i < 3; i++) bar(gx + i * 14 - 14, sy);
            for (let i = 0; i < 2; i++) bar(gx + i * 14 - 7, sy - 6);
            bar(gx, sy - 12);
          }
        } else {
          // cash: stacks of bundles, a few gold bars between
          const n = Math.floor((half * 2 - 10) / 20);
          for (let i = 0; i < n; i++) {
            const x = cx - half + 6 + i * 20;
            if ((i + si) % 3 === 2) { bar(x, sy); bar(x + 1.5, sy - 6); continue; }
            const hgt = 3 + ((i * 7 + si * 3) % 3);
            for (let j = 0; j < hgt; j++) cash(x, sy - j * 5);
          }
        }
      });
      c.restore();
      // the frame lip catches the gold light
      c.strokeStyle = 'rgba(255,200,110,0.35)'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, R - 1, -1.2, 1.2); c.stroke();
      // the round door swung open on its hinge at the left, seen at an angle: face, thickness, bolts, wheel
      const hx = cx - R - 4;
      const dcx = hx - 26, rx = 34, ry = R + 2;
      // hinge arms
      c.fillStyle = '#3e4650';
      c.fillRect(hx - 8, cy - 46, 14, 18); c.fillRect(hx - 8, cy + 28, 14, 18);
      c.strokeStyle = OL; c.lineWidth = 1.2; c.strokeRect(hx - 8, cy - 46, 14, 18); c.strokeRect(hx - 8, cy + 28, 14, 18);
      // thickness (the edge facing the open vault)
      c.fillStyle = '#4a525e'; c.beginPath(); c.ellipse(dcx + 9, cy, rx, ry, 0, 0, 7); c.fill(); c.strokeStyle = OL; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#8a929c';
      for (let i = -4; i <= 4; i++) { const yy = cy + i * 16; const ex = dcx + 9 + rx * Math.sqrt(Math.max(0, 1 - (i * 16 / ry) ** 2)); c.fillRect(ex - 3, yy - 3, 9, 6); c.strokeStyle = OL; c.lineWidth = 0.8; c.strokeRect(ex - 3, yy - 3, 9, 6); }
      // face
      const fg = c.createLinearGradient(dcx - rx, cy - ry, dcx + rx, cy + ry);
      fg.addColorStop(0, '#a7afb9'); fg.addColorStop(0.55, '#727b87'); fg.addColorStop(1, '#4f5763');
      c.fillStyle = fg; c.beginPath(); c.ellipse(dcx, cy, rx, ry, 0, 0, 7); c.fill(); c.strokeStyle = OL; c.lineWidth = 2; c.stroke();
      c.strokeStyle = '#3e4650'; c.lineWidth = 2.5; c.beginPath(); c.ellipse(dcx, cy, rx - 6, ry - 12, 0, 0, 7); c.stroke();
      // gold light catching the face edge
      c.strokeStyle = 'rgba(255,205,120,0.45)'; c.lineWidth = 2; c.beginPath(); c.ellipse(dcx, cy, rx - 1, ry - 1, 0, -1.1, 1.1); c.stroke();
      for (let i = 0; i < 14; i++) {
        const an = i / 14 * Math.PI * 2;
        c.fillStyle = '#c0c7cf'; c.beginPath(); c.arc(dcx + Math.cos(an) * (rx - 3), cy + Math.sin(an) * (ry - 6), 2.2, 0, 7); c.fill();
      }
      // wheel, squashed by the angle
      c.save(); c.translate(dcx, cy); c.scale(rx / R, 1);
      c.strokeStyle = OL; c.lineWidth = 6; c.lineCap = 'round';
      for (let i = 0; i < 3; i++) { const an = i / 3 * Math.PI * 2 + 0.5; c.beginPath(); c.moveTo(Math.cos(an) * -26, Math.sin(an) * -26); c.lineTo(Math.cos(an) * 26, Math.sin(an) * 26); c.stroke(); }
      c.strokeStyle = '#c9ced5'; c.lineWidth = 3.5;
      for (let i = 0; i < 3; i++) { const an = i / 3 * Math.PI * 2 + 0.5; c.beginPath(); c.moveTo(Math.cos(an) * -25, Math.sin(an) * -25); c.lineTo(Math.cos(an) * 25, Math.sin(an) * 25); c.stroke(); }
      c.fillStyle = '#2a3038'; c.beginPath(); c.arc(0, 0, 9, 0, 7); c.fill(); c.strokeStyle = '#c9ced5'; c.lineWidth = 2; c.stroke();
      c.restore();
    } else {
      const dg = c.createRadialGradient(cx - 24, cy - 28, 8, cx, cy, R);
      dg.addColorStop(0, '#9aa3ae'); dg.addColorStop(0.6, '#6b7480'); dg.addColorStop(1, '#4a525c');
      c.fillStyle = dg; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
      c.strokeStyle = OL; c.lineWidth = 2; c.stroke();
      c.strokeStyle = '#3e4650'; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, R - 12, 0, 7); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 1.5; c.beginPath(); c.arc(cx, cy, R - 15, Math.PI * 1.05, Math.PI * 1.6); c.stroke();
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2;
        c.fillStyle = '#c0c7cf'; c.beginPath(); c.arc(cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6), 3, 0, 7); c.fill();
        c.strokeStyle = OL; c.lineWidth = 0.8; c.stroke();
      }
      // wheel handle
      c.save(); c.translate(cx, cy); c.rotate(t * 0.05);
      c.strokeStyle = OL; c.lineWidth = 7; c.lineCap = 'round';
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; c.beginPath(); c.moveTo(Math.cos(a) * -28, Math.sin(a) * -28); c.lineTo(Math.cos(a) * 28, Math.sin(a) * 28); c.stroke(); }
      c.strokeStyle = '#c9ced5'; c.lineWidth = 4;
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; c.beginPath(); c.moveTo(Math.cos(a) * -27, Math.sin(a) * -27); c.lineTo(Math.cos(a) * 27, Math.sin(a) * 27); c.stroke(); }
      c.restore();
      c.fillStyle = '#2a3038'; c.beginPath(); c.arc(cx, cy, 10, 0, 7); c.fill(); c.strokeStyle = '#c9ced5'; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#3e4650'; c.fillRect(cx - R - 14, cy - 40, 16, 22); c.fillRect(cx - R - 14, cy + 18, 16, 22);
    }
    // keypad screen and lamp
    const ok = open;
    c.fillStyle = ok ? '#0f3a22' : '#2a0e0e'; c.fillRect(ox + 251, oy + 83, 24, 9);
    c.font = `8px ${MONO}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = ok ? RADIO : '#ff6a5a';
    c.fillText(ok ? 'OPEN' : (Math.sin(t * 3) > 0 ? '----' : 'LOCK'), ox + 263, oy + 88);
    c.fillStyle = ok ? RADIO : ALARM; c.beginPath(); c.arc(ox + 263, oy + 72, 3.5, 0, 7); c.fill();
  }

  private liveLights(v: ViewState) {
    const t = v.t;
    // the flickering hall lamp on floor 1
    const hall = this.rooms.find(r => r.id === 'f1-hall');
    if (hall) {
      const fl = Math.sin(t * 23) + Math.sin(t * 7.1) + Math.sin(t * 1.3) * 1.5 > 2.4;
      if (fl) {
        const c = this.ctx;
        c.globalCompositeOperation = 'source-over';
        c.fillStyle = 'rgba(2,4,10,0.35)';
        c.fillRect(this.sx(hall.x * RW), this.sy(ceilY(hall.floor)), RW * this.cam.s, INNER * this.cam.s);
        c.globalCompositeOperation = 'lighter';
      }
    }
    // the Chief's desk lamp
    const chief = this.placed.find(p => p.a.id === 'chief');
    if (chief) {
      const lx = chief.sx + chief.a.facing * chief.h * 0.5, ly = chief.sy - chief.h * 0.62;
      this.ctx.globalAlpha = 0.55; this.ctx.drawImage(this.sprite('pool', v.chiefAwake ? '#ff3b3b' : '#ffcf80'), lx - chief.h * 0.7, ly - chief.h * 0.4, chief.h * 1.4, chief.h * 0.9); this.ctx.globalAlpha = 1;
    }
    // vault keypad
    const vr = this.rooms.find(r => r.id === 'f3-vault')!;
    this.ctx.globalAlpha = 0.4;
    const kx = this.sx(vr.x * RW + 263), ky = this.sy(ceilY(vr.floor) + 80);
    const cue = !!this.vaultRoomIfIn(v);
    if (cue) this.ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t * 4.5);
    this.ctx.drawImage(this.sprite('pool', v.vaultOpen || cue ? RADIO : ALARM), kx - 22 * this.cam.s, ky - 22 * this.cam.s, 44 * this.cam.s, 44 * this.cam.s);
    if (v.vaultOpen) { const cx = this.sx(vr.x * RW + 140), cy = this.sy(ceilY(vr.floor) + 112); this.ctx.globalAlpha = 0.6; this.ctx.drawImage(this.sprite('pool', '#ffcf6a'), cx - 120 * this.cam.s, cy - 110 * this.cam.s, 240 * this.cam.s, 220 * this.cam.s); }
    this.ctx.globalAlpha = 1;
    // torches: at most one per floor, a wary guard in a staff only room; none when v.torches is false
    for (const p of this.torchBearers(v)) {
      const c = this.ctx;
      const hx = p.sx + p.a.facing * p.h * 0.17, hy = p.sy - p.h * 0.47;
      const len = p.h * 0.85, spread = p.h * 0.13;
      const sw = Math.sin(t * 0.9 + p.a.x * 3) * p.h * 0.025;
      const ex = hx + p.a.facing * len, ey = p.sy - p.h * 0.04 + sw;
      const g = c.createLinearGradient(hx, hy, ex, ey);
      g.addColorStop(0, 'rgba(255,240,200,0.2)'); g.addColorStop(0.75, 'rgba(255,240,200,0.06)'); g.addColorStop(1, 'rgba(255,240,200,0)');
      c.fillStyle = g;
      c.beginPath(); c.moveTo(hx, hy - 1); c.lineTo(ex, ey - spread); c.lineTo(ex, ey + spread * 0.4); c.lineTo(hx, hy + 1); c.closePath(); c.fill();
      c.globalAlpha = 0.25; c.drawImage(this.sprite('pool', '#fff0c8'), ex - spread * 1.4, ey - spread * 0.5, spread * 2.8, spread * 1.0); c.globalAlpha = 1;
    }
    // the Chief's office goes red when he wakes
    if (v.chiefAwake) {
      const cr = this.rooms.find(r => r.id === 'f3-chief')!;
      this.ctx.globalAlpha = 0.35 + 0.2 * Math.sin(t * 5);
      this.ctx.drawImage(this.sprite('pool', ALARM), this.sx(cr.x * RW - 60), this.sy(ceilY(cr.floor) - 40), (RW + 120) * this.cam.s, (INNER + 80) * this.cam.s);
      this.ctx.globalAlpha = 1;
    }
  }

  private torchBearers(v: ViewState): Placed[] {
    if (v.torches === false) return [];
    const best = new Map<number, Placed>();
    for (const p of this.placed) {
      const a = p.a;
      if (!a.torch || a.look.kind !== 'guard' || a.sus < 25 || a.selected || a.pose === 'climb' || a.pose === 'sleep') continue;
      const room = this.rooms.find(r => r.floor === a.floor && r.x === Math.floor(a.x));
      if (!room?.restricted) continue;
      const cur = best.get(a.floor);
      if (!cur || a.sus > cur.a.sus) best.set(a.floor, p);
    }
    return [...best.values()];
  }

  private alarmPulse(v: ViewState) {
    const c = this.ctx, t = v.t;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
    c.save();
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = `rgba(255,40,40,${0.07 + 0.1 * pulse})`;
    c.fillRect(this.sx(-WALL), this.sy(-40), (BW + WALL * 2) * this.cam.s, 760 * this.cam.s);
    c.globalCompositeOperation = 'lighter';
    const red = this.sprite('cone', ALARM);
    c.globalAlpha = 0.25 + 0.35 * pulse;
    for (const room of this.rooms) for (const lx of LAMPS[ROOM_KIND[room.id]].xs) {
      const x = this.sx(room.x * RW + lx), y = this.sy(ceilY(room.floor) + 28);
      c.drawImage(red, x - 120 * this.cam.s, y, 240 * this.cam.s, 200 * this.cam.s);
    }
    c.restore();
    // red edge of the screen
    const g = c.createLinearGradient(0, 0, 0, this.H);
    g.addColorStop(0, `rgba(255,59,59,${0.18 * pulse})`); g.addColorStop(0.15, 'rgba(255,59,59,0)'); g.addColorStop(0.85, 'rgba(255,59,59,0)'); g.addColorStop(1, `rgba(255,59,59,${0.18 * pulse})`);
    c.fillStyle = g; c.fillRect(0, 0, this.W, this.H);
  }

  private chiefDesk(a: ActorView, px: number, py: number, h: number, v: ViewState) {
    // the big desk in front of the Chief, hiding his legs
    const c = this.ctx, k = h / 100 * (a.look.height || 1);
    const top = py - 47 * k, dx = px + a.facing * 24 * k;
    const w = 92 * k;
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(dx, py + 2, w * 0.6, 5 * k, 0, 0, 7); c.fill();
    c.lineWidth = 1.3 * k / 1.6; c.strokeStyle = OL;
    // top
    c.fillStyle = '#5a3424'; c.beginPath(); c.roundRect(dx - w / 2 - 3 * k, top - 3 * k, w + 6 * k, 5 * k, 1.5 * k); c.fill(); c.stroke();
    c.fillStyle = '#7a4a32'; c.fillRect(dx - w / 2 - 2 * k, top - 3 * k, w + 4 * k, 1.2 * k);
    // body with drawers
    c.fillStyle = '#43271b'; c.beginPath(); c.rect(dx - w / 2, top + 2 * k, w, py - top - 2 * k); c.fill(); c.stroke();
    c.fillStyle = '#4e2e20'; c.fillRect(dx - w / 2 + 4 * k, top + 6 * k, w - 8 * k, py - top - 10 * k);
    c.fillStyle = '#3a2117'; c.fillRect(dx - w / 2 + 4 * k, top + 6 * k, w - 8 * k, 2 * k);
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
      const x = dx + side * w * 0.3 - 11 * k, y = top + 9 * k + i * 12 * k;
      c.fillStyle = '#5a3626'; c.fillRect(x, y, 22 * k, 10 * k); c.strokeStyle = 'rgba(0,0,0,0.5)'; c.strokeRect(x, y, 22 * k, 10 * k);
      c.fillStyle = '#c9a24a'; c.fillRect(x + 8 * k, y + 4 * k, 6 * k, 1.6 * k);
    }
    // nameplate
    c.fillStyle = '#c9a24a'; c.beginPath(); c.roundRect(dx - 15 * k, top + 12 * k, 30 * k, 7 * k, 1 * k); c.fill(); c.strokeStyle = OL; c.stroke();
    c.font = `${Math.max(6, 4.2 * k)}px ${MONO}`; c.fillStyle = '#2a1e0e'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('THE CHIEF', dx, top + 15.7 * k);
    // banker's lamp, papers, phone on top
    const lx = dx + a.facing * w * 0.38;
    c.fillStyle = '#c9a24a'; c.fillRect(lx - 1 * k, top - 14 * k, 2 * k, 11 * k); c.fillRect(lx - 5 * k, top - 4 * k, 10 * k, 2 * k);
    c.fillStyle = '#1f5a3a'; c.beginPath(); c.moveTo(lx - 9 * k, top - 13 * k); c.quadraticCurveTo(lx, top - 22 * k, lx + 9 * k, top - 13 * k); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = v.chiefAwake ? '#ff8a7a' : '#ffe3a0'; c.fillRect(lx - 8 * k, top - 13.5 * k, 16 * k, 1.4 * k);
    c.fillStyle = '#e8e2cf'; c.save(); c.translate(dx - a.facing * w * 0.32, top - 3.5 * k); c.rotate(0.08); c.fillRect(-7 * k, -1 * k, 14 * k, 1.6 * k); c.restore();
    c.fillStyle = '#1b1e24'; c.fillRect(dx - a.facing * w * 0.18 - 4 * k, top - 5 * k, 8 * k, 3 * k);
    c.restore();
  }

  // ---------- tags over heads ----------

  private headTop(p: Placed) { return p.sy - p.h * (p.a.look.height || 1) * (p.a.pose === 'sleep' ? 0.62 : 1.04); }

  /** The one guard whose name shows overhead: the nearest within reach of the player, on the player's floor. */
  private nameGuard(v: ViewState): string | null {
    const you = v.actors.find(q => q.id === 'you');
    if (!you || v.overview || v.camera) return null;
    if (v.actors.some(q => q.selected)) return null; // the dialog box already names him
    let best: string | null = null, d = 0.5;
    for (const a of v.actors) {
      if (a.look.kind !== 'guard' || a.floor !== you.floor || a.pose === 'climb') continue;
      const dd = Math.abs(a.x - you.x);
      if (dd < d) { d = dd; best = a.id; }
    }
    return best;
  }

  private tags(p: Placed, v: ViewState, named: string | null) {
    const c = this.ctx, a = p.a;
    const isYou = a.id === 'you' || a.look.kind === 'player';
    const chief = a.id === 'chief' || a.look.kind === 'chief';
    let label = '';
    if (isYou) label = 'YOU';
    else if (chief) { if (!v.chiefAwake) return; label = 'CHIEF'; }
    else if (a.id === named) label = (a.name.split(', ').pop() ?? a.label).split(' ')[0];
    if (!label) return;
    const x = p.sx;
    let y = this.headTop(p) - 8;
    const font = isYou || chief ? `11px ${MONO}` : `600 13px ${SPEECH}`;
    if (this.lastTagFont !== font) { c.font = font; this.lastTagFont = font; }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const tw = this.tw(font, label);
    const ph = isYou || chief ? 15 : 18, pw = tw + (isYou || chief ? 10 : 14);
    if (!isYou && !chief) {
      // never sit on top of the YOU tag: stack above it
      const yp = this.placed.find(q => q.a.id === 'you');
      if (yp) {
        const yy = this.headTop(yp) - 8, yw = this.tw(`11px ${MONO}`, 'YOU') + 10;
        if (Math.abs(yp.sx - x) < (pw + yw) / 2 + 4 && y > yy - 15 - 4 && y - ph < yy) y = yy - 15 - 4;
      }
    }
    c.beginPath(); c.roundRect(x - pw / 2, y - ph, pw, ph, ph / 2);
    if (isYou) { c.fillStyle = 'rgba(57,255,136,0.9)'; c.fill(); c.fillStyle = '#04140a'; }
    else if (chief) { c.fillStyle = ALARM; c.fill(); c.fillStyle = '#ffffff'; }
    else {
      c.fillStyle = 'rgba(8,12,22,0.78)'; c.fill();
      // the name is tinted by how suspicious he is: white, amber, red
      const col = a.sus >= 60 ? '#ff8a7a' : a.sus >= 25 ? LAMP : 'rgba(150,170,210,0.35)';
      c.strokeStyle = col; c.lineWidth = 1; c.stroke();
      c.fillStyle = a.sus >= 60 ? '#ffd0c8' : a.sus >= 25 ? '#ffe0b0' : '#eef1f6';
    }
    c.fillText(label, x, y - ph / 2 + 0.5);
  }

  private chiefZs(v: ViewState) {
    const p = this.placed.find(q => q.a.id === 'chief');
    if (!p || v.chiefAwake || p.a.pose !== 'sleep') return;
    const c = this.ctx, calm = clamp(v.chiefCalm, 0, 1);
    const speed = lerp(1.4, 0.35, calm);
    const col = mixHex('#ff8a3a', '#7fb2ff', calm);
    const k = p.h / 100;
    // rise straight up from his head, which rests on the desk, and stay over him
    const hx = p.sx + p.a.facing * 14 * k, hy = p.sy - 62 * k;
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) {
      const ph = (v.t * speed + i / 3) % 1;
      const size = (9 + ph * 13) * Math.max(0.6, this.cam.s);
      c.font = `${size}px ${TITLE}`;
      c.globalAlpha = Math.sin(ph * Math.PI) * 0.95;
      const x = hx + p.a.facing * ph * 12 * k + Math.sin(ph * 6 + i) * 4 * k, y = hy - ph * 52 * k;
      c.lineWidth = 3; c.strokeStyle = 'rgba(5,8,16,0.85)'; c.strokeText('Z', x, y);
      c.fillStyle = col; c.fillText('Z', x, y);
    }
    c.restore();
  }

  // ---------- trails ----------

  private actorPoint(id: string): { x: number; y: number; floor: number; wx: number } | null {
    const a = this.v?.actors.find(q => q.id === id);
    if (!a) return null;
    const h = CH * (a.look.height || 1);
    return { x: this.sx(a.x * RW), y: this.sy(footY(a.floor) - h * (a.pose === 'sleep' ? 0.55 : 0.92)), floor: a.floor, wx: a.x };
  }

  private trail(from: string, to: string, age: number, bad: boolean, _mini: boolean) {
    const A = this.actorPoint(from), B = this.actorPoint(to);
    if (!A || !B) return;
    const life = 2.4;
    const c = this.ctx;
    const col = bad ? ALARM : LAMP;
    const fade = age > life - 0.6 ? clamp((life - age) / 0.6, 0, 1) : 1;
    const dist = Math.hypot(B.x - A.x, B.y - A.y);
    const mx = (A.x + B.x) / 2, my = Math.min(A.y, B.y) - clamp(dist * 0.35, 40, 220);
    const prog = clamp(age / 1.1, 0, 1);
    const ease = 1 - Math.pow(1 - prog, 3);
    const q = (u: number) => ({ x: (1 - u) * (1 - u) * A.x + 2 * (1 - u) * u * mx + u * u * B.x, y: (1 - u) * (1 - u) * A.y + 2 * (1 - u) * u * my + u * u * B.y });
    c.save();
    c.globalAlpha = fade;
    // the arc drawn out up to the travelling signal
    c.lineCap = 'round';
    c.setLineDash([7, 7]); c.lineDashOffset = -age * 40;
    c.strokeStyle = 'rgba(5,8,16,0.6)'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(A.x, A.y);
    const N = 28;
    for (let i = 1; i <= N; i++) { const p = q(i / N * ease); c.lineTo(p.x, p.y); }
    c.stroke();
    c.strokeStyle = col; c.lineWidth = 2.4; c.stroke();
    c.setLineDash([]);
    // glowing packet with a tail
    if (prog < 1) {
      for (let i = 0; i < 8; i++) {
        const u = Math.max(0, ease - i * 0.025), p = q(u);
        c.globalAlpha = fade * (1 - i / 8) * 0.9;
        c.fillStyle = i === 0 ? '#fff6e0' : col;
        c.beginPath(); c.arc(p.x, p.y, 6 - i * 0.55, 0, 7); c.fill();
      }
      c.globalAlpha = fade;
      this.glowAt(q(ease).x, q(ease).y, 34, col, 0.8);
    } else {
      // arrival ring at the listener
      const ra = clamp((age - 1.1) / 0.8, 0, 1);
      c.globalAlpha = fade * (1 - ra);
      c.strokeStyle = col; c.lineWidth = 3;
      c.beginPath(); c.arc(B.x, B.y, 10 + ra * 34, 0, 7); c.stroke();
      c.beginPath(); c.arc(B.x, B.y, 4 + ra * 18, 0, 7); c.stroke();
    }
    // source ripple
    const rs = clamp(age / 0.7, 0, 1);
    c.globalAlpha = fade * (1 - rs) * 0.8; c.strokeStyle = col; c.lineWidth = 2;
    c.beginPath(); c.arc(A.x, A.y, 6 + rs * 26, 0, 7); c.stroke();
    c.restore();
  }

  // ---------- marker and hint ----------

  private marker(v: ViewState) {
    const m = v.marker;
    if (!m) return;
    const c = this.ctx, t = v.t;
    const x = this.sx(m.x * RW);
    // the arrow tip: well above the target's head and name tag, above the keypad, or over a place
    let y: number;
    const tp = m.kind === 'person' && m.id ? this.placed.find(p => p.a.id === m.id) : undefined;
    if (tp) y = this.headTop(tp) - 8 - 18 - 12;
    else if (m.kind === 'person') y = this.sy(footY(m.floor) - CH * 1.08) - 38;
    else if (m.kind === 'keypad') y = this.sy(ceilY(m.floor) + 78) - 8;
    else y = this.sy(footY(m.floor) - CH * 1.2) + 18;
    // never on the YOU chip: lift over it
    const yp = this.placed.find(p => p.a.id === 'you');
    if (yp) { const chipTop = this.headTop(yp) - 8 - 15; if (Math.abs(yp.sx - x) < 40 && y > chipTop - 8) y = chipTop - 8; }
    y -= 18; // y is now the arrow's anchor (tip at y + 18)
    const margin = 40;
    const inside = x > margin && x < this.W - margin && y > margin + 30 && y < this.H - margin;
    c.save();
    c.font = `600 15px ${SPEECH}`;
    const label = m.label;
    // the hint prompt or the open dialog already says it: keep only the arrow then
    const showLabel = !v.hint && !v.actors.some(q => q.selected) && !!label;
    const tw = this.tw(`600 15px ${SPEECH}`, label);
    if (inside) {
      const bob = Math.abs(Math.sin(t * 3)) * 6; // bobs upward only, never down onto a head
      const ay = y - bob;
      this.glowAt(x, ay + 10, 40, RADIO, 0.35);
      c.fillStyle = RADIO; c.strokeStyle = '#04140a'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(x, ay + 18); c.lineTo(x - 13, ay + 2); c.lineTo(x - 5, ay + 2); c.lineTo(x - 5, ay - 10); c.lineTo(x + 5, ay - 10); c.lineTo(x + 5, ay + 2); c.lineTo(x + 13, ay + 2); c.closePath();
      c.fill(); c.stroke();
      if (showLabel) {
        const bx = clamp(x - tw / 2 - 10, 6, this.W - tw - 26);
        c.beginPath(); c.roundRect(bx, ay - 38, tw + 20, 24, 4); c.fillStyle = 'rgba(4,20,10,0.9)'; c.fill(); c.strokeStyle = RADIO; c.lineWidth = 1.4; c.stroke();
        c.fillStyle = RADIO; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(label, bx + 10, ay - 25.5);
      }
    } else {
      const cx = this.W / 2, cy = this.H / 2;
      const ang = Math.atan2(y - cy, x - cx);
      const ex = clamp(x, margin, this.W - margin), ey = clamp(y, margin + 20, this.H - margin);
      const pulse = 1 + Math.sin(t * 5) * 0.08;
      c.translate(ex, ey);
      c.save(); c.rotate(ang); c.scale(pulse, pulse);
      c.fillStyle = RADIO; c.strokeStyle = '#04140a'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(18, 0); c.lineTo(-6, -13); c.lineTo(-2, 0); c.lineTo(-6, 13); c.closePath(); c.fill(); c.stroke();
      c.restore();
      if (showLabel) {
        const lx = clamp(-tw / 2 - 10 - Math.cos(ang) * 40, -ex + 6, this.W - ex - tw - 26), ly = -Math.sin(ang) * 34 - 12;
        c.beginPath(); c.roundRect(lx, ly, tw + 20, 24, 4); c.fillStyle = 'rgba(4,20,10,0.9)'; c.fill(); c.strokeStyle = RADIO; c.lineWidth = 1.4; c.stroke();
        c.fillStyle = RADIO; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(label, lx + 10, ly + 12.5);
      }
    }
    c.restore();
  }

  private hint(v: ViewState) {
    const h = v.hint;
    if (!h) return;
    const c = this.ctx;
    // "W  Up   S  Down": every key gets its own cap, not just the first
    const parts = h.text.split(/\s{3,}/).map(p => { const m = /^(\S{1,6})\s{2,}(.+)$/.exec(p); return m ? { key: m[1], rest: m[2] } : { key: '', rest: p }; });
    const x = this.sx(h.x * RW), y = this.sy(footY(h.floor)) + 24;
    c.save();
    const widths = parts.map(p => ({ kw: p.key ? Math.max(26, this.tw(`700 14px ${SPEECH}`, p.key) + 14) : 0, tw: this.tw(`600 15px ${SPEECH}`, p.rest) }));
    const total = widths.reduce((s, w, i) => s + w.kw + (w.kw ? 8 : 0) + w.tw + (i ? 18 : 0), 0) + 22;
    let bx = clamp(x - total / 2, 6, this.W - total - 6);
    const by = clamp(y, 30, this.H - 40);
    c.beginPath(); c.roundRect(bx, by - 15, total, 32, 6); c.fillStyle = 'rgba(8,12,22,0.92)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 1; c.stroke();
    bx += 6;
    parts.forEach((p, i) => {
      const { kw, tw } = widths[i];
      if (i) bx += 18;
      if (p.key) {
        const bounce = Math.max(0, Math.sin(v.t * 5)) * 1.5;
        c.beginPath(); c.roundRect(bx, by - 11 + bounce, kw, 24, 4); c.fillStyle = '#4a5060'; c.fill();
        c.beginPath(); c.roundRect(bx, by - 11, kw, 21 + bounce * 0.3, 4); c.fillStyle = '#eef1f6'; c.fill();
        c.font = `700 14px ${SPEECH}`; c.fillStyle = '#111522'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(p.key, bx + kw / 2, by - 0.5);
        bx += kw + 8;
      }
      c.font = `600 15px ${SPEECH}`; c.fillStyle = '#eef1f6'; c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText(p.rest, bx + 4, by + 1);
      bx += tw;
    });
    c.restore();
  }

  // ---------- bubbles ----------

  private widths = new Map<string, number>();
  /** Text width with a cache: setting fonts and measuring every frame is slow. */
  private tw(font: string, s: string): number {
    const k = font + '|' + s;
    let w = this.widths.get(k);
    if (w === undefined) {
      const c = this.ctx; const prev = c.font; c.font = font; w = c.measureText(s).width; c.font = prev;
      if (this.widths.size > 2000) this.widths.clear();
      this.widths.set(k, w);
    }
    return w;
  }

  private wrap(txt: string, font: string, maxW: number): string[] {
    const key = font + '|' + maxW + '|' + txt;
    const hit = this.wrapCache.get(key);
    if (hit) return hit;
    const words = txt.split(/\s+/); const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? cur + ' ' + w : w;
      if (this.tw(font, test) > maxW && cur) { lines.push(cur); cur = w; } else cur = test;
    }
    if (cur) lines.push(cur);
    if (lines.length > 5) { lines.length = 5; lines[4] = lines[4].replace(/\s*\S*$/, '') + '...'; }
    if (this.wrapCache.size > 400) this.wrapCache.clear();
    this.wrapCache.set(key, lines);
    return lines;
  }

  private bubbleStyle(kind: BubbleKind) {
    const sp = (w: number, sz = 15, it = '') => `${it}${w} ${sz}px ${SPEECH}`;
    const mo = (sz = 13.5, it = '') => `${it}${sz}px ${MONO}`;
    switch (kind) {
      case 'talk': return { bg: RADIO, fg: '#03140a', border: '', font: sp(600), radio: false, lh: 18 };
      case 'reply': return { bg: '#F1EEE6', fg: '#121624', border: '', font: sp(600), radio: false, lh: 18 };
      case 'sharp': return { bg: SHARP, fg: '#150a2a', border: '#e3d4ff', font: sp(700), radio: false, lh: 18 };
      case 'relay': return { bg: 'rgba(14,18,30,0.94)', fg: '#ffe2b3', border: LAMP, font: mo(14), radio: true, lh: 17 };
      case 'fake': return { bg: 'rgba(24,16,4,0.94)', fg: LAMP, border: LAMP, font: mo(14, 'italic '), radio: true, lh: 17 };
      case 'chief':
      case 'bad': return { bg: ALARM, fg: '#ffffff', border: '#ffb0a8', font: sp(700, 16), radio: false, lh: 19 };
      case 'code': return { bg: '#0b5a30', fg: '#ffffff', border: RADIO, font: mo(30), radio: true, lh: 34 };
      case 'chatter': return { bg: 'rgba(14,20,36,0.86)', fg: '#a6b2c6', border: 'rgba(166,178,198,0.3)', font: mo(12.5), radio: true, lh: 15 };
      case 'stop': return { bg: '#F1EEE6', fg: '#170c00', border: ALARM, font: sp(800, 17), radio: false, lh: 20 };
    }
  }

  private bubbles(v: ViewState) {
    const c = this.ctx;
    interface L { b: BubbleView; st: ReturnType<Scene['bubbleStyle']>; lines: string[]; w: number; h: number; ax: number; ay: number; x: number; y: number; tailX: number; off: boolean }
    const lay: L[] = [];
    const maxW = Math.min(300, this.W * 0.3);
    const byActor = new Map<string, BubbleView[]>();
    // the guard you are talking to speaks in the dialog box, and so do you while you talk to him
    const sel = v.actors.find(a => a.selected);
    for (const b of v.bubbles) {
      if (b.age > b.life) continue;
      if (sel && (b.who === sel.id || b.who === 'you')) continue;
      const arr = byActor.get(b.who) ?? []; arr.push(b); byActor.set(b.who, arr); }
    for (const [who, list] of byActor) {
      list.sort((a, b) => a.age - b.age); // newest first, nearest the head
      const p = this.placed.find(q => q.a.id === who);
      // a speaker off screen says nothing over the scene: the walkie has his line. Only the code and the Chief still pin to the edge.
      if (!p && !list.some(b => b.kind === 'code' || b.kind === 'chief')) continue;
      let ax: number, ay: number, off = false;
      if (p) { ax = p.sx; ay = this.headTop(p) - 26; }
      else {
        const a = v.actors.find(q => q.id === who);
        if (a) { ax = this.sx(a.x * RW); ay = this.sy(footY(a.floor) - CH * 1.1); off = true; }
        else { ax = this.W / 2; ay = 70; off = true; }
      }
      let stackY = ay;
      for (const b of list) {
        const st = this.bubbleStyle(b.kind);
        const txt = b.kind === 'stop' ? b.text.toUpperCase() : b.text;
        const lines = this.wrap(txt, st.font, b.kind === 'code' ? 400 : maxW - (st.radio ? 20 : 0));
        let w = 0; for (const l of lines) w = Math.max(w, this.tw(st.font, b.kind === 'code' ? l.split('').join(' ') : l));
        const padX = b.kind === 'code' ? 18 : 11, padY = b.kind === 'code' ? 10 : 7;
        w += padX * 2 + (st.radio ? 20 : 0);
        const h = lines.length * st.lh + padY * 2 + (b.kind === 'code' ? 18 : 0);
        if (b.kind === 'code') w = Math.max(w, this.tw(`11px ${MONO}`, 'VAULT CODE ON AIR') + padX * 2 + 20);
        const y = stackY - 10 - h;
        lay.push({ b, st, lines, w, h, ax, ay: stackY, x: ax - w / 2, y, tailX: ax, off });
        stackY = y - 4;
      }
    }
    // keep apart and inside the canvas
    const mini = !v.overview && !v.camera;
    lay.sort((a, b) => b.y - a.y);
    for (let i = 0; i < lay.length; i++) {
      const L = lay[i];
      L.x = clamp(L.x, 8, this.W - L.w - 8);
      for (let j = 0; j < i; j++) {
        const o = lay[j];
        if (L.x < o.x + o.w + 4 && L.x + L.w + 4 > o.x && L.y < o.y + o.h + 4 && L.y + L.h + 4 > o.y) L.y = o.y - L.h - 6;
      }
      // never under the HUD (top 110 px) or the minimap (top right)
      L.y = clamp(L.y, 110, Math.max(110, this.H - L.h - 8));
      if (mini && L.x + L.w > this.W - 280 && L.y < 142) L.y = 142;
      L.tailX = clamp(L.ax, L.x + 12, L.x + L.w - 12);
    }
    // a bubble pinned against the HUD line can land on another: push it down below
    lay.sort((a, b) => a.y - b.y);
    for (let i = 0; i < lay.length; i++) {
      const L = lay[i];
      for (let j = 0; j < i; j++) {
        const o = lay[j];
        if (L.x < o.x + o.w + 4 && L.x + L.w + 4 > o.x && L.y < o.y + o.h + 4 && L.y + L.h + 4 > o.y) L.y = o.y + o.h + 6;
      }
    }
    lay.sort((a, b) => b.y - a.y);
    for (const L of lay.reverse()) this.drawBubble(L);
  }

  private drawBubble(L: { b: BubbleView; st: ReturnType<Scene['bubbleStyle']>; lines: string[]; w: number; h: number; ax: number; ay: number; x: number; y: number; tailX: number }) {
    const c = this.ctx, { b, st } = L;
    const popT = clamp(b.age / 0.22, 0, 1);
    const scale = b.age < 0.22 ? 0.55 + 0.45 * easeOutBack(popT) : 1;
    const fade = b.life - b.age < 0.45 ? clamp((b.life - b.age) / 0.45, 0, 1) : 1;
    const alpha = Math.min(fade, clamp(b.age / 0.08, 0, 1));
    const ox = L.tailX, oy = L.y + L.h + 9;
    c.save();
    c.globalAlpha = alpha;
    c.translate(ox, oy); c.scale(scale, scale); c.translate(-ox, -oy);
    // drop shadow
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.beginPath(); c.roundRect(L.x + 2, L.y + 3, L.w, L.h, 7); c.fill();
    // body and tail
    c.beginPath(); c.roundRect(L.x, L.y, L.w, L.h, 7);
    const tailTip = Math.min(9, Math.max(4, L.ay - (L.y + L.h)));
    c.moveTo(L.tailX - 7, L.y + L.h - 0.5); c.lineTo(L.tailX + (L.ax - L.tailX) * 0.5, L.y + L.h + tailTip); c.lineTo(L.tailX + 7, L.y + L.h - 0.5);
    c.fillStyle = st.bg; c.fill();
    if (b.kind === 'code') { c.save(); c.globalAlpha = alpha * (0.4 + 0.3 * Math.sin(b.age * 6)); c.shadowColor = RADIO; c.shadowBlur = 18; c.strokeStyle = RADIO; c.lineWidth = 3; c.stroke(); c.restore(); }
    if (st.border) {
      c.strokeStyle = st.border; c.lineWidth = b.kind === 'code' ? 2 : 1.3;
      if (b.kind === 'fake') c.setLineDash([5, 4]);
      c.stroke(); c.setLineDash([]);
    }
    let tx = L.x + (b.kind === 'code' ? 18 : 11);
    let y = L.y + (b.kind === 'code' ? 10 : 7) + st.lh / 2 + 0.5;
    c.textAlign = 'left'; c.textBaseline = 'middle';
    if (b.kind === 'code') {
      this.radioIcon(tx + 5, L.y + 18, '#b8ffd6', 1);
      c.font = `11px ${MONO}`; c.fillStyle = '#b8ffd6'; c.fillText('VAULT CODE ON AIR', tx + 18, L.y + 18);
      y = L.y + 28 + st.lh / 2;
      c.font = st.font; c.fillStyle = st.fg;
      for (const l of L.lines) { c.fillText(l.split('').join(' '), tx, y); y += st.lh; }
    } else {
      if (st.radio) { this.radioIcon(tx + 6, L.y + 7 + st.lh / 2, st.fg, 1); tx += 20; }
      c.font = st.font; c.fillStyle = st.fg;
      for (const l of L.lines) { c.fillText(l, tx, y); y += st.lh; }
    }
    c.restore();
  }

  private radioIcon(x: number, y: number, col: string, k: number) {
    const c = this.ctx;
    c.save(); c.translate(x, y); c.scale(k, k);
    c.fillStyle = col; c.strokeStyle = col; c.lineWidth = 1.4; c.lineCap = 'round';
    c.beginPath(); c.roundRect(-4, -4, 7, 11, 1.5); c.fill();
    c.beginPath(); c.moveTo(1.5, -4); c.lineTo(1.5, -8); c.stroke();
    c.beginPath(); c.arc(4.5, -6, 3, -0.9, 0.9); c.stroke();
    c.beginPath(); c.arc(4.5, -6, 5.5, -0.9, 0.9); c.stroke();
    c.restore();
  }

  // ---------- minimap ----------

  private minimap(v: ViewState) {
    const c = this.ctx;
    const cw = 34, chh = 22, gap = 3;
    const w = cw * 5 + gap * 4 + 20, h = chh * 3 + gap * 2 + 40;
    const x0 = this.W - w - 14, y0 = 14;
    c.save();
    c.beginPath(); c.roundRect(x0, y0, w, h, 6); c.fillStyle = 'rgba(6,9,18,0.86)'; c.fill();
    c.strokeStyle = 'rgba(150,170,210,0.25)'; c.lineWidth = 1; c.stroke();
    c.font = `11px ${MONO}`; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = 'rgba(200,210,230,0.7)';
    c.fillText('TOWER', x0 + 10, y0 + 13);
    const gx = x0 + 10, gy = y0 + 26;
    const cellX = (x: number) => gx + x * (cw + gap);
    const cellY = (f: number) => gy + (3 - f) * (chh + gap);
    const focus = v.actors.find(a => a.id === v.focus);
    for (const r of this.rooms) {
      const x = cellX(r.x), y = cellY(r.floor);
      c.fillStyle = r.restricted ? 'rgba(160,40,40,0.45)' : 'rgba(60,72,100,0.5)';
      if (focus && focus.floor === r.floor) c.fillStyle = r.restricted ? 'rgba(190,50,50,0.6)' : 'rgba(80,96,130,0.7)';
      c.fillRect(x, y, cw, chh);
      if (r.id === 'f3-vault') { c.strokeStyle = v.vaultOpen ? RADIO : 'rgba(255,179,71,0.8)'; c.lineWidth = 1; c.beginPath(); c.arc(x + cw / 2, y + chh / 2, 6, 0, 7); c.stroke(); }
      if (r.x === 4) { c.strokeStyle = 'rgba(200,230,210,0.35)'; c.lineWidth = 1; c.beginPath(); for (let i = 0; i < 4; i++) { c.moveTo(x + 8 + i * 5, y + chh - 3 - i * 4); c.lineTo(x + 13 + i * 5, y + chh - 3 - i * 4); } c.stroke(); }
    }
    // the visible area
    if (!v.overview) {
      const top = this.cam.y - this.H / 2 / this.cam.s, bot = this.cam.y + this.H / 2 / this.cam.s;
      const fTop = clamp(4 - top / FH, 1, 4), fBot = clamp(4 - bot / FH, 0, 3);
      const yT = gy + (3 - Math.min(3, fTop - 0)) * (chh + gap) - (fTop > 3 ? 0 : 0);
      void yT;
      const y1 = gy + clamp((top - (ceilY(3))) / (FH) * (chh + gap), 0, 3 * (chh + gap)), y2 = gy + clamp((bot - ceilY(3)) / FH * (chh + gap), 0, 3 * (chh + gap) - gap);
      void fBot;
      c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1; c.strokeRect(gx - 3, y1 - 2, 5 * (cw + gap) - gap + 6, y2 - y1 + 4);
    }
    const mp = (a: { x: number; floor: number }) => ({ x: gx + a.x / 5 * (5 * (cw + gap) - gap), y: cellY(a.floor) + chh - 6 });
    // rumor trails as arcs
    for (const tr of v.trails) {
      const A = v.actors.find(q => q.id === tr.from), B = v.actors.find(q => q.id === tr.to);
      if (!A || !B) continue;
      const pa = mp(A), pb = mp(B);
      const fade = tr.age > 1.8 ? clamp((2.4 - tr.age) / 0.6, 0, 1) : 1;
      const prog = clamp(tr.age / 1.1, 0, 1);
      const mx = (pa.x + pb.x) / 2, my = Math.min(pa.y, pb.y) - 14 - Math.abs(pa.x - pb.x) * 0.15;
      c.globalAlpha = fade; c.strokeStyle = tr.bad ? ALARM : LAMP; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(pa.x, pa.y);
      for (let i = 1; i <= 16; i++) { const u = i / 16 * prog; c.lineTo((1 - u) * (1 - u) * pa.x + 2 * (1 - u) * u * mx + u * u * pb.x, (1 - u) * (1 - u) * pa.y + 2 * (1 - u) * u * my + u * u * pb.y); }
      c.stroke();
      if (prog >= 1) { const ra = clamp((tr.age - 1.1) / 0.8, 0, 1); c.globalAlpha = fade * (1 - ra); c.beginPath(); c.arc(pb.x, pb.y, 3 + ra * 8, 0, 7); c.stroke(); }
      c.globalAlpha = 1;
    }
    // people
    for (const a of v.actors) {
      const p = mp(a);
      if (a.id === 'chief') {
        c.fillStyle = v.chiefAwake ? ALARM : '#7fb2ff';
        c.font = `10px ${TITLE}`; c.textAlign = 'center'; c.fillText(v.chiefAwake ? '!' : 'Z', p.x, p.y - 2);
        continue;
      }
      if (a.id === 'you' || a.look.kind === 'player') continue;
      c.fillStyle = a.sus >= 60 ? ALARM : a.sus >= 25 ? LAMP : a.cleared ? RADIO : '#8fa2c4';
      c.beginPath(); c.arc(p.x, p.y, 2.4, 0, 7); c.fill();
    }
    if (v.marker) { const p = mp(v.marker); c.strokeStyle = RADIO; c.lineWidth = 1.3; c.beginPath(); c.moveTo(p.x, p.y - 4); c.lineTo(p.x - 4, p.y - 10); c.lineTo(p.x + 4, p.y - 10); c.closePath(); c.stroke(); }
    const you = v.actors.find(a => a.id === 'you');
    if (you) {
      const p = mp(you);
      c.fillStyle = RADIO; c.globalAlpha = 0.35 + 0.25 * Math.sin(v.t * 5); c.beginPath(); c.arc(p.x, p.y, 7, 0, 7); c.fill();
      c.globalAlpha = 1; c.beginPath(); c.arc(p.x, p.y, 3.6, 0, 7); c.fill();
      c.strokeStyle = '#04140a'; c.lineWidth = 1; c.stroke();
    }
    c.restore();
  }

  private hover() {
    if (!this.mouse) return;
    const h = this.hit(this.mouse.x, this.mouse.y);
    if (!h || h.kind !== 'actor') return;
    const a = this.v?.actors.find(q => q.id === h.id);
    if (!a || !a.name) return;
    const c = this.ctx;
    c.save();
    c.font = `600 14px ${SPEECH}`;
    const tw = this.tw(`600 14px ${SPEECH}`, a.name);
    const x = clamp(this.mouse.x + 14, 4, this.W - tw - 24), y = clamp(this.mouse.y + 18, 4, this.H - 28);
    c.beginPath(); c.roundRect(x, y, tw + 18, 24, 4); c.fillStyle = 'rgba(8,12,22,0.95)'; c.fill(); c.strokeStyle = 'rgba(255,179,71,0.6)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#f1eee6'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(a.name, x + 9, y + 12.5);
    c.restore();
  }

  // ---------- hit testing ----------

  hit(mx: number, my: number): SceneHit {
    mx /= this.k; my /= this.k;
    // the vault keypad, while it is still locked
    const v = this.v;
    if (v && !v.vaultOpen && !v.g?.looted && !v.ended && !v.g?.outcome) {
      const vr = this.rooms.find(r => r.id === (v.g?.world?.vault?.roomId ?? 'f3-vault')) ?? this.rooms.find(r => r.id === 'f3-vault');
      if (vr) {
        const x0 = this.sx(vr.x * RW + 246), y0 = this.sy(ceilY(vr.floor) + 78), pad = 10;
        if (mx >= x0 - pad && mx <= x0 + 34 * this.cam.s + pad && my >= y0 - pad - 20 && my <= y0 + 56 * this.cam.s + pad) return { kind: 'keypad' };
      }
    }
    let best: Placed | null = null, bestD = Infinity;
    for (const p of this.placed) {
      const pad = 8;
      if (mx >= p.sx + p.box.x0 - pad && mx <= p.sx + p.box.x1 + pad && my >= p.sy + p.box.y0 - pad && my <= p.sy + p.box.y1 + pad) {
        const d = Math.abs(mx - p.sx) + Math.abs(my - (p.sy - p.h * 0.5)) * 0.5;
        if (d < bestD) { bestD = d; best = p; }
      }
    }
    if (best) return { kind: 'actor', id: best.a.id };
    const wx = (mx - this.W / 2) / this.cam.s + this.cam.x, wy = (my - this.H / 2) / this.cam.s + this.cam.y;
    if (wx < 0 || wx >= BW) return null;
    for (const f of [1, 2, 3] as Floor[]) {
      if (wy >= ceilY(f) && wy <= floorY(f) + SLAB * 0.5) {
        const idx = Math.floor(wx / RW);
        const room = this.rooms.find(r => r.floor === f && r.x === idx);
        if (room) return { kind: 'room', id: room.id, x: wx / RW, floor: f };
      }
    }
    return null;
  }
}

void NAVY;
