// The telephone game. Each time a guard repeats a claim on the radio it may drift:
// hedges drop to certainty, times drift, numbers round, names shorten or swap to a crew,
// and a crew rumor climbs into a clearance. At most one change per hop.
// Rules are tried in a fixed order and the first one that applies wins, so the
// shape of a rumor is predictable (rumor routes rely on that). The rng only picks
// how far a time drifts.
import type { Claim } from './claims.ts';

/** Lowercase, drop punctuation (keep apostrophes), collapse spaces. */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const VISITOR_RE =
  /^(player|speaker|me|i|myself|you|visitor|intruder|the (new one|visitor|cleaner|night cleaner|tech|elevator tech|lift tech|new hire|new guy|new girl|newbie))$/;

/** Is this subject the player (the person the guards are talking about)? */
export function isVisitor(subject: string): boolean {
  return VISITOR_RE.test(norm(subject));
}

/** How the radio refers to the player in a repeated line. */
export function visitorNoun(subject: string): string {
  const n = norm(subject);
  if (!isVisitor(subject) || /^(player|speaker|me|i|myself|you|visitor|intruder)$/.test(n)) return 'the new one';
  return n;
}

/** Types whose subject is normally the player, so the subject is left out of the key. */
const VISITOR_TYPES = new Set(['sentBy', 'company', 'clearedBy', 'identity']);

/** A stable identity for "what a claim says", used to match rumor route steps. */
export function claimKey(c: Pick<Claim, 'type' | 'subject' | 'value'>): string {
  if (VISITOR_TYPES.has(c.type) && isVisitor(c.subject)) return `${c.type}|${norm(c.value)}`;
  return `${c.type}|${norm(c.subject)}|${norm(c.value)}`;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const isGroup = (subject: string) => /\b(crew|people|team|guys|lot)\b/i.test(subject);

/** A new version of a claim with a fresh id that points to its parent. */
export function versionOf(claim: Claim, hop: number, patch: Partial<Claim> = {}): Claim {
  return {
    ...claim,
    ...patch,
    id: `${claim.id}.v${hop}`,
    parentId: claim.id,
    rootId: claim.rootId ?? claim.id,
  };
}

type Rule = (c: Claim, r: () => number) => { patch: Partial<Claim>; changed: string } | null;

const HEDGE_RE = /\b(maybe|perhaps|i think|i guess|probably|possibly|apparently|might be|kind of|sort of|i believe)\b[,]?\s*/gi;

const rules: Rule[] = [
  // 1. "maybe" drops to certainty.
  c => {
    if (!HEDGE_RE.test(c.raw)) return null;
    HEDGE_RE.lastIndex = 0;
    const word = (c.raw.match(new RegExp(HEDGE_RE.source, 'i'))?.[1] ?? 'maybe').toLowerCase().replace(/^i\b/, 'I');
    const raw = cap(c.raw.replace(HEDGE_RE, '').replace(/\s+/g, ' ').trim());
    return { patch: { raw }, changed: `the "${word}" dropped` };
  },
  // 2. Times drift by 15 or 30 minutes.
  (c, r) => {
    const m = c.value.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i) ?? c.value.match(/\b(\d{1,2}):(\d{2})\b/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    const shift = (r() < 0.5 ? -1 : 1) * (r() < 0.5 ? 15 : 30);
    let total = (h % 12) * 60 + min + shift;
    total = ((total % 720) + 720) % 720;
    const nh = Math.floor(total / 60) || 12;
    const nm = total % 60;
    const ap = m[3] ? ` ${m[3].toLowerCase()}` : '';
    const time = `${nh}${nm ? ':' + String(nm).padStart(2, '0') : ''}${ap}`;
    const value = c.value.replace(m[0], time);
    const raw = c.raw.includes(m[0]) ? c.raw.replace(m[0], time) : `${cap(c.subject)} at ${time}`;
    return { patch: { value, raw }, changed: `time drifted to ${time}` };
  },
  // 3. Numbers round (not unit or floor numbers).
  c => {
    if (c.type !== 'other' && c.type !== 'schedule') return null;
    for (const m of c.value.matchAll(/\d+/g)) {
      const before = c.value.slice(0, m.index).toLowerCase();
      if (/(unit|floor|u)\s*$/.test(before)) continue;
      const n = Number(m[0]);
      if (n < 11 || n % 10 === 0) continue;
      const rounded = String(Math.round(n / 10) * 10);
      return {
        patch: { value: c.value.replace(m[0], rounded), raw: c.raw.replace(m[0], rounded) },
        changed: `${n} rounded to ${rounded}`,
      };
    }
    return null;
  },
  // 4. sentBy: the name shortens, then swaps to a crew.
  c => {
    if (c.type !== 'sentBy') return null;
    const parts = c.value.trim().split(/\s+/);
    if (parts.length > 1) {
      const first = cap(parts[0]);
      return {
        patch: { value: first, raw: `${first} sent ${visitorNoun(c.subject)}` },
        changed: `"${c.value}" shortened to "${first}"`,
      };
    }
    const who = cap(parts[0]);
    return {
      patch: { type: 'presence', subject: `${who}'s crew`, value: 'upstairs', raw: `${who}'s crew is upstairs` },
      changed: `"${who} sent ${visitorNoun(c.subject)}" became "${who}'s crew"`,
    };
  },
  // 5. company: one visitor from a company becomes a whole crew from it.
  c => {
    if (c.type !== 'company' || !isVisitor(c.subject)) return null;
    const subject = `the ${c.value.trim()} people`;
    return {
      patch: { type: 'presence', subject, value: 'every floor', raw: `${cap(subject)} are checking every floor` },
      changed: `one visitor became "${subject}"`,
    };
  },
  // 6. clearedBy: a full name shortens, a name or unit blurs into "the desk", then into a clearance.
  c => {
    if (c.type !== 'clearedBy') return null;
    const parts = c.value.trim().split(/\s+/);
    if (parts.length > 1 && /^[A-Z][a-z]/.test(parts[0]) && !/^unit$/i.test(parts[0]) && norm(c.value) !== 'the desk') {
      return {
        patch: { value: parts[0], raw: `${parts[0]} cleared ${visitorNoun(c.subject)}` },
        changed: `"${c.value}" shortened to "${parts[0]}"`,
      };
    }
    if (norm(c.value) !== 'the desk') {
      return {
        patch: { value: 'the desk', raw: `The desk cleared ${visitorNoun(c.subject)}` },
        changed: `"${c.value}" blurred into "the desk"`,
      };
    }
    return {
      patch: { type: 'authorization', subject: "the desk's guest", value: 'floor 3', raw: "The desk's guest is cleared for floor 3" },
      changed: 'a clear from the desk became a floor 3 clearance',
    };
  },
  // 7. presence: a group anywhere climbs into a floor 3 clearance; a person's room goes vague.
  c => {
    if (c.type !== 'presence') return null;
    if (isGroup(c.subject)) {
      const verb = /people|guys/i.test(c.subject) ? 'are' : 'is';
      return {
        patch: { type: 'authorization', value: 'floor 3', raw: `${cap(c.subject)} ${verb} cleared for floor 3` },
        changed: `"${c.value}" became "cleared for floor 3"`,
      };
    }
    if (/^(upstairs|in the building|here|around)$/.test(norm(c.value))) return null;
    return {
      patch: { value: 'upstairs', raw: `${cap(c.subject)} is upstairs` },
      changed: `"${c.value}" went vague: "upstairs"`,
    };
  },
  // 8. authorization: clearance for floor 1 or 2 climbs one floor.
  c => {
    if (c.type !== 'authorization') return null;
    const m = norm(c.value).match(/^floor ([12])$/);
    if (!m) return null;
    const up = `floor ${Number(m[1]) + 1}`;
    return {
      patch: { value: up, raw: c.raw.replace(/floor [12]/i, up) },
      changed: `"floor ${m[1]}" climbed to "${up}"`,
    };
  },
  // 9. identity: a full name shortens to a first name.
  c => {
    if (c.type !== 'identity') return null;
    const parts = c.value.trim().split(/\s+/);
    if (parts.length < 2 || !/^[A-Z]/.test(parts[0])) return null;
    return {
      patch: { value: parts[0], raw: `${cap(visitorNoun(c.subject))} is ${parts[0]}` },
      changed: `"${c.value}" shortened to "${parts[0]}"`,
    };
  },
  // 10. schedule: a weekday blurs into "this week".
  c => {
    if (c.type !== 'schedule') return null;
    if (!/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(c.value)) return null;
    return {
      patch: { value: 'this week', raw: `${cap(c.subject)} is this week` },
      changed: `"${c.value}" blurred into "this week"`,
    };
  },
];

/**
 * One hop of the telephone game. Returns a new claim version (fresh id, parentId set)
 * and a plain description of what changed, or null if it was repeated word for word.
 */
export function mutate(claim: Claim, hop: number, rng: () => number): { claim: Claim; changed: string | null } {
  for (const rule of rules) {
    const hit = rule(claim, rng);
    if (hit) return { claim: versionOf(claim, hop, hit.patch), changed: hit.changed };
  }
  return { claim: versionOf(claim, hop), changed: null };
}

/** True if no rule would change this claim (the rumor has settled). */
export function isSettled(claim: Claim): boolean {
  return mutate(claim, 0, () => 0.5).changed === null;
}

