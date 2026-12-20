import { describe, it, expect } from 'vitest';
import * as E from '../src/engine/index.ts';
import { SEEDS } from './helpers.ts';

describe('the door shift', () => {
  it('six visitors every night, at least two real and two lying, the same for everyone on a seed', () => {
    for (const s of SEEDS) {
      const w = E.makeWorld(s);
      const a = E.makeShift(w), b = E.makeShift(w);
      expect(a.map(v => v.id)).toEqual(b.map(v => v.id));
      expect(a).toHaveLength(6);
      expect(a.filter(v => v.legit).length).toBeGreaterThanOrEqual(2);
      expect(a.filter(v => !v.legit).length).toBeGreaterThanOrEqual(2);
      for (const v of a) { expect(E.findPerson(w, v.name)).toBeUndefined(); expect(v.opener).not.toMatch(/[\u2013\u2014]/); }
    }
  });
  it('a call never says yes to a liar', () => {
    for (const s of SEEDS) {
      const w = E.makeWorld(s);
      for (const v of E.makeShift(w)) if (!v.legit) expect(E.deskCall(w, v).answer).not.toBe('yes');
    }
  });
  it('the hard pair: a real visitor and a liar who both name a day manager get the same answer on the phone', () => {
    for (const s of SEEDS) {
      const w = E.makeWorld(s);
      const sh = E.makeShift(w);
      const real = sh.find(v => v.id === 'dayreal'), fake = sh.find(v => v.id === 'dayfake');
      if (!real || !fake) continue;
      expect(E.deskCall(w, real).answer).toBe('no answer');
      expect(E.deskCall(w, fake).answer).toBe('no answer');
    }
  });
  it('scores what you decided', () => {
    const w = E.makeWorld(SEEDS[0]);
    const sh = E.makeShift(w);
    const all = sh.map(v => ({ id: v.id, letIn: true, called: false }));
    const sc = E.scoreShift(sh, all);
    expect(sc.welcomed).toBe(sc.real);
    expect(sc.stopped).toBe(0);
    expect(sc.breaches).toHaveLength(sc.intruders);
    const careful = sh.map(v => ({ id: v.id, letIn: E.deskCall(w, v).answer === 'yes', called: true }));
    expect(E.scoreShift(sh, careful).stopped).toBe(sc.intruders);
  });
});
