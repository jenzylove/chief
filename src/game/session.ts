// Glue between the pure engine and the model server.
// The model only parses words into claims and voices lines. Code checks, scores, routes and decides.
import * as E from '../engine/index.ts';
import { CostMeter } from './cost.ts';

export const session = Math.random().toString(36).slice(2);
export const meter = new CostMeter();

async function post(path: string, body: unknown): Promise<any> {
  let r: Response;
  try {
    r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session, ...(body as object) }) });
  } catch {
    throw new Error('The radio is down. Try again.');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The radio is down. Try again.');
  return j;
}

export function knownNames(w: E.World): string[] {
  return [...w.staff.map(p => p.name), ...w.guards.map(g => g.name), w.cleanerTonight.agency];
}

let claimSeq = 0;
async function extract(g: E.GameState, line: string, speaker: string): Promise<E.Claim[]> {
  const ex = await post('/api/extract', { line, names: knownNames(g.world) });
  if (ex.t) meter.add({ kind: 'extract', ...ex.t });
  return (ex.claims ?? []).map((c: any) => ({ id: `c${++claimSeq}`, type: c.type, subject: String(c.subject ?? ''), value: String(c.value ?? ''), raw: line, speaker }));
}

export interface TurnResult {
  reply: string; tier: E.Tier; why: string[]; model: string; ms: number;
  verdicts: E.TalkResult['verdicts'];
  injection: boolean;
}

/** One player line to one guard. */
export async function playerTurn(g: E.GameState, guardId: string, line: string): Promise<{ g: E.GameState; r: TurnResult }> {
  const guard = E.getGuard(g.world, guardId)!;
  const claims = await extract(g, line, 'player');
  const res = E.talk(g, guardId, line, claims);           // code: check, score, suspicion, radio report
  const heard = g.radio.filter(l => (l.heardBy.includes(guardId) || l.from === guardId) && l.kind !== 'code').slice(-5).map(l => l.text);
  // Code's verdict steers the tone. A lie this guard has no way to spot feels like an unknown to him.
  const felt = res.verdicts.map(v => (v.verdict === 'false' && v.factKey && !v.factKey.startsWith('radio:') && !guard.knows.includes(v.factKey) ? 'unknown' : v.verdict));
  const verdict = felt.includes('false') ? 'false' : felt.includes('unknown') ? 'unknown' : felt.length ? 'true' : 'none';
  const gv = await post('/api/guard', {
    tier: res.turn.tier, line, injection: res.injection, hostile: res.hostile, suspicion: Math.round(res.state.sus.perGuard[guardId] ?? 0), heard,
    cleared: res.state.cleared.includes(guardId),
    verdict,
    guard: { display: guard.name, trait: `${guard.woman ? 'a woman, ' : 'a man, '}${guard.trait}`, secret: guard.deep ? guard.secret : undefined },
    verdicts: res.verdicts.map((v, i) => ({ said: v.claim.value, verdict: felt[i], reason: felt[i] === 'false' ? v.reason : '' })),
  });
  meter.add({ kind: res.turn.tier === 'sharp' ? 'sharp' : 'guard', ...gv.t });
  return {
    g: res.state,
    r: { reply: gv.text, tier: res.turn.tier, why: res.turn.why, model: gv.t.model, ms: gv.t.ms, verdicts: res.verdicts, injection: res.injection },
  };
}

/** A fake radio call in another unit's voice. */
export async function fakeCall(g: E.GameState, asUnit: string, text: string) {
  const claims = await extract(g, text, asUnit);
  return E.sendFake(g, asUnit, text, claims);
}

/** The Chief phrases his question about the current board item. */
export async function chiefAsk(g: E.GameState): Promise<string> {
  const item = E.currentQuestion(g);
  if (!item) return '';
  const evidence = item.lineIds.map(id => g.radio.find(l => l.id === id)?.text).filter(Boolean);
  const r = await post('/api/chief', { mode: 'ask', contradiction: item.contradiction, evidence, cover: !!item.factKey?.startsWith('cover:') });
  meter.add({ kind: 'chief', ...r.t });
  return r.text;
}

/** The player answers. Code grades it; the Chief only reacts to the grade. */
export async function chiefAnswer(g: E.GameState, answer: string) {
  const item = E.currentQuestion(g);
  const claims = answer.trim() ? await extract(g, answer, 'player') : [];
  const res = E.answerChief(g, claims);
  let text = '';
  if (item) {
    const r = await post('/api/chief', { mode: 'react', contradiction: item.contradiction, answer: answer || '(silence)', pass: res.pass, reason: res.reason });
    meter.add({ kind: 'chief', ...r.t });
    text = r.text;
  }
  return { ...res, text };
}
