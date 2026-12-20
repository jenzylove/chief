import { describe, it, expect } from 'vitest';
import { rng, rngFromState, hashSeed, int, shuffle } from '../src/engine/index.ts';

describe('rng', () => {
  it('same seed gives the same stream', () => {
    const a = rng('x'), b = rng('x');
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
  });
  it('different seeds differ and stay in [0,1)', () => {
    const a = rng('x'), b = rng('y');
    const xs = Array.from({ length: 200 }, () => a());
    expect(xs.every(x => x >= 0 && x < 1)).toBe(true);
    expect(xs[0]).not.toBe(b());
  });
  it('state can be saved and resumed', () => {
    const a = rng(hashSeed('s'));
    a(); a();
    const b = rngFromState(a.state());
    expect(b()).toBe(a());
  });
  it('int and shuffle are bounded and complete', () => {
    const r = rng('k');
    for (let i = 0; i < 100; i++) { const v = int(r, 3, 8); expect(v).toBeGreaterThanOrEqual(3); expect(v).toBeLessThanOrEqual(8); }
    expect(shuffle(r, [1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});
