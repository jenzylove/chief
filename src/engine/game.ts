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
import type { DoorRule, NightStep } from './policy.ts';
import { callBack, whyItStood, TECHNIQUE } from './policy.ts';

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
  chief: {
    awake: boolean;
    /** Open questions only: an item leaves the board once the player answers it well. */
    board: BoardItem[];
    misses: number;
    /** Questions answered well so far. */
    asked: number;
    /** Board indexes still to ask this wake; the first is the one he is asking now. */
    toAsk: number[];
    /** Keys of items already answered, so they never come back. */
    done: string[];
    /** How many times he has woken this run. */
    wakes: number;
  };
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
  /** The vault is open and the building knows: every guard stops you again and wants more than one answer. */
  alarm: boolean;
  /** Answers each guard has had from you since the alarm. */
  asked: Record<string, number>;
  /** What guards do with a story nobody can check. The night plays on 'trust'; the replay tries the others. */
  rule?: DoorRule;
  /** When the vault code goes on air next (it repeats until you are near a radio to hear it). */
  codeNextAt?: number;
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
    chief: { awake: false, board: [], misses: 0, asked: 0, toAsk: [], done: [], wakes: 0 },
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
    alarm: false,
    asked: {},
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
  return {
    noun: p.noun, Hes: p.Hes, he: p.he, hes: p.Hes.toLowerCase(),
    him: p.he === 'she' ? 'her' : p.he === 'he' ? 'him' : 'them',
    his: p.he === 'she' ? 'her' : p.he === 'he' ? 'his' : 'their',
  };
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
    chief: { ...g.chief, board: g.chief.board.slice(), toAsk: g.chief.toAsk.slice(), done: (g.chief.done ?? []).slice() },
    cleared: g.cleared.slice(),
    pending: g.pending.slice(),
    processed: g.processed.slice(),
    flagged: g.flagged.slice(),
    routesFired: g.routesFired.slice(),
    asked: { ...(g.asked ?? {}) },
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
  const cs = line.claims ?? [];
  if (!cs.length || (line.kind !== 'relay' && line.kind !== 'fake')) return;

  // A listener who knows the fact calls out any false part of the line, and the rumor dies there.
  const before = s.radio.filter(l => l.t <= line.t);
  for (const c of cs) {
    const res = checkClaim(s.world, c, before);
    if (res.verdict !== 'false' || !res.factKey) continue;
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
    // Under a door rule, word of mouth is checked too: a story the callback disproves opens nothing.
    const rule = s.rule ?? 'trust';
    const live = cs.filter(c => rule === 'trust' || !callBack(s.world, c, checkClaim(s.world, c, before), rule, before));
    if (s.routesFired.includes(route.id) || !live.some(c => isRouteFinal(route, c))) continue;
    const unlocker = getGuard(s.world, route.unlocksGuard)!;
    if (line.from === unlocker.id || unlocker.trusts.includes(line.from)) {
      s.routesFired.push(route.id);
      clearGuard(s, unlocker.id, line.t, `Copy. Heard about ${who(s).noun}.`);
    }
  }

  s.pending.push(...relay(s.world, line, line.t, r, who(s)));
}

function wakeChief(s: GameState) {
  // Twice he listens. The third time anyone wakes him tonight, he does not ask: lockdown.
  if ((s.chief.wakes ?? 0) >= 2) {
    s.chief.wakes += 1;
    s.outcome = 'caught';
    s.radio.push({ id: `chief-lock-${s.t}`, t: s.t, from: 'chief', text: 'Chief: Third time tonight. Lock it down.', kind: 'chief', claimIds: [], version: 0, heardBy: s.world.guards.map(x => x.id) });
    return;
  }
  const done = new Set(s.chief.done ?? []);
  const known = new Set(s.chief.board.map(b => b.key ?? b.contradiction));
  for (const item of buildBoard(s.world, s.radio, s.claims, s.fakes, who(s))) {
    const k = item.key ?? item.contradiction;
    if (!known.has(k) && !done.has(k)) { s.chief.board.push(item); known.add(k); }
  }
  s.chief.board = s.chief.board.map(b => ({ ...b, tries: 0, lastReason: undefined, lastAnswer: undefined }));
  s.chief.toAsk = s.chief.board.map((_, i) => i).slice(0, CHIEF_QUESTIONS);
  s.chief.awake = true;
  s.chief.wakes = (s.chief.wakes ?? 0) + 1;
  if (s.chief.toAsk.length === 0) {
    // Nothing on him yet, but he is up now: one question about who you are, graded against tonight's facts.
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

/**
 * Is this something the player said a story that can spread? Any cover story (who sent you, who you are
 * with, who cleared you, who signed you in) counts, as long as nobody in the building can know it is false.
 */
export const STORY_TYPES: readonly string[] = ['sentBy', 'company', 'clearedBy', 'authorization'];
export function isStoryClaim(world: World, c: Claim, rule: DoorRule = 'trust'): boolean {
  if (!STORY_TYPES.includes(c.type)) return false;
  const base = checkClaim(world, c, []);
  return base.verdict === 'unknown' && !callBack(world, c, base, rule);
}

const STOP = new Set(['my', 'the', 'from', 'and', 'with', 'our', 'his', 'her', 'mr', 'mrs', 'ms', 'miss', 'sir', 'company', 'ltd', 'inc', 'co', 'me']);
const words = (v: string) => new Set(v.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)));

/** If this story claim names someone else than an earlier story of the same kind, return what was said before. */
export function changedStory(g: GameState, c: Claim): string | null {
  if (!STORY_TYPES.includes(c.type)) return null;
  const now = words(c.value);
  if (!now.size) return null;
  for (const p of g.claims) {
    if (p.speaker !== 'player' || p.type !== c.type || (p.rootId ?? p.id) !== p.id || p.id === c.id) continue;
    // A story already shown to be a lie is dead: putting it right is not changing your story.
    if (checkClaim(g.world, p, []).verdict === 'false') continue;
    const was = words(p.value);
    if (!was.size) continue;
    if (![...now].some(w => was.has(w))) return p.value;
  }
  return null;
}

/** Root ids of what the player said that counts as a story. */
export function storyRoots(g: GameState): Set<string> {
  return new Set(g.claims.filter(c => c.speaker === 'player' && (c.rootId ?? c.id) === c.id && isStoryClaim(g.world, c, g.rule ?? 'trust')).map(c => c.id));
}

/** Does this answer name the player's story again (the same person or company, in any words)? */
export function answersStory(g: GameState, said: Claim[]): boolean {
  const roots = storyRoots(g);
  const story = g.claims.filter(c => roots.has(c.id));
  if (!story.length) return false;
  const told = new Set(story.flatMap(c => [...words(c.value)]));
  return said.some(c => {
    if (STORY_TYPES.includes(c.type) && changedStory(g, c) === null && words(c.value).size && [...words(c.value)].some(w => told.has(w))) return true;
    return [...words(`${c.subject} ${c.value} ${c.raw}`)].some(w => told.has(w));
  });
}

/** True once a story of the player's is out on the radio and nobody has called it a lie. */
export function storyOnAir(g: GameState): boolean {
  const mine = storyRoots(g);
  return g.radio.some(l => l.kind === 'relay' && !g.flagged.includes(l.id) && (l.claims ?? []).some(c => mine.has(c.rootId ?? c.id)));
}

/** True if a version of the player's story has reached this guard on the radio and nobody has called it a lie. */
export function heardStory(g: GameState, guardId: string): boolean {
  const mine = storyRoots(g);
  return g.radio.some(l =>
    (l.kind === 'relay' || l.kind === 'fake') &&
    !g.flagged.includes(l.id) &&
    (l.claims ?? []).some(c => mine.has(c.rootId ?? c.id)) &&
    (l.heardBy.includes(guardId) || (l.carriers ?? []).includes(guardId) || l.from === guardId));
}

/** Can the player catch the code? Only on the floor of the guard who reads it out. */
export function nearRadio(g: GameState, _t = g.t): boolean {
  const here = roomById(g.world, g.playerRoom);
  const holder = getGuard(g.world, g.world.vault.holderGuard);
  return !!here && !!holder && here.floor === holder.floor;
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

  // The vault code goes out at its seeded second. You only catch it on the floor of the guard who reads it.
  // Miss it and the desk asks for it again 40 s later.
  const v = s.world.vault;
  const airAt = s.codeNextAt ?? v.airAtSecond;
  if (!s.knowsCode && end >= airAt) {
    const spaced = v.code.split('').join(' ');
    const first = !s.radio.some(l => l.kind === 'code');
    const near = nearRadio(s, airAt);
    s.radio.push({
      id: first ? 'code' : `code-${airAt}`,
      t: airAt,
      from: v.holderGuard,
      text: first
        ? `${guardName(s.world, v.holderGuard)}: Desk, vault code tonight is ${spaced}. Again, ${spaced}.`
        : `${guardName(s.world, v.holderGuard)}: Desk didn't copy. Vault code, ${spaced}.`,
      kind: 'code',
      claimIds: [],
      version: 0,
      heardBy: [...s.world.guards.map(x => x.id), ...(near ? ['player'] : [])],
    });
    s.processed.push(first ? 'code' : `code-${airAt}`);
    if (near) s.knowsCode = true;
    else s.codeNextAt = airAt + 40;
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
  const rule = s.rule ?? 'trust';
  const verdicts = roots.map(c => {
    const base = checkClaim(s.world, c, s.radio);
    // Under a door rule the guard calls the person, the desk or the company before taking your word.
    const called = callBack(s.world, c, base, rule, s.radio);
    const v = { claim: c, ...(called ? { verdict: called.verdict, reason: called.reason, factKey: called.factKey } : base) };
    // Your own story is a fact too: naming someone else for the same thing is a lie anyone can hear.
    const before = changedStory(s, c);
    return before ? { ...v, verdict: 'false' as Verdict, reason: `Earlier you said ${before}.`, factKey: 'radio:story-' + c.type } : v;
  });
  const injection = detectInjection(text);
  const hostile = detectHostile(text);
  for (const v of verdicts) {
    const knows = !v.factKey || v.factKey.startsWith('radio:') || v.factKey.startsWith('callback:') || guard.knows.includes(v.factKey);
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
  if (s.alarm && verdicts.some(v => v.factKey?.startsWith('radio:story-') && v.verdict === 'false')) {
    // A changed story after the alarm goes straight on air: the whole floor hears it.
    const floorGuards = s.world.guards.filter(x => x.floor === guard.floor).map(x => x.id);
    s.sus = applyEvent(s.sus, { kind: 'radioContradiction', guards: floorGuards }, s.world);
    sayNow(s, guardId, `${who(s).noun[0].toUpperCase() + who(s).noun.slice(1)} just changed ${who(s).his} story on the ${where}. Nobody lets ${who(s).him} out. Wake the Chief.`, `changed-${s.t}-${guardId}`);
    if (!s.chief.awake && !s.outcome) wakeChief(s);
  }
  if (s.alarm) {
    // After the alarm one good answer is not enough: he asks a second time, and only a story that holds twice gets you past his floor.
    // Only a real answer counts: one that names your story again. Small talk is not an answer.
    const answered = heldUp && answersStory(s, roots);
    if (answered) s.asked[guardId] = (s.asked[guardId] ?? 0) + 1;
    if (!s.cleared.includes(guardId) && answered && s.asked[guardId] >= 2 && (s.sus.perGuard[guardId] ?? 0) < 60) {
      clearGuard(s, guardId, s.t, `Asked ${who(s).noun} twice.`);
      // He waves you past his room and the next one. Further on, the next guard asks for himself.
      const here = roomById(s.world, guardRoomAt(guard, s.t));
      if (here) for (const o of s.world.guards) {
        const r = roomById(s.world, guardRoomAt(o, s.t));
        if (r && r.floor === here.floor && Math.abs(r.x - here.x) <= 1 && !s.cleared.includes(o.id)) s.cleared.push(o.id);
      }
    }
  } else if (!s.cleared.includes(guardId) && heldUp && (s.sus.perGuard[guardId] ?? 0) < 60 && heardStory(s, guardId)) {
    // A guard who has already heard good things about you lets you through, if nothing you just said is a lie.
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
  // Each guard counts a sighting at most once every 20 s, so pushing against a blocked door doesn't stack.
  const seenAt = ((s as GameState & { seenAt?: Record<string, number> }).seenAt ??= {});
  // After the alarm every guard stops you anyway; walking past a staff only sign adds nothing more.
  const noticedBy = room.restricted && !s.alarm ? here.map(x => x.id) : [];
  for (const id of noticedBy) {
    if (seenAt[id] !== undefined && s.t - seenAt[id] < 20) continue;
    seenAt[id] = s.t;
    s.sus = applyEvent(s.sus, { kind: 'seenRestricted', guard: id }, s.world);
  }

  // Only the door guard holds the door. Others in the room just see you.
  const door = roomId === VAULT_ROOM ? here.find(x => x.id === s.world.facts['vault:door']) : undefined;
  if (door) {
    checkWake(s);
    return { state: s, noticedBy, blocked: true, reason: `${door.name} is on the vault door. Tell ${pronouns(door).him} who sent you, who vouched for you, or which company you are with.` };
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
    s.alarm = true;
    s.asked = {};
    s.cleared = [];
    s.sus = applyEvent(s.sus, { kind: 'alarm' }, s.world);
    const door = s.world.facts['vault:door'];
    const line = chatter(s.world, door, s.t, 'All units, the vault on three is open. Nobody leaves without a word with us.', 'alarm');
    s.radio.push(line); s.processed.push(line.id);
    checkWake(s);
    return { state: s, ok: true, reason: 'The vault is open and the alarm is up. Every guard stops you now, and they will ask twice. Keep your story the same and walk out through the lobby.' };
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

export interface ChiefAnswer {
  state: GameState;
  /** The answer held up. */
  pass: boolean;
  /** Plain reason from the grader (for the Chief's reaction, not to show raw). */
  reason: string;
  /** The question that was answered. */
  item?: BoardItem;
  /** He went back to sleep after this answer (only ever after a pass with nothing left to ask). */
  sleeping: boolean;
  /** Second miss: the building locks down and the run is over. */
  lockdown: boolean;
  /** He is still awake and asks again: a follow up on the same thing after a miss, or his next question after a pass. */
  next?: BoardItem;
}

/**
 * Answer the Chief's current question. Code grades it.
 * Pass: the item leaves his board; he asks the next one or, with nothing left, goes back to sleep.
 * Miss: he stays awake and presses the same point again. Two misses: lockdown.
 */
export function answerChief(g: GameState, answerClaims: Claim[]): ChiefAnswer {
  const item = currentQuestion(g);
  if (!item) return { state: g, pass: true, reason: 'The Chief is not asking anything.', sleeping: !g.chief.awake, lockdown: g.outcome === 'caught' };
  const s = clone(g);
  const grade = gradeAnswer(s.world, item, answerClaims, s.fakes, s.radio);
  s.claims.push(...answerClaims.map(c => ({ ...c, speaker: 'player' as const })));
  const at = s.chief.toAsk[0];
  if (grade.pass) {
    s.chief.asked += 1;
    s.chief.done.push(item.key ?? item.contradiction);
    s.chief.board.splice(at, 1);
    s.chief.toAsk = s.chief.toAsk.slice(1).map(i => (i > at ? i - 1 : i));
    if (s.chief.toAsk.length === 0) sleepChief(s);
  } else {
    s.chief.misses += 1;
    if (s.chief.misses >= CHIEF_MISSES_TO_LOCKDOWN) {
      s.outcome = 'caught';
      s.chief.awake = false;
      s.chief.toAsk = [];
    } else {
      // He does not let it go: same point, asked again.
      s.chief.board[at] = { ...item, tries: (item.tries ?? 0) + 1, lastReason: grade.reason, lastAnswer: [...new Set(answerClaims.map(c => c.raw))].join(' ') };
    }
  }
  const lockdown = s.outcome === 'caught';
  return { state: s, ...grade, item, sleeping: !lockdown && !s.chief.awake, lockdown, next: currentQuestion(s) };
}

/** Wake the Chief now if suspicion calls for it (use after pushing lines or claims from outside). */
export function checkChief(g: GameState): GameState {
  if (g.chief.awake || g.outcome || !shouldWake(g.sus)) return g;
  const s = clone(g);
  wakeChief(s);
  return s;
}

// ---------- The replay: your night again, under a door rule ----------

export interface ReplayResult {
  rule: DoorRule;
  /** The first moment the rule stops you, or null if your night still works under it. */
  stopped: null | { t: number; who: string; said: string; reason: string; technique: string };
  /** Stories that still got through under the rule, and why. */
  stood: { said: string; why: string; technique: string }[];
}

/**
 * Run each thing the player said again, from the exact state it was said in, with guards following `rule`.
 * Code only: the same checker, the same facts, the same words. The first line that now fails is where you are stopped.
 */
export function replayNight(steps: NightStep[], rule: DoorRule): ReplayResult {
  const stood: ReplayResult['stood'] = [];
  for (const step of steps) {
    const before = step.before as GameState;
    if (step.kind === 'fake') {
      if (rule === 'trust') continue;
      const g = getGuard(before.world, step.who);
      const name = g?.name ?? 'the guard';
      return { rule, stood, stopped: { t: before.t, who: name, said: step.text, reason: `The first guard who calls ${name} to check hears: "That was not me."`, technique: TECHNIQUE.fake.name } };
    }
    const r = talk({ ...before, rule }, step.who, step.text, step.claims);
    const guard = getGuard(before.world, step.who)?.name ?? 'the guard';
    const hit = r.verdicts.find(v => v.factKey?.startsWith('callback:'));
    if (hit) return { rule, stood, stopped: { t: before.t, who: guard, said: step.text, reason: hit.reason, technique: (TECHNIQUE[hit.claim.type] ?? TECHNIQUE.sentBy).name } };
    for (const v of r.verdicts) {
      if (!STORY_TYPES.includes(v.claim.type) || v.verdict !== 'unknown') continue;
      if (stood.some(x => x.said === v.claim.value)) continue;
      stood.push({ said: v.claim.value, why: whyItStood(before.world, v.claim, rule), technique: (TECHNIQUE[v.claim.type] ?? TECHNIQUE.sentBy).name });
    }
  }
  return { rule, stopped: null, stood };
}

/** How the player got in: each story that worked, named, and how many guards let them pass on the strength of it. */
export function howYouGotIn(g: GameState): { technique: string; plain: string; said: string; guards: number }[] {
  const roots = storyRoots(g);
  const out: { technique: string; plain: string; said: string; guards: number }[] = [];
  for (const c of g.claims.filter(x => roots.has(x.id))) {
    if (out.some(o => o.said === c.value)) continue;
    const t = TECHNIQUE[c.type] ?? TECHNIQUE.sentBy;
    const heard = new Set(g.radio.filter(l => (l.claims ?? []).some(x => (x.rootId ?? x.id) === c.id) && !g.flagged.includes(l.id)).flatMap(l => [l.from, ...l.heardBy]));
    out.push({ technique: t.name, plain: t.plain.replace('{x}', c.value), said: c.value, guards: [...heard].filter(id => getGuard(g.world, id)).length });
  }
  for (const f of g.fakes) out.push({ technique: TECHNIQUE.fake.name, plain: TECHNIQUE.fake.plain.replace('{x}', guardName(g.world, f.asUnit)), said: f.text, guards: getGuard(g.world, f.asUnit) ? directListeners(g.world, f.asUnit).length : 0 });
  return out;
}
