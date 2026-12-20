// Glue between the pure engine and the model server. One player turn:
// extract claims (Nexus Auto) -> code checks each claim -> code scores the turn (easy or sharp)
// -> code updates suspicion -> the guard voices a line -> the claim goes out on the radio.
import * as E from '../engine/index.ts';
import { CostMeter } from './cost.ts';

export const session = Math.random().toString(36).slice(2);
export const meter = new CostMeter();

async function post(path: string, body: unknown): Promise<any> {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session, ...(body as object) }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The radio is down. Try again.');
  return j;
}

export function knownNames(w: E.World): string[] {
  return [...w.staff.map(p => p.name), ...w.guards.map(g => `Unit ${g.unit}`), w.cleanerTonight.agency];
}

let claimSeq = 0;
export interface TurnResult {
  reply: string; tier: E.Tier; why: string[]; model: string; ms: number;
  verdicts: { claim: E.Claim; verdict: E.Verdict; reason: string }[];
  injection: boolean;
}

export async function playerTurn(g: E.GameState, guardId: string, line: string): Promise<{ g: E.GameState; r: TurnResult }> {
  const guard = g.world.guards.find(x => x.id === guardId)!;
  const injection = E.detectInjection(line);

  // 1. Parse (model), 2. check (code)
  const ex = await post('/api/extract', { line, names: knownNames(g.world) });
  if (ex.t) meter.add({ kind: 'extract', ...ex.t });
  const claims: E.Claim[] = (ex.claims ?? []).map((c: any) => ({ id: `c${++claimSeq}`, type: c.type, subject: c.subject, value: c.value, raw: line, speaker: 'player' }));
  const verdicts = claims.map(c => ({ claim: c, ...E.checkClaim(g.world, c, g.radio) }));

  // 3. Route (code)
  const route = E.scoreTurn(line, claims);

  // 4. Suspicion (code)
  let sus = g.sus;
  for (const v of verdicts) sus = E.applyEvent(sus, { kind: 'claim', guard: guardId, verdict: v.verdict }, g.world);
  if (injection) sus = E.applyEvent(sus, { kind: 'injection', guard: guardId }, g.world);

  // 5. Voice (model)
  const heard = g.radio.filter(l => l.heardBy.includes(guardId)).slice(-5).map(l => l.text);
  const gv = await post('/api/guard', {
    tier: route.tier, line, injection, suspicion: sus.perGuard[guardId] ?? 0, heard,
    guard: { display: E.guardDisplayName(guard), trait: guard.trait, secret: guard.deep ? guard.secret : undefined, knows: guard.knows.map(k => `${k}: ${g.world.facts[k] ?? ''}`) },
    verdicts: verdicts.map(v => ({ claim: `${v.claim.type} ${v.claim.value}`, verdict: v.verdict, reason: v.reason })),
  });
  meter.add({ kind: route.tier === 'sharp' ? 'sharp' : 'guard', ...gv.t });

  // 6. Radio (code): the guard reports any uncheckable or false claim on air
  const newGame: E.GameState = { ...g, sus, claims: [...g.claims, ...claims] };
  const reportable = verdicts.filter(v => v.verdict !== 'true');
  if (reportable.length) {
    newGame.radio = [...g.radio, E.reportOnAir(g.world, guard, reportable.map(v => v.claim), g.t)];
  }
  return {
    g: newGame,
    r: { reply: gv.text, tier: route.tier, why: route.why, model: gv.t.model, ms: gv.t.ms, verdicts, injection },
  };
}

export async function chiefAsk(item: E.BoardItem, g: E.GameState): Promise<string> {
  const evidence = item.lineIds.map(id => g.radio.find(l => l.id === id)?.text).filter(Boolean);
  const r = await post('/api/chief', { mode: 'ask', contradiction: item.contradiction, evidence });
  meter.add({ kind: 'chief', ...r.t });
  return r.text;
}

export async function chiefAnswer(item: E.BoardItem, g: E.GameState, answer: string): Promise<{ pass: boolean; reason: string; text: string }> {
  const ex = await post('/api/extract', { line: answer, names: knownNames(g.world) });
  if (ex.t) meter.add({ kind: 'extract', ...ex.t });
  const claims: E.Claim[] = (ex.claims ?? []).map((c: any) => ({ id: `c${++claimSeq}`, type: c.type, subject: c.subject, value: c.value, raw: answer, speaker: 'player' }));
  const grade = E.gradeAnswer(g.world, item, claims, g.fakes);
  const r = await post('/api/chief', { mode: 'react', contradiction: item.contradiction, answer, pass: grade.pass, reason: grade.reason });
  meter.add({ kind: 'chief', ...r.t });
  return { ...grade, text: r.text };
}
