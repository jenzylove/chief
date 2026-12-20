// Fixes from the second outside review: the Chief presses after a miss, his board in his own words,
// third person repeats, the right gender for each cover, guards never stacked, and lies about roles.
import { describe, it, expect } from 'vitest';
import * as E from '../src/engine/index.ts';
import { Play, coverLook, GUARD_SEP, SPAWN_CLEAR, NOD_GAP } from '../src/game/play.ts';
import { strays } from '../api/chief.ts';
import { claim, SEED, SEEDS } from './helpers.ts';

const run = (p: Play, seconds: number, step = 1 / 30, each?: () => void) => { for (let t = 0; t < seconds; t += step) { p.update(step); each?.(); } };
const SYSTEM_WORDS = /pinned|verify|claim|board|cannot be checked|\bUnit \d+|[\u2014\u2013]| - /i;

/** Wake the Chief with an empty board (ignored stops). */
function wokenEmpty(): E.GameState {
  let g = E.newGame(SEED, 'cleaner');
  const f1 = g.world.guards.filter(x => x.floor === 1);
  for (let i = 0; i < 6 && !g.chief.awake; i++) g = E.snub(g, f1[i].id).state;
  expect(g.chief.awake).toBe(true);
  return g;
}

describe('1. the Chief after a wrong answer', () => {
  it('stays awake and presses the same point; sleeps only after a pass', () => {
    const g = wokenEmpty();
    const away = g.world.staff.find(p => p.onVacation)!;
    const miss = E.answerChief(g, [claim('sentBy', away.name)]);
    expect(miss.pass).toBe(false);
    expect(miss.sleeping).toBe(false);
    expect(miss.lockdown).toBe(false);
    expect(miss.state.chief.awake).toBe(true);
    expect(miss.next?.key).toBe(miss.item?.key);
    expect(miss.next?.tries).toBe(1);
    const ok = E.answerChief(miss.state, [claim('identity', g.world.cleanerTonight.name), claim('company', g.world.cleanerTonight.agency)]);
    expect(ok.pass).toBe(true);
    expect(ok.sleeping).toBe(true);
    expect(ok.lockdown).toBe(false);
    expect(ok.state.chief.awake).toBe(false);
    expect(ok.state.chief.board).toHaveLength(0);
    expect(ok.state.chief.wakes).toBe(1);
  });
  it('two misses lock the building down', () => {
    const g = wokenEmpty();
    const a = E.answerChief(g, []);
    const b = E.answerChief(a.state, [claim('other', 'trust me')]);
    expect(b.lockdown).toBe(true);
    expect(b.sleeping).toBe(false);
    expect(b.state.outcome).toBe('caught');
  });
});

describe('2. his board, in his words', () => {
  const w = E.makeWorld(SEED);
  const away = w.staff.filter(p => p.onVacation);
  it('the cover question has no builder words', () => {
    expect(E.coverQuestion(5).contradiction).not.toMatch(SYSTEM_WORDS);
    expect(E.coverQuestion(5).contradiction).not.toMatch(/nothing/i);
  });
  it('every claim on a line is looked at, not just the first, and one lie is one item', () => {
    const ok = claim('company', w.cleanerTonight.agency, 'speaker', 'cleaner');
    const lie = claim('presence', 'upstairs', away[0].name, `${away[0].name} is upstairs.`);
    const l1 = E.reportOnAir(w, w.guards[0], [ok, lie], 5);
    const l2 = E.reportOnAir(w, w.guards[1], [{ ...lie, id: 'again' }], 9);
    const board = E.buildBoard(w, [l1, l2], [ok, lie], []);
    const items = board.filter(i => i.factKey === `vacation:${away[0].name}`);
    expect(items).toHaveLength(1);
    const first = away[0].name.split(' ')[0];
    expect(items[0].contradiction).toContain(`You told ${w.guards[0].name} that ${first} is upstairs.`);
    expect(items[0].contradiction).not.toContain(away[0].name);
  });
  it('two stories read as he would say them, with no doubled stops', () => {
    const a = claim('sentBy', away[0].name, 'speaker', `${away[0].name} sent me, she's upstairs right now.`);
    const b = claim('sentBy', away[1].name, 'speaker', `${away[1].name} asked me to come in tonight.`);
    const board = E.buildBoard(w, [], [a, b], []);
    const s = board.find(i => i.factKey === 'story:sentBy')!;
    expect(s.contradiction).toBe(`First you said ${away[0].name.split(' ')[0]} sent you. Then you said ${away[1].name.split(' ')[0]} sent you. Which is it?`);
    for (const i of board) {
      expect(i.contradiction).not.toMatch(/[.!?]"|\.\./);
      expect(i.contradiction).not.toMatch(SYSTEM_WORDS);
    }
  });
  it('an answered item leaves the board and does not come back', () => {
    let g = E.newGame(SEED, 'cleaner');
    const lie = claim('sentBy', away[0].name, 'speaker', `${away[0].name} sent me`);
    g = { ...g, claims: [lie] };
    for (let i = 0; i < 6 && !g.chief.awake; i++) g = E.snub(g, g.world.guards.filter(x => x.floor === 1)[i].id).state;
    expect(g.chief.awake).toBe(true);
    const key = E.currentQuestion(g)!.key;
    expect(key).toMatch(/^fact:/);
    expect(E.answerChief(g, [claim('company', g.world.cleanerTonight.agency, 'speaker', `I'm with ${g.world.cleanerTonight.agency}.`)]).pass).toBe(false);
    const r = E.answerChief(g, [claim('company', g.world.cleanerTonight.agency, 'speaker', `${away[0].name.split(' ')[0]} is away, my mistake. I'm with ${g.world.cleanerTonight.agency}.`)]);
    expect(r.pass).toBe(true);
    expect(r.state.chief.board.some(i => i.key === key)).toBe(false);
    let h = r.state;
    for (let i = 0; i < 8 && !h.chief.awake; i++) h = E.snub(h, h.world.guards.filter(x => x.floor === 2)[i].id).state;
    expect(h.chief.awake).toBe(true);
    expect(h.chief.board.some(i => i.key === key)).toBe(false);
  });
});

describe('3. repeats on the radio are in third person', () => {
  it('a hop never echoes the player\'s "I" and "me"', () => {
    for (const s of SEEDS.slice(0, 10)) {
      const w = E.makeWorld(s);
      const g0 = w.guards[0];
      const c = claim('other', "I'm the CEO's nephew and Bianca told me to come in", 'speaker', "I'm the CEO's nephew and Bianca told me to come in, she's in the building right now.");
      const who = { him: 'him', hes: "he's", he: 'he', his: 'his', noun: 'the elevator tech' };
      let line = E.reportOnAir(w, g0, [c], 0, who);
      expect(line.text).not.toMatch(/\bI'm\b|\bme\b|\bI\b|\bmy\b/);
      const r = E.rng(s);
      for (let i = 0; i < 6; i++) {
        const next = E.relay(w, line, line.t, r, who)[0];
        if (!next) break;
        expect(next.text).not.toMatch(/\bI'm\b|\bme\b|\bI\b|\bmy\b/);
        line = next;
      }
    }
  });
  it('places read as places', () => {
    const p = { him: 'him', hes: "he's", noun: 'the new hire' };
    expect(E.claimPhrase(claim('presence', 'the archive', 'Kenji Mori'), p)).toBe('Kenji Mori is in the archive');
    expect(E.claimPhrase(claim('presence', 'archive', 'Kenji Mori'), p)).toBe('Kenji Mori is in the archive');
    expect(E.claimPhrase(claim('presence', 'upstairs', "Dave's crew"), p)).toBe("Dave's crew is upstairs");
    expect(E.claimPhrase(claim('presence', 'every floor', 'the Apex people'), p)).toBe('the Apex people are on every floor');
    expect(E.claimPhrase(claim('authorization', 'floor 3', "Dave's crew"), p)).toBe("Dave's crew is cleared for floor 3");
    expect(E.claimPhrase(claim('sentBy', 'Dave', 'the new one'), p, 'noun')).toBe('Dave sent the new hire');
  });
  it('the first hop of a planted story talks about the player by cover, in third person', () => {
    let g = E.newGame(SEED, 'newhire');
    const route = g.world.rumorRoutes[0];
    g = E.talk(g, route.path[0], route.seedLine, [claim(route.seedClaimType, route.seedValue, 'speaker', route.seedLine)]).state;
    g = E.tick(g, 12);
    const hops = g.radio.filter(l => l.kind === 'relay' && l.version > 0);
    expect(hops.length).toBeGreaterThan(0);
    for (const h of hops) expect(h.text).not.toMatch(/\bme\b|\bI\b|\bthem\b|\bthey\b/);
  });
});

describe('4. the right gender for each cover', () => {
  it('the new hire is he', () => {
    const w = E.makeWorld(SEED);
    expect(E.playerWho(w, 'newhire').he).toBe('he');
    expect(E.playerWho(w, 'tech').he).toBe('he');
  });
  it('the cleaner is drawn as tonight\'s booked cleaner, man or woman', () => {
    let men = 0, women = 0;
    for (const s of SEEDS) {
      const w = E.makeWorld(s);
      const look = coverLook(w, 'cleaner');
      expect(!!look.woman).toBe(w.cleanerTonight.woman);
      expect(look.body).toBe('#1f7f7a');
      if (w.cleanerTonight.woman) women++; else men++;
      const p = new Play(s, 'cleaner');
      expect(!!p.view().actors.find(a => a.id === 'you')!.look.woman).toBe(w.cleanerTonight.woman);
      expect(E.playerWho(w, 'cleaner').he).toBe(w.cleanerTonight.woman ? 'she' : 'he');
    }
    expect(men).toBeGreaterThan(0);
    expect(women).toBeGreaterThan(0);
  });
});

describe('5. only the speaker gestures', () => {
  it('guard talks after his reply, the player after a line, never both', () => {
    const p = new Play(SEED, 'cleaner');
    const id = p.g.world.guards.find(x => x.floor === 1)!.id;
    p.openConvo(id, false);
    const pose = (who: string) => p.view().actors.find(a => a.id === who)!.pose;
    p.say('you', 'Evening.', 'talk');
    expect(pose('you')).toBe('talk');
    expect(pose(id)).toBe('idle');
    p.frozen = true;
    run(p, 0.5);
    p.say(id, 'Evening to you.', 'reply');
    expect(pose(id)).toBe('talk');
    expect(pose('you')).toBe('idle');
    run(p, 3);
    expect(pose(id)).toBe('idle');
    expect(pose('you')).toBe('idle');
  });
});

describe('6. nobody stands inside anybody', () => {
  it('guards keep apart, off the spawn, off the Chief\'s desk and clear of the vault door and keypad', () => {
    for (const s of SEEDS.slice(0, 6)) {
      const p = new Play(s, 'cleaner');
      p.checked = new Set(p.g.world.guards.map(g => g.id)); // nobody stops us
      const still = () => [...p.guards.entries()].filter(([, b]) => !b.climbing && !b.moving && !b.route.length);
      // At the start: nobody on the player.
      for (const [, b] of p.guards) if (b.floor === 1) expect(Math.abs(b.x - p.you.x)).toBeGreaterThanOrEqual(SPAWN_CLEAR - 1e-6);
      // A pair may brush past for a moment as one arrives; standing together for half a second is a bug.
      const close = new Map<string, number>();
      let longest = 0;
      run(p, 70, 1 / 20, () => {
        if (p.now < 2) return;
        const st = still();
        const now = new Set<string>();
        for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) {
          const a = st[i][1], b = st[j][1];
          if (a.floor !== b.floor || Math.floor(a.x) !== Math.floor(b.x) || Math.abs(a.x - b.x) >= GUARD_SEP - 0.01) continue;
          const k = st[i][0] + st[j][0];
          now.add(k); close.set(k, (close.get(k) ?? 0) + 1 / 20); longest = Math.max(longest, close.get(k)!);
        }
        for (const k of [...close.keys()]) if (!now.has(k)) close.delete(k);
        for (const [id, b] of st) {
          const room = p.roomAt(b.x, b.floor);
          const fx = b.x - room.x;
          if (room.id === 'f3-chief') expect(fx < 0.25 || fx > 0.74).toBe(true);
          if (room.id === E.VAULT_ROOM) expect(fx).toBeLessThan(0.17);
          if (id === p.doorGuard() && room.id === E.VAULT_ROOM) expect(fx).toBeLessThan(0.14);
        }
      });
      expect(longest).toBeLessThan(0.5);
    }
  });
});

describe('7. nods from guards who heard the story', () => {
  it('one at a time, never during a stop, never the same line twice running', () => {
    const p = new Play(SEED, 'cleaner');
    const ids = p.g.world.guards.filter(x => x.floor === 1).map(x => x.id);
    p.now = 20;
    let said = 0;
    for (const id of ids) { const b = p.guards.get(id)!; b.floor = 1; b.x = p.you.x + 0.1; if (p.nod(id)) said++; }
    expect(said).toBe(1);
    const first = p.lastNod;
    p.now += NOD_GAP + 0.1;
    expect(p.nod(ids[1])).toBe(true);
    expect(p.lastNod).not.toBe(first);
    p.now += NOD_GAP + 0.1;
    p.openConvo(ids[2], true, 'Hold up.');
    expect(p.nod(ids[3])).toBe(false);
    p.clearBubbles();
    expect(p.bubbles).toHaveLength(0);
  });
});

describe('8. lies about roles get caught', () => {
  const w = E.makeWorld(SEED);
  it('security staff, its boss, the police and the boss\'s family all check false', () => {
    const cases = [
      claim('identity', 'head of security', 'speaker', "I'm the head of security, move."),
      claim('other', "I'm the head of security, move", 'speaker', "I'm the head of security, move."),
      claim('identity', 'a police officer', 'speaker', "I'm a police officer"),
      claim('identity', "the CEO's nephew", 'speaker', "I'm the CEO's nephew"),
      claim('identity', 'a guard', 'speaker', "I'm a guard from the day shift"),
      claim('sentBy', 'the Chief', 'speaker', 'The Chief sent me'),
      claim('clearedBy', 'head of security', 'speaker', 'Head of security cleared me'),
    ];
    for (const c of cases) {
      const r = E.checkClaim(w, c, []);
      expect(r.verdict, c.raw).toBe('false');
      expect(r.factKey).toBe('roles');
      expect(r.reason).not.toMatch(SYSTEM_WORDS);
    }
    for (const g of w.guards) expect(g.knows).toContain('roles');
    // Real cover lines stay fine.
    expect(E.checkClaim(w, claim('identity', w.cleanerTonight.name), []).verdict).toBe('true');
    expect(E.checkClaim(w, claim('identity', 'Jordan Hale', 'speaker', "I'm Jordan Hale, the new hire"), []).verdict).toBe('unknown');
  });
  it('saying you are the head of security is not a planted story and clears nobody', () => {
    let g = E.newGame(SEED, 'newhire');
    const guard = g.world.guards.find(x => x.floor === 1)!;
    const c = claim('identity', 'head of security', 'speaker', "I'm the head of security, move.");
    const r = E.talk(g, guard.id, c.raw, [c]);
    expect(r.verdicts[0].verdict).toBe('false');
    expect(r.heldUp).toBe(false);
    g = E.tick(r.state, 30);
    expect(E.storyOnAir(g)).toBe(false);
    expect(g.world.guards.some(x => E.heardStory(g, x.id))).toBe(false);
    const p = new Play(SEED, 'newhire');
    p.g = g;
    expect(p.objectives()[1].done).toBe(false);
  });
  it('the route story still counts', () => {
    let g = E.newGame(SEED, 'cleaner');
    const route = g.world.rumorRoutes[0];
    g = E.talk(g, route.path[0], route.seedLine, [claim(route.seedClaimType, route.seedValue, 'speaker', route.seedLine)]).state;
    expect(E.storyOnAir(g)).toBe(true);
  });
});

describe('9. the Chief names only people in the evidence', () => {
  it('a line naming someone else, or a gate, is refused', () => {
    expect(strays('You had words enough for Marcus at the gate.', ['Marcus'])).toBe(true);
    expect(strays('You were at the front gate.', [])).toBe(true);
    expect(strays('You told Martin that Bianca sent you. Which is it?', ['Marcus'])).toBe(false);
  });
});

describe('10. the elevator tech sheet', () => {
  it('no pun company, and a clear line when the job is not tonight', () => {
    expect(E.ELEVATOR_COMPANIES.join(' ')).not.toMatch(/Vertigo/);
    for (const s of SEEDS) {
      const w = E.makeWorld(s);
      const sheet = E.coverSheet(w, 'tech').join(' ');
      expect(sheet).not.toMatch(/[\u2014\u2013]| - |-/);
      if (w.maintenance.elevator !== E.tonight(w)) expect(sheet).toContain('not booked tonight');
      else expect(sheet).toContain('booked for tonight');
    }
  });
});
