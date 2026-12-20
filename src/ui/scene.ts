// The building at 3am: a side cutaway drawn on canvas. Guards walk their patrols,
// radio lines pop as bubbles over whoever speaks, and the rumor visibly hops guard to guard.
import * as E from '../engine/index.ts';

const NAVY = '#0E1424', LAMP = '#FFB347', RADIO = '#39FF88', ALARM = '#FF3B3B';

interface Actor { id: string; x: number; y: number; tx: number; ty: number; floor: number; route: { x: number; floor: number }[]; bob: number; facing: number }
interface Bubble { who: string; text: string; until: number; kind: string; born: number }
interface Trail { from: string; to: string; born: number; bad: boolean }

export type Hit = { kind: 'guard'; id: string } | { kind: 'room'; id: string } | null;

export class Scene {
  ctx: CanvasRenderingContext2D;
  W = 0; H = 0; dpr = 1;
  actors = new Map<string, Actor>();
  bubbles: Bubble[] = [];
  trails: Trail[] = [];
  seen = 0;
  now = 0;
  hover: Hit = null;
  g!: E.GameState;
  target: string | null = null;
  sharp = new Set<string>();
  showPlayer = true;
  stars: [number, number, number][] = [];
  cityWins: [number, number, number, number, boolean][] = [];

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    for (let i = 0; i < 70; i++) this.stars.push([Math.random(), Math.random() * 0.25, Math.random()]);
    for (let i = 0; i < 26; i++) this.cityWins.push([Math.random(), 0.35 + Math.random() * 0.4, 6 + Math.random() * 30, 40 + Math.random() * 120, Math.random() < 0.3]);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = r.width; this.H = r.height;
    this.canvas.width = Math.round(r.width * this.dpr); this.canvas.height = Math.round(r.height * this.dpr);
  }

  // ---------- Layout ----------
  get bx() { return this.W * 0.05; }
  get bw() { return this.W * 0.9; }
  get roof() { return this.H * 0.12; }
  get fh() { return (this.H * 0.86 - this.roof) / 3; }
  roomRect(r: E.Room) {
    const w = this.bw / 5, row = 3 - r.floor;
    return { x: this.bx + r.x * w, y: this.roof + row * this.fh, w, h: this.fh };
  }
  floorY(floor: number) { return this.roof + (4 - floor) * this.fh - 8; }
  get scale() { return this.fh / 150; }

  slotX(roomId: string, id: string): number {
    const room = E.roomById(this.g.world, roomId)!;
    const rr = this.roomRect(room);
    const people = E.guardsInRoom(this.g, roomId).map(x => x.id);
    if (this.g.playerRoom === roomId) people.unshift('you');
    const i = Math.max(0, people.indexOf(id)), n = Math.max(1, people.length);
    const left = roomId === 'f3-chief' ? rr.w * 0.5 : rr.w * 0.14, right = rr.w * 0.1;
    return rr.x + left + ((i + 0.5) / n) * (rr.w - left - right);
  }

  // ---------- State ----------
  sync(g: E.GameState) {
    this.g = g;
    const place = (id: string, roomId: string) => {
      const room = E.roomById(g.world, roomId)!;
      const x = this.slotX(roomId, id);
      let a = this.actors.get(id);
      if (!a) { a = { id, x, y: this.floorY(room.floor), tx: x, ty: 0, floor: room.floor, route: [], bob: Math.random() * 6, facing: 1 }; this.actors.set(id, a); return; }
      const last = a.route.length ? a.route[a.route.length - 1] : { x: a.tx, floor: a.floor };
      if (Math.abs(last.x - x) < 1 && last.floor === room.floor) return;
      a.route = [];
      if (room.floor !== a.floor) {
        const shaft = this.bx + this.bw * 0.9;
        a.route.push({ x: shaft, floor: a.floor }, { x: shaft, floor: room.floor });
      }
      a.route.push({ x, floor: room.floor });
    };
    for (const gu of g.world.guards) place(gu.id, roomOf(g, gu));
    place('you', g.playerRoom);

    // New radio lines become bubbles, and relays draw the hop from the last teller.
    for (const l of g.radio.slice(this.seen)) {
      const who = l.from === 'chief' ? 'chief' : l.from;
      this.bubbles = this.bubbles.filter(b => b.who !== who);
      this.bubbles.push({ who, text: l.text.replace(/^Unit \d+: /, '').replace(/^Chief[^:]*: /, ''), until: this.now + (l.kind === 'chatter' ? 3.5 : 6), kind: g.flagged.includes(l.id) ? 'bad' : l.kind, born: this.now });
      if (l.parentId) {
        const parent = g.radio.find(p => p.id === l.parentId);
        if (parent && parent.from !== l.from) this.trails.push({ from: parent.from, to: l.from, born: this.now, bad: false });
      }
      if (l.id.startsWith('flag-')) {
        const orig = g.radio.find(p => 'flag-' + p.id === l.id);
        if (orig) this.trails.push({ from: orig.from, to: l.from, born: this.now, bad: true });
      }
    }
    this.seen = g.radio.length;
  }

  say(who: string, text: string, kind = 'talk') {
    this.bubbles = this.bubbles.filter(b => b.who !== who);
    this.bubbles.push({ who, text, until: this.now + 6, kind, born: this.now });
  }

  // ---------- Frame ----------
  frame(dt: number) {
    this.now += dt;
    if (!this.g) return;
    const speed = 160 * this.scale;
    for (const a of this.actors.values()) {
      const step = a.route[0];
      if (!step) continue;
      if (step.floor !== a.floor) { a.floor = step.floor; a.route.shift(); continue; }
      const d = step.x - a.x;
      a.facing = Math.sign(d) || a.facing;
      if (Math.abs(d) <= speed * dt) { a.x = step.x; a.tx = step.x; a.route.shift(); }
      else { a.x += Math.sign(d) * speed * dt; a.bob += dt * 10; }
    }
    this.bubbles = this.bubbles.filter(b => b.until > this.now);
    this.trails = this.trails.filter(t => this.now - t.born < 2.4);
    this.draw();
  }

  draw() {
    const c = this.ctx, W = this.W, H = this.H, g = this.g;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // Night sky and the city behind.
    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#060912'); sky.addColorStop(1, NAVY);
    c.fillStyle = sky; c.fillRect(0, 0, W, H);
    for (const [x, y, s] of this.stars) { c.fillStyle = `rgba(255,255,255,${0.2 + 0.5 * Math.abs(Math.sin(this.now * 0.5 + s * 9))})`; c.fillRect(x * W, y * H, 1.5, 1.5); }
    for (const [x, y, w, h, lit] of this.cityWins) {
      c.fillStyle = '#0a0f1c'; c.fillRect(x * W - w, y * H, w * 2.2, h + H);
      if (lit) { c.fillStyle = 'rgba(255,179,71,.25)'; c.fillRect(x * W - w * 0.5, y * H + 10, 4, 6); }
    }
    // Ground.
    c.fillStyle = '#05070d'; c.fillRect(0, this.H * 0.86, W, H);

    // The building shell.
    c.fillStyle = '#1a2133';
    c.fillRect(this.bx - 10, this.roof - 22, this.bw + 20, this.fh * 3 + 30);
    c.fillStyle = '#232c42'; c.fillRect(this.bx - 18, this.roof - 30, this.bw + 36, 12);
    c.fillStyle = '#9aa7c7'; c.font = `700 ${12 * this.scale + 4}px ui-monospace, monospace`; c.textAlign = 'center';
    c.fillText('HALVERSON TOWER', this.bx + this.bw / 2, this.roof - 36);

    for (const r of g.world.rooms) this.drawRoom(r);

    // Rumor hops: an arc from the guard who told it to the guard who repeated it.
    for (const t of this.trails) {
      const a = this.actorPos(t.from), b = this.actorPos(t.to);
      if (!a || !b) continue;
      const k = Math.min(1, (this.now - t.born) / 0.9), fade = 1 - Math.max(0, (this.now - t.born - 1.4));
      c.save(); c.globalAlpha = Math.max(0, fade);
      c.strokeStyle = t.bad ? ALARM : LAMP; c.lineWidth = 2.5; c.setLineDash([6, 6]); c.lineDashOffset = -this.now * 40;
      const mx = (a.x + b.x) / 2, my = Math.min(a.y, b.y) - 60 * this.scale - Math.abs(a.x - b.x) * 0.15;
      c.beginPath(); c.moveTo(a.x, a.y - 40 * this.scale);
      const ex = a.x + (b.x - a.x) * k, ey = (a.y - 40 * this.scale) + ((b.y - 40 * this.scale) - (a.y - 40 * this.scale)) * k;
      c.quadraticCurveTo(a.x + (mx - a.x) * k, (a.y - 40 * this.scale) + (my - (a.y - 40 * this.scale)) * k, ex, ey);
      c.stroke(); c.setLineDash([]);
      c.fillStyle = t.bad ? ALARM : LAMP; c.beginPath(); c.arc(ex, ey, 4, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    for (const a of this.actors.values()) if (a.id !== 'you') this.drawGuard(a);
    const you = this.actors.get('you'); if (you && this.showPlayer) this.drawPlayer(you);
    this.drawChief();
    for (const b of this.bubbles) this.drawBubble(b);
  }

  actorPos(id: string) {
    if (id === 'chief') { const r = this.roomRect(E.roomById(this.g.world, 'f3-chief')!); return { x: r.x + r.w * 0.24, y: this.floorY(3) }; }
    const a = this.actors.get(id); if (!a) return null;
    return { x: a.x, y: this.floorY(a.floor) };
  }

  drawRoom(r: E.Room) {
    const c = this.ctx, rr = this.roomRect(r), g = this.g, s = this.scale;
    const here = this.showPlayer && g.playerRoom === r.id;
    const fromRoom = E.roomById(g.world, g.playerRoom)!;
    const near = this.showPlayer && fromRoom.id !== r.id && ((fromRoom.floor === r.floor && Math.abs(fromRoom.x - r.x) === 1) || (fromRoom.x === 4 && r.x === 4 && Math.abs(fromRoom.floor - r.floor) === 1));
    // Back wall.
    c.fillStyle = r.restricted ? '#160f18' : '#0c1120';
    c.fillRect(rr.x + 3, rr.y + 3, rr.w - 6, rr.h - 6);
    // Lamp pool.
    const lx = rr.x + rr.w / 2, ly = rr.y + 14;
    const flick = r.restricted ? 0.75 + 0.25 * Math.sin(this.now * 7 + r.x) : 0.95 + 0.05 * Math.sin(this.now * 2 + r.x * 3);
    const pool = c.createRadialGradient(lx, ly, 4, lx, ly + rr.h * 0.4, rr.h * 0.7);
    const lampCol = r.restricted ? '255,90,80' : '255,179,71';
    pool.addColorStop(0, `rgba(${lampCol},${0.26 * flick})`); pool.addColorStop(1, `rgba(${lampCol},0)`);
    c.fillStyle = pool; c.fillRect(rr.x + 3, rr.y + 3, rr.w - 6, rr.h - 6);
    c.fillStyle = r.restricted ? '#ff7a6a' : LAMP; c.fillRect(lx - 14 * s, rr.y + 6, 28 * s, 5 * s);
    this.drawProps(r, rr);
    // Floor slab.
    c.fillStyle = '#2b3550'; c.fillRect(rr.x, rr.y + rr.h - 8, rr.w, 8);
    // Walls.
    c.fillStyle = '#2b3550'; c.fillRect(rr.x, rr.y, 3, rr.h); c.fillRect(rr.x + rr.w - 3, rr.y, 3, rr.h);
    // Name plate.
    c.font = `700 ${Math.max(9, 10 * s)}px ui-monospace, monospace`; c.textAlign = 'left';
    c.fillStyle = r.restricted ? '#ff9a8a' : '#8f9bb8';
    c.fillText(r.name.toUpperCase() + (r.restricted ? ' ⚠' : ''), rr.x + 10, rr.y + 26 * s + 6);
    if (r.restricted) { c.fillStyle = 'rgba(255,59,59,.55)'; for (let i = 0; i < rr.w - 6; i += 16) c.fillRect(rr.x + 3 + i, rr.y + rr.h - 12, 8, 4); }
    if (here) { c.strokeStyle = RADIO; c.lineWidth = 2; c.strokeRect(rr.x + 2, rr.y + 2, rr.w - 4, rr.h - 4); }
    else if (near && this.hover?.kind === 'room' && this.hover.id === r.id) { c.strokeStyle = 'rgba(57,255,136,.6)'; c.lineWidth = 2; c.setLineDash([6, 5]); c.strokeRect(rr.x + 2, rr.y + 2, rr.w - 4, rr.h - 4); c.setLineDash([]); }
    else if (near) { c.fillStyle = 'rgba(57,255,136,.08)'; c.fillRect(rr.x + 3, rr.y + rr.h - 14, rr.w - 6, 6); }
  }

  drawProps(r: E.Room, rr: { x: number; y: number; w: number; h: number }) {
    const c = this.ctx, s = this.scale, fy = rr.y + rr.h - 8;
    c.fillStyle = '#1f2840';
    const box = (x: number, w: number, h: number, col = '#1f2840') => { c.fillStyle = col; c.fillRect(rr.x + rr.w * x, fy - h * s, w * s, h * s); };
    switch (r.id.split('-')[1]) {
      case 'lobby': box(0.62, 60, 34, '#26314d'); box(0.08, 10, 70, '#1b2338'); c.fillStyle = 'rgba(120,170,255,.15)'; c.fillRect(rr.x + 8, rr.y + rr.h * 0.3, rr.w * 0.22, rr.h * 0.5); break;
      case 'desk': box(0.2, 80, 30, '#26314d'); for (let i = 0; i < 3; i++) { c.fillStyle = `rgba(57,255,136,${0.25 + 0.15 * Math.sin(this.now * 3 + i)})`; c.fillRect(rr.x + rr.w * 0.25 + i * 24 * s, fy - 52 * s, 18 * s, 14 * s); } break;
      case 'mail': for (let i = 0; i < 4; i++) box(0.1 + i * 0.12, 18, 40 + (i % 2) * 14, '#2a2f45'); break;
      case 'elevator': case 'supply': if (r.x === 4 && r.floor !== 2) { c.fillStyle = '#39415e'; c.fillRect(rr.x + rr.w * 0.6, fy - 90 * s, 46 * s, 90 * s); c.fillStyle = '#1b2236'; c.fillRect(rr.x + rr.w * 0.6 + 22 * s, fy - 90 * s, 2, 90 * s); } else { box(0.6, 26, 60, '#2a2f45'); box(0.75, 26, 44, '#2a2f45'); } break;
      case 'break': box(0.15, 30, 52, '#2b3350'); box(0.5, 50, 22); break;
      case 'server': for (let i = 0; i < 3; i++) { box(0.15 + i * 0.22, 26, 80, '#151a2a'); for (let k = 0; k < 6; k++) { c.fillStyle = Math.sin(this.now * 6 + i * 3 + k) > 0.3 ? RADIO : '#0c3'; c.fillRect(rr.x + rr.w * (0.15 + i * 0.22) + 5 * s, fy - (74 - k * 11) * s, 3 * s, 3 * s); } } break;
      case 'office': for (let i = 0; i < 3; i++) { box(0.08 + i * 0.3, 44, 22); c.fillStyle = 'rgba(120,170,255,.25)'; c.fillRect(rr.x + rr.w * (0.08 + i * 0.3) + 12 * s, fy - 40 * s, 18 * s, 12 * s); } break;
      case 'archive': for (let i = 0; i < 4; i++) box(0.08 + i * 0.22, 24, 78, '#2a2230'); break;
      case 'stairs': c.fillStyle = '#2b3350'; for (let i = 0; i < 7; i++) c.fillRect(rr.x + rr.w * 0.5 + i * 10 * s, fy - (i + 1) * 12 * s, rr.w * 0.5 - i * 10 * s, 12 * s); break;
      case 'vault': {
        const cx = rr.x + rr.w * 0.72, cy = fy - 50 * s, R = 40 * s;
        c.fillStyle = '#4a4f60'; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#6b7186'; c.lineWidth = 4 * s; c.beginPath(); c.arc(cx, cy, R * 0.7, 0, Math.PI * 2); c.stroke();
        c.save(); c.translate(cx, cy); c.rotate(this.g.looted ? 1.2 : 0); c.strokeStyle = '#9aa0b5'; c.lineWidth = 3 * s;
        for (let i = 0; i < 3; i++) { c.rotate(Math.PI / 3 * 2); c.beginPath(); c.moveTo(0, 0); c.lineTo(R * 0.55, 0); c.stroke(); } c.restore();
        c.fillStyle = this.g.knowsCode ? RADIO : ALARM; c.fillRect(cx - R - 14 * s, cy - 6 * s, 8 * s, 12 * s);
        break;
      }
      case 'chief': box(0.08, 80, 30, '#3a2a2a'); box(0.1, 6, 46, '#3a2a2a'); c.fillStyle = 'rgba(57,255,136,.5)'; c.fillRect(rr.x + rr.w * 0.12, fy - 40 * s, 14 * s, 8 * s); break;
      case 'hall': c.fillStyle = 'rgba(255,255,255,.04)'; c.fillRect(rr.x + rr.w * 0.45, rr.y + rr.h * 0.3, rr.w * 0.1, rr.h * 0.5); break;
    }
  }

  drawPerson(x: number, y: number, o: { body: string; skin: string; cap: string; bob: number; facing: number; outline?: string; glow?: string; scale?: number }) {
    const c = this.ctx, s = this.scale * (o.scale ?? 1);
    const b = Math.sin(o.bob) * 2 * s;
    c.save();
    if (o.glow) { c.shadowColor = o.glow; c.shadowBlur = 14; }
    // Legs.
    c.fillStyle = '#0d1220';
    c.fillRect(x - 7 * s, y - 20 * s, 5 * s, 20 * s + Math.sin(o.bob) * 2); c.fillRect(x + 2 * s, y - 20 * s, 5 * s, 20 * s - Math.sin(o.bob) * 2);
    // Body.
    c.fillStyle = o.body; roundRect(c, x - 11 * s, y - 48 * s + b, 22 * s, 30 * s, 6 * s); c.fill();
    // Head.
    c.fillStyle = o.skin; c.beginPath(); c.arc(x, y - 56 * s + b, 9 * s, 0, Math.PI * 2); c.fill();
    // Cap.
    c.fillStyle = o.cap; c.fillRect(x - 10 * s, y - 66 * s + b, 20 * s, 6 * s); c.fillRect(x + (o.facing > 0 ? 2 : -14) * s, y - 61 * s + b, 12 * s, 3 * s);
    // Eye.
    c.fillStyle = '#000'; c.fillRect(x + o.facing * 4 * s - 1, y - 57 * s + b, 2 * s, 2 * s);
    if (o.outline) { c.shadowBlur = 0; c.strokeStyle = o.outline; c.lineWidth = 2; roundRect(c, x - 13 * s, y - 70 * s + b, 26 * s, 70 * s, 8 * s); c.stroke(); }
    c.restore();
  }

  drawGuard(a: Actor) {
    const g = this.g, c = this.ctx, s = this.scale, y = this.floorY(a.floor);
    const gu = E.getGuard(g.world, a.id)!;
    const sus = g.sus.perGuard[a.id] ?? 0;
    const cleared = g.cleared.includes(a.id);
    const hov = this.hover?.kind === 'guard' && this.hover.id === a.id;
    const tone = ['#e8b48a', '#c68642', '#8d5524', '#f1c27d', '#a0663c'][gu.unit % 5];
    // Flashlight cone toward where he faces, warmer when suspicious.
    const room = E.roomById(g.world, E.guardRoomAt(gu, g.t));
    if (sus >= 20 || room?.restricted) {
    const cone = c.createLinearGradient(a.x, 0, a.x + a.facing * 110 * s, 0);
    cone.addColorStop(0, `rgba(255,240,200,${0.18 + sus / 400})`); cone.addColorStop(1, 'rgba(255,240,200,0)');
    c.fillStyle = cone; c.beginPath(); c.moveTo(a.x + a.facing * 10 * s, y - 38 * s); c.lineTo(a.x + a.facing * 110 * s, y - 70 * s); c.lineTo(a.x + a.facing * 110 * s, y); c.closePath(); c.fill();
    }
    this.drawPerson(a.x, y, {
      body: gu.deep ? '#3b4a7a' : '#2e3a5c', skin: tone, cap: gu.deep ? '#c9a227' : '#1c243a', bob: a.bob, facing: a.facing,
      outline: this.target === a.id ? '#fff' : hov ? 'rgba(255,255,255,.5)' : undefined,
      glow: this.sharp.has(a.id) ? '#b38cff' : sus >= 60 ? ALARM : undefined,
    });
    // Unit number and suspicion over the head.
    c.font = `700 ${Math.max(9, 10 * s)}px ui-monospace, monospace`; c.textAlign = 'center';
    c.fillStyle = cleared ? RADIO : '#cfd6ea'; c.fillText(cleared ? `✓ ${gu.unit}` : String(gu.unit), a.x, y - 78 * s);
    const w = 26 * s;
    c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(a.x - w / 2, y - 75 * s, w, 3);
    c.fillStyle = sus >= 60 ? ALARM : LAMP; c.fillRect(a.x - w / 2, y - 75 * s, w * Math.min(1, sus / 100), 3);
    if (hov) { c.fillStyle = '#fff'; c.fillText(gu.name, a.x, y + 14 * s); }
  }

  drawPlayer(a: Actor) {
    const y = this.floorY(a.floor), c = this.ctx, s = this.scale;
    const body = this.g.cover === 'cleaner' ? '#2f7d5b' : this.g.cover === 'tech' ? '#a35a1f' : '#6d6f78';
    this.drawPerson(a.x, y, { body, skin: '#d9a77a', cap: this.g.cover === 'newhire' ? '#2b2b2b' : body, bob: a.bob, facing: a.facing, glow: RADIO });
    if (this.g.cover === 'cleaner') { c.fillStyle = '#556'; c.fillRect(a.x + a.facing * 14 * s, y - 22 * s, 14 * s, 18 * s); }
    if (this.g.cover === 'tech') { c.fillStyle = '#8a8f99'; c.fillRect(a.x + a.facing * 12 * s, y - 16 * s, 16 * s, 10 * s); }
    c.font = `800 ${Math.max(10, 11 * s)}px ui-monospace, monospace`; c.textAlign = 'center'; c.fillStyle = RADIO;
    c.fillText('YOU', a.x, y - 78 * s);
    if (this.g.looted) { c.fillStyle = '#ffd27a'; c.fillRect(a.x - 6 * s, y - 44 * s, 12 * s, 10 * s); }
  }

  drawChief() {
    const g = this.g, c = this.ctx, s = this.scale;
    const rr = this.roomRect(E.roomById(g.world, 'f3-chief')!);
    const x = rr.x + rr.w * 0.24, y = this.floorY(3);
    if (g.chief.awake) {
      this.drawPerson(x, y, { body: '#5a1f24', skin: '#c68642', cap: '#111', bob: this.now * 2, facing: -1, glow: ALARM, scale: 1.25 });
      c.fillStyle = ALARM; c.font = `900 ${16 * s + 6}px ui-monospace, monospace`; c.textAlign = 'center'; c.fillText('!', x, y - 100 * s);
      return;
    }
    // Asleep at the desk: head down, Zs rising. Fewer and faster Zs as suspicion climbs.
    c.fillStyle = '#5a1f24'; roundRect(c, x - 14 * s, y - 44 * s, 28 * s, 26 * s, 6 * s); c.fill();
    c.fillStyle = '#c68642'; c.beginPath(); c.arc(x + 12 * s, y - 40 * s, 10 * s, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111'; c.fillRect(x + 2 * s, y - 52 * s, 20 * s, 6 * s);
    const calm = Math.max(0, 1 - g.sus.building / 70);
    const n = 1 + Math.round(calm * 3), sp = 0.6 + (1 - calm) * 2.2;
    for (let i = 0; i < n; i++) {
      const t = (this.now * sp * 0.35 + i / n) % 1;
      c.globalAlpha = 1 - t; c.fillStyle = calm > 0.4 ? '#9fb6ff' : LAMP;
      c.font = `800 ${(10 + t * 16) * s + 4}px ui-monospace, monospace`;
      c.fillText('Z', x + 20 * s + t * 40 * s, y - 56 * s - t * 60 * s);
    }
    c.globalAlpha = 1;
  }

  drawBubble(b: Bubble) {
    const p = b.who === 'you' ? this.actorPos('you') : this.actorPos(b.who);
    if (!p) return;
    const c = this.ctx, s = this.scale;
    const maxW = Math.min(260, this.bw / 5 * 1.3);
    c.font = `600 ${Math.max(11, 12 * s)}px ui-monospace, monospace`;
    const lines = wrap(c, b.text, maxW - 16).slice(0, 4);
    const lh = Math.max(13, 14 * s), w = Math.min(maxW, Math.max(...lines.map(l => c.measureText(l).width)) + 18), h = lines.length * lh + 12;
    const pop = Math.min(1, (this.now - b.born) / 0.15);
    let x = Math.max(4, Math.min(this.W - w - 4, p.x - w / 2)), y = p.y - 92 * s - h;
    const col = b.kind === 'bad' ? ALARM : b.kind === 'chief' ? ALARM : b.kind === 'code' ? '#ffffff' : b.kind === 'relay' || b.kind === 'fake' ? LAMP : b.kind === 'talk' ? RADIO : b.kind === 'sharpreply' ? '#b38cff' : b.kind === 'challenge' ? LAMP : b.kind === 'reply' ? '#ffffff' : '#cfd6ea';
    c.save(); c.globalAlpha = Math.min(1, (b.until - this.now) / 0.4) * pop;
    c.fillStyle = 'rgba(6,9,18,.92)'; roundRect(c, x, y, w, h, 7); c.fill();
    c.strokeStyle = col; c.lineWidth = b.kind === 'chatter' ? 1 : 2; c.stroke();
    c.beginPath(); c.moveTo(p.x - 6, y + h); c.lineTo(p.x, y + h + 8); c.lineTo(p.x + 6, y + h); c.fillStyle = col; c.fill();
    c.fillStyle = col; c.textAlign = 'left';
    lines.forEach((l, i) => c.fillText(l, x + 9, y + 8 + (i + 0.8) * lh));
    if (b.kind === 'relay' || b.kind === 'fake' || b.kind === 'code') { c.fillStyle = col; c.font = `800 9px ui-monospace, monospace`; c.fillText('📻', x + w - 16, y - 3); }
    c.restore();
  }

  hit(mx: number, my: number): Hit {
    if (!this.g) return null;
    const s = this.scale;
    for (const a of this.actors.values()) {
      if (a.id === 'you') continue;
      const y = this.floorY(a.floor);
      if (Math.abs(mx - a.x) < 14 * s && my > y - 74 * s && my < y + 4) return { kind: 'guard', id: a.id };
    }
    for (const r of this.g.world.rooms) {
      const rr = this.roomRect(r);
      if (mx >= rr.x && mx <= rr.x + rr.w && my >= rr.y && my <= rr.y + rr.h) return { kind: 'room', id: r.id };
    }
    return null;
  }
}

function roomOf(g: E.GameState, gu: E.Guard) { return E.guardRoomAt(gu, g.t); }

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function wrap(c: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = []; let cur = '';
  for (const w of text.split(/\s+/)) {
    const t = cur ? cur + ' ' + w : w;
    if (c.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}
