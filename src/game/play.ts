// The game controller: owns every position and every moment-to-moment rule on top of the pure engine.
// You walk your own character. Guards walk their patrols and stop you. Code decides everything;
// the models only parse what you say and voice the guards (see session.ts).
import * as E from '../engine/index.ts';
import type { ActorView, BubbleKind, BubbleView, Cover, Floor, Look, MarkerView, HintView, TrailView, ViewState } from '../ui/view.ts';

export const STOP_SECONDS = 12;
const WALK = 1.7;          // player speed, rooms per second
const GUARD_WALK = 0.75;   // guard speed
const SHAFT_MIN = 4.25, SHAFT_MAX = 4.95;
const REACH = 0.42;        // how close counts as "next to" someone, in room widths

interface Body { x: number; floor: Floor; facing: 1 | -1; moving: boolean; climbing: number; route: { x: number; floor: Floor }[]; idleUntil: number; home: number }

export interface Convo { guard: string; stop: boolean; until: number; answered: boolean; opener: string }

export interface Objective { text: string; done: boolean }

const SKINS = ['#f1c9a5', '#e0ac85', '#c68642', '#a0663c', '#8d5524', '#6b3e1f'];
const HAIRS = ['#1b1b1b', '#3b2618', '#6b4a2b', '#9a9a9a', '#2b2b2b'];

function hash(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; }

export function guardLook(gu: E.Guard): Look {
  const r = hash(gu.id + gu.name);
  return {
    kind: 'guard', skin: SKINS[Math.floor(r * SKINS.length)], hair: HAIRS[Math.floor(hash(gu.name) * HAIRS.length)],
    body: gu.deep ? '#26345c' : '#1f2b4a', trim: gu.deep ? '#c9a227' : '#8fa3c9',
    cap: gu.deep ? 'gold' : 'guard', build: hash(gu.name + 'b'), height: 0.93 + hash(gu.name + 'h') * 0.14,
    deep: gu.deep, item: gu.item,
  };
}

export function playerLook(cover: Cover): Look {
  if (cover === 'cleaner') return { kind: 'player', skin: '#d9a77a', hair: '#3b2618', body: '#1f7a6a', trim: '#f2d16b', cap: 'beanie', build: 0.35, height: 0.98, cover };
  if (cover === 'tech') return { kind: 'player', skin: '#b07a52', hair: '#1b1b1b', body: '#c2611f', trim: '#e8e8e8', cap: 'hardhat', build: 0.55, height: 1.02, cover };
  return { kind: 'player', skin: '#e8c3a0', hair: '#5a3a22', body: '#5b606e', trim: '#39FF88', cap: 'none', build: 0.3, height: 1, cover };
}

export const CHIEF_LOOK: Look = { kind: 'chief', skin: '#a0663c', hair: '#2b2b2b', body: '#6e1f2a', trim: '#c9a227', cap: 'none', build: 1, height: 1.08 };

export const COVERS: Record<Cover, { alias: string; role: string; line: string }> = {
  cleaner: { alias: 'Agnes Moretti', role: 'Night cleaner', line: 'You are booked through the agency tonight. You push a cart, nobody looks twice.' },
  tech: { alias: 'Sam Okoro', role: 'Elevator technician', line: 'You fix lifts. You have a toolbox and a work order on a clipboard.' },
  newhire: { alias: 'Jordan Pike', role: 'New hire, first week', line: 'You just started. You know the staff list and you look a little lost.' },
};

export class Play {
  g: E.GameState;
  you: Body;
  guards = new Map<string, Body>();
  bubbles: BubbleView[] = [];
  trails: TrailView[] = [];
  convo: Convo | null = null;
  checked = new Set<string>();   // guards who already stopped you this run
  graceUntil = 0;                // real seconds: no new stops until then
  clockAcc = 0;
  now = 0;
  seen = 0;
  talks = 0;
  sharp = new Set<string>();
  keys = new Set<string>();
  frozen = false;                // overlays (keypad, Chief, fake call) freeze the clock and movement
  busy = false;                  // a model call is in flight
  notice = '';
  onEvent: (kind: 'stop' | 'snub' | 'code' | 'step' | 'climb' | 'blocked' | 'wake', info?: string) => void = () => {};

  constructor(seed: string, public cover: Cover) {
    this.g = E.newGame(seed, cover);
    const lobby = E.roomById(this.g.world, 'f1-lobby')!;
    this.you = { x: lobby.x + 0.3, floor: 1, facing: 1, moving: false, climbing: 0, route: [], idleUntil: 0, home: 0 };
    for (const gu of this.g.world.guards) {
      const room = E.roomById(this.g.world, E.guardRoomAt(gu, 0))!;
      const home = 0.2 + hash(gu.id) * 0.6;
      this.guards.set(gu.id, { x: room.x + home, floor: room.floor, facing: hash(gu.id + 'f') > 0.5 ? 1 : -1, moving: false, climbing: 0, route: [], idleUntil: 0, home });
    }
  }

  // ---------- Queries ----------
  roomAt(x: number, floor: Floor): E.Room { const i = Math.max(0, Math.min(4, Math.floor(x))); return this.g.world.rooms.find(r => r.floor === floor && r.x === i)!; }
  near(id: string): boolean { const b = this.guards.get(id); return !!b && b.floor === this.you.floor && Math.abs(b.x - this.you.x) < REACH && !b.climbing; }
  nearestGuard(): string | null {
    let best: string | null = null, d = REACH;
    for (const [id, b] of this.guards) if (b.floor === this.you.floor && !b.climbing && Math.abs(b.x - this.you.x) < d) { d = Math.abs(b.x - this.you.x); best = id; }
    return best;
  }
  atVaultKeypad(): boolean { return this.g.playerRoom === E.VAULT_ROOM && this.you.floor === 3; }
  doorGuard(): string { return this.g.world.facts['vault:door']; }
  storyOnAir(): boolean { const mine = new Set(this.g.claims.filter(c => c.speaker === 'player').map(c => c.rootId ?? c.id)); return this.g.radio.some(l => l.kind === 'relay' && (l.claims ?? []).some(c => mine.has(c.rootId ?? c.id))); }

  objectives(): Objective[] {
    const g = this.g, door = this.doorGuard();
    return [
      { text: 'Talk to a guard. Tell him who you are.', done: this.talks > 0 },
      { text: 'Get a story on the radio: tell a guard something he cannot check.', done: this.storyOnAir() },
      { text: `Catch the vault code on the radio. It goes out at ${clock(g.world.vault.airAtSecond)}.`, done: g.knowsCode },
      { text: 'Get past the vault door guard. He must have heard your story.', done: g.cleared.includes(door) || g.looted },
      { text: 'Open the vault on floor 3. Press E at the keypad.', done: g.looted },
      { text: 'Walk out through the lobby.', done: g.outcome === 'win' },
    ];
  }

  marker(): MarkerView | null {
    const o = this.objectives(), g = this.g;
    const vault = E.roomById(g.world, E.VAULT_ROOM)!;
    if (g.looted) return { x: 0.5, floor: 1, label: 'EXIT' };
    if (!o[0].done || !o[1].done) {
      const id = this.closestGuardAnywhere();
      if (id) { const b = this.guards.get(id)!; return { x: b.x, floor: b.floor, label: o[0].done ? 'Tell him a story' : 'Talk' }; }
      return null;
    }
    if (!o[3].done) { const b = this.guards.get(this.doorGuard())!; return { x: b.x, floor: b.floor, label: 'Vault door guard' }; }
    return { x: vault.x + 0.7, floor: 3, label: g.knowsCode ? 'Keypad' : 'Vault' };
  }

  closestGuardAnywhere(): string | null {
    let best: string | null = null, d = Infinity;
    for (const [id, b] of this.guards) { const dd = Math.abs(b.x - this.you.x) + Math.abs(b.floor - this.you.floor) * 3; if (dd < d && !this.g.cleared.includes(id)) { d = dd; best = id; } }
    return best;
  }

  hint(): HintView | null {
    if (this.convo || this.frozen) return null;
    const y = this.you;
    if (this.atVaultKeypad() && !this.g.looted) return { x: y.x, floor: y.floor, text: 'E  Use the keypad' };
    if (y.x >= SHAFT_MIN && y.x <= SHAFT_MAX) {
      const up = y.floor < 3, down = y.floor > 1;
      if (up || down) return { x: y.x, floor: y.floor, text: `${up ? 'W  Up' : ''}${up && down ? '   ' : ''}${down ? 'S  Down' : ''}` };
    }
    const n = this.nearestGuard();
    if (n) return { x: y.x, floor: y.floor, text: `E  Talk to ${E.getGuard(this.g.world, n)!.name}` };
    return null;
  }

  // ---------- Input ----------
  tryInteract(): 'keypad' | 'talk' | null {
    if (this.convo || this.frozen || this.g.outcome) return null;
    if (this.atVaultKeypad() && !this.g.looted) return 'keypad';
    const n = this.nearestGuard();
    if (n) { this.openConvo(n, false); return 'talk'; }
    return null;
  }

  tryClimb(dir: 1 | -1) {
    const y = this.you;
    if (this.convo || this.frozen || y.climbing || y.x < SHAFT_MIN || y.x > SHAFT_MAX) return;
    const to = (y.floor + dir) as Floor;
    if (to < 1 || to > 3) return;
    const target = this.roomAt(4.5, to);
    const r = E.moveTo(this.g, target.id);
    if (r.blocked) { this.notice = r.reason; return; }
    this.g = r.state;
    y.floor = to; y.climbing = 0.6;
    this.notice = r.reason;
    this.onEvent('climb');
  }

  walkTowards(x: number, floor: Floor) {
    // Click to walk: queue a route the same way keys would move you.
    this.you.route = [];
    if (floor !== this.you.floor) this.you.route.push({ x: 4.6, floor: this.you.floor }, { x: 4.6, floor });
    this.you.route.push({ x, floor });
  }

  openConvo(guard: string, stop: boolean, opener = '') {
    const b = this.guards.get(guard);
    if (b) { b.route = []; b.moving = false; b.facing = this.you.x > b.x ? 1 : -1; }
    this.you.facing = (b && b.x > this.you.x) ? 1 : -1;
    this.you.route = [];
    this.convo = { guard, stop, until: this.g.t + STOP_SECONDS, answered: false, opener };
    this.checked.add(guard);
    if (opener) this.say(guard, opener, 'stop');
  }

  closeConvo() {
    if (!this.convo) return;
    if (this.convo.stop && !this.convo.answered) return; // you must answer a stop
    this.convo = null;
    this.graceUntil = this.now + 6;
  }

  say(who: string, text: string, kind: BubbleKind) {
    this.bubbles = this.bubbles.filter(b => b.who !== who);
    this.bubbles.push({ who, text, kind, age: 0, life: kind === 'chatter' ? 3.5 : 6 });
  }

  // ---------- Frame ----------
  update(dt: number) {
    this.now += dt;
    for (const b of this.bubbles) b.age += dt;
    for (const t of this.trails) t.age += dt;
    this.bubbles = this.bubbles.filter(b => b.age < b.life);
    this.trails = this.trails.filter(t => t.age < 2.4);
    if (this.g.outcome) return;

    const paused = this.frozen || this.g.chief.awake || this.busy;
    if (!paused) {
      this.clockAcc += dt;
      while (this.clockAcc >= 1) { this.clockAcc -= 1; this.advance(1); }
    }
    this.movePlayer(dt, paused);
    this.moveGuards(dt);
    if (!paused) this.checkStops();
    this.syncRadio();
  }

  /** Advance game time (the radio, cooling, the code, the Chief). */
  advance(seconds: number) {
    const before = this.g.chief.awake, hadCode = this.g.knowsCode;
    this.g = E.tick(this.g, seconds);
    if (!hadCode && this.g.knowsCode) this.onEvent('code');
    if (!before && this.g.chief.awake) this.onEvent('wake');
    // A stop you ignore: he reports you.
    const c = this.convo;
    if (c && c.stop && !c.answered && this.g.t >= c.until) {
      const id = c.guard;
      this.convo = null; this.graceUntil = this.now + 4;
      let s = this.g.sus;
      s = E.applyEvent(s, { kind: 'claim', guard: id, verdict: 'unknown' }, this.g.world);
      s = E.applyEvent(s, { kind: 'claim', guard: id, verdict: 'unknown' }, this.g.world);
      const floor = E.getGuard(this.g.world, id)!.floor;
      this.g = { ...this.g, sus: s, radio: [...this.g.radio, { id: `snub-${this.g.t}-${id}`, t: this.g.t, from: id, text: `${E.unitLabel(id)}: New face on ${floor} would not answer me. Eyes open.`, kind: 'chatter', claimIds: [], version: 0, heardBy: E.directListeners(this.g.world, id) }] };
      this.g = E.checkChief(this.g);
      if (this.g.chief.awake) this.onEvent('wake');
      this.notice = `${E.guardDisplayName(E.getGuard(this.g.world, id)!)} got no answer and told the radio.`;
      this.onEvent('snub');
    }
  }

  movePlayer(dt: number, paused: boolean) {
    const y = this.you;
    if (y.climbing > 0) { y.climbing = Math.max(0, y.climbing - dt); return; }
    let dir = 0;
    const locked = paused || (this.convo?.stop && !this.convo.answered);
    if (!locked) {
      if (this.keys.has('left')) dir -= 1;
      if (this.keys.has('right')) dir += 1;
      if (dir) { y.route = []; if (this.convo) this.closeConvo(); }
      else if (y.route.length && !this.convo) {
        const step = y.route[0];
        if (step.floor !== y.floor) {
          if (y.x >= SHAFT_MIN && y.x <= SHAFT_MAX) { this.tryClimb(step.floor > y.floor ? 1 : -1); if (y.floor === step.floor) y.route.shift(); else y.route = []; return; }
        } else if (Math.abs(step.x - y.x) < 0.05) { y.route.shift(); }
        else dir = Math.sign(step.x - y.x);
      }
    }
    y.moving = dir !== 0;
    if (!dir) return;
    y.facing = dir > 0 ? 1 : -1;
    const nx = Math.max(0.12, Math.min(4.88, y.x + dir * WALK * dt));
    const from = this.roomAt(y.x, y.floor), to = this.roomAt(nx, y.floor);
    if (to.id !== from.id) {
      const r = E.moveTo(this.g, to.id);
      if (r.blocked) {
        y.x = dir > 0 ? to.x - 0.06 : from.x + 0.06; y.route = []; y.moving = false;
        this.notice = r.reason;
        const blocker = E.guardsInRoom(this.g, to.id).find(x => !this.g.cleared.includes(x.id));
        this.g = r.state;
        if (blocker && !this.convo) this.openConvo(blocker.id, true, 'Vault is closed tonight. Who cleared you to be up here?');
        this.onEvent('blocked');
        return;
      }
      this.g = r.state;
      if (r.reason) this.notice = r.reason;
      if (r.state.outcome) return;
    }
    y.x = nx;
    this.onEvent('step');
  }

  moveGuards(dt: number) {
    for (const gu of this.g.world.guards) {
      const b = this.guards.get(gu.id)!;
      if (b.climbing > 0) { b.climbing = Math.max(0, b.climbing - dt); continue; }
      if (this.convo?.guard === gu.id) { b.moving = false; b.facing = this.you.x > b.x ? 1 : -1; continue; }
      const room = E.roomById(this.g.world, E.guardRoomAt(gu, this.g.t))!;
      // Plan: walk to his room, then drift around a spot in it.
      if (!b.route.length) {
        const inRoom = b.floor === room.floor && Math.floor(b.x) === room.x;
        if (!inRoom) {
          if (b.floor !== room.floor) b.route.push({ x: 4.6, floor: b.floor }, { x: 4.6, floor: room.floor as Floor });
          b.route.push({ x: room.x + b.home, floor: room.floor as Floor });
        } else if (this.now > b.idleUntil) {
          const tx = room.x + Math.max(0.12, Math.min(0.88, b.home + (hash(gu.id + Math.floor(this.now / 6)) - 0.5) * 0.5));
          b.route.push({ x: tx, floor: room.floor as Floor });
          b.idleUntil = this.now + 3 + hash(gu.id + Math.floor(this.now)) * 5;
        }
      }
      const step = b.route[0];
      if (!step) { b.moving = false; continue; }
      if (step.floor !== b.floor) { b.floor = step.floor; b.climbing = 0.8; b.route.shift(); continue; }
      const d = step.x - b.x;
      if (Math.abs(d) <= GUARD_WALK * dt) { b.x = step.x; b.route.shift(); b.moving = false; }
      else { b.x += Math.sign(d) * GUARD_WALK * dt; b.facing = d > 0 ? 1 : -1; b.moving = true; }
    }
  }

  checkStops() {
    if (this.convo || this.now < this.graceUntil || this.you.climbing) return;
    const here = this.roomAt(this.you.x, this.you.floor);
    for (const gu of this.g.world.guards) {
      if (this.g.cleared.includes(gu.id) || this.checked.has(gu.id)) continue;
      if (!this.near(gu.id)) continue;
      // He already heard good things about you on the radio: a nod, no stop.
      if (!here.restricted && E.heardStory(this.g, gu.id)) { this.checked.add(gu.id); this.say(gu.id, pick(['Heard about you. Go on.', 'You are the one they mentioned. Fine.', 'Yeah, I heard. Carry on.'], gu.id), 'reply'); continue; }
      const restricted = here.restricted;
      // Staff only rooms: any guard stops you. Elsewhere: the first guard to meet you checks you.
      if (restricted || this.now > 4) {
        const opener = restricted ? 'Hold it. This floor is staff only. Who sent you up here?' : pick(['Evening. Don\'t think I know you. What are you here for?', 'Hold up. Who are you with?', 'Hey. Where are you headed?'], gu.id);
        this.openConvo(gu.id, true, opener);
        this.onEvent('stop');
        return;
      }
    }
  }

  syncRadio() {
    const g = this.g;
    for (const l of g.radio.slice(this.seen)) {
      const who = l.from === 'chief' ? 'chief' : l.from;
      const kind: BubbleKind = g.flagged.includes(l.id) || l.id.startsWith('flag-') ? 'bad' : l.kind === 'relay' ? 'relay' : l.kind === 'fake' ? 'fake' : l.kind === 'chief' ? 'chief' : l.kind === 'code' ? 'code' : 'chatter';
      this.say(who, l.text.replace(/^Unit \d+: /, '').replace(/^Chief[^:]*: /, ''), kind);
      if (l.parentId) {
        const p = g.radio.find(x => x.id === l.parentId);
        if (p && p.from !== l.from) this.trails.push({ from: p.from, to: l.from, age: 0, bad: false });
      } else if (l.kind === 'relay' && l.version === 0 && this.convo === null && l.from !== 'you') {
        this.trails.push({ from: 'you', to: l.from, age: 0, bad: false });
      }
      if (l.id.startsWith('flag-')) {
        const orig = g.radio.find(p => 'flag-' + p.id === l.id);
        if (orig) this.trails.push({ from: orig.from, to: l.from, age: 0, bad: true });
      }
    }
    this.seen = g.radio.length;
  }

  // ---------- View ----------
  view(overview = false): ViewState {
    const g = this.g;
    const actors: ActorView[] = [];
    for (const gu of g.world.guards) {
      const b = this.guards.get(gu.id)!;
      const sus = g.sus.perGuard[gu.id] ?? 0;
      const inConvo = this.convo?.guard === gu.id;
      const room = this.roomAt(b.x, b.floor);
      actors.push({
        id: gu.id, x: b.x, floor: b.floor, facing: b.facing,
        pose: b.climbing ? 'climb' : inConvo ? (this.convo!.stop && !this.convo!.answered ? 'stop' : 'talk') : b.moving ? 'walk' : 'idle',
        look: guardLook(gu), label: String(gu.unit), name: E.guardDisplayName(gu), sus,
        cleared: g.cleared.includes(gu.id), heardStory: E.heardStory(g, gu.id), sharp: this.sharp.has(gu.id),
        selected: inConvo, torch: sus >= 25 || room.restricted,
      });
    }
    actors.push({ id: 'you', x: this.you.x, floor: this.you.floor, facing: this.you.facing, pose: this.you.climbing ? 'climb' : this.convo ? 'talk' : this.you.moving ? 'walk' : 'idle', look: playerLook(this.cover), label: 'YOU', name: COVERS[this.cover].alias, sus: 0, cleared: false, heardStory: false, sharp: false, selected: false, torch: false });
    const chiefRoom = E.roomById(g.world, 'f3-chief')!;
    actors.push({ id: 'chief', x: chiefRoom.x + 0.28, floor: 3, facing: 1, pose: g.chief.awake ? 'alarm' : 'sleep', look: CHIEF_LOOK, label: 'CHIEF', name: 'The Chief', sus: 0, cleared: false, heardStory: false, sharp: false, selected: false, torch: false });
    return {
      g, actors, bubbles: this.bubbles, trails: this.trails, marker: overview ? null : this.marker(), hint: overview ? null : this.hint(),
      focus: 'you', overview, chiefCalm: Math.max(0, 1 - g.sus.building / 70), chiefAwake: g.chief.awake, vaultOpen: g.looted,
      alarm: g.chief.awake || g.outcome === 'caught', t: this.now,
    };
  }
}

function clock(s: number) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function pick<T>(xs: T[], seed: string): T { return xs[Math.floor(hash(seed) * xs.length)]; }
