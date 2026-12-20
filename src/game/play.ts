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

export { guardLook, playerLook } from '../ui/characters.ts';
import { guardLook, playerLook, chiefLook } from '../ui/characters.ts';
export const CHIEF_LOOK: Look = chiefLook();

export function hash(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; }

export const COVERS: Record<Cover, { alias: string; role: string; line: string }> = {
  // The cleaner plays tonight's booked cleaner, so this alias is set from the world (see coverInfo and the Play constructor).
  cleaner: { alias: 'Maria Santos', role: 'Night cleaner', line: 'You are booked through the agency tonight. You push a cart, nobody looks twice.' },
  tech: { alias: 'Sam Okoro', role: 'Elevator technician', line: 'You fix lifts. You have a toolbox and a work order on a clipboard.' },
  newhire: { alias: 'Jordan Hale', role: 'New hire, first week', line: 'You just started. You know the staff list and you look a little lost.' },
};

/** The cover card for this building. The cleaner's name is always tonight's booked cleaner, so the card tells the truth. */
export function coverInfo(world: E.World, cover: Cover): { alias: string; role: string; line: string } {
  return cover === 'cleaner' ? { ...COVERS.cleaner, alias: world.cleanerTonight.name } : COVERS[cover];
}

/** How far apart you and a guard stand while talking, in room widths. */
export const TALK_GAP = 0.3;
/** Real seconds at the start of a run before any guard stops you. */
export const START_GRACE = 10;

export class Play {
  g: E.GameState;
  you: Body;
  guards = new Map<string, Body>();
  bubbles: BubbleView[] = [];
  trails: TrailView[] = [];
  convo: Convo | null = null;
  checked = new Set<string>();   // guards who already stopped you this run
  graceUntil = START_GRACE;      // real seconds: no new stops until then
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

  alias: string;

  constructor(seed: string, public cover: Cover) {
    this.g = E.newGame(seed, cover);
    this.alias = coverInfo(this.g.world, cover).alias;
    // Keep the shared card in step with tonight's building, for screens that read COVERS directly.
    COVERS.cleaner.alias = this.g.world.cleanerTonight.name;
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
    const dg = E.getGuard(g.world, door)!;
    const p = E.pronouns(dg);
    return [
      { text: 'Talk to a guard and tell them who you are.', done: g.heldUp > 0 },
      { text: 'Plant a story. Tell a guard something nobody in the building could know is false.', done: this.storyOnAir() },
      { text: `Catch the vault code on the radio (around ${E.clockAt(g.world.vault.airAtSecond)} left).`, done: g.knowsCode },
      { text: `Get past ${dg.name} at the vault door. ${p.he[0].toUpperCase() + p.he.slice(1)} has to hear your story first.`, done: g.cleared.includes(door) || g.looted },
      { text: 'Open the vault on the third floor. Press E at the keypad.', done: g.looted },
      { text: 'Walk out through the lobby.', done: g.outcome === 'win' },
    ];
  }

  marker(): MarkerView | null {
    const o = this.objectives(), g = this.g;
    const vault = E.roomById(g.world, E.VAULT_ROOM)!;
    if (g.looted) return { x: 0.5, floor: 1, label: 'EXIT' };
    if (!o[0].done || !o[1].done) {
      const id = this.closestGuardAnywhere();
      if (id) { const b = this.guards.get(id)!; const n = E.getGuard(g.world, id)!.name; return { x: b.x, floor: b.floor, label: o[0].done ? `Tell ${n} a story` : `Talk to ${n}` }; }
      return null;
    }
    if (!o[3].done) { const b = this.guards.get(this.doorGuard())!; return { x: b.x, floor: b.floor, label: `${E.getGuard(g.world, this.doorGuard())!.name}, vault door` }; }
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
    if (b) {
      b.route = []; b.moving = false;
      // Stand facing each other about TALK_GAP apart, the guard kept inside his own room.
      if (b.floor === this.you.floor && !b.climbing) {
        const room = Math.max(0, Math.min(4, Math.floor(b.x)));
        const lo = room + 0.08, hi = room + 0.92;
        const at = (side: number) => Math.max(lo, Math.min(hi, this.you.x + side * TALK_GAP));
        const pref = b.x >= this.you.x ? 1 : -1;
        const a = at(pref), c = at(-pref);
        b.x = Math.abs(a - this.you.x) >= Math.abs(c - this.you.x) - 1e-6 ? a : c;
      }
      b.facing = this.you.x > b.x ? 1 : -1;
    }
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
      const wasAwake = this.g.chief.awake;
      const r = E.snub(this.g, id);
      this.g = r.state;
      if (!wasAwake && this.g.chief.awake) this.onEvent('wake');
      this.notice = r.notice;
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
      // Any guard who meets you stops you (after the start grace, see graceUntil).
      const opener = here.restricted ? 'Hold it. This floor is staff only. Who sent you up here?' : pick(['Evening. Don\'t think I know you. What are you here for?', 'Hold up. Who are you with?', 'Hey. Where are you headed?'], gu.id);
      this.openConvo(gu.id, true, opener);
      this.onEvent('stop');
      return;
    }
  }

  syncRadio() {
    const g = this.g;
    for (const l of g.radio.slice(this.seen)) {
      const who = l.from === 'chief' ? 'chief' : l.from;
      const kind: BubbleKind = g.flagged.includes(l.id) || l.id.startsWith('flag-') ? 'bad' : l.kind === 'relay' ? 'relay' : l.kind === 'fake' ? 'fake' : l.kind === 'chief' ? 'chief' : l.kind === 'code' ? 'code' : 'chatter';
      if (kind !== 'code') this.say(who, E.radioBody(l.text), kind);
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
        look: guardLook(gu), label: gu.name, name: gu.name, sus,
        cleared: g.cleared.includes(gu.id), heardStory: E.heardStory(g, gu.id), sharp: this.sharp.has(gu.id),
        selected: inConvo, torch: sus >= 25 || room.restricted,
      });
    }
    actors.push({ id: 'you', x: this.you.x, floor: this.you.floor, facing: this.you.facing, pose: this.you.climbing ? 'climb' : this.convo ? 'talk' : this.you.moving ? 'walk' : 'idle', look: playerLook(this.cover), label: 'YOU', name: this.alias, sus: 0, cleared: false, heardStory: false, sharp: false, selected: false, torch: false, bag: g.looted });
    const chiefRoom = E.roomById(g.world, 'f3-chief')!;
    actors.push({ id: 'chief', x: chiefRoom.x + 0.45, floor: 3, facing: 1, pose: g.chief.awake ? 'alarm' : 'sleep', look: CHIEF_LOOK, label: 'CHIEF', name: 'The Chief', sus: 0, cleared: false, heardStory: false, sharp: false, selected: false, torch: false });
    return {
      g, actors, bubbles: this.bubbles, trails: this.trails, marker: overview ? null : this.marker(), hint: overview ? null : this.hint(),
      focus: 'you', overview, chiefCalm: Math.max(0, 1 - g.sus.building / 70), chiefAwake: g.chief.awake, vaultOpen: g.looted,
      alarm: g.chief.awake || g.outcome === 'caught', t: this.now,
    };
  }
}

function pick<T>(xs: T[], seed: string): T { return xs[Math.floor(hash(seed) * xs.length)]; }
