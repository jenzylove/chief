// The building radio. Guards report what the player told them, and guards who trust
// the speaker repeat it 3 to 8 seconds later, one hop at a time, maybe mutated.
// A rumor reaches at most 8 guards and fades out on its own.
import type { World, Guard, Floor } from './world.ts';
import type { Claim } from './claims.ts';
import type { RumorRoute } from './world.ts';
import { getGuard, guardName, findPerson, floorName } from './world.ts';
import { mutate, versionOf, claimKey, norm, isVisitor } from './mutate.ts';
import { int, pick } from './rng.ts';

export interface RadioLine {
  id: string;
  t: number;
  from: string;
  text: string;
  kind: 'relay' | 'chatter' | 'fake' | 'chief' | 'code';
  claimIds: string[];
  version: number;
  parentId?: string;
  /** Guards who hear this line directly: the speaker's floor plus anyone who trusts the speaker. */
  heardBy: string[];
  /** The claim versions this line carries (same order as claimIds). */
  claims?: Claim[];
  /** What changed from the parent version, in plain words. Null if repeated word for word. */
  change?: string | null;
  /** Every guard who has carried this rumor so far, speaker last. Caps the chain at 8. */
  carriers?: string[];
}

export interface FakeCall { id: string; t: number; asUnit: string; text: string; floor: Floor }

export const MAX_CARRIERS = 8;

/** Guards who hear a speaker directly: same floor, plus anyone who trusts him. */
export function directListeners(world: World, speakerId: string): string[] {
  const s = getGuard(world, speakerId);
  if (!s) return [];
  return world.guards.filter(g => g.id !== s.id && (g.floor === s.floor || g.trusts.includes(s.id))).map(g => g.id);
}

/** How a guard refers to the player on air: "her" / "she's", "him" / "he's", or "them" / "they're". */
export interface PlayerPronoun { him: string; hes: string; he?: string; his?: string; noun?: string }
const THEY: PlayerPronoun = { him: 'them', hes: "they're", he: 'they', his: 'their', noun: 'the new one' };

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Words with no closing full stop or comma, so they sit cleanly inside a sentence or quotes. */
export function bare(s: string): string {
  return String(s ?? '').trim().replace(/^["“']+|["”']+$/g, '').replace(/[\s.!?,;:]+$/, '').trim();
}

const AS_IS = /^(in|on|at|inside|outside|upstairs|downstairs|here|there|around|home|away|out|off|back|still|working|busy|asleep|awake|gone|on leave|nearby|close|checking|doing|with|up|down|by)\b/i;
/** "archive" or "the archive" becomes "in the archive"; "floor 3" becomes "on floor 3"; "upstairs" stays. */
export function placePhrase(value: string): string {
  const v = bare(value);
  if (!v) return 'around';
  if (AS_IS.test(v)) return v;
  if (/^(every|each|all) floors?$/i.test(v)) return `on ${v.toLowerCase()}`;
  if (/^(floor \d|(the )?(ground|first|second|third|top) floor)$/i.test(v)) return `on ${/^floor/i.test(v) || /^the\b/i.test(v) ? v : 'the ' + v}`;
  if (/^the\b/i.test(v)) return `in ${v}`;
  if (/^[A-Z]/.test(v) && !/\b(room|office|hall|lobby|desk|archive|vault|closet|stairwell|building|tower|elevator)\b/i.test(v)) return `in ${v}`;
  return `in the ${v}`;
}

const plural = (subject: string) => /\b(people|guys|we|they|both)\b/i.test(subject);

/** First person words in something the player said, turned to third person. */
export function thirdPerson(raw: string, p: PlayerPronoun): string {
  const he = p.he ?? (p.hes.startsWith('she') ? 'she' : p.hes.startsWith('he') ? 'he' : 'they');
  const his = p.his ?? (he === 'she' ? 'her' : he === 'he' ? 'his' : 'their');
  const is = he === 'they' ? 'are' : 'is';
  // "he think" reads broken on the radio: a plain verb right after I takes its s ("he thinks"), unless the player is "they"
  const verb = (v: string) => he === 'they' ? v : /^(have)$/i.test(v) ? 'has' : /^(do|go)$/i.test(v) ? v + 'es' : /(s|sh|ch|x)$/i.test(v) ? v + 'es' : /[^aeiou]y$/i.test(v) ? v.slice(0, -1) + 'ies' : v + 's';
  const VERBS = 'think|know|work|need|want|come|clean|fix|guess|believe|mean|like|hope|check|look|feel|do|go|have|handle|deliver|cover|report|answer|start|stop|bring|carry|keep|take|get|say|see';
  const out = bare(raw)
    // small talk at the front of a line never goes out on the radio
    .replace(/^(?:(?:sorry|hi|hey|hello|um+|uh+|oh|well|look|ok|okay|yeah|yes|so|evening|good evening)\b[,!.]*\s*)+/i, '')
    .replace(new RegExp(`\\bI ((?:just|really|only|also|still|always|never|usually) )?(${VERBS})\\b`, 'g'), (_m, adv: string | undefined, v: string) => `${he} ${adv ?? ''}${verb(v)}`)
    .replace(/\bI'm\b|\bI am\b/gi, `${he} ${is}`)
    .replace(/\bI've\b/gi, `${he} ${he === 'they' ? 'have' : 'has'}`)
    .replace(/\bI'll\b/gi, `${he} will`)
    .replace(/\bI'd\b/gi, `${he} would`)
    .replace(/\bI was\b/gi, `${he} ${he === 'they' ? 'were' : 'was'}`)
    .replace(/\bI\b/g, he)
    .replace(/\bmyself\b/gi, he === 'they' ? 'themselves' : `${p.him}self`)
    .replace(/\bmine\b/gi, he === 'they' ? 'theirs' : he === 'she' ? 'hers' : 'his')
    .replace(/\bmy\b/gi, his)
    .replace(/\bme\b/gi, p.him)
    .replace(/\bwe're\b/gi, 'they are').replace(/\bwe\b/gi, 'they').replace(/\bus\b/gi, 'them').replace(/\bour\b/gi, 'their');
  // a new sentence inside the line starts with a capital
  return out.replace(/([.!?]\s+)([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/**
 * Plain radio phrasing of a claim, always in third person. `subj` is how the speaker names the player
 * when the player is the subject: a pronoun in a report ("says she's with ..."), the noun in a repeat.
 */
export function claimPhrase(c: Claim, p: PlayerPronoun, subj: 'pronoun' | 'noun' = 'pronoun'): string {
  const v = bare(c.value);
  const rawSubject = bare(c.subject);
  const visitor = isVisitor(rawSubject) || !rawSubject;
  const noun = p.noun ?? 'the new one';
  const who = subj === 'noun' ? noun : p.him;
  const whoIs = subj === 'noun' ? `${noun} is` : p.hes;
  const s = visitor ? noun : (/^(i|me|myself)$/i.test(rawSubject) ? noun : rawSubject);
  const be = plural(s) ? 'are' : 'is';
  switch (c.type) {
    case 'sentBy': return `${v} sent ${who}`;
    case 'company': return visitor ? `${whoIs} with ${v}` : `${s} ${be} with ${v}`;
    case 'identity': return `${whoIs} ${v}`;
    case 'clearedBy': return `${v} already cleared ${who}`;
    case 'schedule': return `${s} ${be} ${v}`;
    case 'presence': return visitor ? `${whoIs} ${placePhrase(v)}` : `${s} ${be} ${placePhrase(v)}`;
    case 'authorization': {
      const what = /^(cleared|allowed|ok|okay|fine|good)\b/i.test(v) ? v : /^by\b/i.test(v) ? `cleared ${v}` : `cleared for ${v}`;
      return visitor ? `${whoIs} ${what}` : `${s} ${be} ${what}`;
    }
    default: return thirdPerson(c.raw || v, p);
  }
}

/**
 * Several claims as one radio sentence. When one of them is a loose "other" claim carrying the player's
 * whole sentence, that sentence (in third person) already says the rest, so claims from the same sentence are not repeated.
 */
export function claimsPhrase(cs: Claim[], p: PlayerPronoun, subj: 'pronoun' | 'noun' = 'pronoun'): string {
  const whole = cs.find(c => c.type === 'other' && bare(c.raw).length > 0);
  const parts = whole
    ? [claimPhrase(whole, p, subj), ...cs.filter(c => c !== whole && bare(c.raw) !== bare(whole.raw)).map(c => claimPhrase(c, p, subj))]
    : cs.map(c => claimPhrase(c, p, subj));
  return [...new Set(parts)].join(', and ');
}

/**
 * A guard reports on air what the player just told him (version 0 of each claim).
 * Kind 'relay' so tick() passes it on, mutating as it goes.
 */
export function reportOnAir(world: World, guard: Guard, claims: Claim[], t: number, who: PlayerPronoun = THEY): RadioLine {
  const roots = claims.map(c => ({ ...c, rootId: c.rootId ?? c.id }));
  const said = claimsPhrase(roots, who);
  return {
    id: `r${Math.round(t * 10)}-${guard.id}-${roots[0]?.id ?? 'x'}`,
    t,
    from: guard.id,
    text: `${guard.name}: The new one on the ${floorName(guard.floor)} says ${said}.`,
    kind: 'relay',
    claimIds: roots.map(c => c.id),
    version: 0,
    heardBy: directListeners(world, guard.id),
    claims: roots,
    change: null,
    carriers: [guard.id],
  };
}

/** Does this claim belong to a rumor route (the seed, or any version along it)? */
export function onRoute(world: World, route: RumorRoute, c: Claim): boolean {
  if (c.type === route.seedClaimType) {
    if (c.type === 'sentBy' && findPerson(world, c.value)?.name === route.seedValue) return true;
    if (c.type === 'company' && norm(c.value) === norm(route.seedValue)) return true;
    if (c.type === 'clearedBy' && findPerson(world, c.value)?.name === route.seedValue) return true;
  }
  return route.steps.includes(claimKey(c));
}

/** Is this the final, door opening version of a route? */
export function isRouteFinal(route: RumorRoute, c: Claim): boolean {
  return claimKey(c) === route.steps[route.steps.length - 1];
}

const OPENERS = ['Heads up. ', 'Word is ', 'Copy that. ', 'Passing it on. ', 'Just heard ', ''];

function radioText(world: World, guardId: string, raw: string, opener: string): string {
  let body = bare(raw);
  if (opener && !opener.trim().endsWith('.') && /^The\b/.test(body)) body = 't' + body.slice(1);
  if (!opener || opener.trim().endsWith('.')) body = body.charAt(0).toUpperCase() + body.slice(1);
  return `${guardName(world, guardId)}: ${opener}${body}.`.replace(/\b(the) the\b/gi, '$1');
}

/**
 * Next hop for a line: one trusted guard repeats it after 3 to 8 seconds, possibly mutated.
 * Rumor routes are guaranteed: if the speaker is on a route path and the claim is on that route,
 * the next guard on the path repeats it and it always takes its next mutation.
 */
export function relay(world: World, line: RadioLine, t: number, rng: () => number, who: PlayerPronoun = THEY): RadioLine[] {
  if ((line.kind !== 'relay' && line.kind !== 'fake') || !line.claims?.length) return [];
  const carriers = line.carriers ?? [line.from];
  if (carriers.length >= MAX_CARRIERS) return [];
  const primary = line.claims[0];

  let forced: string | undefined;
  for (const route of world.rumorRoutes) {
    const j = route.path.indexOf(line.from);
    if (j >= 0 && j < route.path.length - 1 && onRoute(world, route, primary) && !carriers.includes(route.path[j + 1])) {
      forced = route.path[j + 1];
      break;
    }
  }

  let next = forced;
  if (!next) {
    const candidates = world.guards.filter(g => g.trusts.includes(line.from) && !carriers.includes(g.id)).map(g => g.id);
    const keepGoing = Math.max(0.15, 0.9 - 0.12 * line.version);
    if (candidates.length === 0 || rng() > keepGoing) return [];
    next = pick(rng, candidates);
  }

  const hop = line.version + 1;
  const m = forced || rng() < 0.75 ? mutate(primary, hop, rng) : { claim: versionOf(primary, hop), changed: null };
  const claims = [{ ...m.claim, speaker: next }, ...line.claims.slice(1).map(c => ({ ...versionOf(c, hop), speaker: next! }))];
  const opener = pick(rng, OPENERS);
  return [
    {
      id: `${line.id}>${next}`,
      t: t + int(rng, 3, 8),
      from: next,
      // Always built from the claim, in third person: a repeat never echoes the player's own "I" and "me".
      text: radioText(world, next, claimsPhrase(claims, who, 'noun'), opener),
      kind: 'relay',
      claimIds: claims.map(c => c.id),
      version: hop,
      parentId: line.id,
      heardBy: directListeners(world, next),
      claims,
      change: m.changed,
      carriers: [...carriers, next],
    },
  ];
}

/**
 * The change note players should see on a line: only when its words differ from the line it repeats.
 * A hop can change a claim's data while the sentence on air reads the same; then nothing is shown.
 */
export function shownChange(radio: RadioLine[], line: RadioLine): string | null {
  if (!line.change) return null;
  const parent = line.parentId ? radio.find(l => l.id === line.parentId) : undefined;
  if (!parent?.claims?.length || !line.claims?.length) return line.change;
  return claimsPhrase(parent.claims, THEY, 'noun') === claimsPhrase(line.claims, THEY, 'noun') ? null : line.change;
}

/** The chain a claim id belongs to, root first, each hop with its version and what changed. */
/** `unit` is the speaker's first name, as players see it. */
export interface ChainHop { lineId: string; claimId: string; t: number; guard: string; unit: string; text: string; raw: string; version: number; change: string | null }

/** The speaker name at the start of a radio line ("Rocco: ..."). */
function speakerOf(text: string, fallback: string): string {
  return text.match(/^([^:]{1,40}):/)?.[1] ?? fallback;
}

/** A radio line without its "Name: " prefix. */
export function radioBody(text: string): string {
  return text.replace(/^[^:]{1,40}:\s*/, '');
}

export function lieChain(radio: RadioLine[], claimId: string): ChainHop[] {
  const byId = new Map(radio.map(l => [l.id, l]));
  let line = radio.find(l => l.claimIds.includes(claimId));
  if (!line) return [];
  // Walk up to the root.
  while (line.parentId && byId.has(line.parentId)) line = byId.get(line.parentId)!;
  const out: ChainHop[] = [];
  let cur: RadioLine | undefined = line;
  while (cur) {
    const c: Claim | undefined = cur.claims?.[0];
    out.push({
      lineId: cur.id,
      claimId: cur.claimIds[0] ?? '',
      t: cur.t,
      guard: cur.from,
      unit: speakerOf(cur.text, cur.from),
      text: cur.text,
      raw: c?.raw ?? cur.text,
      version: cur.version,
      change: cur.change ?? null,
    });
    const parentId: string = cur.id;
    cur = radio.find(l => l.parentId === parentId);
  }
  return out;
}
