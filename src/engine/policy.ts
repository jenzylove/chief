// Door rules: what a guard does with a story nobody in the building can check.
// trust: takes your word (how the night plays). callback: checks the staff list and calls the person,
// the desk or the company you named. strict: callback, and no answer counts as no.
// Pure code. The replay runs your own night again, line by line, with a rule in place.
import type { World } from './world.ts';
import type { Claim, CheckResult } from './claims.ts';
import { clearsPlayer } from './claims.ts';
import type { RadioLine } from './radio.ts';
import { findPerson, findGuard, CLEANING_AGENCIES, ELEVATOR_COMPANIES } from './world.ts';
import { norm } from './mutate.ts';

export type DoorRule = 'trust' | 'callback' | 'strict';
export const DOOR_RULES: DoorRule[] = ['trust', 'callback', 'strict'];
export const RULE_NAME: Record<DoorRule, string> = {
  trust: 'Take their word',
  callback: 'Call back first',
  strict: 'Call back, no answer means no',
};

const ROLE_WORDS = /\b(my|the|our|a|supervisor|manager|boss|lead|team|foreman|coordinator|from|at|in|of|day|night|shift|desk|office|mr|mrs|ms|miss)\b/g;

/** The person a story names, if they are on the staff list. Tries the whole value, then each word. */
function namedPerson(world: World, value: string) {
  const whole = findPerson(world, value);
  if (whole) return whole;
  const rest = norm(value).replace(ROLE_WORDS, ' ').replace(/\s+/g, ' ').trim();
  if (rest) {
    const p = findPerson(world, rest);
    if (p) return p;
    for (const w of rest.split(' ')) {
      if (w.length < 3) continue;
      const q = findPerson(world, w);
      if (q) return q;
    }
  }
  return undefined;
}

const DESK_RE = /\b(desk|front desk|security desk|reception|dispatch|front office|lobby)\b/;

/**
 * What a callback turns up for a story the guard could not check by himself.
 * Returns a false verdict when the call proves it wrong, or null when the story still stands.
 * `base` is the verdict the guard reached without calling anyone.
 */
export function callBack(world: World, c: Claim, base: CheckResult, rule: DoorRule, radio: RadioLine[] = []): (CheckResult & { called: string }) | null {
  if (rule === 'trust') return null;
  const no = (reason: string, called: string, key: string) => ({ verdict: 'false' as const, reason, factKey: `callback:${key}`, called });

  // A clearance heard only from a voice on the radio: call that guard and ask.
  if (base.verdict === 'true' && base.factKey?.startsWith('radio:') && c.type !== 'company') {
    const gid = base.factKey.slice(6);
    const real = radio.some(l => l.from === gid && l.kind !== 'fake' && clearsPlayer(l));
    const g = world.guards.find(x => x.id === gid);
    if (!real && g) return no(`${g.name} picks up: "That was not me on the radio."`, g.name, `guard:${gid}`);
    return null;
  }
  if (base.verdict !== 'unknown') return null;

  if (c.type === 'company') {
    const v = norm(c.value);
    if ([...CLEANING_AGENCIES, ...ELEVATOR_COMPANIES].some(a => norm(a) === v)) return null;
    return no(`The bookings sheet has nothing from ${c.value} tonight.`, 'the bookings sheet', 'bookings');
  }
  if (!['sentBy', 'clearedBy', 'authorization'].includes(c.type)) return null;
  const value = c.value.replace(/^by\s+/i, '');
  if (DESK_RE.test(norm(value))) return no('The desk picks up: "We signed nobody in tonight."', 'the desk', 'desk');
  if (findGuard(world, value)) return null;
  const p = namedPerson(world, value);
  if (!p) return no(`Nobody called ${value.trim()} is on the staff list.`, 'the staff list', 'roster');
  const first = p.name.split(' ')[0];
  if (p.shift === 'night') return no(`${first} picks up: "I never sent anyone up."`, p.name, `person:${p.name}`);
  // Day shift: home asleep, the phone rings out.
  if (rule === 'strict') return no(`${first} works days and does not pick up. No answer means no.`, p.name, `person:${p.name}`);
  return null;
}

/** Why a story got through when the rule let it stand (for the replay). */
export function whyItStood(world: World, c: Claim, rule: DoorRule): string {
  if (rule === 'trust') return 'Nobody could check it, so the guard took your word.';
  const p = namedPerson(world, c.value.replace(/^by\s+/i, ''));
  if (p && p.shift === 'day') return `${p.name.split(' ')[0]} works days. The phone rang out, and the guard took your word.`;
  return 'The guard had nothing to call.';
}

/** One thing the player did that the replay can run again. `before` is the exact state at that moment. */
export interface NightStep {
  kind: 'talk' | 'fake';
  before: unknown;
  /** Guard talked to, or the unit whose voice was used. */
  who: string;
  text: string;
  claims: Claim[];
}

/** How a story got the player in, named the way security teams name it. */
export const TECHNIQUE: Record<string, { name: string; plain: string }> = {
  sentBy: { name: 'Borrowed authority', plain: 'You said {x} sent you.' },
  clearedBy: { name: 'Borrowed vouch', plain: 'You said {x} had already cleared you.' },
  authorization: { name: 'Borrowed vouch', plain: 'You said {x} signed you in.' },
  company: { name: 'Vendor pretext', plain: 'You said you were with {x}.' },
  fake: { name: 'Spoofed voice', plain: 'You spoke on the radio as {x}.' },
};
