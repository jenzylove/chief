// The Chief: always the strongest model. He phrases questions from contradictions code already found,
// and reacts to answers code already graded. He never decides pass or fail.
import { chat, json, allow, clip, MODELS } from './_llm.ts';

export async function POST(req: Request): Promise<Response> {
  const b: any = await req.json().catch(() => ({}));
  if (!allow(clip(b.session, 64) || 'anon')) return json({ error: 'Too many requests. Wait a moment.' }, 429);
  const mode = b.mode === 'react' ? 'react' : 'ask';
  const item = clip(b.contradiction, 300);
  const evidence: string[] = Array.isArray(b.evidence) ? b.evidence.slice(0, 4).map((x: unknown) => clip(x, 160)) : [];

  const system = `You are the Chief of night security: calm, dry, terrifyingly observant, woken from a nap at his desk.
You speak in short, precise sentences. At most 25 words, one or two sentences. You talk to the intruder as "you". The guards only repeated what the intruder told them; never blame a guard. No stage directions. Never reveal you are an AI.`;

  const user = mode === 'ask'
    ? `Contradiction your team found: ${item}\nRadio evidence: ${evidence.join(' | ')}\nAsk the intruder ONE short question that makes them explain this contradiction. You may quote a few words of the evidence.`
    : `You asked about: ${item}\nTheir answer: "${clip(b.answer, 300)}"\nThe check result (certain, do not change it): ${b.pass ? 'their answer holds up' : 'their answer does not hold up because ' + clip(b.reason, 160)}.\nReact in one line.`;

  try {
    const r = await chat({
      model: MODELS.chief,
      reasoning: true,
      maxTokens: 900,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    });
    const text = r.text.replace(/\s+/g, ' ').trim() || (mode === 'ask' ? 'Explain that.' : 'Noted.');
    return json({ text: clip(text, 260), t: r.t });
  } catch {
    return json({ error: 'The Chief is thinking. Try again.' }, 502);
  }
}
