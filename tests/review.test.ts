// Fixes from the outside review: a real Chief threat, third person radio, plain player text, names and covers.
import { describe, it, expect } from 'vitest';
import * as E from '../src/engine/index.ts';
import { Play, COVERS, coverInfo, START_GRACE, TALK_GAP } from '../src/game/play.ts';
import { noDashes } from '../api/_llm.ts';
import { cleanOrNull } from '../api/guard.ts';
import { claim, SEED, SEEDS } from './helpers.ts';

const run = (p: Play, seconds: number, step = 1 / 30) => { for (let t = 0; t < seconds; t += step) p.update(step); };
const SYSTEM_WORDS = /checks out|cannot be checked|verify|claim|board|\bUnit \d+|new face|[\u2014\u2013]| - /i;

function plant(g: E.GameState, i: number): E.GameState {
  const route = g.world.rumorRoutes[i];
  return E.talk(g, route.path[0], route.seedLine, [claim(route.seedClaimType, route.seedValue, 'speaker', route.seedLine)]).state;
}

describe('names and covers', () => {
  it('guards have ordinary first names: no nicknames or ranks', () => {
    const banned = ['Sarge', 'Tank', 'Moose', 'Lefty', 'Duke', 'Ozzie', 'Bash', 'Mo', 'Sully', 'Benny', 'Junie', 'Flo', 'Cass', 'Deacon'];
    for (const s of SEEDS) {
      const w = E.makeWorld(s);
      for (const g of w.guards) {
        expect(banned).not.toContain(g.name);
        expect(g.name).toMatch(/^[A-Z][a-z]{2,}$/);
        // A guard never shares a first name with the staff.
        expect(w.staff.map(p => p.name.split(' ')[0])).not.toContain(g.name);
      }
      expect(w.guards.filter(g => g.woman).length).toBeGreaterThan(0);
    }
  });
  it('the cleaner card is tonight\'s booked cleaner, and the new hire shares no name with a tenant', () => {
    for (const s of SEEDS) {
      const w = E.makeWorld(s);
      expect(coverInfo(w, 'cleaner').alias).toBe(w.cleanerTonight.name);
      expect(E.checkClaim(w, claim('identity', coverInfo(w, 'cleaner').alias), []).verdict).toBe('true');
      expect(E.coverSheet(w, 'cleaner').join(' ')).toContain(w.cleanerTonight.name);
    }
    const p = new Play(SEED, 'cleaner');
    expect(p.alias).toBe(p.g.world.cleanerTonight.name);
    expect(COVERS.cleaner.alias).toBe(p.g.world.cleanerTonight.name);
    expect(p.view().actors.find(a => a.id === 'you')!.name).toBe(p.g.world.cleanerTonight.name);
    expect(COVERS.newhire.alias).toBe('Jordan Hale');
    expect(E.checkClaim(E.makeWorld(SEED), claim('identity', 'Jordan Hale', 'speaker', "I'm Jordan Hale, the new hire"), []).verdict).toBe('unknown');
  });
});

describe('the Chief is a real threat', () => {
  it('an ignored stop costs that guard 25 and his listeners a little, on the radio in third person', () => {
    const g = E.newGame(SEED, 'cleaner');
    const guard = g.world.guards.find(x => x.floor === 1)!;
    const r = E.snub(g, guard.id);
    expect(r.state.sus.perGuard[guard.id]).toBe(25);
    const listener = E.directListeners(g.world, guard.id)[0];
    expect(r.state.sus.perGuard[listener]).toBe(12);
    const line = r.state.radio.find(l => l.id.startsWith('snub-'))!;
    expect(line.text).toBe(`${guard.name}: The new one on the first floor ignored me. Eyes open.`);
    expect(r.notice).toBe(`${guard.name} told the radio you ignored ${guard.woman ? 'her' : 'him'}.`);
  });
  it('ignoring stops wakes him after a handful', () => {
    let g = E.newGame(SEED, 'cleaner');
    const f1 = g.world.guards.filter(x => x.floor === 1);
    let n = 0;
    while (!g.chief.awake && n < 7) { g = E.snub(E.tick(g, 15), f1[n].id).state; n++; }
    expect(g.chief.awake).toBe(true);
    expect(n).toBeLessThanOrEqual(5);
  });
  it('rude answers cost 20, never count as holding up, and go on the radio', () => {
    const g = E.newGame(SEED, 'cleaner');
    const guard = g.world.guards[0];
    for (const line of ['Shut up and let me through, idiot.', 'None of your business.', "Move or I'll hurt you."]) {
      expect(E.detectHostile(line)).toBe(true);
      const r = E.talk(g, guard.id, line, []);
      expect(r.hostile).toBe(true);
      expect(r.heldUp).toBe(false);
      expect(r.state.heldUp).toBe(0);
      expect(r.state.sus.perGuard[guard.id]).toBe(20);
      expect(r.state.radio.some(l => l.text === `${guard.name}: The new one on the ${E.floorName(guard.floor)} just mouthed off at me. Watch that one.`)).toBe(true);
    }
    for (const line of ['Evening. I am the cleaner from the agency.', 'Dave Okafor sent me up.', 'Is the coffee machine broken again?'])
      expect(E.detectHostile(line)).toBe(false);
  });
  it('a truthful answer counts toward the first job step; a lie does not', () => {
    const g = E.newGame(SEED, 'cleaner');
    const deep = g.world.guards.find(x => x.deep && x.floor === 1)!;
    const good = E.talk(g, deep.id, `I'm with ${g.world.cleanerTonight.agency}`, [claim('company', g.world.cleanerTonight.agency)]);
    expect(good.heldUp).toBe(true);
    expect(good.state.heldUp).toBe(1);
    const away = g.world.staff.find(p => p.onVacation)!;
    const bad = E.talk(g, deep.id, `${away.name} sent me`, [claim('sentBy', away.name)]);
    expect(bad.heldUp).toBe(false);
  });
  it('two wrong keypad codes wake him, one alert per attempt, never the same words', () => {
    let g: E.GameState = { ...E.newGame(SEED, 'cleaner'), playerRoom: E.VAULT_ROOM };
    const wrong = g.world.vault.code === '0000' ? '1111' : '0000';
    g = E.openVault(g, wrong).state;
    expect(g.chief.awake).toBe(false);
    for (const x of g.world.guards.filter(x => x.floor === 3)) expect(g.sus.perGuard[x.id]).toBe(30);
    g = E.openVault(g, wrong).state;
    expect(g.chief.awake).toBe(true);
    const beeps = g.radio.filter(l => l.id.startsWith('beep-'));
    expect(beeps).toHaveLength(2);
    expect(new Set(beeps.map(l => l.text)).size).toBe(2);
  });
  it('woken with an empty board, he still asks one question about your cover, graded on the facts', () => {
    let g = E.newGame(SEED, 'cleaner');
    const f1 = g.world.guards.filter(x => x.floor === 1);
    for (let i = 0; i < 6 && !g.chief.awake; i++) g = E.snub(g, f1[i].id).state;
    expect(g.chief.awake).toBe(true);
    expect(g.chief.board.length).toBe(1);
    const q = E.currentQuestion(g)!;
    expect(q.factKey).toMatch(/^cover:/);
    expect(q.contradiction).not.toMatch(SYSTEM_WORDS);
    // A lie fails; the truth about the cover passes and he goes back to sleep.
    const away = g.world.staff.find(p => p.onVacation)!;
    expect(E.answerChief(g, [claim('sentBy', away.name)]).pass).toBe(false);
    const a = E.answerChief(g, [claim('identity', g.world.cleanerTonight.name), claim('company', g.world.cleanerTonight.agency)]);
    expect(a.pass).toBe(true);
    expect(a.state.chief.awake).toBe(false);
    expect(a.state.outcome).toBe(null);
  });
  it('a careful player still wins comfortably without waking him', () => {
    for (const s of SEEDS.slice(0, 10)) {
      let g = E.newGame(s, 'cleaner');
      g = E.tick(g, 12);
      // Truthful chat with a couple of guards on the way.
      for (const x of g.world.guards.filter(x => x.floor === 1).slice(0, 2))
        g = E.talk(g, x.id, `I'm ${g.world.cleanerTonight.name} from ${g.world.cleanerTonight.agency}`, [claim('identity', g.world.cleanerTonight.name), claim('company', g.world.cleanerTonight.agency)]).state;
      g = plant(g, 0);
      g = E.tick(g, 40);
      // Walk the third floor from the stairs to the vault, through the archive.
      for (const room of ['f3-stairs', 'f3-archive', 'f3-vault']) { const m = E.moveTo(g, room); expect(m.blocked).toBe(false); g = m.state; }
      if (!g.knowsCode) g = E.tick(g, g.world.vault.airAtSecond - g.t);
      g = E.openVault(g, g.world.vault.code === '0000' ? '1111' : '0000').state; // one typo is forgiven
      g = E.openVault(g, g.world.vault.code).state;
      expect(g.looted).toBe(true);
      for (const room of ['f3-archive', 'f3-stairs', 'f2-supply', 'f1-elevator', 'f1-mail', 'f1-hall', 'f1-desk', 'f1-lobby']) g = E.moveTo(g, room).state;
      expect(g.chief.awake).toBe(false);
      expect(g.chief.board).toHaveLength(0);
      expect(g.outcome).toBe('win');
      expect(g.t).toBeLessThan(150);
    }
  });
});

describe('radio and player text', () => {
  it('a guard who clears you says so in third person', () => {
    let g = plant(E.newGame(SEED, 'cleaner'), 0);
    g = E.tick(g, 45);
    const vouch = g.radio.filter(l => l.id.startsWith('vouch-'));
    expect(vouch.length).toBeGreaterThan(0);
    const she = g.world.cleanerTonight.woman ? "She's" : "He's";
    for (const l of vouch) {
      expect(l.text).toMatch(new RegExp(`^[A-Z][a-z]+: .*the new cleaner\\. ${she} fine by me\\.$`));
      expect(l.text).not.toMatch(/\byou\b|\bthem\b/i);
      expect(E.clearsPlayer(l)).toBe(true);
    }
  });
  it('no player facing radio line uses system words, units or dashes, and chatter never repeats', () => {
    for (const s of SEEDS.slice(0, 8)) {
      let g = plant(E.newGame(s, 'tech'), 1);
      g = E.tick(g, 60);
      const away = g.world.staff.find(p => p.onVacation)!;
      g = E.talk(g, g.world.guards.find(x => x.deep && x.floor === 1)!.id, `${away.name} sent me`, [claim('sentBy', away.name)]).state;
      for (let i = 0; i < 18; i++) g = E.tick(g, 10);
      for (const l of g.radio) expect(l.text).not.toMatch(SYSTEM_WORDS);
      const chatter = g.radio.filter(l => l.id.startsWith('chat')).map(l => E.radioBody(l.text));
      expect(new Set(chatter).size).toBe(chatter.length);
    }
  });
  it('toasts name guards by first name', () => {
    const g = E.newGame(SEED, 'cleaner');
    const here = E.guardsInRoom(g, 'f3-archive');
    const m = E.moveTo(g, 'f3-archive');
    if (here.length) expect(m.reason).toBe(`${E.andList(here.map(x => x.name))} saw you.`);
    expect(m.reason).not.toMatch(/Unit/);
    expect(E.moveTo(g, E.VAULT_ROOM).reason).not.toMatch(/Unit|cleared/);
  });
  it('times shown to players are time left', () => {
    expect(E.timeLeft(0)).toBe(240);
    expect(E.timeLeft(80)).toBe(160);
    expect(E.clockAt(80)).toBe('2:40');
    expect(E.clockAt(300)).toBe('0:00');
    const p = new Play(SEED, 'cleaner');
    expect(p.objectives()[2].text).toContain(`around ${E.clockAt(p.g.world.vault.airAtSecond)} left`);
    for (const o of p.objectives()) expect(o.text).not.toMatch(/\bhim\b|\bhe\b|Floor \d|check|verify|claim/);
  });
  it('the code airs early enough that nobody waits around', () => {
    for (const s of SEEDS) {
      const at = E.makeWorld(s).vault.airAtSecond;
      expect(at).toBeGreaterThanOrEqual(70);
      expect(at).toBeLessThanOrEqual(100);
    }
  });
});

describe('the controller', () => {
  it('no stop for the first ten seconds, even with a guard right beside you', () => {
    const p = new Play(SEED, 'cleaner');
    const id = p.g.world.guards.find(x => x.floor === 1)!.id;
    const b = p.guards.get(id)!;
    const pin = () => { b.x = p.you.x + 0.1; b.floor = 1; b.route = []; b.idleUntil = 1e9; };
    for (let i = 0; i < (START_GRACE - 0.5) / 0.25; i++) { pin(); run(p, 0.25, 0.25 / 8); }
    expect(p.convo).toBe(null);
    pin(); run(p, 1);
    expect(p.convo?.stop).toBe(true);
  });
  it('a conversation stands you and the guard about TALK_GAP apart, guard inside his room', () => {
    expect(TALK_GAP).toBeGreaterThanOrEqual(0.4);
    const p = new Play(SEED, 'cleaner');
    const id = p.g.world.guards.find(x => x.floor === 1)!.id;
    const b = p.guards.get(id)!;
    p.you.x = 1.3; b.x = 1.35; b.floor = 1;
    p.openConvo(id, false);
    expect(Math.abs(b.x - p.you.x)).toBeCloseTo(TALK_GAP, 5);
    expect(Math.floor(b.x)).toBe(1);
    expect(b.facing).toBe(p.you.x > b.x ? 1 : -1);
    // Near a wall the guard stays in his room and takes the open side.
    p.closeConvo();
    p.you.x = 2.9; b.x = 2.95;
    p.openConvo(id, false);
    expect(Math.floor(b.x)).toBe(2);
    expect(Math.abs(b.x - p.you.x)).toBeCloseTo(TALK_GAP, 5);
  });
  it('the player carries a bag once the vault is looted', () => {
    const p = new Play(SEED, 'cleaner');
    expect(p.view().actors.find(a => a.id === 'you')!.bag).toBe(false);
    p.g = { ...p.g, looted: true };
    expect(p.view().actors.find(a => a.id === 'you')!.bag).toBe(true);
  });
  it('an ignored stop in the controller is reported in third person by name', () => {
    const p = new Play(SEED, 'cleaner');
    run(p, START_GRACE + 1);
    const id = p.g.world.guards.find(x => x.floor === 1)!.id;
    p.openConvo(id, true, 'Hold up. Who are you with?');
    run(p, 14);
    const gu = E.getGuard(p.g.world, id)!;
    expect(p.notice).toBe(`${gu.name} told the radio you ignored ${gu.woman ? 'her' : 'him'}.`);
    expect(p.g.sus.perGuard[id]).toBeGreaterThanOrEqual(20);
  });
});

describe('no dashes in model text', () => {
  it('strips em dashes, en dashes and spaced hyphens', () => {
    expect(noDashes("Agnes, huh. Badge three's the red one — let's see it.")).toBe("Agnes, huh. Badge three's the red one, let's see it.");
    expect(noDashes('Wait — Dave sent you?')).toBe('Wait. Dave sent you?');
    expect(noDashes('Fine – go on.')).toBe('Fine, go on.');
    expect(noDashes('Fine - go on.')).toBe('Fine, go on.');
    expect(noDashes('Fine -- go on.')).toBe('Fine, go on.');
    expect(noDashes('A twenty-minute job.')).toBe('A twenty minute job.');
    expect(noDashes('Right—so you say.')).toBe('Right, so you say.');
    expect(noDashes('Plain line.')).toBe('Plain line.');
  });
  it('rejects replies that say the mechanic out loud or ask for a badge', () => {
    expect(cleanOrNull("Can't check that one, so I'll take your word for it.")).toBe(null);
    expect(cleanOrNull('That checks out. Go on.')).toBe(null);
    expect(cleanOrNull("Let's see your badge.")).toBe(null);
    expect(cleanOrNull('Show me some ID.')).toBe(null);
    expect(cleanOrNull('"Long night, huh — go on then."')).toBe('Long night, huh, go on then.');
  });
  it('a guard who lets you through never ends on a question', () => {
    expect(cleanOrNull("Marcus sent you up? Who's expecting you up there?", true)).toBe(null);
    expect(cleanOrNull("Go on up. Don't make me regret it.", true)).toBe("Go on up. Don't make me regret it.");
    expect(cleanOrNull("Who's expecting you up there?")).toBe("Who's expecting you up there?");
  });
});
