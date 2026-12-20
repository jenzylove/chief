// The building radio. Guards report what the player told them, and guards who trust
// the speaker repeat it 3 to 8 seconds later, one hop at a time, maybe mutated.
// A rumor reaches at most 8 guards and fades out on its own.
import type { World, Guard, Floor } from './world.ts';
import type { Claim } from './claims.ts';
import type { RumorRoute } from './world.ts';
import { getGuard, guardName, findPerson, floorName } from './world.ts';
import { mutate, versionOf, claimKey, norm } from './mutate.ts';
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
export interface PlayerPronoun { him: string; hes: string }
const THEY: PlayerPronoun = { him: 'them', hes: "they're" };

/** Plain radio phrasing of a claim the player made, as reported by a guard. */
function reportPhrase(c: Claim, p: PlayerPronoun): string {
  const v = c.value.trim();
  const s = c.subject.trim();
  switch (c.type) {
    case 'sentBy': return `${v} sent ${p.him}`;
    case 'company': return `${p.hes} with ${v}`;
    case 'identity': return `${p.hes} ${v}`;
    case 'clearedBy': return `${v} already cleared ${p.him}`;
    case 'schedule': return `${s} is ${v}`;
    case 'presence': return `${s} is ${v}`;
    case 'authorization': return `${s}, ${v}`;
    default: return `"${c.raw.trim()}"`;
  }
}

/**
 * A guard reports on air what the player just told him (version 0 of each claim).
 * Kind 'relay' so tick() passes it on, mutating as it goes.
 */
export function reportOnAir(world: World, guard: Guard, claims: Claim[], t: number, who: PlayerPronoun = THEY): RadioLine {
  const roots = claims.map(c => ({ ...c, rootId: c.rootId ?? c.id }));
  const said = roots.map(c => reportPhrase(c, who)).join(', and ');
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
  let body = raw.trim().replace(/[.!]+$/, '');
  if (opener && !opener.trim().endsWith('.') && /^The\b/.test(body)) body = 't' + body.slice(1);
  if (!opener || opener.trim().endsWith('.')) body = body.charAt(0).toUpperCase() + body.slice(1);
  return `${guardName(world, guardId)}: ${opener}${body}.`;
}

/**
 * Next hop for a line: one trusted guard repeats it after 3 to 8 seconds, possibly mutated.
 * Rumor routes are guaranteed: if the speaker is on a route path and the claim is on that route,
 * the next guard on the path repeats it and it always takes its next mutation.
 */
export function relay(world: World, line: RadioLine, t: number, rng: () => number): RadioLine[] {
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
      text: radioText(world, next, claims[0].raw, opener),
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
