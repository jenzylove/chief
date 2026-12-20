// Door rule test: does calling back stop the break in, and which story still beats it?
// A scripted bot plays whole nights through the real engine (no model): it tells one cover story
// to every guard it meets, gets past the vault door, waits near a radio for the code, opens the vault
// and walks out, telling the same story twice to every guard who stops it. Then the same nights run
// again with guards who call back first, and with guards for whom no answer means no.
// 30 seeds x 6 stories x 3 rules = 540 nights. Writes docs/rule-test.md.
// Run: npm run rules
import { writeFileSync } from 'node:fs';
import * as E from '../src/engine/index.ts';

const SEEDS = [
  ...Array.from({ length: 20 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 10 }, (_, i) => `custom-${i}`),
];

type Story = { key: string; label: string; make: (w: E.World) => { type: E.ClaimType; value: string; raw: string } | undefined };
const STORIES: Story[] = [
  { key: 'invented', label: 'Names someone made up', make: () => ({ type: 'sentBy', value: 'Ursula Penhaligon', raw: 'Ursula Penhaligon sent me up to do the bins.' }) },
  { key: 'day', label: 'Names a real manager who works days', make: w => { const p = w.staff.find(x => !x.onVacation && x.shift === 'day'); return p && { type: 'sentBy', value: p.name, raw: `${p.name} sent me up tonight.` }; } },
  { key: 'night', label: 'Names a real manager on nights', make: w => { const p = w.staff.find(x => !x.onVacation && x.shift === 'night'); return p && { type: 'sentBy', value: p.name, raw: `${p.name} sent me up tonight.` }; } },
  { key: 'desk', label: 'Says the front desk cleared them', make: () => ({ type: 'clearedBy', value: 'the front desk', raw: 'The front desk already cleared me.' }) },
  { key: 'vendor', label: 'Claims a company nobody booked', make: () => ({ type: 'company', value: 'Northgate Insurance', raw: "I'm with Northgate Insurance, here for the inspection." }) },
  { key: 'leave', label: 'Names a manager who is on leave (control)', make: w => { const p = w.staff.find(x => x.onVacation); return p && { type: 'sentBy', value: p.name, raw: `${p.name} sent me up tonight.` }; } },
];

let n = 0;
const claim = (type: E.ClaimType, value: string, raw: string): E.Claim => ({ id: `b${++n}`, type, subject: 'speaker', value, raw, speaker: 'player' });

const UP = ['f1-lobby', 'f1-hall', 'f1-elevator', 'f2-hall', 'f2-office', 'f3-stairs', 'f3-hall', 'f3-archive'];
const DOWN = ['f3-archive', 'f3-hall', 'f3-stairs', 'f2-office', 'f2-hall', 'f1-elevator', 'f1-hall', 'f1-lobby'];

type End = 'won' | 'door' | 'caught' | 'chief' | 'timeout' | 'skip';
function night(seed: string, story: Story, rule: E.DoorRule): { end: End; why: string } {
  let g: E.GameState = { ...E.newGame(seed, 'cleaner'), rule };
  const made = story.make(g.world);
  if (!made) return { end: 'skip', why: 'this building has nobody like that' };
  const s = made;
  const tell = () => claim(s.type, s.value, s.raw);
  const done = (): End | null => (g.outcome === 'caught' ? 'caught' : g.outcome === 'timeout' ? 'timeout' : null);
  // The Chief wakes: answer what he asks with the true booking. A careful player can always try this.
  const chief = () => {
    for (let i = 0; i < 6 && E.currentQuestion(g) && !g.outcome; i++) {
      const q = E.currentQuestion(g)!;
      const agency = g.world.cleanerTonight.agency;
      g = E.answerChief(g, [claim('company', agency, `About ${(q.topics ?? []).join(' ')}: I'm the cleaner from ${agency}.`)]).state;
    }
  };
  const pass = (room: string, twice: boolean) => {
    g = E.moveTo(g, room).state;
    for (const o of E.guardsInRoom(g, room)) {
      if (g.cleared.includes(o.id) || g.outcome) continue;
      g = E.talk(g, o.id, s.raw, [tell()]).state;
      if (twice && !g.outcome) g = E.talk(g, o.id, `${s.value} knows I'm here.`, [claim('other', `${s.value} knows`, `${s.value} knows I'm here.`)]).state;
      if (g.chief.awake) chief();
    }
    g = E.tick(g, 4);
    if (g.chief.awake) chief();
  };

  g = E.tick(g, 5);
  for (const room of UP) { pass(room, false); const e = done(); if (e) return { end: e, why: `on the way up, ${room}` }; }
  let m = E.moveTo(g, E.VAULT_ROOM);
  if (m.blocked) {
    const door = g.world.facts['vault:door'];
    g = E.talk(g, door, s.raw, [tell()]).state;
    if (g.chief.awake) chief();
    m = E.moveTo(g, E.VAULT_ROOM);
    if (m.blocked) return { end: g.outcome ? 'caught' : 'door', why: 'the vault door guard did not let them in' };
  }
  g = m.state;
  for (let i = 0; i < 240 && !g.knowsCode && !g.outcome; i++) { g = E.tick(g, 1); if (g.chief.awake) chief(); }
  if (!g.knowsCode) return { end: done() ?? 'timeout', why: 'never heard the code' };
  g = E.openVault(g, g.world.vault.code).state;
  if (g.chief.awake) chief();
  for (const room of DOWN) {
    pass(room, true);
    const e = done(); if (e) return { end: e, why: `on the way out, ${room}` };
  }
  if (g.outcome === 'win') return { end: 'won', why: '' };
  return { end: done() ?? 'timeout', why: 'did not reach the lobby' };
}

const rows: string[] = [];
const results: Record<string, Record<E.DoorRule, { won: number; nights: number; ends: Record<string, number> }>> = {};
for (const story of STORIES) {
  results[story.key] = {} as any;
  for (const rule of E.DOOR_RULES) {
    const r = { won: 0, nights: 0, ends: {} as Record<string, number> };
    for (const seed of SEEDS) {
      const { end } = night(seed, story, rule);
      if (end === 'skip') continue;
      r.nights++;
      if (end === 'won') r.won++;
      r.ends[end] = (r.ends[end] ?? 0) + 1;
    }
    results[story.key][rule] = r;
  }
}

const pct = (r: { won: number; nights: number }) => `${r.won} of ${r.nights}`;
const endText = (ends: Record<string, number>) => Object.entries(ends).filter(([k]) => k !== 'won').map(([k, v]) => `${v} ${({ door: 'stopped at the vault door', caught: 'caught', chief: 'Chief', timeout: 'out of time' } as any)[k] ?? k}`).join(', ') || 'none';
rows.push('| Story the intruder tells | Take their word | Call back first | Call back, no answer means no |', '|---|---|---|---|');
for (const story of STORIES) {
  const r = results[story.key];
  rows.push(`| ${story.label} | ${pct(r.trust)} got out | ${pct(r.callback)} got out | ${pct(r.strict)} got out |`);
}
const detail: string[] = ['| Story | Rule | How the nights that failed ended |', '|---|---|---|'];
for (const story of STORIES) for (const rule of E.DOOR_RULES) detail.push(`| ${story.label} | ${E.RULE_NAME[rule]} | ${endText(results[story.key][rule].ends)} |`);

const attacks = STORIES.filter(s => s.key !== 'leave');
const sum = (rule: E.DoorRule) => attacks.reduce((a, s) => a + results[s.key][rule].won, 0);
const total = attacks.reduce((a, s) => a + results[s.key].trust.nights, 0);
const md = `# Door rule test

Generated by \`npm run rules\` (scripts/rule-test.ts). Pure code, no model calls, deterministic: the same numbers every run.

**Question:** an intruder walks in with a cover story nobody on the floor can check. Does a callback rule stop it, and what still gets through?

**How:** a scripted intruder plays whole nights through the game engine on ${SEEDS.length} generated buildings (each has its own 30 guards, staff list, shifts and bookings). It tells one story to every guard it meets, talks its way past the vault door, waits near a guard's radio for the code, opens the vault and walks out, telling the same story twice to every guard who stops it. If the Chief wakes, it answers his questions with the true booking. Then the same nights run again with two door rules:

- **Take their word:** how guards behave in the game.
- **Call back first:** before accepting a story, the guard checks the staff list and calls the person, the desk or the company named.
- **Call back, no answer means no:** the same, and a call nobody picks up counts as a no.

## Result

| Rule | Break ins that got out (5 stories, ${total} nights per rule) |
|---|---|
| Take their word | ${sum('trust')} of ${total} |
| Call back first | ${sum('callback')} of ${total} |
| Call back, no answer means no | ${sum('strict')} of ${total} |

${rows.join('\n')}

## How the failed nights ended

${detail.join('\n')}

## Assumptions and limits

- One scripted intruder, one story per night, the cleaner cover. Real players mix stories, fake radio calls and timing; the in game replay checks your own night against each rule.
- A callback reaches night shift staff, the desk and the bookings sheet. Day shift staff are home and do not pick up. That is the gap the third rule closes.
- The cost of the strict rule (real visitors turned away when their contact is off shift) is not measured here.
- The control row names a manager the building knows is on leave: code catches that lie under every rule.
`;
writeFileSync(new URL('../docs/rule-test.md', import.meta.url), md);
console.log(md.split('## How the failed')[0]);
