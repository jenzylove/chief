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
/** Guards standing still keep at least this far apart, in room widths. */
export const GUARD_SEP = 0.18;
/** At the start nobody stands this close to the player's spawn. */
export const SPAWN_CLEAR = 0.28;
/** Guards never stand closer than this to the player (the cart, the toolbox): bodies never overlap. */
export const PLAYER_CLEAR = 0.21;
/** Guards walking the same way keep this far apart, so they never move as one stacked body. */
export const WALK_GAP = 0.2;
/** At most this many radio bubbles show over heads at once; the walkie keeps the rest. */
export const RADIO_BUBBLES = 2;
/** At most one "I heard about you" nod every this many seconds. */
export const NOD_GAP = 4;
/** How long someone counts as the speaker after a line, in seconds. */
const GUARD_TALK = 2.5, YOU_TALK = 2;
const NODS = [
  'Heard about you. Go on.',
  'You are the one they mentioned. Fine.',
  'Yeah, I heard. Carry on.',
  'Oh, you. Go ahead.',
  'Right, they said you were coming. Go on.',
  'I heard. Keep moving.',
  'You again? Fine, carry on.',
  'Word got round. You are fine.',
  'Evening. I know about you, go on.',
  'They told me. Off you go.',
];

interface Body { x: number; floor: Floor; facing: 1 | -1; moving: boolean; climbing: number; route: { x: number; floor: Floor }[]; idleUntil: number; home: number; speed?: number; leaveAt?: number; roomId?: string }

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

/** How a cover is drawn tonight. The cleaner is tonight's booked cleaner, who may be a man or a woman. */
export function coverLook(world: E.World, cover: Cover): Look {
  return cover === 'cleaner' ? playerLook('cleaner', undefined, undefined, world.cleanerTonight.woman) : playerLook(cover);
}

/** The cover card for this building. The cleaner's name is always tonight's booked cleaner, so the card tells the truth. */
export function coverInfo(world: E.World, cover: Cover): { alias: string; role: string; line: string } {
  return cover === 'cleaner' ? { ...COVERS.cleaner, alias: world.cleanerTonight.name } : COVERS[cover];
}

/** How far apart you and a guard stand while talking, in room widths. */
export const TALK_GAP = 0.45;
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
  /** Phones: the on screen buttons carry the hints, so the scene draws none. */
  touch = false;
  frozen = false;                // overlays (keypad, Chief, fake call) freeze the clock and movement
  busy = false;                  // a model call is in flight
  notice = '';
  onEvent: (kind: 'stop' | 'snub' | 'code' | 'step' | 'climb' | 'blocked' | 'wake' | 'vault-enter', info?: string) => void = () => {};
  /** The guard the objective arrow is locked on, for which goal, and the floor he was on when picked. */
  markTarget: { goal: string; id: string; floor: Floor } | null = null;
  /** Real second until which each guard will not stop you again (after he talked to you). */
  quietUntil = new Map<string, number>();
  /** Real second the last conversation closed. */
  lastConvoEnd = -Infinity;
  /** The player has walked into the vault room at least once (for the one shot 'vault-enter' event). */
  vaultEntered = false;

  alias: string;
  /** Last line each speaker said in a conversation (real seconds), for who is talking. */
  spokeAt = new Map<string, number>();
  lastNodAt = -Infinity;
  lastNod = '';
  playerLook: Look;

  constructor(seed: string, public cover: Cover) {
    this.g = E.newGame(seed, cover);
    this.alias = coverInfo(this.g.world, cover).alias;
    // Keep the shared card in step with tonight's building, for screens that read COVERS directly.
    COVERS.cleaner.alias = this.g.world.cleanerTonight.name;
    this.playerLook = coverLook(this.g.world, cover);
    const lobby = E.roomById(this.g.world, 'f1-lobby')!;
    this.you = { x: lobby.x + 0.3, floor: 1, facing: 1, moving: false, climbing: 0, route: [], idleUntil: 0, home: 0 };
    for (const gu of this.g.world.guards) {
      const room = E.roomById(this.g.world, E.guardRoomAt(gu, 0))!;
      const home = 0.2 + hash(gu.id) * 0.6;
      const b: Body = { x: 0, floor: room.floor, facing: hash(gu.id + 'f') > 0.5 ? 1 : -1, moving: false, climbing: 0, route: [], idleUntil: 0, home,
        // Each guard walks at his own pace and sets off a moment apart, so patrols do not move in herds.
        speed: GUARD_WALK * (0.8 + hash(gu.id + 's') * 0.4), leaveAt: 0, roomId: room.id };
      this.guards.set(gu.id, b);
      b.x = this.spotFor(gu.id, room, room.x + home);
    }
  }

  // ---------- Where guards stand ----------

  /** The part of a room a guard may stand in. The Chief's desk and the vault door and keypad stay clear. */
  zones(id: string, room: E.Room): [number, number][] {
    if (room.id === E.VAULT_ROOM) return id === this.doorGuard() ? [[0.07, 0.13]] : [[0.07, 0.16]];
    if (room.id === 'f3-chief') return [[0.05, 0.23], [0.76, 0.94]];
    return [[0.12, 0.88]];
  }

  /** Where a guard actually stands, in room x: what he is walking to, or where he is. */
  private standX(id: string): number {
    const b = this.guards.get(id)!;
    return b.route.length ? b.route[b.route.length - 1].x : b.x;
  }

  /** A spot in the room near `want`, inside his zones, clear of other guards and of the player's spawn at the start. */
  spotFor(id: string, room: E.Room, want: number): number {
    const zones = this.zones(id, room);
    const guardsAt: number[] = [];
    for (const [oid, ob] of this.guards) {
      if (oid === id || ob.climbing) continue;
      const end = ob.route.length ? ob.route[ob.route.length - 1] : { x: ob.x, floor: ob.floor };
      if (end.floor === room.floor && Math.floor(end.x) === room.x) guardsAt.push(this.standX(oid));
    }
    const others = [...guardsAt];
    // keep off you too, unless the room is packed (then keeping off each other matters more); always at the start
    if (room.floor === this.you.floor && Math.floor(this.you.x) === room.x && (this.now < START_GRACE || guardsAt.length < 4)) {
      if (this.now < START_GRACE) others.push(this.you.x, this.you.x - SPAWN_CLEAR + GUARD_SEP, this.you.x + SPAWN_CLEAR - GUARD_SEP);
      else others.push(this.you.x);
      // nobody stands between you and the guard you are talking to
      const pb = this.convo ? this.guards.get(this.convo.guard) : undefined;
      if (pb && this.convo!.guard !== id && pb.floor === room.floor) {
        const lo = Math.min(pb.x, this.you.x), hi = Math.max(pb.x, this.you.x);
        for (let x = lo; x <= hi; x += 0.09) others.push(x);
      }
    }
    const cands: number[] = [];
    const clampZ = (x: number) => {
      let best = x, d = Infinity;
      for (const [lo, hi] of zones) { const c = Math.max(room.x + lo, Math.min(room.x + hi, x)); if (Math.abs(c - x) < d) { d = Math.abs(c - x); best = c; } }
      return best;
    };
    cands.push(clampZ(want));
    for (const [lo, hi] of zones) for (let k = 0; k <= 8; k++) cands.push(room.x + lo + (hi - lo) * k / 8);
    // clear of everyone if the room allows; in a packed room keeping off the other guards comes first
    for (const c of cands) if (Math.min(Infinity, ...others.map(o => Math.abs(o - c))) >= GUARD_SEP) return c;
    let best = cands[0], bestGap = -1;
    for (const c of cands) {
      const gap = Math.min(Infinity, ...guardsAt.map(o => Math.abs(o - c)));
      if (gap >= GUARD_SEP) return c;
      if (gap > bestGap) { bestGap = gap; best = c; }
    }
    return best;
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
  /** Your story is out: a cover story nobody can check, on the radio and not called a lie. */
  storyOnAir(): boolean { return E.storyOnAir(this.g); }

  objectives(): Objective[] {
    const g = this.g, door = this.doorGuard();
    const dg = E.getGuard(g.world, door)!;
    const inVault = this.inVaultRoom();
    const vx = E.roomById(g.world, E.VAULT_ROOM)!.x + 0.5;
    const goVault = this.you.floor === 3 ? `Go into the vault, ${this.you.x < vx ? 'to your right' : 'to your left'} on this floor.` : 'Go to the vault on the third floor. The stairs are on the right.';
    const air = E.clockAt(g.world.vault.airAtSecond);
    return [
      { text: 'Talk to a guard and tell them who you are.', done: g.heldUp > 0 },
      { text: 'Plant a story. Tell a guard who sent you, who cleared you, or which company you are with. Use a name nobody here would know.', done: this.storyOnAir() },
      { text: inVault ? `Wait here for the vault code on the radio. Around ${air} left.` : `Be on the third floor when the vault code goes out on the radio (around ${air} left). Miss it and it goes out again.`, done: g.knowsCode },
      { text: g.knowsCode && this.you.floor !== 3 ? goVault : `Get past ${dg.name} at the vault door. Tell ${dg.name.split(' ')[0]} your story too.`, done: g.cleared.includes(door) || g.looted || inVault },
      { text: inVault ? 'Open the vault. Press E at the keypad.' : goVault, done: g.looted },
      { text: g.alarm ? 'The alarm is up. Every guard stops you and asks twice. Tell the same story and walk out through the lobby.' : 'Walk out through the lobby.', done: g.outcome === 'win' },
    ];
  }

  /** The player stands in the vault room. */
  inVaultRoom(): boolean { return this.g.playerRoom === E.VAULT_ROOM && this.you.floor === 3; }

  /** The objective arrow. Hidden while talking, after the end, and when the target is right next to you. */
  marker(): MarkerView | null {
    if (this.convo || this.g.outcome) return null;
    const m = this.markerTarget();
    if (!m) return null;
    if (m.floor === this.you.floor && Math.abs(m.x - this.you.x) < 0.4) return null;
    return m;
  }

  /** Where the arrow points: one guard kept until his goal is done, or a place (the stairs, the keypad, the exit). */
  markerTarget(): MarkerView | null {
    const o = this.objectives(), g = this.g;
    const vault = E.roomById(g.world, E.VAULT_ROOM)!;
    const stairs = (to: Floor): MarkerView => ({ x: 4.6, floor: this.you.floor, label: to === 1 ? 'Down to the lobby' : `Up to floor ${to}`, kind: 'place' });
    if (g.looted) { this.markTarget = null; return this.you.floor !== 1 ? stairs(1) : { x: 0.5, floor: 1, label: 'Exit', kind: 'place' }; }
    if (!o[0].done || !o[1].done) {
      const goal = o[0].done ? 'story' : 'talk';
      const id = this.stickyGuard(goal, gid => !g.cleared.includes(gid) && (goal === 'talk' || !E.heardStory(g, gid)));
      if (!id) return null;
      const b = this.guards.get(id)!, n = E.getGuard(g.world, id)!.name;
      return { x: b.x, floor: b.floor, label: goal === 'story' ? `Tell ${n} a story` : `Talk to ${n}`, kind: 'person', id };
    }
    this.markTarget = null;
    if (this.you.floor !== 3) return stairs(3);
    if (!o[3].done) {
      const id = this.doorGuard(), b = this.guards.get(id)!;
      return { x: b.x, floor: b.floor, label: `${E.getGuard(g.world, id)!.name}, vault door`, kind: 'person', id };
    }
    // in the vault room the keypad itself glows and the E hint says what to do
    if (this.inVaultRoom()) return null;
    return { x: vault.x + 0.88, floor: 3, label: g.knowsCode ? 'Keypad' : 'Vault', kind: 'keypad' };
  }

  /** One guard for a goal, kept until the goal changes, he no longer fits, leaves his floor or walks into a staff only room. */
  stickyGuard(goal: string, ok: (id: string) => boolean): string | null {
    const m = this.markTarget;
    if (m && m.goal === goal) {
      const b = this.guards.get(m.id);
      if (b && ok(m.id) && b.floor === m.floor && !this.roomAt(b.x, b.floor).restricted) return m.id;
    }
    let best: string | null = null, d = Infinity;
    for (const [id, b] of this.guards) {
      if (!ok(id) || b.climbing || this.roomAt(b.x, b.floor).restricted) continue;
      const dd = Math.abs(b.x - this.you.x) + Math.abs(b.floor - this.you.floor) * 3;
      if (dd < d) { d = dd; best = id; }
    }
    this.markTarget = best ? { goal, id: best, floor: this.guards.get(best)!.floor } : null;
    return best;
  }

  hint(): HintView | null {
    if (this.convo || this.frozen || this.touch) return null;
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

  /** What the Use button and the stairs buttons can do right now (phones). */
  padState(): { use: 'talk' | 'keypad' | null; up: boolean; down: boolean } {
    const y = this.you;
    const inShaft = y.x >= SHAFT_MIN && y.x <= SHAFT_MAX;
    const use = this.convo || this.frozen ? null : this.atVaultKeypad() && !this.g.looted ? 'keypad' : this.nearestGuard() ? 'talk' : null;
    return { use, up: inShaft && y.floor < 3, down: inShaft && y.floor > 1 };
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
    // anyone standing on you, on him, or between you two steps aside
    if (b && b.floor === this.you.floor) {
      const lo = Math.min(b.x, this.you.x) - PLAYER_CLEAR, hi = Math.max(b.x, this.you.x) + GUARD_SEP;
      for (const [oid, o] of this.guards) {
        if (oid === guard || o.climbing || o.floor !== this.you.floor) continue;
        // where he stands, or where he is walking to in this room
        const end = o.route.length ? o.route[o.route.length - 1] : { x: o.x, floor: o.floor };
        if (end.floor !== o.floor || end.x < lo || end.x > hi) continue;
        if (o.route.length > 1) continue; // only passing through on his way somewhere else
        const room = this.roomAt(end.x, o.floor);
        const to = this.spotFor(oid, room, end.x);
        if (Math.abs(to - o.x) > 0.02) { o.route = [{ x: to, floor: o.floor }]; o.idleUntil = this.now + 4; }
      }
    }
    this.checked.add(guard);
    if (opener) this.say(guard, opener, 'stop');
  }

  closeConvo() {
    if (!this.convo) return;
    if (this.convo.stop && !this.convo.answered) return; // you must answer a stop
    this.endConvo(6);
  }

  /** A conversation is over: that guard stays quiet for 30 s, and in the vault room nobody new stops you for 8 s. */
  private endConvo(grace: number) {
    const c = this.convo;
    if (!c) return;
    this.convo = null;
    // what was said lives in the dialog; nothing of it lingers over heads once you walk away
    this.bubbles = this.bubbles.filter(b => !((b.who === 'you' || b.who === c.guard) && (b.kind === 'talk' || b.kind === 'reply' || b.kind === 'sharp' || b.kind === 'stop')));
    this.quietUntil.set(c.guard, this.now + 30);
    this.lastConvoEnd = this.now;
    // after the alarm nobody gives you room to slip away
    this.graceUntil = this.now + (this.g.alarm ? 1.5 : this.inVaultRoom() ? Math.max(grace, 8) : grace);
  }

  say(who: string, text: string, kind: BubbleKind) {
    if (kind === 'reply' || kind === 'sharp' || kind === 'stop' || kind === 'talk') this.spokeAt.set(who, this.now);
    this.bubbles = this.bubbles.filter(b => b.who !== who);
    this.bubbles.push({ who, text, kind, age: 0, life: kind === 'chatter' ? 3.5 : 6 });
  }

  /** Drop every bubble (for the end screen). */
  clearBubbles() { this.bubbles = []; this.trails = []; }

  /** Who is talking in the conversation right now: the guard, 'you', or nobody. Only the latest speaker counts. */
  speaker(): string | null {
    const c = this.convo;
    if (!c) return null;
    const g = this.spokeAt.get(c.guard) ?? -Infinity, y = this.spokeAt.get('you') ?? -Infinity;
    if (g >= y && this.now - g < GUARD_TALK) return c.guard;
    if (y > g && this.now - y < YOU_TALK) return 'you';
    return null;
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
      this.endConvo(4);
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
        const blocker = E.guardsInRoom(this.g, to.id).find(x => x.id === this.doorGuard() && !this.g.cleared.includes(x.id));
        this.g = r.state;
        // He always faces you at the door, so the way is never shut without a word.
        if (blocker && !this.convo) this.openConvo(blocker.id, true, 'Vault is closed tonight. Who sent you up here?');
        this.onEvent('blocked');
        return;
      }
      this.g = r.state;
      if (r.reason) this.notice = r.reason;
      if (r.state.outcome) return;
      if (to.id === E.VAULT_ROOM && !this.vaultEntered) { this.vaultEntered = true; this.onEvent('vault-enter'); }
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
      if (b.roomId !== room.id) { b.roomId = room.id; b.leaveAt = this.now + hash(gu.id + room.id) * 1.6; }
      if ((b.leaveAt ?? 0) > this.now && !b.route.length) { b.moving = false; continue; }
      // Plan: walk to his room, then drift around a spot in it, clear of the others.
      if (!b.route.length) {
        const inRoom = b.floor === room.floor && Math.floor(b.x) === room.x;
        if (!inRoom) {
          if (b.floor !== room.floor) b.route.push({ x: 4.6, floor: b.floor }, { x: 4.6, floor: room.floor as Floor });
          b.route.push({ x: this.spotFor(gu.id, room, room.x + b.home), floor: room.floor as Floor });
        } else if (this.now > b.idleUntil) {
          const want = room.x + b.home + (hash(gu.id + Math.floor(this.now / 6)) - 0.5) * 0.5;
          const tx = this.spotFor(gu.id, room, want);
          if (Math.abs(tx - b.x) > 0.02) b.route.push({ x: tx, floor: room.floor as Floor });
          b.idleUntil = this.now + 3 + hash(gu.id + Math.floor(this.now)) * 5;
        }
      }
      const step = b.route[0];
      if (!step) { b.moving = false; continue; }
      if (step.floor !== b.floor) {
        // one at a time on the stairs, so two guards never arrive inside each other
        if ([...this.guards.values()].some(o => o !== b && o.climbing > 0 && Math.abs(o.x - b.x) < WALK_GAP)) { b.moving = false; continue; }
        b.floor = step.floor; b.climbing = 0.8; b.route.shift(); continue;
      }
      const d = step.x - b.x, v = (b.speed ?? GUARD_WALK) * dt;
      // walking the same way as someone just ahead: hang back a step instead of walking inside him
      if (Math.abs(d) > v && this.walkingBehind(gu.id, b, Math.sign(d))) { b.moving = false; b.facing = d > 0 ? 1 : -1; continue; }
      if (Math.abs(d) <= v) { b.x = step.x; b.route.shift(); b.moving = false; }
      else { b.x += Math.sign(d) * v; b.facing = d > 0 ? 1 : -1; b.moving = true; }
    }
    this.separate(dt);
  }

  /** Another guard is walking the same way just ahead of this one, on his floor. */
  walkingBehind(id: string, b: Body, dir: number): boolean {
    for (const [oid, o] of this.guards) {
      if (oid === id || o.climbing || o.floor !== b.floor || !o.route.length || o.route[0].floor !== o.floor) continue;
      const od = Math.sign(o.route[0].x - o.x);
      if (od !== dir) continue;
      const ahead = (o.x - b.x) * dir;
      if (ahead > 0 && ahead < WALK_GAP) return true;
    }
    return false;
  }

  /** Guards standing still never stand inside each other: overlapping pairs step apart, inside their own room. */
  separate(dt: number) {
    const still = [...this.guards.entries()].filter(([, b]) => !b.climbing && !b.route.length && !b.moving);
    const push = Math.min(0.03, 0.6 * dt);
    for (let i = 0; i < still.length; i++) for (let j = i + 1; j < still.length; j++) {
      const [ia, a] = still[i], [ib, c] = still[j];
      if (a.floor !== c.floor || Math.floor(a.x) !== Math.floor(c.x)) continue;
      const gap = Math.abs(a.x - c.x);
      if (gap >= GUARD_SEP - 1e-3) continue;
      const fixedA = this.convo?.guard === ia, fixedC = this.convo?.guard === ib;
      if (fixedA && fixedC) continue;
      const dir = a.x < c.x || (a.x === c.x && ia < ib) ? -1 : 1;
      const room = this.roomAt(a.x, a.floor);
      const move = (id: string, bb: typeof a, dx: number) => {
        // Stay inside the zone he is standing in (the Chief's office has one each side of the desk).
        const fx = bb.x - room.x;
        const [lo, hi] = this.zones(id, room).reduce((best, z) => {
          const d = fx < z[0] ? z[0] - fx : fx > z[1] ? fx - z[1] : 0;
          const bd = fx < best[0] ? best[0] - fx : fx > best[1] ? fx - best[1] : 0;
          return d < bd ? z : best;
        });
        bb.x = Math.max(room.x + lo, Math.min(room.x + hi, bb.x + dx));
      };
      const share = fixedA || fixedC ? 1 : 0.5;
      if (!fixedA) move(ia, a, dir * push * share);
      if (!fixedC) move(ib, c, -dir * push * share);
    }
  }

  checkStops() {
    if (this.convo || this.now < this.graceUntil || this.you.climbing) return;
    const here = this.roomAt(this.you.x, this.you.floor);
    // in the vault room you get time at the keypad: no new stop within 8 s of the last talk
    if (here.id === E.VAULT_ROOM && this.now - this.lastConvoEnd < 8) return;
    for (const gu of this.g.world.guards) {
      if (this.g.cleared.includes(gu.id) || this.checked.has(gu.id) || this.quiet(gu.id)) continue;
      if (!this.near(gu.id)) continue;
      // He already heard good things about you on the radio: a nod, no stop.
      if (!this.g.alarm && !here.restricted && E.heardStory(this.g, gu.id)) { this.checked.add(gu.id); this.nod(gu.id); continue; }
      // Any guard who meets you stops you (after the start grace, see graceUntil).
      const opener = this.g.alarm ? pick(['Stop right there. The vault is open. Who sent you up tonight?', 'Nobody leaves. The vault on three is open. Who are you with?', 'Hold it. Alarm is up. Tell me again who sent you.'], gu.id)
        : here.restricted ? 'Hold it. This floor is staff only. Who sent you up here?' : pick(['Evening. Don\'t think I know you. What are you here for?', 'Hold up. Who are you with?', 'Hey. Where are you headed?'], gu.id);
      this.openConvo(gu.id, true, opener);
      this.onEvent('stop');
      return;
    }
  }

  /** He talked to you in the last 30 s and will not stop you again yet. */
  quiet(id: string): boolean { return (this.quietUntil.get(id) ?? -Infinity) > this.now; }

  /** One short nod from a guard who heard your story: at most one every NOD_GAP seconds, only close by, never during a stop. */
  nod(id: string): boolean {
    const b = this.guards.get(id);
    if (!b || this.convo || this.now - this.lastNodAt < NOD_GAP) return false;
    if (b.floor !== this.you.floor || Math.abs(b.x - this.you.x) > 1) return false;
    const start = Math.floor(hash(id + this.now.toFixed(1)) * NODS.length);
    let line = NODS[start];
    for (let k = 0; k < NODS.length && line === this.lastNod; k++) line = NODS[(start + k) % NODS.length];
    this.lastNod = line; this.lastNodAt = this.now;
    this.say(id, line, 'reply');
    return true;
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
  /** What shows over heads: everything said to your face, and only the newest few radio lines. */
  shownBubbles(): BubbleView[] {
    const radio = (k: BubbleKind) => k === 'relay' || k === 'chatter' || k === 'fake' || k === 'bad';
    const keep = new Set(this.bubbles.filter(b => radio(b.kind)).sort((a, b) => a.age - b.age).slice(0, RADIO_BUBBLES));
    return this.bubbles.filter(b => !radio(b.kind) || keep.has(b));
  }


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
        // In a conversation only the one speaking gestures; the other stands and listens.
        pose: b.climbing ? 'climb' : inConvo ? (this.convo!.stop && !this.convo!.answered ? 'stop' : this.speaker() === gu.id ? 'talk' : 'idle') : b.moving ? 'walk' : 'idle',
        look: guardLook(gu), label: gu.name, name: gu.name, sus,
        cleared: g.cleared.includes(gu.id), heardStory: E.heardStory(g, gu.id), sharp: this.sharp.has(gu.id),
        selected: inConvo, torch: sus >= 25 || room.restricted,
      });
    }
    actors.push({ id: 'you', x: this.you.x, floor: this.you.floor, facing: this.you.facing, pose: this.you.climbing ? 'climb' : this.speaker() === 'you' ? 'talk' : this.you.moving ? 'walk' : 'idle', look: this.playerLook, label: 'YOU', name: this.alias, sus: 0, cleared: false, heardStory: false, sharp: false, selected: false, torch: false, bag: g.looted });
    const chiefRoom = E.roomById(g.world, 'f3-chief')!;
    actors.push({ id: 'chief', x: chiefRoom.x + 0.45, floor: 3, facing: 1, pose: g.chief.awake ? 'alarm' : 'sleep', look: CHIEF_LOOK, label: 'CHIEF', name: 'The Chief', sus: 0, cleared: false, heardStory: false, sharp: false, selected: false, torch: false });
    return {
      g, actors, bubbles: g.outcome ? [] : this.shownBubbles(), trails: this.trails, marker: overview || g.outcome ? null : this.marker(), hint: overview || g.outcome ? null : this.hint(), ended: !!g.outcome,
      focus: 'you', overview, chiefCalm: Math.max(0, 1 - g.sus.building / 70), chiefAwake: g.chief.awake, vaultOpen: g.looted,
      alarm: g.chief.awake || g.outcome === 'caught', t: this.now,
    };
  }
}

function pick<T>(xs: T[], seed: string): T { return xs[Math.floor(hash(seed) * xs.length)]; }
