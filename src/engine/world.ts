// The building for one seed: rooms, 30 guards, the staff roster, tonight's cleaner,
// maintenance, badge rules, the vault and the rumor routes. Pure and deterministic.
import type { Claim, ClaimType } from './claims.ts';
import { rng, int, pick, shuffle, chance } from './rng.ts';
import { mutate, claimKey, norm, isSettled } from './mutate.ts';

export type Floor = 1 | 2 | 3;
export interface Room { id: string; name: string; floor: Floor; restricted: boolean; x: number }
export interface Person { name: string; role: string; company: string; onVacation: boolean; vacationUntil?: string; shift: 'night' | 'day' }
export interface Guard {
  id: string;
  unit: number;
  name: string;
  /** Drawn as a woman. */
  woman: boolean;
  floor: Floor;
  room: string;
  patrol: string[];
  deep: boolean;
  temper: number;
  trait: string;
  trusts: string[];
  secret?: string;
  knows: string[];
  /** Deep guards only: the thing you always see them with. */
  item?: string;
}
export interface RumorRoute {
  id: string;
  seedClaimType: ClaimType;
  mutatesTo: string;
  unlocksGuard: string;
  description: string;
  /** Guards the rumor is sure to pass through, in order. First hears the player, last is unlocksGuard. */
  path: string[];
  /** What the planted claim must name: a staff full name, a company, or a guard id. */
  seedValue: string;
  /** A line the player can say to plant it. */
  seedLine: string;
  /** claimKey of every version along the way; the last one clears unlocksGuard. */
  steps: string[];
  /** The same versions as radio text. */
  stepsText: string[];
}
export interface World {
  seed: string;
  dateKey: string;
  rooms: Room[];
  guards: Guard[];
  staff: Person[];
  cleanerTonight: { name: string; agency: string; woman: boolean };
  maintenance: { elevator: string };
  badgeRules: Record<Floor, 'none' | 'blue' | 'red'>;
  vault: { roomId: string; code: string; holderGuard: string; airAtSecond: number };
  rumorRoutes: RumorRoute[];
  facts: Record<string, string>;
}

// ---------- Building ----------

const ROOM_LAYOUT: [string, string, Floor, boolean][] = [
  ['f1-lobby', 'Lobby', 1, false],
  ['f1-desk', 'Security Desk', 1, false],
  ['f1-hall', 'Hall', 1, false],
  ['f1-mail', 'Mail Room', 1, false],
  ['f1-elevator', 'Elevator', 1, false],
  ['f2-break', 'Break Room', 2, false],
  ['f2-hall', 'Hall', 2, false],
  ['f2-server', 'Server Room', 2, true],
  ['f2-office', 'Open Office', 2, false],
  ['f2-supply', 'Supply Closet', 2, false],
  ['f3-hall', 'Hall', 3, false],
  ['f3-chief', "Chief's Office", 3, true],
  ['f3-vault', 'Vault', 3, true],
  ['f3-archive', 'Archive', 3, true],
  ['f3-stairs', 'Stairwell', 3, false],
];

export const ROOMS: Room[] = ROOM_LAYOUT.map(([id, name, floor, restricted], i) => ({ id, name, floor, restricted, x: i % 5 }));
export const VAULT_ROOM = 'f3-vault';

// ---------- Content pools ----------

// Guards go by their ordinary first name, no nicknames or ranks. Most of the night shift are men;
// the women are drawn as women. None share a first name with the staff, the cleaners or the covers.
const GUARD_NAMES: { name: string; woman: boolean }[] = [
  { name: 'Raymond', woman: false }, { name: 'Louis', woman: false }, { name: 'Peter', woman: false }, { name: 'Daniel', woman: false }, { name: 'Frank', woman: false },
  { name: 'George', woman: false }, { name: 'Kwame', woman: false }, { name: 'Hector', woman: false }, { name: 'Victor', woman: false }, { name: 'Oscar', woman: false },
  { name: 'Thomas', woman: false }, { name: 'Chidi', woman: false }, { name: 'Isaac', woman: false }, { name: 'Martin', woman: false }, { name: 'Anton', woman: false },
  { name: 'Edward', woman: false }, { name: 'Arthur', woman: false }, { name: 'Emeka', woman: false }, { name: 'Stefan', woman: false }, { name: 'Dmitri', woman: false },
  { name: 'Femi', woman: false }, { name: 'Carlos', woman: false }, { name: 'Otis', woman: false }, { name: 'Raul', woman: false }, { name: 'Rocco', woman: false },
  { name: 'Walter', woman: false }, { name: 'Henry', woman: false }, { name: 'Felix', woman: false }, { name: 'Gordon', woman: false }, { name: 'Simon', woman: false },
  { name: 'Patrick', woman: false }, { name: 'Nathan', woman: false }, { name: 'Joseph', woman: false }, { name: 'Miguel', woman: false }, { name: 'Andrew', woman: false },
  { name: 'Kevin', woman: false }, { name: 'Paul', woman: false }, { name: 'Dennis', woman: false }, { name: 'Omar', woman: false }, { name: 'Curtis', woman: false },
  { name: 'Marisol', woman: true }, { name: 'Nadia', woman: true }, { name: 'Yolanda', woman: true }, { name: 'Gloria', woman: true }, { name: 'Ngozi', woman: true },
  { name: 'Tamsin', woman: true }, { name: 'Florence', woman: true }, { name: 'Carmen', woman: true }, { name: 'June', woman: true }, { name: 'Denise', woman: true },
];

interface Persona { trait: string; item: string; secret: string; temper: number }
const PERSONAS: Persona[] = [
  { trait: 'the gossip: hears everything first and repeats it louder', item: 'a cracked walkie that should have been replaced years ago', secret: 'naps in the mail room at 2 am', temper: 0.35 },
  { trait: 'by the book: quotes badge policy by section number', item: 'a laminated rule card', secret: 'failed the badge exam twice', temper: 0.85 },
  { trait: 'runs on coffee and suspicion', item: 'a thermos the size of a fire extinguisher', secret: 'the thermos is full of hot chocolate', temper: 0.6 },
  { trait: 'is certain the elevator is haunted', item: 'a notebook of "incidents"', secret: 'jams the elevator on purpose to skip rounds', temper: 0.5 },
  { trait: 'retired detective, always one question too many', item: 'an old brass police whistle', secret: 'left the force for letting a suspect walk', temper: 0.75 },
  { trait: 'hums old soul songs with the mic open', item: 'gold earbuds round the neck', secret: 'has an audition tomorrow and wants a quiet night', temper: 0.25 },
  { trait: 'eager new recruit desperate to impress the Chief', item: 'a brand new tactical flashlight', secret: 'lied about their age on the application', temper: 0.7 },
  { trait: 'grumpy veteran counting days to retirement', item: 'a folding camping chair', secret: 'has 41 days left and will not risk one', temper: 0.55 },
  { trait: 'hopeless romantic, soft on the night cleaners', item: 'a wilting desk rose', secret: "writes love notes to the Chief's assistant", temper: 0.3 },
  { trait: 'crossword fiend who hates loose ends', item: 'a pen chewed crossword book', secret: 'uses vault code digits as crossword answers', temper: 0.65 },
];

const LIGHT_TRAITS = [
  'loves coffee', 'always hungry', 'sings off key', 'half asleep', 'chatty', 'by the book',
  'counts ceiling tiles', 'glued to the phone', 'new this week', 'allergic to dust', 'huge football fan',
  'talks to the plants', 'hates the elevator', 'fond of the cleaners', 'terrible with names', 'nosy',
  'smells of mint', 'loves a rumor', 'lazy', 'very polite', 'jumpy', 'plays chess alone',
];

const STAFF_POOL: { name: string; role: string; night?: boolean }[] = [
  { name: 'Priya Nair', role: 'IT Lead' },
  { name: 'Marcus Bell', role: 'Facilities Manager' },
  { name: 'Helen Kowalski', role: 'Office Manager' },
  { name: 'Tunde Bakare', role: 'Night Supervisor', night: true },
  { name: 'Sofia Reyes', role: 'Receptionist' },
  { name: 'Gareth Lyle', role: 'Head of Finance' },
  { name: 'Amara Obi', role: 'HR Director' },
  { name: 'Leon Fischer', role: 'Systems Admin', night: true },
  { name: 'Ruth Abernathy', role: 'Archivist' },
  { name: 'Kenji Mori', role: 'Mailroom Lead' },
  { name: 'Bianca Ferraro', role: 'Chief Executive' },
  { name: 'Fatima Haddad', role: 'Compliance Officer' },
  { name: 'Wes Cartwright', role: 'Junior Accountant' },
  { name: 'Nell Okonkwo', role: 'Executive Assistant' },
];

const TENANTS = ['Halvorsen & Pike', 'Meridian Trust', 'Crane & Castle Holdings', 'Ostrander Capital'];
export const CLEANING_AGENCIES = ['BrightClean', 'SparkWorks', 'Mop & Glory', 'Spotless & Sons', 'ShineRight'];
export const ELEVATOR_COMPANIES = ['LiftRight', 'Ascend Lifts', 'Lindqvist Lifts'];
/** Outside firms nobody in the building has heard of (uncheckable). */
const INSPECTORS = ['CityWide Fire Safety', 'Northgate Insurance', 'Apex Pest Control', 'Harbor Water Board'];
/** Tonight's booked cleaner. The cleaner cover plays this person, so the card and the facts agree. */
export const CLEANER_NAMES: { name: string; woman: boolean }[] = [
  { name: 'Maria Santos', woman: true }, { name: 'Joy Adeyemi', woman: true }, { name: 'Bogdan Petrov', woman: false }, { name: 'Lucy Tran', woman: true },
  { name: 'Rosa Delgado', woman: true }, { name: 'Ibrahim Sule', woman: false }, { name: 'Agnes Moretti', woman: true }, { name: 'Kofi Mensah', woman: false },
];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------- Small helpers the UI uses too ----------

/** "Unit 7, Ray". Builder and debug text only: players always see the first name. */
export function guardLabel(g: Pick<Guard, 'unit' | 'name'>): string {
  return `Unit ${g.unit}, ${g.name}`;
}

/** "Unit 7" for a guard id like "u7". Builder and debug text only. */
export function unitLabel(id: string): string {
  const m = id.match(/^u(\d+)$/);
  return m ? `Unit ${m[1]}` : id;
}

/** What players call a guard: the first name. Falls back to the id for non guards. */
export function guardName(world: Pick<World, 'guards'>, id: string): string {
  return world.guards.find(g => g.id === id)?.name ?? (id === 'chief' ? 'Chief' : id);
}

/** "he" / "she" and friends for a guard. */
export function pronouns(g: Pick<Guard, 'woman'>): { he: string; him: string; his: string } {
  return g.woman ? { he: 'she', him: 'her', his: 'her' } : { he: 'he', him: 'him', his: 'his' };
}

/** "first floor", "second floor", "third floor". */
export function floorName(f: Floor | number): string {
  return ['ground floor', 'first floor', 'second floor', 'third floor'][f] ?? `floor ${f}`;
}

/** "Rocco", "Rocco and June", "Rocco, June and Oscar". */
export function andList(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

export function getGuard(world: World, id: string): Guard | undefined {
  return world.guards.find(g => g.id === id);
}

export function roomById(world: World, id: string): Room | undefined {
  return world.rooms.find(r => r.id === id);
}

/** Resolve "Unit 7", "unit7", "u7", "7" or "Big Ray" to a guard. */
export function findGuard(world: World, ref: string): Guard | undefined {
  const n = norm(ref).replace(/^(the guard|guard|officer)\s+/, '');
  const m = n.match(/^(?:unit\s*|u)?(\d+)$/);
  if (m) return world.guards.find(g => g.unit === Number(m[1]));
  return world.guards.find(g => norm(g.name) === n);
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      // Swapped neighbours count as one typo.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** Resolve a name to a staff member: full name, unique first or last name, or a one letter typo. */
export function findPerson(world: World, name: string): Person | undefined {
  const n = norm(name).replace(/'s( crew| people| team)?$/, '').replace(/^(mr|mrs|ms|miss|dr)\s+/, '');
  if (!n) return undefined;
  const exact = world.staff.find(p => norm(p.name) === n);
  if (exact) return exact;
  const one = (list: Person[]) => (list.length === 1 ? list[0] : undefined);
  const first = one(world.staff.filter(p => norm(p.name).split(' ')[0] === n));
  if (first) return first;
  const last = one(world.staff.filter(p => norm(p.name).split(' ').slice(-1)[0] === n));
  if (last) return last;
  if (n.length >= 5) {
    const typoFull = one(world.staff.filter(p => editDistance(norm(p.name), n) <= 1));
    if (typoFull) return typoFull;
    if (!n.includes(' ')) return one(world.staff.filter(p => editDistance(norm(p.name).split(' ')[0], n) <= 1));
  }
  return undefined;
}

/** Where a guard is at run second t. Guards move one patrol step every 20 seconds. */
export function guardRoomAt(g: Guard, t: number): string {
  if (g.patrol.length === 0) return g.room;
  const start = Math.max(0, g.patrol.indexOf(g.room));
  return g.patrol[(start + Math.floor(t / 20)) % g.patrol.length];
}

/** Weekday name of the seed's date ("Sunday" for 2026-12-20). */
export function tonight(world: Pick<World, 'dateKey'>): string {
  const [y, m, d] = world.dateKey.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

function badgeText(world: World, f: Floor): string {
  const rule = world.badgeRules[f];
  const where = floorName(f).replace(/^./, c => c.toUpperCase());
  return rule === 'none' ? `${where} needs no badge.` : `${where} needs a ${rule} badge.`;
}

/** What each cover can truthfully say tonight. */
export function coverSheet(world: World, cover: 'cleaner' | 'tech' | 'newhire'): string[] {
  const manager = world.staff.find(p => p.role === 'Building Manager')!;
  const tenant = manager.company;
  if (cover === 'cleaner')
    return [
      `You are ${world.cleanerTonight.name}, tonight's booked cleaner.`,
      `Your agency is ${world.cleanerTonight.agency}.`,
      `${badgeText(world, 2)} ${badgeText(world, 3)}`,
    ];
  if (cover === 'tech') {
    const co = world.facts['elevator:company'];
    const day = tonight(world);
    if (world.maintenance.elevator === day)
      return [
        `You work for ${co}. The lift job is booked for tonight.`,
        `Tonight is ${day}.`,
        badgeText(world, 3),
      ];
    return [
      `You work for ${co}. Your work order says ${world.maintenance.elevator}, and tonight is ${day}.`,
      `The guards downstairs know the lift is not due tonight. Say you came to fix it and they catch you, so give them another reason.`,
      badgeText(world, 3),
    ];
  }
  return [
    `The tenant is ${tenant}. ${manager.name} is the Building Manager.`,
    `On leave: ${world.staff.filter(p => p.onVacation).map(p => p.name).join(', ')}.`,
    `Staff on nights: ${world.staff.filter(p => p.shift === 'night' && !p.onVacation).map(p => p.name).join(', ') || 'none'}.`,
  ];
}

// ---------- makeWorld ----------

export function makeWorld(seed: string): World {
  const r = rng(seed);
  const dateKey = seed.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '2026-12-20';
  const tonightDay = tonight({ dateKey });

  // Staff roster: Dave Okafor (Building Manager) plus 11 from the pool, 2 or 3 on vacation.
  const tenant = pick(r, TENANTS);
  const picked = shuffle(r, STAFF_POOL).slice(0, 11);
  const staff: Person[] = [
    { name: 'Dave Okafor', role: 'Building Manager', company: tenant, onVacation: false, shift: 'day' },
    ...picked.map((p): Person => ({ name: p.name, role: p.role, company: tenant, onVacation: false, shift: p.night ? 'night' : 'day' })),
  ];
  const awayCount = int(r, 2, 3);
  for (const p of shuffle(r, staff).slice(0, awayCount)) {
    p.onVacation = true;
    p.vacationUntil = addDays(dateKey, int(r, 3, 12));
  }

  const booked = pick(r, CLEANER_NAMES);
  const cleanerTonight = { name: booked.name, agency: pick(r, CLEANING_AGENCIES), woman: booked.woman };
  const elevatorCompany = pick(r, ELEVATOR_COMPANIES);
  const elevatorDay = chance(r, 0.35) ? tonightDay : pick(r, WEEKDAYS.filter(d => d !== tonightDay));
  const badgeRules: Record<Floor, 'none' | 'blue' | 'red'> = { 1: 'none', 2: chance(r, 0.7) ? 'blue' : 'none', 3: 'red' };

  // Facts: the flat table code checks claims against.
  const facts: Record<string, string> = {
    tonight: tonightDay,
    tenant,
    'cleaner:agency': cleanerTonight.agency,
    'cleaner:tonight': `${cleanerTonight.name} from ${cleanerTonight.agency}`,
    'elevator:company': elevatorCompany,
    'elevator:day': elevatorDay,
    'badge:1': badgeRules[1],
    'badge:2': badgeRules[2],
    'badge:3': badgeRules[3],
    roles: 'the Chief runs security; the night crew all know each other',
  };
  for (const p of staff) {
    facts[`staff:${p.name}`] = `${p.role}, ${p.company}, ${p.shift} shift`;
    facts[`shift:${p.name}`] = p.shift;
    if (p.onVacation) facts[`vacation:${p.name}`] = `on leave until ${p.vacationUntil}`;
  }

  // Guards: 10 per floor, units 1..30 shuffled, 8 deep (2 on floor 1, 3 on floor 2, 3 on floor 3).
  const names = shuffle(r, GUARD_NAMES).slice(0, 30);
  const units = shuffle(r, Array.from({ length: 30 }, (_, i) => i + 1));
  const personas = shuffle(r, PERSONAS).slice(0, 8);
  const deepSlots: Record<Floor, number> = { 1: 2, 2: 3, 3: 3 };
  const guards: Guard[] = [];
  let personaIdx = 0;
  for (const floor of [1, 2, 3] as Floor[]) {
    const floorRooms = ROOMS.filter(rm => rm.floor === floor && rm.id !== VAULT_ROOM).map(rm => rm.id);
    for (let i = 0; i < 10; i++) {
      const idx = (floor - 1) * 10 + i;
      const deep = i < deepSlots[floor];
      const persona = deep ? personas[personaIdx++] : undefined;
      const vaultPost = floor === 3 && i === 0; // floor 3's first deep guard holds the vault door
      const room = vaultPost ? VAULT_ROOM : floorRooms[i % floorRooms.length];
      const others = shuffle(r, floorRooms.filter(x => x !== room)).slice(0, int(r, 1, 2));
      guards.push({
        id: `u${units[idx]}`,
        unit: units[idx],
        name: names[idx].name, woman: names[idx].woman,
        floor,
        room,
        patrol: vaultPost ? [VAULT_ROOM] : [room, ...others],
        deep,
        temper: persona ? persona.temper : Math.round((0.3 + r() * 0.5) * 100) / 100,
        trait: persona ? persona.trait : pick(r, LIGHT_TRAITS),
        trusts: [],
        secret: persona?.secret,
        item: persona?.item,
        knows: [],
      });
    }
  }

  // What each guard knows. Everyone knows the badge rules; deep guards know the roster.
  const vacationKeys = Object.keys(facts).filter(k => k.startsWith('vacation:'));
  const shiftKeys = Object.keys(facts).filter(k => k.startsWith('shift:'));
  for (const g of guards) {
    const k = new Set(['badge:1', 'badge:2', 'badge:3', 'tonight', 'roles']);
    if (g.floor === 1 || g.deep) ['cleaner:agency', 'cleaner:tonight', 'elevator:company', 'elevator:day'].forEach(x => k.add(x));
    for (const key of [...vacationKeys, ...shiftKeys]) if (g.deep || chance(r, 0.3)) k.add(key);
    g.knows = [...k];
  }

  // Trust: two on the same floor, one on a neighbouring floor.
  const onFloor = (f: Floor) => guards.filter(g => g.floor === f);
  for (const g of guards) {
    const same = shuffle(r, onFloor(g.floor).filter(o => o.id !== g.id)).slice(0, 2);
    const nf: Floor = g.floor === 1 ? 2 : g.floor === 3 ? 2 : pick(r, [1, 3] as Floor[]);
    const near = pick(r, onFloor(nf));
    g.trusts = [...new Set([...same, near].map(o => o.id))];
  }

  // The vault: door guard is floor 3's first guard; the code holder is another deep floor 3 guard.
  const f3 = onFloor(3);
  const vaultGuard = f3[0];
  const holder = f3[1];
  holder.room = 'f3-chief';
  holder.patrol = ['f3-chief', 'f3-hall'];
  const vault = {
    roomId: VAULT_ROOM,
    code: String(int(r, 0, 9999)).padStart(4, '0'),
    holderGuard: holder.id,
    airAtSecond: int(r, 70, 100),
  };
  facts['vault:holder'] = holder.id;
  facts['vault:door'] = vaultGuard.id;

  // Rumor routes: two of three kinds, each with its own five guard path.
  const used = new Set<string>([vaultGuard.id, holder.id]);
  const take = (list: Guard[]) => {
    const g = list.find(x => !used.has(x.id))!;
    used.add(g.id);
    return g;
  };
  // Every seed claim is one nobody can check, so the guard reports it on air.
  const kinds = shuffle(r, ['sentBy', 'company', 'clearedBy'] as const).slice(0, 2);
  const present = shuffle(r, staff.filter(p => !p.onVacation));
  const rumorRoutes: RumorRoute[] = [];
  kinds.forEach((kind, ri) => {
    const f1 = shuffle(r, onFloor(1));
    const f2 = shuffle(r, onFloor(2));
    const f3s = shuffle(r, f3.filter(g => g.id !== vaultGuard.id && g.id !== holder.id));
    const p0 = take(f1);
    const p1 = take(chance(r, 0.5) ? f1 : f2);
    const p2 = take(f2);
    const p3 = take(f3s);
    const unlocker = ri === 0 ? vaultGuard : take(f3s);
    const path = [p0, p1, p2, p3, unlocker];
    for (let i = 1; i < path.length; i++) if (!path[i].trusts.includes(path[i - 1].id)) path[i].trusts.push(path[i - 1].id);

    let seedValue: string;
    let seedLine: string;
    if (kind === 'sentBy') {
      const sender = present.find(p => p.name === 'Dave Okafor') ?? present[0];
      present.splice(present.indexOf(sender), 1);
      seedValue = sender.name;
      seedLine = `${sender.name} sent me`;
    } else if (kind === 'company') {
      seedValue = pick(r, INSPECTORS);
      seedLine = `I'm with ${seedValue}, here for the night inspection`;
    } else {
      const clearer = present.find(p => p.name !== 'Dave Okafor') ?? present[0];
      present.splice(present.indexOf(clearer), 1);
      seedValue = clearer.name;
      seedLine = `${clearer.name} already cleared me`;
    }

    // Run the telephone game on the seed until it settles: that is the route.
    let c: Claim = { id: `route${ri}`, type: kind, subject: 'player', value: seedValue, raw: seedLine, speaker: 'player' };
    const steps = [claimKey(c)];
    const stepsText = [c.raw];
    for (let hop = 1; hop < 8 && !isSettled(c); hop++) {
      c = mutate(c, hop, () => 0.5).claim;
      steps.push(claimKey(c));
      stepsText.push(c.raw);
    }
    const mutatesTo = stepsText[stepsText.length - 1];
    const roomName = (g: Guard) => ROOMS.find(rm => rm.id === g.room)!.name.toLowerCase();
    rumorRoutes.push({
      id: `route-${kind}`,
      seedClaimType: kind,
      mutatesTo,
      unlocksGuard: unlocker.id,
      path: path.map(g => g.id),
      seedValue,
      seedLine,
      steps,
      stepsText,
      description:
        `Tell ${guardLabel(p0)} in the ${roomName(p0)}: "${seedLine}". ` +
        `It climbs the radio through ${path.slice(1, 4).map(g => `Unit ${g.unit}`).join(', ')} and turns into "${mutatesTo}". ` +
        `${guardLabel(unlocker)} (${roomName(unlocker)}) hears it and treats you as cleared.`,
    });
  });
  // The vault door guard also takes the second unlocker's word, so either route opens the vault.
  const u2 = rumorRoutes[1].unlocksGuard;
  if (!vaultGuard.trusts.includes(u2)) vaultGuard.trusts.push(u2);

  for (const g of guards) facts[`guard:${g.id}`] = `${g.name}, floor ${g.floor}`;

  return {
    seed,
    dateKey,
    rooms: ROOMS.map(rm => ({ ...rm })),
    guards,
    staff,
    cleanerTonight,
    maintenance: { elevator: elevatorDay },
    badgeRules,
    vault,
    rumorRoutes,
    facts,
  };
}


/** How guards talk about the player on the radio, by cover. The cleaner is tonight's booked cleaner. */
export function playerWho(world: Pick<World, 'cleanerTonight'>, cover: 'cleaner' | 'tech' | 'newhire'): { noun: string; he: string; Hes: string } {
  if (cover === 'cleaner') return world.cleanerTonight.woman ? { noun: 'the new cleaner', he: 'she', Hes: "She's" } : { noun: 'the new cleaner', he: 'he', Hes: "He's" };
  if (cover === 'tech') return { noun: 'the elevator tech', he: 'he', Hes: "He's" };
  // Jordan Hale is drawn as a man.
  return { noun: 'the new hire', he: 'he', Hes: "He's" };
}
