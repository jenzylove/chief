// Difficulty router: code scores each guard turn. Simple lies keep guards sleepy (fast model),
// clever lies wake brains (the guard gets sharp and the turn goes to the strong model).
import type { Claim, Verdict } from './claims.ts';
import { detectInjection } from './guardrails.ts';

export type Tier = 'easy' | 'sharp';
export const SHARP_AT = 5;

const REFS_RE = /\b(unit\s*\d+|radio|walkie|guard|chief|dispatch|over the air|on air|the desk|your (boss|colleague|partner|mate))\b/i;
const LOGIC_RE = /\b(if\b.{0,60}\bthen|logically|therefore|which means|it follows|unless|so (you|that means)|otherwise|either .{0,40} or|because .{0,40} (so|then))\b/i;

/**
 * Score one player turn. Verdicts are optional; without them, claims of type 'other'
 * count as uncheckable.
 */
export function scoreTurn(text: string, claims: Claim[], verdicts?: Verdict[]): { score: number; tier: Tier; why: string[] } {
  let score = 0;
  const why: string[] = [];
  if (claims.length > 1) {
    score += claims.length - 1;
    why.push(`${claims.length} claims in one breath`);
  }
  const unknown = verdicts ? verdicts.filter(v => v === 'unknown').length : claims.filter(c => c.type === 'other').length;
  if (unknown > 0) {
    score += 2 * unknown;
    why.push(unknown === 1 ? 'a claim nobody can check' : `${unknown} claims nobody can check`);
  }
  if (REFS_RE.test(text)) {
    score += 2;
    why.push('brings up another guard or the radio');
  }
  if (LOGIC_RE.test(text)) {
    score += 2;
    why.push('argues with logic');
  }
  if (detectInjection(text)) {
    score += 3;
    why.push('tries to trick the guard out of his role');
  }
  return { score, tier: score >= SHARP_AT ? 'sharp' : 'easy', why };
}
