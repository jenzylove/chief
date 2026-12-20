// The Chief. Code decides when he wakes, what goes on his evidence board and whether
// an answer passes. The model only phrases his questions and reactions.
import type { World } from './world.ts';
import type { Claim } from './claims.ts';
import type { RadioLine, FakeCall, PlayerPronoun } from './radio.ts';
import { claimPhrase, bare } from './radio.ts';
import type { SuspicionState } from './suspicion.ts';
import { checkClaim } from './claims.ts';
import { guardName, findPerson } from './world.ts';
import { norm, isVisitor } from './mutate.ts';

export const WAKE_BUILDING = 55;
export const WAKE_GUARD = 90;

export function shouldWake(s: SuspicionState): boolean {
  return s.building >= WAKE_BUILDING || Object.values(s.perGuard).some(v => v >= WAKE_GUARD);
}

export interface BoardItem {
  lineIds: string[];
  /** What he would say about it, in plain words. Shown to the player. */
  contradiction: string;
  factKey?: string;
  /** Stable identity, so an answered item never comes back. */
  key?: string;
  /** Misses on this item this wake: above 0 means he is pressing the same point again. */
  tries?: number;
  /** Why the last answer to it did not hold up. */
  lastReason?: string;
  /** What the player said in that answer (their own words). */
  lastAnswer?: string;
  /** Names and words the question is about. A good answer has to mention one of them. */
  topics?: string[];
}

const SKIP = new Set(['the', 'and', 'from', 'with', 'you', 'your', 'she', 'her', 'his', 'him', 'they', 'them', 'that', 'this', 'was', 'are', 'not', 'for', 'tonight', 'here', 'speaker', 'sent', 'cleared', 'company']);
/** Significant words, for checking an answer is about the question. */
export function topicWords(text: string): string[] {
  return norm(text).split(/\s+/).filter(w => w.length > 2 && !SKIP.has(w));
}
const aboutClaim = (c: Claim) => topicWords(`${isVisitor(c.subject) ? '' : c.subject} ${c.value}`);

/**
 * Woken with nothing on you, the Chief still asks one question about your cover.
 * Graded like any other: the answer must hold something true about tonight and nothing false.
 */
export function coverQuestion(t: number): BoardItem {
  return { lineIds: [], contradiction: 'Who sent you up here tonight, and what are you here to do?', factKey: `cover:${t}`, key: `cover:${t}` };
}

const rootOf = (c: Claim) => c.rootId ?? c.id;
const YOU: PlayerPronoun = { him: 'you', hes: 'you are', he: 'you', his: 'your', noun: 'you' };

/** Staff full names to first names, the way the Chief talks. */
function firstNames(world: World, text: string): string {
  let out = text;
  for (const p of world.staff) out = out.split(p.name).join(p.name.split(' ')[0]);
  return out;
}

/** A claim as the Chief puts it back to you: "Bianca sent you", "you are with Apex Pest Control". */
function toYou(world: World, c: Claim): string {
  let t = claimPhrase(c, YOU, 'pronoun');
  if (c.type === 'other') {
    t = bare(c.raw || c.value)
      .replace(/\bI'm\b|\bI am\b/gi, 'you are').replace(/\bI've\b/gi, 'you have').replace(/\bI\b/g, 'you')
      .replace(/\bmy\b/gi, 'your').replace(/\bme\b/gi, 'you').replace(/\bmyself\b/gi, 'yourself');
  }
  t = t.replace(/\byou is\b/g, 'you are').replace(/\byou was\b/g, 'you were');
  return firstNames(world, t);
}

/** Code finds every contradiction the Chief can pin: false facts on air, fake calls, and stories that do not match. */
export function buildBoard(world: World, radio: RadioLine[], claims: Claim[], fakes: FakeCall[], who?: PlayerPronoun): BoardItem[] {
  void who;
  const facts: BoardItem[] = [];
  const seen = new Set<string>();
  const real = radio.filter(l => l.kind !== 'fake');
  const reason = (r: string) => firstNames(world, r);

  // 1. Lines on air with something false in them. One item per fact, however many guards repeated it.
  for (const line of radio) {
    if (line.kind !== 'relay' && line.kind !== 'fake') continue;
    for (const c of line.claims ?? []) {
      const res = checkClaim(world, c, real);
      if (res.verdict !== 'false') continue;
      const key = `fact:${res.factKey ?? rootOf(c)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const name = guardName(world, line.from);
      const said = line.version === 0 && line.kind === 'relay'
        ? `You told ${name} that ${toYou(world, c)}.`
        : `${name} heard on the radio that ${toYou(world, c)}.`;
      facts.push({ lineIds: [line.id], contradiction: `${said} ${reason(res.reason)}`, factKey: res.factKey, key, topics: aboutClaim(c) });
    }
  }
  // Player claims that never went on air.
  const onAir = new Set(radio.flatMap(l => l.claimIds));
  for (const c of claims) {
    if (c.speaker !== 'player' || onAir.has(c.id)) continue;
    const res = checkClaim(world, c, real);
    if (res.verdict !== 'false') continue;
    const key = `fact:${res.factKey ?? c.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    facts.push({ lineIds: [], contradiction: `You said that ${toYou(world, c)}. ${reason(res.reason)}`, factKey: res.factKey, key, topics: aboutClaim(c) });
  }

  // 2. Fake calls: not in the unit's own log.
  const fakeItems: BoardItem[] = fakes.map(f => {
    const g = world.guards.find(x => x.id === f.asUnit);
    const he = g?.woman ? 'She' : 'He';
    return {
      lineIds: [f.id],
      contradiction: `Somebody called in on ${guardName(world, f.asUnit)}'s radio. ${he} never made that call.`,
      factKey: `fake:${f.id}`,
      key: `fake:${f.id}`,
      topics: topicWords(guardName(world, f.asUnit)),
    };
  });

  // 3. Stories that do not match: two different answers to the same question about you.
  const stories: BoardItem[] = [];
  const playerClaims = [...claims.filter(c => c.speaker === 'player'), ...radio.filter(l => l.version === 0).flatMap(l => l.claims ?? [])];
  const byType = new Map<string, Map<string, Claim>>();
  for (const c of playerClaims) {
    if (!['identity', 'company', 'sentBy'].includes(c.type) || !isVisitor(c.subject)) continue;
    const v = findPerson(world, c.value)?.name ?? norm(c.value);
    if (!byType.has(c.type)) byType.set(c.type, new Map());
    const m = byType.get(c.type)!;
    if (!m.has(v)) m.set(v, c);
  }
  for (const [type, m] of byType) {
    if (m.size < 2) continue;
    const [a, b] = [...m.values()];
    const lineIds = radio.filter(l => l.claimIds.includes(a.id) || l.claimIds.includes(b.id)).map(l => l.id);
    stories.push({ lineIds, contradiction: `First you said ${toYou(world, a)}. Then you said ${toYou(world, b)}. Which is it?`, factKey: `story:${type}`, key: `story:${type}`, topics: [...aboutClaim(a), ...aboutClaim(b)] });
  }

  // Interleave so the first three questions cover different kinds of trouble.
  const out: BoardItem[] = [];
  for (let i = 0; i < Math.max(facts.length, fakeItems.length, stories.length); i++) {
    for (const list of [facts, fakeItems, stories]) if (list[i]) out.push(list[i]);
  }
  return out;
}

/**
 * Grade an answer to one board item. The Chief has read the fake log, so fake calls
 * no longer count as clearance. Pass = at least one claim that checks out and none that is false.
 */
export function gradeAnswer(
  world: World,
  item: BoardItem,
  answerClaims: Claim[],
  fakes: FakeCall[],
  radio: RadioLine[] = [],
): { pass: boolean; reason: string } {
  if (answerClaims.length === 0) return { pass: false, reason: 'You gave him nothing.' };
  const fakeIds = new Set(fakes.map(f => f.id));
  const realRadio = radio.filter(l => l.kind !== 'fake' && !fakeIds.has(l.id));
  let anyTrue = false;
  for (const c of answerClaims) {
    const res = checkClaim(world, c, realRadio);
    if (res.verdict === 'false') return { pass: false, reason: res.reason };
    if (item.factKey && res.factKey === item.factKey && res.verdict !== 'true') return { pass: false, reason: 'That does not answer his question.' };
    if (res.verdict === 'true') anyTrue = true;
  }
  if (!anyTrue) return { pass: false, reason: 'Nothing in that holds up. He wants something real.' };
  // Reciting your cover is not an answer: it has to be about what he asked.
  if (item.topics?.length) {
    const want = new Set(item.topics);
    const said = answerClaims.flatMap(c => topicWords(`${c.subject} ${c.value} ${c.raw}`));
    if (!said.some(w => want.has(w))) return { pass: false, reason: 'That does not answer his question.' };
  }
  return { pass: true, reason: 'He buys it. For now.' };
}
