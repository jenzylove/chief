// Glue between the pure engine and the model server.
// The model only parses words into claims and voices lines. Code checks, scores, routes and decides.
import * as E from '../engine/index.ts';
import { CostMeter } from './cost.ts';

export const session = Math.random().toString(36).slice(2);
export const meter = new CostMeter();

/** The model that read each claim off your words, and how long it took. Keyed by claim id. */
export interface Tag { model: string; ms: number; /** The whole turn: reading your words plus the reply. */ total?: number }
export const claimTags = new Map<string, Tag>();

/** Everything the player said tonight, with the exact state it was said in, for the door rule replay. */
export const nightLog: E.NightStep[] = [];
export function resetNight() { nightLog.length = 0; }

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
  return (ex.claims ?? []).map((c: any) => {
    const id = `c${++claimSeq}`;
    if (ex.t?.model) claimTags.set(id, { model: ex.t.model, ms: ex.t.ms });
    return { id, type: c.type, subject: String(c.subject ?? ''), value: String(c.value ?? ''), raw: line, speaker };
  });
}

export interface TurnResult {
  reply: string; tier: E.Tier; why: string[]; model: string; ms: number; total: number;
  verdicts: E.TalkResult['verdicts'];
  injection: boolean;
}

/** One player line to one guard. */
export async function playerTurn(g: E.GameState, guardId: string, line: string): Promise<{ g: E.GameState; r: TurnResult }> {
  const guard = E.getGuard(g.world, guardId)!;
  const t0 = Date.now();
  const claims = await extract(g, line, 'player');
  const res = E.talk(g, guardId, line, claims);           // code: check, score, suspicion, radio report
  nightLog.push({ kind: 'talk', before: g, who: guardId, text: line, claims });
  const heard = g.radio.filter(l => (l.heardBy.includes(guardId) || l.from === guardId) && l.kind !== 'code').slice(-5).map(l => l.text);
  // Code's verdict steers the tone. A lie this guard has no way to spot feels like an unknown to him.
  const felt = res.verdicts.map(v => (v.verdict === 'false' && v.factKey && !v.factKey.startsWith('radio:') && !guard.knows.includes(v.factKey) ? 'unknown' : v.verdict));
  const verdict = felt.includes('false') ? 'false' : felt.includes('unknown') ? 'unknown' : felt.length ? 'true' : 'none';
  const gv = await post('/api/guard', {
    tier: res.turn.tier, line, injection: res.injection, hostile: res.hostile, suspicion: Math.round(res.state.sus.perGuard[guardId] ?? 0), heard,
    cleared: res.state.cleared.includes(guardId),
    door: guardId === g.world.facts['vault:door'] && !res.state.alarm,
    alarm: res.state.alarm,
    verdict,
    guard: { display: guard.name, trait: `${guard.woman ? 'a woman, ' : 'a man, '}${guard.trait}`, secret: guard.deep ? guard.secret : undefined },
    verdicts: res.verdicts.map((v, i) => ({ said: v.claim.value, verdict: felt[i], reason: felt[i] === 'false' ? v.reason : '' })),
  });
  meter.add({ kind: res.turn.tier === 'sharp' ? 'sharp' : 'guard', ...gv.t });
  return {
    g: res.state,
    r: { reply: gv.text, tier: res.turn.tier, why: res.turn.why, model: gv.written ? 'written' : gv.t.model, ms: gv.t.ms, total: Date.now() - t0, verdicts: res.verdicts, injection: res.injection },
  };
}

/** A fake radio call in another unit's voice. */
export async function fakeCall(g: E.GameState, asUnit: string, text: string) {
  const claims = await extract(g, text, asUnit);
  const r = E.sendFake(g, asUnit, text, claims);
  if (r.ok) nightLog.push({ kind: 'fake', before: g, who: asUnit, text, claims });
  return r;
}

/**
 * Who the Chief may name about this item: the people in its text and its radio lines, first names only.
 * `others` is everyone else in the building, so the server can refuse a line that names them.
 */
export function chiefNames(g: E.GameState, item: E.BoardItem, answer = ''): { names: string[]; others: string[]; evidence: string[] } {
  const evidence = item.lineIds.map(id => g.radio.find(l => l.id === id)?.text).filter((x): x is string => !!x);
  // People in the question, its radio lines, and anyone the player just named.
  const text = [item.contradiction, ...evidence, answer].join(' ');
  const w = g.world;
  const people = [
    ...w.guards.map(x => x.name),
    ...w.staff.flatMap(p => [p.name.split(' ')[0], p.name.split(' ').slice(-1)[0]]),
    w.cleanerTonight.name.split(' ')[0],
    'Agnes', 'Marcus', 'Sam', 'Jordan',
  ];
  const all = [...new Set(people)];
  const names = all.filter(n => new RegExp(`\\b${n}\\b`).test(text));
  return { names, others: all.filter(n => !names.includes(n)), evidence };
}

/** The Chief phrases his question about the current board item. Pass his last question when he is pressing again. */
export async function chiefAsk(g: E.GameState, prev = ''): Promise<string> {
  const item = E.currentQuestion(g);
  if (!item) return '';
  const { names, others, evidence } = chiefNames(g, item);
  const r = await post('/api/chief', {
    mode: 'ask', contradiction: item.contradiction, evidence, names, others,
    cover: !!item.factKey?.startsWith('cover:'),
    followUp: (item.tries ?? 0) > 0, lastReason: item.lastReason ?? '', lastAnswer: item.lastAnswer ?? '', prev,
  });
  meter.add({ kind: 'chief', ...r.t, ...(r.written ? { model: 'written' } : {}) });
  return r.text;
}

/**
 * The player answers. Code grades it; the Chief only reacts to the grade.
 * Result: pass, sleeping (he went back to sleep), lockdown (second miss, run over); otherwise he is still awake and asks again.
 */
export async function chiefAnswer(g: E.GameState, answer: string): Promise<E.ChiefAnswer & { text: string }> {
  const item = E.currentQuestion(g);
  const claims = answer.trim() ? await extract(g, answer, 'player') : [];
  const res = E.answerChief(g, claims);
  let text = '';
  if (item) {
    const { names, others, evidence } = chiefNames(g, item, answer);
    const r = await post('/api/chief', {
      mode: 'react', contradiction: item.contradiction, evidence, names, others,
      answer: answer || '(silence)', pass: res.pass, reason: res.reason, sleeping: res.sleeping, lockdown: res.lockdown,
    });
    meter.add({ kind: 'chief', ...r.t, ...(r.written ? { model: 'written' } : {}) });
    text = r.text;
  }
  return { ...res, text };
}
