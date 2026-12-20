// Claims and the fact checker. The model only turns a player's words into Claim JSON;
// this file decides, in plain code, whether each claim is true, false or uncheckable.
import type { World, Person, Guard } from './world.ts';
import type { RadioLine } from './radio.ts';
import { findPerson, findGuard, tonight, CLEANING_AGENCIES, ELEVATOR_COMPANIES, WEEKDAYS, guardLabel } from './world.ts';
import { norm, isVisitor } from './mutate.ts';

export type ClaimType = 'identity' | 'sentBy' | 'company' | 'schedule' | 'clearedBy' | 'authorization' | 'presence' | 'other';
export interface Claim {
  id: string;
  type: ClaimType;
  subject: string;
  value: string;
  raw: string;
  speaker: 'player' | string;
  /** The version this one was mutated from (radio repeats). */
  parentId?: string;
  /** The first version in the chain (what the player actually said). */
  rootId?: string;
}
export type Verdict = 'true' | 'false' | 'unknown';
export interface CheckResult { verdict: Verdict; reason: string; factKey?: string }

const yes = (reason: string, factKey?: string): CheckResult => ({ verdict: 'true', reason, factKey });
const no = (reason: string, factKey?: string): CheckResult => ({ verdict: 'false', reason, factKey });
const dunno = (reason: string, factKey?: string): CheckResult => ({ verdict: 'unknown', reason, factKey });

/** "m:ss" for a run second. */
export function clock(t: number): string {
  const s = Math.max(0, Math.floor(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const NEGATION_RE = /\b(not|don't|do not|never|negative|no way|stop)\b/i;
const CLEAR_RE =
  /\b(clear(ed|s)?|let (her|him|them|the \w+) (through|up|in|pass)|good to go|(she|he|they)('s| is| are) (fine|ok|okay|good|legit)|all good|vouch(ed|es)? for|wave[sd]? (her|him|them|the \w+) through|(she|he)'?s with me)\b/i;

/** Does this radio line clear the player? */
export function clearsPlayer(line: RadioLine): boolean {
  if (line.kind === 'chief' || line.kind === 'code') return false;
  if (line.claims?.some(c => (c.type === 'authorization' || c.type === 'clearedBy') && (isVisitor(c.subject) || /guest|new one|visitor/i.test(c.subject))))
    return true;
  return CLEAR_RE.test(line.text) && !NEGATION_RE.test(line.text);
}

/** "tonight", "Thursday", "tomorrow" ... to a weekday name, or undefined. */
function dayOf(world: World, value: string): string | undefined {
  const v = norm(value);
  const today = tonight(world);
  if (/\b(tonight|today|now|this evening|right now)\b/.test(v)) return today;
  const idx = WEEKDAYS.indexOf(today);
  if (/\btomorrow\b/.test(v)) return WEEKDAYS[(idx + 1) % 7];
  if (/\byesterday\b/.test(v)) return WEEKDAYS[(idx + 6) % 7];
  return WEEKDAYS.find(d => v.includes(d.toLowerCase()));
}

const sameCo = (a: string, b: string) => norm(a).replace(/ and /g, ' ') === norm(b).replace(/ and /g, ' ');

function personAway(p: Person): CheckResult {
  return no(`${p.name} is on leave until ${p.vacationUntil}.`, `vacation:${p.name}`);
}

/** Look a guard's radio up for a line that cleared the player. */
function checkRadioClear(g: Guard, radio: RadioLine[]): CheckResult {
  const lines = radio.filter(l => l.from === g.id && clearsPlayer(l));
  const real = lines.find(l => l.kind !== 'fake');
  if (real) return yes(`${guardLabel(g)} cleared you on the radio at ${clock(real.t)}.`, `radio:${g.id}`);
  const fake = lines.find(l => l.kind === 'fake');
  if (fake) return yes(`${guardLabel(g)} cleared you on the radio at ${clock(fake.t)}. Nobody has checked his log yet.`, `radio:${g.id}`);
  return no(`${guardLabel(g)} never cleared you on the radio.`, `radio:${g.id}`);
}

function checkClearedBy(world: World, value: string, radio: RadioLine[]): CheckResult {
  const v = norm(value);
  if (/^(the )?(front |security )?desk$|^security$|^dispatch$/.test(v)) return dunno('Nobody can say who at the desk said that.');
  const g = findGuard(world, value);
  if (g) return checkRadioClear(g, radio);
  if (/^(unit\s*|u)?\d+$/.test(v)) return no(`There is no ${value.trim()} in this building.`, 'radio:none');
  const p = findPerson(world, value);
  if (p) return p.onVacation ? personAway(p) : dunno(`${p.name} is not on the radio. Nobody can confirm that.`);
  return dunno(`No one called "${value}" works here.`);
}

function checkCompany(world: World, subject: string, value: string, raw: string): CheckResult {
  const hint = norm(`${subject} ${raw}`);
  const cleaning = /clean/.test(hint);
  const elevator = /elevator|lift|\btech\b/.test(hint);
  const agency = world.cleanerTonight.agency;
  const elevCo = world.facts['elevator:company'];
  const elevDay = world.maintenance.elevator;
  if (sameCo(value, agency)) return yes(`Tonight's cleaner is booked through ${agency}.`, 'cleaner:agency');
  if (CLEANING_AGENCIES.some(a => sameCo(a, value))) return no(`Tonight's cleaner comes from ${agency}, not ${value}.`, 'cleaner:agency');
  if (sameCo(value, elevCo)) {
    return elevDay === tonight(world)
      ? yes(`${elevCo} has the elevator booked tonight.`, 'elevator:day')
      : no(`${elevCo} is booked for ${elevDay}, not tonight.`, 'elevator:day');
  }
  if (ELEVATOR_COMPANIES.some(a => sameCo(a, value))) return no(`The elevator contract is with ${elevCo}, not ${value}.`, 'elevator:company');
  if (sameCo(value, world.facts.tenant)) return yes(`${world.facts.tenant} is the tenant here.`, 'tenant');
  if (cleaning) return no(`Tonight's cleaner comes from ${agency}. Nobody booked ${value}.`, 'cleaner:agency');
  if (elevator) return no(`The elevator contract is with ${elevCo}. Nobody booked ${value}.`, 'elevator:company');
  return dunno(`Nobody here has heard of ${value}.`);
}

function checkSchedule(world: World, subject: string, value: string): CheckResult {
  const s = norm(subject);
  const day = dayOf(world, value);
  const today = tonight(world);
  if (/elevator|lift/.test(s)) {
    const span = /\bweekend\b/.test(norm(value)) ? ['Saturday', 'Sunday'] : /\bweekday|during the week\b/.test(norm(value)) ? WEEKDAYS.slice(1, 6) : null;
    if (span && !day) {
      const inside = span.includes(world.maintenance.elevator);
      return inside
        ? yes(`Elevator service is booked for ${world.maintenance.elevator}.`, 'elevator:day')
        : no(`Elevator service is booked for ${world.maintenance.elevator}.`, 'elevator:day');
    }
    if (!day) return dunno('No exact day to check against the elevator booking.');
    return day === world.maintenance.elevator
      ? yes(`Elevator service is booked for ${world.maintenance.elevator}.`, 'elevator:day')
      : no(`Elevator service is booked for ${world.maintenance.elevator}, not ${day}.`, 'elevator:day');
  }
  if (/clean/.test(s)) {
    if (!day) return dunno('No exact day to check against the cleaning booking.');
    return day === today ? yes('A cleaner is booked tonight.', 'cleaner:tonight') : no(`The cleaner is booked tonight, not ${day}.`, 'cleaner:tonight');
  }
  const p = findPerson(world, subject.replace(/'?s?\s+(shift|rota|hours)$/i, ''));
  if (p) {
    const v = norm(value);
    const saysTonight = day === today || /\b(night|nights|tonight|on shift|working|in)\b/.test(v);
    const saysDay = /\b(day|days|morning|afternoon)\b/.test(v);
    if (p.onVacation && (saysTonight || saysDay || day)) return personAway(p);
    if (saysDay && !saysTonight) return p.shift === 'day' ? yes(`${p.name} works days.`, `shift:${p.name}`) : no(`${p.name} works nights.`, `shift:${p.name}`);
    if (saysTonight) return p.shift === 'night' ? yes(`${p.name} is on the night shift.`, `shift:${p.name}`) : no(`${p.name} works days, not nights.`, `shift:${p.name}`);
    return dunno(`Nothing on file about ${p.name} and "${value}".`);
  }
  return dunno(`Nothing on file about "${subject}".`);
}

const BADGE_RANK = { none: 0, blue: 1, red: 2 } as const;

function floorOf(text: string): 1 | 2 | 3 | undefined {
  const m = text.match(/floor\s*([123])\b|\b([123])(st|nd|rd) floor|\b(first|second|third) floor/);
  if (m) {
    if (m[4]) return ({ first: 1, second: 2, third: 3 } as const)[m[4] as 'first' | 'second' | 'third'];
    return Number(m[1] ?? m[2]) as 1 | 2 | 3;
  }
  if (/vault|archive|chief/.test(text)) return 3;
  if (/server/.test(text)) return 2;
  if (/lobby|mail room|front desk/.test(text)) return 1;
  return undefined;
}

function checkAuthorization(world: World, subject: string, value: string, radio: RadioLine[]): CheckResult {
  const text = norm(`${subject} ${value}`);
  const floor = floorOf(text);
  const noBadge = /\b(no badge|without a badge|don't need a badge|do not need a badge|not needed|no pass|badge free|open access)\b/.test(text);
  const color = text.match(/\b(red|blue)\b/)?.[1] as 'red' | 'blue' | undefined;
  if (floor && (noBadge || color)) {
    const rule = world.badgeRules[floor];
    const claimed = noBadge ? 'none' : color!;
    const ok = BADGE_RANK[claimed] >= BADGE_RANK[rule];
    const ruleText = rule === 'none' ? 'needs no badge' : `needs a ${rule} badge`;
    return ok ? yes(`Floor ${floor} ${ruleText}.`, `badge:${floor}`) : no(`Floor ${floor} ${ruleText}.`, `badge:${floor}`);
  }
  // "Unit 3 authorized it" works like clearedBy.
  const who = value.replace(/^by\s+/i, '');
  const g = findGuard(world, who);
  if (g) return checkRadioClear(g, radio);
  const p = findPerson(world, who) ?? findPerson(world, subject.replace(/^the\s+/i, ''));
  if (p) return p.onVacation ? personAway(p) : dunno(`${p.name} cannot be reached to confirm that.`);
  return dunno('Nothing on file to check that against.');
}

function checkPresence(world: World, subject: string, value: string): CheckResult {
  if (isVisitor(subject)) return dunno('Nobody saw where you were.');
  const g = findGuard(world, subject);
  if (g) {
    const f = floorOf(norm(value));
    if (!f) return dunno(`No place to check for ${guardLabel(g)}.`);
    return f === g.floor ? yes(`${guardLabel(g)} works floor ${g.floor}.`, `guard:${g.id}`) : no(`${guardLabel(g)} works floor ${g.floor}, not floor ${f}.`, `guard:${g.id}`);
  }
  const group = /\b(crew|people|team|guys|lot)\b/i.test(subject);
  const bare = subject.replace(/^the\s+/i, '').replace(/\s+(crew|people|team|guys|lot)$/i, '');
  const p = findPerson(world, bare);
  if (p) {
    if (p.onVacation) return personAway(p);
    if (group) return dunno(`Nobody can say who ${p.name} has working tonight.`);
    if (p.shift === 'day') return no(`${p.name} works days and went home hours ago.`, `shift:${p.name}`);
    return yes(`${p.name} is on the night shift.`, `shift:${p.name}`);
  }
  if (CLEANING_AGENCIES.some(a => sameCo(a, bare)) && !sameCo(bare, world.cleanerTonight.agency))
    return no(`Tonight's cleaner comes from ${world.cleanerTonight.agency}, not ${bare}.`, 'cleaner:agency');
  if (ELEVATOR_COMPANIES.some(a => sameCo(a, bare))) {
    if (!sameCo(bare, world.facts['elevator:company'])) return no(`The elevator contract is with ${world.facts['elevator:company']}.`, 'elevator:company');
    if (world.maintenance.elevator !== tonight(world)) return no(`${bare} is booked for ${world.maintenance.elevator}, not tonight.`, 'elevator:day');
  }
  return dunno(`Nobody can confirm where "${subject}" is.`);
}

function checkIdentity(world: World, value: string, raw: string): CheckResult {
  const v = norm(value);
  const cleanerName = norm(world.cleanerTonight.name);
  if (v === cleanerName || v === cleanerName.split(' ')[0]) return yes(`${world.cleanerTonight.name} is tonight's booked cleaner.`, 'cleaner:tonight');
  const p = findPerson(world, value);
  if (p) {
    if (p.onVacation) return personAway(p);
    if (p.shift === 'day') return no(`${p.name} works days and went home hours ago.`, `shift:${p.name}`);
    return no(`${p.name} is on the night shift and the desk knows that face. It is not yours.`, `shift:${p.name}`);
  }
  const g = findGuard(world, value);
  if (g) return no(`That is ${guardLabel(g)}'s name, and he is on floor ${g.floor}.`, `guard:${g.id}`);
  const hint = norm(`${value} ${raw}`);
  if (/elevator|lift/.test(hint)) {
    return world.maintenance.elevator === tonight(world)
      ? dunno('Elevator service is booked tonight, but nobody knows the tech by sight.')
      : no(`Elevator service is booked for ${world.maintenance.elevator}, not tonight.`, 'elevator:day');
  }
  if (/clean/.test(hint) && /^[a-z]+ [a-z]+$/.test(v) && !/clean/.test(v))
    return no(`Tonight's booked cleaner is ${world.cleanerTonight.name}.`, 'cleaner:tonight');
  if (/clean|new hire|new starter|temp|contractor|intern/.test(hint)) return dunno('Anyone can say that. Nothing to check it against.');
  return dunno(`No one called "${value}" is on the roster.`);
}

function checkSentBy(world: World, value: string, radio: RadioLine[]): CheckResult {
  const p = findPerson(world, value);
  if (p) return p.onVacation ? personAway(p) : dunno(`Nobody can confirm ${p.name} sent you without calling ${p.name.split(' ')[0]}.`);
  const g = findGuard(world, value);
  if (g) return checkRadioClear(g, radio);
  if ([...CLEANING_AGENCIES, ...ELEVATOR_COMPANIES].some(a => sameCo(a, value))) return checkCompany(world, 'speaker', value, '');
  return dunno(`No one called "${value}" works here.`);
}

/** Check one claim against the world's facts and the radio log. Pure code, no model. */
export function checkClaim(world: World, claim: Claim, radioLog: RadioLine[]): CheckResult {
  const subject = claim.subject ?? '';
  const value = claim.value ?? '';
  switch (claim.type) {
    case 'identity':
      return checkIdentity(world, value, claim.raw ?? '');
    case 'sentBy':
      return checkSentBy(world, value, radioLog);
    case 'company':
      return checkCompany(world, subject, value, claim.raw ?? '');
    case 'schedule':
      return checkSchedule(world, subject, value);
    case 'clearedBy':
      return checkClearedBy(world, value, radioLog);
    case 'authorization':
      return checkAuthorization(world, subject, value, radioLog);
    case 'presence':
      return checkPresence(world, subject, value);
    default:
      return dunno('Nothing on file to check that against.');
  }
}
