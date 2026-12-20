import type { Claim, ClaimType } from '../src/engine/index.ts';
let n = 0;
export function claim(type: ClaimType, value: string, subject = 'speaker', raw?: string): Claim {
  return { id: `t${++n}`, type, subject, value, raw: raw ?? `${subject} ${type} ${value}`, speaker: 'player' };
}
export const SEED = '2026-12-20';
/** 20 daily seeds plus 10 odd ones. */
export const SEEDS = [
  ...Array.from({ length: 20 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 10 }, (_, i) => `custom-${i}`),
];
