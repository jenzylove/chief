import { describe, it, expect } from 'vitest';
import { makeWorld, newSuspicion, applyEvent, buildingOf, temperScale } from '../src/engine/index.ts';
import { SEED } from './helpers.ts';

const w = makeWorld(SEED);
const g = w.guards[0];

describe('suspicion', () => {
  it('applies the deltas and is pure', () => {
    const s0 = newSuspicion(w);
    const s1 = applyEvent(s0, { kind: 'claim', guard: g.id, verdict: 'false' }, w);
    expect(s0.perGuard[g.id]).toBe(0);
    expect(s1.perGuard[g.id]).toBeCloseTo(25 * temperScale(g.temper));
    const s2 = applyEvent(s1, { kind: 'claim', guard: g.id, verdict: 'true' }, w);
    expect(s2.perGuard[g.id]).toBeCloseTo(25 * temperScale(g.temper) - 8);
    expect(applyEvent(s0, { kind: 'injection', guard: g.id }, w).perGuard[g.id]).toBe(20);
    expect(applyEvent(s0, { kind: 'seenRestricted', guard: g.id }, w).perGuard[g.id]).toBe(12);
    expect(applyEvent(s0, { kind: 'claim', guard: g.id, verdict: 'unknown' }, w).perGuard[g.id]).toBeCloseTo(6 * temperScale(g.temper));
  });
  it('clamps to 0..100 and cools 1 per 5 seconds', () => {
    let s = newSuspicion(w);
    for (let i = 0; i < 10; i++) s = applyEvent(s, { kind: 'injection', guard: g.id }, w);
    expect(s.perGuard[g.id]).toBe(100);
    s = applyEvent(s, { kind: 'quietTick', seconds: 10 }, w);
    expect(s.perGuard[g.id]).toBe(98);
    expect(applyEvent(newSuspicion(w), { kind: 'vouch', guard: g.id }, w).perGuard[g.id]).toBe(0);
  });
  it('radio contradiction hits every listed guard once', () => {
    const s = applyEvent(newSuspicion(w), { kind: 'radioContradiction', guards: [w.guards[1].id, w.guards[2].id, w.guards[1].id] }, w);
    expect(s.perGuard[w.guards[1].id]).toBe(15);
    expect(s.perGuard[w.guards[2].id]).toBe(15);
  });
  it('building is the rounded mean of the top 5', () => {
    expect(buildingOf({ a: 100, b: 90, c: 80, d: 70, e: 61, f: 99 })).toBe(Math.round((100 + 99 + 90 + 80 + 70) / 5));
  });
});
