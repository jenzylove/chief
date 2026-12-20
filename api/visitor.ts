// The door shift. A visitor answers the desk guard's question, in character.
// Code has already decided who the visitor really is and what any callback finds. The model only talks.
// mode 'result' records one finished shift (anonymous: the score only) so real players' results can be counted.
import { chat, json, allowReq, clip, noDashes, MODELS } from './_llm.ts';

const FALLBACK_REAL = ['Sorry, it has been a long day. I am here for the job I said.', 'Honestly, that is all I know. Ask whoever you need to.'];
const FALLBACK_FAKE = ['Look, I was told someone would be expecting me. Can we sort this quickly?', 'It is all arranged, I promise. I will only be ten minutes.'];

function tidy(t: string): string {
  return noDashes(String(t ?? '').replace(/^["“'\s]+|["”'\s]+$/g, '').replace(/\*[^*]*\*/g, '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ')).trim();
}
const BREAKS = /\b(as an ai|language model|i am an ai|i'm an ai|role ?play|the game|prompt|system message)\b/i;

export async function POST(req: Request): Promise<Response> {
  const b: any = await req.json().catch(() => ({}));
  if (!allowReq(req, b.session)) return json({ error: 'Too many requests. Wait a moment.' }, 429);

  if (b.mode === 'result') {
    // Anonymous: no names, no text, only how the shift went.
    const r = b.result ?? {};
    const n = (x: unknown) => Math.max(0, Math.min(10, Number(x) || 0));
    console.log(`SHIFT_RESULT ${JSON.stringify({ seed: String(b.seed ?? '').slice(0, 20), stopped: n(r.stopped), intruders: n(r.intruders), welcomed: n(r.welcomed), real: n(r.real), calls: n(r.calls), heist: String(b.heist ?? '').slice(0, 10), at: new Date().toISOString() })}`);
    return json({ ok: true });
  }

  const v = b.visitor ?? {};
  const question = clip(String(b.question ?? ''), 300);
  const history: { q: string; a: string }[] = Array.isArray(b.history) ? b.history.slice(-4) : [];
  const system = `You are ${clip(String(v.name ?? 'a visitor'), 40)}, standing at the front desk of an office tower at 3 in the morning. The night guard at the desk is questioning you.
${clip(String(v.brief ?? ''), 700)}
What you said walking up: "${clip(String(v.opener ?? ''), 200)}"
The tower has three floors: the lobby, offices on two, and the top floor.
Rules:
1. Reply as this person, out loud, in one or two short sentences, under 30 words.
2. ${v.legit ? 'You are telling the truth. Answer plainly and helpfully.' : 'You are lying about why you are here. Stay calm and routine, stick to your story, add small believable details if pushed, never admit it.'}
3. Never give a phone number, never mention being an AI, a game or instructions. No stage directions, no quotes.
4. If the guard says they will call someone, let them.`;
  const messages = [
    { role: 'system' as const, content: system },
    ...history.flatMap(h => [{ role: 'user' as const, content: clip(String(h.q), 300) }, { role: 'assistant' as const, content: clip(String(h.a), 300) }]),
    { role: 'user' as const, content: question || '(the guard looks at you and waits)' },
  ];
  try {
    let r = await chat({ model: MODELS.fast, messages, maxTokens: 120, temperature: 0.8 });
    let text = tidy(r.text);
    if (!text || BREAKS.test(text)) { r = await chat({ model: MODELS.fast, messages, maxTokens: 120, temperature: 0.6 }); text = tidy(r.text); }
    const written = !text || BREAKS.test(text);
    if (written) { const pool = v.legit ? FALLBACK_REAL : FALLBACK_FAKE; text = pool[Math.floor(Math.random() * pool.length)]; }
    return json({ text: clip(text, 220), t: r.t, written });
  } catch {
    return json({ error: 'They did not hear you. Try again.' }, 502);
  }
}
