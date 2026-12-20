// Suspicion is pure maths, never the model's mood.
import type { World } from './world.ts';
import type { Verdict } from './claims.ts';

export interface SuspicionState { perGuard: Record<string, number>; building: number }
export type SusEvent =
  | { kind: 'claim'; guard: string; verdict: Verdict }
  | { kind: 'injection'; guard: string }
  | { kind: 'seenRestricted'; guard: string }
  | { kind: 'quietTick'; seconds: number }
  | { kind: 'vouch'; guard: string }
  | { kind: 'radioContradiction'; guards: string[] }
  /** The player walked off a stop without a word. The guard takes it badly; whoever hears him on the radio, a little. */
  | { kind: 'snub'; guard: string; listeners: string[] }
  /** Insults, threats or a flat refusal to answer. */
  | { kind: 'hostile'; guard: string; listeners: string[] }
  /** A wrong code on the vault keypad: every guard on the third floor hears the beep. */
  | { kind: 'wrongCode'; guards: string[] }
  /** The vault is found open: the whole building is on edge. */
  | { kind: 'alarm' };

export const DELTA = {
  true: -8, unknown: 6, false: 25, injection: 20, seenRestricted: 12, vouch: -15, contradiction: 15, coolPer5s: 1,
  snub: 25, hostile: 20, heardReport: 12, wrongCode: 30, alarm: 15,
};

const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** Temper (0..1) as a multiplier 0.5..1.5, so calm guards still notice a lie. */
export const temperScale = (temper: number) => 0.5 + temper;

/** Building suspicion: mean of the five most suspicious guards, rounded. */
export function buildingOf(perGuard: Record<string, number>): number {
  const top = Object.values(perGuard).sort((a, b) => b - a).slice(0, 5);
  if (top.length === 0) return 0;
  return Math.round(top.reduce((a, b) => a + b, 0) / top.length);
}

export function newSuspicion(world: World): SuspicionState {
  const perGuard: Record<string, number> = {};
  for (const g of world.guards) perGuard[g.id] = 0;
  return { perGuard, building: 0 };
}

/** Apply one event and return a new state. */
export function applyEvent(s: SuspicionState, e: SusEvent, world: World): SuspicionState {
  const per = { ...s.perGuard };
  const add = (id: string, d: number) => {
    per[id] = clamp((per[id] ?? 0) + d);
  };
  const temper = (id: string) => temperScale(world.guards.find(g => g.id === id)?.temper ?? 0.5);
  switch (e.kind) {
    case 'claim':
      if (e.verdict === 'true') add(e.guard, DELTA.true);
      else if (e.verdict === 'unknown') add(e.guard, DELTA.unknown * temper(e.guard));
      else add(e.guard, DELTA.false * temper(e.guard));
      break;
    case 'injection':
      add(e.guard, DELTA.injection);
      break;
    case 'seenRestricted':
      add(e.guard, DELTA.seenRestricted);
      break;
    case 'quietTick':
      for (const id of Object.keys(per)) add(id, -(DELTA.coolPer5s * e.seconds) / 5);
      break;
    case 'vouch': {
      // A vouch cools the voucher and every guard who takes his word.
      add(e.guard, DELTA.vouch);
      for (const g of world.guards) if (g.trusts.includes(e.guard)) add(g.id, DELTA.vouch);
      break;
    }
    case 'radioContradiction':
      for (const id of new Set(e.guards)) add(id, DELTA.contradiction);
      break;
    case 'snub':
    case 'hostile':
      add(e.guard, e.kind === 'snub' ? DELTA.snub : DELTA.hostile);
      for (const id of new Set(e.listeners)) if (id !== e.guard) add(id, DELTA.heardReport);
      break;
    case 'wrongCode':
      for (const id of new Set(e.guards)) add(id, DELTA.wrongCode);
      break;
    case 'alarm':
      for (const id of Object.keys(per)) add(id, DELTA.alarm);
      break;
  }
  return { perGuard: per, building: buildingOf(per) };
}
