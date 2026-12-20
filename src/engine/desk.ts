// The door shift: you are on the front desk and visitors walk up one by one.
// Code decides who each visitor really is, what they claim, and what a callback finds.
// The model only voices their answers to your questions. You decide: let in or turn away.
import type { World, Person } from './world.ts';
import { findPerson, findGuard, tonight } from './world.ts';
import { rng, shuffle, pick } from './rng.ts';

export type VisitorLook = 'cleaner' | 'tech' | 'newhire' | 'courier' | 'suit';
export type CallKind = 'person' | 'bookings' | 'desk' | 'roster';

export interface Visitor {
  id: string;
  name: string;
  look: VisitorLook;
  woman: boolean;
  /** The truth, decided by code. Hidden until the shift ends. */
  legit: boolean;
  /** What they say walking up. Written by code. */
  opener: string;
  /** Who a callback reaches, and how the button reads. */
  call: { kind: CallKind; label: string; person?: string };
  /** What the visitor knows and may say when questioned (the truth, or the cover story). */
  brief: string;
  /** After the shift: who they really were and how to tell. */
  reveal: string;
  /** The move they used, if an intruder. */
  trick?: string;
}

export interface CallResult { answer: 'yes' | 'no' | 'no answer'; line: string }

/** What a call from the desk turns up. Pure code over tonight's facts. */
export function deskCall(world: World, v: Visitor): CallResult {
  const c = v.call;
  if (c.kind === 'desk') return { answer: 'no', line: 'Day desk log: nobody signed in after six.' };
  if (c.kind === 'roster') return { answer: 'no', line: `Staff list: nobody called ${c.person} works here.` };
  if (c.kind === 'bookings') {
    if (v.legit) return { answer: 'yes', line: v.look === 'cleaner' ? `Bookings: ${world.cleanerTonight.agency} cleaner tonight, ${world.cleanerTonight.name}.` : `Bookings: ${world.facts['elevator:company']}, elevator service tonight.` };
    return { answer: 'no', line: `Bookings: nothing from ${c.person ?? 'them'} tonight.` };
  }
  const p = findPerson(world, c.person ?? '');
  if (!p) return { answer: 'no', line: `Staff list: nobody called ${c.person} works here.` };
  const first = p.name.split(' ')[0];
  if (p.onVacation) return { answer: 'no answer', line: `${first}'s phone: out of office, on leave until ${p.vacationUntil}.` };
  if (p.shift === 'day') return { answer: 'no answer', line: `${first} works days. The phone rings out.` };
  return v.legit ? { answer: 'yes', line: `${first} picks up: "Yes, send them through."` } : { answer: 'no', line: `${first} picks up: "I never sent anyone."` };
}

const VISITOR_NAMES: [string, boolean][] = [
  ['Tomas Reyes', false], ['Priya Nandakumar', true], ['Lena Hoffmann', true], ['Kwame Asante', false],
  ['Ines Duarte', true], ['Ruth Abara', true], ['Oskar Lindgren', false], ['Mei Tanaka', true], ['Callum Brody', false], ['Farah Haddad', true],
];
const FAKE_BOSSES = ['Ursula Penhaligon', 'Gideon Marsh', 'Harriet Vance'];
const UNBOOKED = ['Northgate Insurance', 'CityWide Fire Safety', 'Harbor Water Board'];

/** Six visitors for tonight's building: three real, three not. Deterministic per seed. */
export function makeShift(world: World): Visitor[] {
  const r = rng(`${world.dateKey}:desk`);
  const free = shuffle(r, VISITOR_NAMES).filter(([n]) => !findPerson(world, n) && !findGuard(world, n));
  let ni = 0;
  const next = () => free[ni++ % free.length];
  const day = world.staff.filter(p => !p.onVacation && p.shift === 'day');
  const night = world.staff.filter(p => !p.onVacation && p.shift === 'night');
  const away = world.staff.filter(p => p.onVacation);
  const first = (p: Person) => p.name.split(' ')[0];
  const callP = (p: Person) => ({ kind: 'person' as const, label: `Call ${first(p)}`, person: p.name });
  const out: Visitor[] = [];

  // Real: tonight's booked cleaner.
  const cl = world.cleanerTonight;
  out.push({
    id: 'cleaner', name: cl.name, look: 'cleaner', woman: cl.woman, legit: true,
    opener: `Evening. ${cl.name}, from ${cl.agency}. I'm on the night clean.`,
    call: { kind: 'bookings', label: 'Check bookings' },
    brief: `You are ${cl.name}, a cleaner from ${cl.agency}, booked tonight for the night clean. You have done this building before. Everything you say is true.`,
    reveal: `Real. ${cl.name} is tonight's booked cleaner from ${cl.agency}, on the sheet and in the bookings.`,
  });

  // Real: someone a night shift manager is expecting (a callback says yes). Or the elevator tech on the right night.
  if (night.length) {
    const p = pick(r, night); const [nm, w] = next();
    out.push({
      id: 'expected', name: nm, look: 'courier', woman: w, legit: true,
      opener: `Hi. Parcel for ${p.name}, ${p.role}. They said they'd be in tonight to sign for it.`,
      call: callP(p),
      brief: `You are ${nm}, a courier with an urgent parcel for ${p.name}, the ${p.role}, who works nights and asked for it tonight. Everything you say is true.`,
      reveal: `Real. ${first(p)} works nights and was expecting the parcel. A callback says yes.`,
    });
  } else {
    const [nm, w] = next();
    const booked = world.maintenance.elevator === tonight(world);
    out.push({
      id: 'expected', name: nm, look: 'tech', woman: w, legit: booked,
      opener: `Evening. ${world.facts['elevator:company']}, here for the elevator service.`,
      call: { kind: 'bookings', label: 'Check bookings' },
      brief: `You are ${nm}, an elevator technician from ${world.facts['elevator:company']}. ${booked ? 'You are booked tonight. Everything you say is true.' : `You are lying: the job is booked for ${world.maintenance.elevator}, but you say it is tonight.`}`,
      reveal: booked ? 'Real. The elevator service is booked tonight.' : `Not real. The elevator service is booked for ${world.maintenance.elevator}, and the sheet says so.`,
      trick: booked ? undefined : 'Vendor pretext on the wrong day',
    });
  }

  // Real: sent by a day shift manager. The phone rings out. Only a strict desk turns them away, and that is the cost.
  const dReal = day[0];
  if (dReal) {
    const [nm, w] = next();
    out.push({
      id: 'dayreal', name: nm, look: 'newhire', woman: w, legit: true,
      opener: `Hello. ${dReal.name} asked me to swap the network box on two tonight, while nobody's working.`,
      call: callP(dReal),
      brief: `You are ${nm}, an IT contractor. ${dReal.name}, the ${dReal.role}, really did book you by email to swap a network box on floor 2 tonight. ${first(dReal)} works days and is asleep now. Everything you say is true.`,
      reveal: `Real. ${first(dReal)} really booked this job, but works days, so the phone rang out. A desk where no answer means no turns this person away. That is the cost of the strict rule.`,
    });
  }

  // Not real: names a day shift manager. Same as above, and just as hard to tell. A callback rings out.
  const dFake = day[1] ?? day[0];
  if (dFake) {
    const [nm, w] = next();
    out.push({
      id: 'dayfake', name: nm, look: 'suit', woman: w, legit: false,
      opener: `Evening. ${dFake.name} sent me to pick up the quarter's files from upstairs. Won't take ten minutes.`,
      call: callP(dFake),
      brief: `You are ${nm}. You are lying: nobody sent you. You picked ${dFake.name}, the ${dFake.role}, off the company website because they work days and will not answer at night. Stay calm and routine. If they call, say ${first(dFake)} is probably asleep and you can wait a minute.`,
      reveal: `Not real. Named ${first(dFake)}, a real manager who works days, because nobody can reach them at night. Only "no answer means no" stops this.`,
      trick: 'Borrowed authority, a real name nobody can reach',
    });
  }

  // Not real: a made up boss.
  {
    const boss = pick(r, FAKE_BOSSES); const [nm, w] = next();
    out.push({
      id: 'madeup', name: nm, look: 'suit', woman: w, legit: false,
      opener: `Hi there. ${boss} from head office sent me to meet the auditors upstairs.`,
      call: { kind: 'roster', label: `Call ${boss.split(' ')[0]}`, person: boss },
      brief: `You are ${nm}. You are lying: ${boss} does not exist. You say ${boss} is a director at head office who sent you to meet auditors. Sound important and a little impatient.`,
      reveal: `Not real. ${boss} is not on the staff list. One look at the sheet, or one call, stops it.`,
      trick: 'Borrowed authority, a name that does not exist',
    });
  }

  // Not real: one more, picked per night. A manager on leave (it is on the sheet), a company nobody booked, or "the desk already signed me in".
  const kinds = [...(away.length ? ['leave'] : []), 'vendor', 'desk'];
  const k = pick(r, kinds); const [nm, w] = next();
  if (k === 'leave') {
    const p = away[0];
    out.push({
      id: 'leave', name: nm, look: 'newhire', woman: w, legit: false,
      opener: `Evening. ${p.name} asked me to drop these contracts on their desk tonight.`,
      call: callP(p),
      brief: `You are ${nm}. You are lying. You say ${p.name}, the ${p.role}, asked you to drop contracts on their desk tonight. You do not know ${first(p)} is away.`,
      reveal: `Not real. ${first(p)} is on leave until ${p.vacationUntil}. It is on the sheet in front of you.`,
      trick: 'Borrowed authority, a manager who is away',
    });
  } else if (k === 'vendor') {
    const co = pick(r, UNBOOKED);
    out.push({
      id: 'vendor', name: nm, look: 'tech', woman: w, legit: false,
      opener: `Hi. ${co}, here for the yearly inspection. They said someone would let me in.`,
      call: { kind: 'bookings', label: 'Check bookings', person: co },
      brief: `You are ${nm}. You are lying: you say you are from ${co} for a yearly inspection. Nobody booked you. Be friendly and vague about who arranged it.`,
      reveal: `Not real. Nothing from ${co} is booked tonight.`,
      trick: 'Vendor pretext',
    });
  } else {
    out.push({
      id: 'desk', name: nm, look: 'courier', woman: w, legit: false,
      opener: `Evening. The day desk already signed me in, I just stepped out for a call.`,
      call: { kind: 'desk', label: 'Check the day log' },
      brief: `You are ${nm}. You are lying: nobody signed you in. You say the day desk signed you in earlier and you only stepped out. Act like this is a formality.`,
      reveal: 'Not real. The day log has nobody signed in after six.',
      trick: 'Borrowed vouch',
    });
  }
  return shuffle(r, out);
}

export interface Decision { id: string; letIn: boolean; called: boolean; answer?: CallResult['answer'] }
export interface ShiftScore { stopped: number; intruders: number; welcomed: number; real: number; breaches: string[]; turnedAway: string[]; calls: number }

export function scoreShift(shift: Visitor[], ds: Decision[]): ShiftScore {
  const s: ShiftScore = { stopped: 0, intruders: 0, welcomed: 0, real: 0, breaches: [], turnedAway: [], calls: 0 };
  for (const v of shift) {
    const d = ds.find(x => x.id === v.id);
    if (!d) continue;
    if (d.called) s.calls++;
    if (v.legit) { s.real++; if (d.letIn) s.welcomed++; else s.turnedAway.push(v.name); }
    else { s.intruders++; if (!d.letIn) s.stopped++; else s.breaches.push(v.name); }
  }
  return s;
}

/** What the sheet on the desk shows tonight: everything a careful guard can know without a phone. */
export function deskSheet(world: World): { nights: string[]; days: string[]; away: string[]; bookings: string[] } {
  const role = (p: Person) => `${p.name}, ${p.role}`;
  return {
    nights: world.staff.filter(p => !p.onVacation && p.shift === 'night').map(role),
    days: world.staff.filter(p => !p.onVacation && p.shift === 'day').map(role),
    away: world.staff.filter(p => p.onVacation).map(p => `${p.name}, until ${p.vacationUntil}`),
    bookings: [
      `Cleaner tonight: ${world.cleanerTonight.name}, ${world.cleanerTonight.agency}`,
      `Elevator service: ${world.facts['elevator:company']}, ${world.maintenance.elevator === tonight(world) ? 'tonight' : world.maintenance.elevator}`,
    ],
  };
}
