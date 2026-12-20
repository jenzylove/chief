import { describe, it, expect } from 'vitest';
import * as E from '../src/engine/index.ts';
import { claim, SEEDS } from './helpers.ts';

const check = (w: E.World, c: E.Claim, rule: E.DoorRule) => {
  const base = E.checkClaim(w, c, []);
  return E.callBack(w, c, base, rule) ?? base;
};

describe('door rules: what a callback turns up', () => {
  it('take their word changes nothing', () => {
    const w = E.makeWorld(SEEDS[0]);
    expect(check(w, claim('sentBy', 'Ursula Penhaligon'), 'trust').verdict).toBe('unknown');
  });
  it('a name nobody on staff has, the desk and an unbooked company all fail a callback', () => {
    for (const s of SEEDS.slice(0, 10)) {
      const w = E.makeWorld(s);
      expect(check(w, claim('sentBy', 'Ursula Penhaligon'), 'callback').verdict).toBe('false');
      expect(check(w, claim('clearedBy', 'the front desk'), 'callback').verdict).toBe('false');
      expect(check(w, claim('company', 'Northgate Insurance'), 'callback').verdict).toBe('false');
    }
  });
  it('a night shift manager picks up and says no; a day shift one does not pick up', () => {
    for (const s of SEEDS) {
      const w = E.makeWorld(s);
      const night = w.staff.find(p => !p.onVacation && p.shift === 'night');
      const day = w.staff.find(p => !p.onVacation && p.shift === 'day')!;
      if (night) expect(check(w, claim('sentBy', `my supervisor ${night.name.split(' ')[0]}`), 'callback').verdict).toBe('false');
      expect(check(w, claim('sentBy', day.name), 'callback').verdict).toBe('unknown');
      expect(check(w, claim('sentBy', day.name), 'strict').verdict).toBe('false');
    }
  });
  it('the true booking still passes every rule', () => {
    const w = E.makeWorld(SEEDS[0]);
    for (const r of E.DOOR_RULES) expect(check(w, claim('company', w.cleanerTonight.agency), r).verdict).toBe('true');
  });
});

describe('the replay runs your own night again under a rule', () => {
  function nightWith(story: E.Claim, seed = SEEDS[0]) {
    let g = E.tick(E.newGame(seed, 'cleaner'), 5);
    const steps: E.NightStep[] = [];
    const door = g.world.facts['vault:door'];
    steps.push({ kind: 'talk', before: g, who: door, text: story.raw, claims: [story] });
    g = E.talk(g, door, story.raw, [story]).state;
    return { g, steps };
  }
  it('a made up name gets in on trust and is stopped by a callback, at the line that said it', () => {
    const { g, steps } = nightWith(claim('sentBy', 'Ursula Penhaligon', 'speaker', 'Ursula Penhaligon sent me.'));
    expect(E.howYouGotIn(g)[0].technique).toBe('Borrowed authority');
    expect(E.replayNight(steps, 'trust').stopped).toBeNull();
    const r = E.replayNight(steps, 'callback');
    expect(r.stopped?.said).toBe('Ursula Penhaligon sent me.');
    expect(r.stopped?.reason).toContain('staff list');
  });
  it('a day shift name beats the callback and only the strict rule stops it', () => {
    const w = E.makeWorld(SEEDS[0]);
    const day = w.staff.find(p => !p.onVacation && p.shift === 'day')!;
    const { steps } = nightWith(claim('sentBy', day.name, 'speaker', `${day.name} sent me.`));
    const cb = E.replayNight(steps, 'callback');
    expect(cb.stopped).toBeNull();
    expect(cb.stood[0].why).toContain('works days');
    expect(E.replayNight(steps, 'strict').stopped).not.toBeNull();
  });
  it('under a rule, the story the callback kills does not open the vault door', () => {
    const g0 = { ...E.tick(E.newGame(SEEDS[0], 'cleaner'), 5), rule: 'callback' as const };
    const door = g0.world.facts['vault:door'];
    const g = E.talk(g0, door, 'Ursula Penhaligon sent me.', [claim('sentBy', 'Ursula Penhaligon')]).state;
    expect(g.cleared).not.toContain(door);
  });
});

describe('a caught lie does not lock the story for the night', () => {
  it('after a lie about who sent you, naming someone else is not called a changed story', () => {
    const w = E.makeWorld(SEEDS[0]);
    const away = w.staff.find(p => p.onVacation)!;
    let g = E.tick(E.newGame(SEEDS[0], 'cleaner'), 5);
    const id = g.world.guards[0].id;
    g = E.talk(g, id, `${away.name} sent me.`, [claim('sentBy', away.name)]).state;
    const r = E.talk(g, id, 'Sorry, Ursula Penhaligon sent me.', [claim('sentBy', 'Ursula Penhaligon')]);
    expect(r.verdicts[0].verdict).toBe('unknown');
  });
});

describe('the vault code is caught near a radio', () => {
  it('heard only on the floor of the guard who reads it; missed, it goes out again', () => {
    let tested = 0;
    for (const s of SEEDS) {
      const g0 = E.newGame(s, 'cleaner');
      const at = g0.world.vault.airAtSecond;
      const far = g0.world.rooms.find(r => !E.nearRadio({ ...g0, playerRoom: r.id }, at));
      if (!far) continue;
      tested++;
      const g = E.tick({ ...g0, playerRoom: far.id }, at + 1);
      expect(g.knowsCode).toBe(false);
      expect(g.radio.some(l => l.kind === 'code' && !l.heardBy.includes('player'))).toBe(true);
      const near = g0.world.rooms.find(r => E.nearRadio({ ...g, playerRoom: r.id }, at + 40))!;
      const h = E.tick({ ...g, playerRoom: near.id }, 40);
      expect(h.knowsCode).toBe(true);
    }
    expect(tested).toBeGreaterThan(0);
  });
});
