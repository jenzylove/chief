// Seeded randomness. Every random choice in the engine comes from here,
// so the same seed always builds the same building and the same radio.

/** FNV-1a hash: turns a seed string into a 32 bit number. */
export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A mulberry32 generator whose state can be saved and restored (for game state). */
export interface Rng {
  (): number;
  /** Current internal state; feed it to rngFromState to continue the same stream. */
  state(): number;
}

export function rngFromState(state: number): Rng {
  let a = state >>> 0;
  const next = (() => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Rng;
  next.state = () => a >>> 0;
  return next;
}

/** rng(seed): a deterministic () => number in [0, 1). */
export function rng(seed: string | number): Rng {
  return rngFromState(typeof seed === 'number' ? seed >>> 0 : hashSeed(seed));
}

/** Integer in [lo, hi], both inclusive. */
export function int(r: () => number, lo: number, hi: number): number {
  return lo + Math.floor(r() * (hi - lo + 1));
}

export function pick<T>(r: () => number, arr: readonly T[]): T {
  return arr[Math.floor(r() * arr.length)];
}

export function chance(r: () => number, p: number): boolean {
  return r() < p;
}

/** Fisher-Yates on a copy. */
export function shuffle<T>(r: () => number, arr: readonly T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
