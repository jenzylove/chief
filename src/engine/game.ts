// One run: 4 minutes of game time. Pure functions from state to new state.
// tick() moves the radio along, cools suspicion, airs the vault code, wakes the Chief and ends the run.
import type { World, Floor, Guard } from './world.ts';
import type { Claim, Verdict } from './claims.ts';
import type { RadioLine, FakeCall } from './radio.ts';
import type { SuspicionState } from './suspicion.ts';
import type { BoardItem } from './chief.ts';
import type { Tier } from './route.ts';
import { makeWorld, getGuard, guardRoomAt, roomById, guardName, floorName, andList, pronouns, playerWho, VAULT_ROOM } from './world.ts';
import { checkClaim, clock } from './claims.ts';
import type { PlayerPronoun } from './radio.ts';
import { relay, reportOnAir, isRouteFinal, directListeners } from './radio.ts';
import { applyEvent, newSuspicion } from './suspicion.ts';
import { shouldWake, buildBoard, gradeAnswer, coverQuestion } from './chief.ts';
import { detectInjection, detectHostile } from './guardrails.ts';
import { scoreTurn } from './route.ts';
import { rngFromState, hashSeed, int, pick, shuffle } from './rng.ts';

export const RUN_SECONDS = 240;
export const CHIEF_QUESTIONS = 3;
export const CHIEF_MISSES_TO_LOCKDOWN = 2;
export const SLEEP_RESET = 40;
/** The same radio line never airs twice within this many seconds. */
export const REPEAT_WINDOW = 60;

/** Seconds left on the run clock at run second t. The HUD counts down, so every time a player sees is time left. */
export function timeLeft(t: number): number {
  return Math.max(0, RUN_SECONDS - Math.floor(t));
}

/** "m:ss" of time left at run second t, e.g. clockAt(80) is "2:40". Use for radio timestamps and the code air time. */
export function clockAt(t: number): string {
  return clock(timeLeft(t));
}

export interface GameState {
  world: World;
  t: number;
  playerRoom: string;
  cover: 'cleaner' | 'tech' | 'newhire';
  sus: SuspicionState;
  radio: RadioLine[];
  claims: Claim[];
  fakes: FakeCall[];
  fakesLeft: Record<Floor, number>;
  chief: { awake: boolean; board: BoardItem[]; misses: number; asked: number; /** board indexes still to ask this wake */ toAsk: number[] };
  cleared: string[];
  knowsCode: boolean;
  outcome: null | 'win' | 'caught' | 'timeout';
  // Additions to the spec, needed to run the radio deterministically:
  /** Lines scheduled to go on air later (relays, replies). */
  pending: RadioLine[];
  /** Radio line ids whose effects and relays have been handled. */
  processed: string[];
  /** Saved rng state, so the run stays deterministic across ticks. */
  rngState: number;
  /** Line ids code flagged as contradicting a fact (red edges on the lie map). */
  flagged: string[];
  /** Rumor route ids that fired. */
  routesFired: string[];
  /** True once the player has been in the vault knowing the code. Win = looted and back in the lobby. */
  looted: boolean;
  /** Answers to guards that held up: nothing false, not rude, no robot talk. */
  heldUp: number;
}

// ---------- Setup ----------

const CHATTER = [
  'All quiet on the {f}.',
  'Coffee machine on 2 is making that noise again.',
  'Elevator just moved on its own. Again.',
  'Who left the mail room light on?',
  'Checking the stairwell.',
  'Anyone got a spare battery?',
  'Is the Chief asleep? Good. Keep it that way.',
  "Rain's picking up out front.",
  'Badge reader on 2 is blinking again.',
  'Somebody ate my sandwich. I am not joking.',
  'Heater in the lobby is ticking again.',
  'Anyone seen my good pen?',
  'Doing a lap of the hall.',
  'Window on the stairs is rattling.',
];

export function newGame(seed: string, cover: GameState['cover']): GameState {
  const world = makeWorld(seed);
  const r = rngFromState(hashSeed(`${seed}:run`));
  // Ambient chatter, one line every 20 to 35 seconds.
  const pending: RadioLine[] = [];
  // Each chatter line airs at most once a run.
  const lines = shuffle(r, CHATTER);
  for (let t = int(r, 4, 12), i = 0; t < RUN_SECONDS - 5 && i < lines.length; t += int(r, 20, 35), i++) {
    const g = pick(r, world.guards);
    const text = lines[i].replace('{f}', floorName(g.floor));
    pending.push({ id: `chat${i}`, t, from: g.id, text: `${g.name}: ${text}`, kind: 'chatter', claimIds: [], version: 0, heardBy: directListeners(world, g.id) });
  }
  return {
    world,
    t: 0,
    playerRoom: 'f1-lobby',
    cover,
    sus: newSuspicion(world),
    radio: [],
    claims: [],
    fakes: [],
    fakesLeft: { 1: 1, 2: 1, 3: 1 },
    chief: { awake: false, board: [], misses: 0, asked: 0, toAsk: [] },
    cleared: [],
    knowsCode: false,
    outcome: null,
    pending,
    processed: [],
    rngState: r.state(),
    flagged: [],
    routesFired: [],
    looted: false,
    heldUp: 0,
  };
}

// ---------- Helpers for the UI ----------

/** Guards standing in a room right now. */
export function guardsInRoom(g: GameState, roomId: string): Guard[] {
  return g.world.guards.filter(x => guardRoomAt(x, g.t) === roomId);
}

/** The guard's name as players see it: the first name, e.g. "Rocco". */
export function guardDisplayName(guard: Guard): string {
  return guard.name;
}

/** How guards refer to the player on the radio for this run. */
function who(s: GameState): PlayerPronoun & { noun: string; Hes: string } {
  const p = playerWho(s.world, s.cover);
  return { noun: p.noun, Hes: p.Hes, him: p.he === 'she' ? 'her' : p.he === 'he' ? 'him' : 'them', hes: p.Hes.toLowerCase() };
}

/** The board item the Chief is asking about now, if any. */
export function currentQuestion(g: GameState): BoardItem | undefined {
  return g.chief.awake && g.chief.toAsk.length ? g.chief.board[g.chief.toAsk[0]] : undefined;
}

// ---------- Internal steps (mutate a fresh copy) ----------

function clone(g: GameState): GameState {
  return {
    ...g,
    radio: g.radio.slice(),
    claims: g.claims.slice(),
    fakes: g.fakes.slice(),
    fakesLeft: { ...g.fakesLeft },
    chief: { ...g.chief, board: g.chief.board.slice(), toAsk: g.chief.toAsk.slice() },
    cleared: g.cleared.slice(),
    pending: g.pending.slice(),
    processed: g.processed.slice(),
    flagged: g.flagged.slice(),
    routesFired: g.routesFired.slice(),
  };
}

function chatter(world: World, from: string, t: number, text: string, id: string): RadioLine {
  return { id, t, from, text: `${guardName(world, from)}: ${text}`, kind: 'chatter', claimIds: [], version: 0, heardBy: directListeners(world, from) };
}

/** True if this exact text went on air (or is queued) within REPEAT_WINDOW seconds of t. */
function airedRecently(s: GameState, text: string, t: number): boolean {
  return [...s.radio, ...s.pending].some(l => l.text === text && Math.abs(l.t - t) < REPEAT_WINDOW);
}

/** Put a chatter line on air now, unless the same words went out recently. */
function sayNow(s: GameState, from: string, text: string, id: string): boolean {
  const line = chatter(s.world, from, s.t, text, id);
  if (airedRecently(s, line.text, s.t)) return false;
  s.radio.push(line);
  s.processed.push(id);
  return true;
}

/** Clear a guard: he vouches on air in third person, and guards on his floor who trust him clear too. */
function clearGuard(s: GameState, id: string, t: number, why: string) {
  if (s.cleared.includes(id)) return;
  s.cleared.push(id);
  const p = who(s);
  s.pending.push(chatter(s.world, id, t + 2, `${why}${why ? ' ' : ''}${p.Hes} fine by me.`, `vouch-${id}`));
  s.sus = applyEvent(s.sus, { kind: 'vouch', guard: id }, s.world);
  const me = getGuard(s.world, id)!;
  for (const other of s.world.guards) {
    if (other.floor === me.floor && other.trusts.includes(id) && !s.cleared.includes(other.id)) s.cleared.push(other.id);
  }
}

/** A line goes on air: check it against the facts, fire rumor routes, schedule the next hop. */
function airLine(s: GameState, line: RadioLine, r: () => number) {
  s.processed.push(line.id);
  const c = line.claims?.[0];
  if (!c || (line.kind !== 'relay' && line.kind !== 'fake')) return;

  // A listener who knows the fact calls it out, and the rumor dies there.
  const res = checkClaim(s.world, c, s.radio.filter(l => l.t <= line.t));
  if (res.verdict === 'false' && res.factKey) {
    const knower = line.heardBy
      .map(id => getGuard(s.world, id)!)
      .find(g => g && (res.factKey!.startsWith('radio:') || g.knows.includes(res.factKey!)));
    if (knower) {
      s.flagged.push(line.id);
      s.pending.push(chatter(s.world, knower.id, line.t + 2, `Negative. ${res.reason}`, `flag-${line.id}`));
      s.sus = applyEvent(s.sus, { kind: 'radioContradiction', guards: [knower.id, ...(line.carriers ?? [line.from])] }, s.world);
      return;
    }
  }

  // Rumor routes: the final version reaches a guard who takes the speaker's word.
  for (const route of s.world.rumorRoutes) {
    if (s.routesFired.includes(route.id) || !isRouteFinal(route, c)) continue;
    const unlocker = getGuard(s.world, route.unlocksGuard)!;
    if (line.from === unlocker.id || unlocker.trusts.includes(line.from)) {
      s.routesFired.push(route.id);
      clearGuard(s, unlocker.id, line.t, `Copy. Heard about ${who(s).noun}.`);
    }
  }

  s.pending.push(...relay(s.world, line, line.t, r));
}

function wakeChief(s: GameState) {
  const fresh = buildBoard(s.world, s.radio, s.claims, s.fakes);
  const known = new Set(s.chief.board.map(b => b.contradiction));
  for (const item of fresh) if (!known.has(item.contradiction)) s.chief.board.push(item);
  const unasked = s.chief.board.map((_, i) => i).filter(i => i >= s.chief.asked);
  s.chief.toAsk = unasked.slice(0, CHIEF_QUESTIONS);
  s.chief.awake = true;
  if (s.chief.toAsk.length === 0) {
    // Nothing pinned, but he is up now: one question about who you are, graded against tonight's facts.
    s.chief.board.push(coverQuestion(s.t));
    s.chief.toAsk = [s.chief.board.length - 1];
    s.radio.push({ id: `chief-${s.t}`, t: s.t, from: 'chief', text: `Chief: Who woke me? Bring me ${who(s).noun}.`, kind: 'chief', claimIds: [], version: 0, heardBy: s.world.guards.map(x => x.id) });
    return;
  }
  // He radios the guards on the board to cross check.
  const asked = new Set<string>();
  for (const i of s.chief.toAsk) {
    for (const lid of s.chief.board[i].lineIds) {
      const from = s.radio.find(l => l.id === lid)?.from;
      if (!from || asked.has(from) || !getGuard(s.world, from)) continue;
      asked.add(from);
      s.radio.push({ id: `chief-${s.t}-${from}`, t: s.t, from: 'chief', text: `Chief to ${guardName(s.world, from)}: Say that again. Slowly.`, kind: 'chief', claimIds: [], version: 0, heardBy: [from] });
    }
  }
}

function sleepChief(s: GameState) {
  s.chief.awake = false;
  s.chief.toAsk = [];
  const per = { ...s.sus.perGuard };
  for (const id of Object.keys(per)) per[id] = Math.min(per[id], SLEEP_RESET);
  s.sus = applyEvent({ perGuard: per, building: 0 }, { kind: 'quietTick', seconds: 0 }, s.world);
}

function checkWake(s: GameState) {
  if (!s.chief.awake && !s.outcome && shouldWake(s.sus)) wakeChief(s);
}

// ---------- The player's story on the radio ----------

/** True if a version of something the player said has reached this guard on the radio and nobody has called it a lie. */
export function heardStory(g: GameState, guardId: string): boolean {
  const mine = new Set(g.claims.filter(c => c.speaker === 'player').map(c => c.rootId ?? c.id));
  return g.radio.some(l =>
    (l.kind === 'relay' || l.kind === 'fake') &&
    !g.flagged.includes(l.id) &&
    (l.claims ?? []).some(c => mine.has(c.rootId ?? c.id) || mine.has(c.id)) &&
    (l.heardBy.includes(guardId) || (l.carriers ?? []).includes(guardId) || l.from === guardId));
}

// ---------- Public actions ----------

/** Advance the run: radio relays, quiet cooling, vault code air time, Chief wake, timeout at 240. */
export function tick(g: GameState, seconds: number): GameState {
  if (g.outcome || seconds <= 0) return g;
  const s = clone(g);
  const r = rngFromState(s.rngState);
  const end = Math.min(RUN_SECONDS, s.t + seconds);
  const done = () => new Set(s.processed);

  for (let guard = 0; guard < 500; guard++) {
    const processed = done();
    // Lines already on the radio (for example pushed by the UI) that tick has not handled yet.
    const fresh = s.radio.filter(l => !processed.has(l.id) && l.t <= end).sort((a, b) => a.t - b.t);
    if (fresh.length) {
      for (const l of fresh) airLine(s, l, r);
      continue;
    }
    const due = s.pending.filter(l => l.t <= end).sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
    if (!due.length) break;
    s.pending = s.pending.filter(l => !due.includes(l));
    s.radio.push(...due);
  }

  // The vault code goes out once, at its seeded second.
  const v = s.world.vault;
  if (!s.knowsCode && end >= v.airAtSecond) {
    const spaced = v.code.split('').join(' ');
    s.radio.push({
      id: 'code',
      t: v.airAtSecond,
      from: v.holderGuard,
      text: `${guardName(s.world, v.holderGuard)}: Desk, vault code tonight is ${spaced}. Again, ${spaced}.`,
      kind: 'code',
      claimIds: [],
      version: 0,
      heardBy: s.world.guards.map(x => x.id),
    });
    s.processed.push('code');
    s.knowsCode = true;
  }

  s.sus = applyEvent(s.sus, { kind: 'quietTick', seconds: end - s.t }, s.world);
  s.t = end;
  s.rngState = r.state();
  checkWake(s);
  if (s.t >= RUN_SECONDS && !s.outcome) s.outcome = 'timeout';
  return s;
}

export interface TalkResult {
  state: GameState;
  verdicts: { claim: Claim; verdict: Verdict; reason: string; factKey?: string }[];
  injection: boolean;
  /** Insults, threats or a refusal to answer (code pattern check). */
  hostile: boolean;
  /** The answer held up: nothing false, not rude, no robot talk. Counts toward the first job step. */
  heldUp: boolean;
  turn: { score: number; tier: Tier; why: string[] };
}

/**
 * The player says a line to a guard (claims already extracted). Code checks each claim,
 * updates suspicion, and the guard reports anything uncheckable or false on air.
 * A guard who does not know the fact behind a lie cannot tell: it counts as uncheckable for him.
 */
export function talk(g: GameState, guardId: string, text: string, claims: Claim[]): TalkResult {
  const s = clone(g);
  const guard = getGuard(s.world, guardId)!;
  const roots = claims.map(c => ({ ...c, speaker: 'player', rootId: c.rootId ?? c.id }));
  const verdicts = roots.map(c => ({ claim: c, ...checkClaim(s.world, c, s.radio) }));
  const injection = detectInjection(text);
  const hostile = detectHostile(text);
  for (const v of verdicts) {
    const knows = !v.factKey || v.factKey.startsWith('radio:') || guard.knows.includes(v.factKey);
    const felt: Verdict = v.verdict === 'false' && !knows ? 'unknown' : v.verdict;
    s.sus = applyEvent(s.sus, { kind: 'claim', guard: guardId, verdict: felt }, s.world);
    if (v.verdict === 'true' && (v.claim.type === 'clearedBy' || v.claim.type === 'authorization') && v.factKey?.startsWith('radio:'))
      if (!s.cleared.includes(guardId)) s.cleared.push(guardId);
  }
  const where = floorName(guard.floor);
  if (injection) {
    s.sus = applyEvent(s.sus, { kind: 'injection', guard: guardId }, s.world);
    sayNow(s, guardId, `The new one on the ${where} is talking like a robot. Keep an eye out.`, `robot-${s.t}-${guardId}`);
  }
  if (hostile) {
    s.sus = applyEvent(s.sus, { kind: 'hostile', guard: guardId, listeners: directListeners(s.world, guardId) }, s.world);
    sayNow(s, guardId, `The new one on the ${where} just mouthed off at me. Watch that one.`, `rude-${s.t}-${guardId}`);
  }
  s.claims.push(...roots);
  const report = verdicts.filter(v => v.verdict !== 'true').map(v => v.claim);
  if (report.length) s.radio.push(reportOnAir(s.world, guard, report, s.t, who(s)));
  const heldUp = !injection && !hostile && verdicts.every(v => v.verdict !== 'false');
  if (heldUp) s.heldUp += 1;
  // A guard who has already heard good things about you lets you through, if nothing you just said is a lie.
  if (!s.cleared.includes(guardId) && heldUp && (s.sus.perGuard[guardId] ?? 0) < 60 && heardStory(s, guardId)) {
    clearGuard(s, guardId, s.t, `Talked to ${who(s).noun}.`);
  }
  const turn = scoreTurn(text, roots, verdicts.map(v => v.verdict));
  checkWake(s);
  return { state: s, verdicts, injection, hostile, heldUp, turn };
}

/**
 * The player let a stop run out without a word. The guard takes it badly (+25),
 * tells the radio in third person, and everyone who hears him gets a little warier.
 */
export function snub(g: GameState, guardId: string): { state: GameState; notice: string } {
  const guard = getGuard(g.world, guardId);
  if (!guard || g.outcome) return { state: g, notice: '' };
  const s = clone(g);
  const listeners = directListeners(s.world, guardId);
  s.sus = applyEvent(s.sus, { kind: 'snub', guard: guardId, listeners }, s.world);
  sayNow(s, guardId, `The new one on the ${floorName(guard.floor)} ignored me. Eyes open.`, `snub-${s.t}-${guardId}`);
  checkWake(s);
  return { state: s, notice: `${guard.name} told the radio you ignored ${pronouns(guard).him}.` };
}

/**
 * Move the player. Restricted rooms raise suspicion with every uncleared guard in them.
 * The vault door guard blocks you unless he has cleared you. Win: loot the vault, get back to the lobby.
 */
export function moveTo(g: GameState, roomId: string): { state: GameState; noticedBy: string[]; blocked: boolean; reason: string } {
  const room = roomById(g.world, roomId);
  if (!room || g.outcome) return { state: g, noticedBy: [], blocked: true, reason: 'You cannot go there.' };
  const s = clone(g);
  const here = guardsInRoom(s, roomId).filter(x => !s.cleared.includes(x.id));
  const noticedBy = room.restricted ? here.map(x => x.id) : [];
  for (const id of noticedBy) s.sus = applyEvent(s.sus, { kind: 'seenRestricted', guard: id }, s.world);

  if (roomId === VAULT_ROOM && here.length) {
    checkWake(s);
    return { state: s, noticedBy, blocked: true, reason: `${here[0].name} is on the vault door and won't let you in yet.` };
  }
  s.playerRoom = roomId;
  let reason = noticedBy.length ? `${andList(noticedBy.map(id => guardName(s.world, id)))} saw you.` : '';
  if (roomId === VAULT_ROOM && !s.looted) reason = 'The vault keypad wants a four digit code.';
  if (roomId === 'f1-lobby' && s.looted) s.outcome = 'win';
  checkWake(s);
  return { state: s, noticedBy, blocked: false, reason };
}

/** Type a code into the vault keypad. The player must be in the vault. A wrong code beeps and floor 3 hears it. */
export function openVault(g: GameState, code: string): { state: GameState; ok: boolean; reason: string } {
  if (g.outcome) return { state: g, ok: false, reason: '' };
  if (g.playerRoom !== VAULT_ROOM) return { state: g, ok: false, reason: 'You need to be at the vault.' };
  if (g.looted) return { state: g, ok: true, reason: 'The vault is already open.' };
  const s = clone(g);
  if (code.replace(/\D/g, '') === s.world.vault.code) {
    s.looted = true;
    return { state: s, ok: true, reason: 'The vault is open. Now walk out through the lobby.' };
  }
  const floor3 = s.world.guards.filter(x => x.floor === 3);
  s.sus = applyEvent(s.sus, { kind: 'wrongCode', guards: floor3.map(x => x.id) }, s.world);
  // One alert per wrong attempt, and never the same words twice.
  const tries = s.radio.filter(l => l.id.startsWith('beep-')).length;
  const near = floor3[0];
  const BEEPS = [
    'Did the vault keypad just beep? Somebody look on the third floor.',
    'That vault keypad beeped again. Someone is up there.',
    'Third beep at the vault. Everybody up to the third floor.',
  ];
  if (near) {
    const line = chatter(s.world, near.id, s.t, BEEPS[Math.min(tries, BEEPS.length - 1)] + (tries >= BEEPS.length ? ` That makes ${tries + 1}.` : ''), `beep-${tries + 1}`);
    s.radio.push(line);
    s.processed.push(line.id);
  }
  checkWake(s);
  return { state: s, ok: false, reason: 'Wrong code. The keypad beeped and the third floor heard it.' };
}

/** Send a fake radio call as another unit. One per floor, based on the player's floor. Logged for the Chief. */
export function sendFake(g: GameState, asUnit: string, text: string, claims: Claim[] = []): { state: GameState; ok: boolean; reason: string } {
  const floor = roomById(g.world, g.playerRoom)!.floor;
  const guard = getGuard(g.world, asUnit);
  if (!guard) return { state: g, ok: false, reason: 'Nobody by that name on the radio.' };
  if (g.fakesLeft[floor] <= 0) return { state: g, ok: false, reason: `No fake call left on the ${floorName(floor)}.` };
  const s = clone(g);
  s.fakesLeft[floor] -= 1;
  const id = `fake${s.fakes.length + 1}-${asUnit}`;
  const roots = claims.map(c => ({ ...c, speaker: asUnit, rootId: c.rootId ?? c.id }));
  s.fakes.push({ id, t: s.t, asUnit, text, floor });
  s.radio.push({
    id,
    t: s.t,
    from: asUnit,
    text: `${guard.name}: ${text}`,
    kind: 'fake',
    claimIds: roots.map(c => c.id),
    version: 0,
    heardBy: directListeners(s.world, asUnit),
    claims: roots,
    change: null,
    carriers: [asUnit],
  });
  s.claims.push(...roots);
  return { state: s, ok: true, reason: `Sent in ${guard.name}'s voice.` };
}

/** Answer the Chief's current question. Code grades it. Two misses: lockdown. */
export function answerChief(g: GameState, answerClaims: Claim[]): { state: GameState; pass: boolean; reason: string; item?: BoardItem } {
  const item = currentQuestion(g);
  if (!item) return { state: g, pass: true, reason: 'The Chief is not asking anything.' };
  const s = clone(g);
  const grade = gradeAnswer(s.world, item, answerClaims, s.fakes, s.radio);
  s.claims.push(...answerClaims.map(c => ({ ...c, speaker: 'player' as const })));
  s.chief.toAsk.shift();
  s.chief.asked += 1;
  if (!grade.pass) s.chief.misses += 1;
  if (s.chief.misses >= CHIEF_MISSES_TO_LOCKDOWN) {
    s.outcome = 'caught';
    s.chief.awake = false;
  } else if (s.chief.toAsk.length === 0) sleepChief(s);
  return { state: s, ...grade, item };
}

/** Wake the Chief now if suspicion calls for it (use after pushing lines or claims from outside). */
export function checkChief(g: GameState): GameState {
  if (g.chief.awake || g.outcome || !shouldWake(g.sus)) return g;
  const s = clone(g);
  wakeChief(s);
  return s;
}
