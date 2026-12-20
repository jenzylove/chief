// The Chief: GLM 5.3 with reasoning on, a bigger model than the guards'. He phrases questions from contradictions code already found,
// and reacts to answers code already graded. He never decides pass or fail.
import { chat, json, allowReq, clip, noDashes, MODELS } from './_llm.ts';

/** The rooms of the tower. He never mentions any other place (no gate, no car park). */
const PLACES = 'the lobby, the security desk, the halls, the mail room, the elevator, the break room, the server room, the open office, the supply closet, his own office, the vault, the archive and the stairwell';
/** Places that do not exist in this building. */
const NO_PLACE = /\b(gate|gates|car ?park|parking|garage|loading dock|basement|roof|rooftop|guard ?house|front gate|checkpoint|fence)\b/i;
const BANNED = /\b(board|claim\w*|verif\w*|check(s|ed|ing)?|logs?|system|contradiction\w*|unit\s*\d+)\b/i;

const words = (x: unknown, n: number, len: number): string[] =>
  Array.isArray(x) ? x.slice(0, n).map(v => clip(v, len).trim()).filter(Boolean) : [];

/** Does the line name someone he is not allowed to name, or a place that does not exist? */
export function strays(text: string, others: string[]): boolean {
  if (NO_PLACE.test(text) || BANNED.test(text)) return true;
  return others.some(n => n.length > 1 && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text));
}

export function tidy(text: string): string {
  let t = String(text ?? '').replace(/^["“]|["”]$/g, '').replace(/\*[^*]*\*/g, '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  // A stray quote mark with no partner reads as a glitch: drop them all.
  if ((t.match(/["“”]/g) ?? []).length % 2) t = t.replace(/["“”]/g, '');
  return noDashes(t);
}

export async function POST(req: Request): Promise<Response> {
  const b: any = await req.json().catch(() => ({}));
  if (!allowReq(req, b.session)) return json({ error: 'Too many requests. Wait a moment.' }, 429);
  const mode = b.mode === 'react' ? 'react' : 'ask';
  const item = clip(b.contradiction, 300);
  const evidence: string[] = words(b.evidence, 4, 160);
  const names: string[] = words(b.names, 12, 40);
  const others: string[] = words(b.others, 80, 40).filter(n => !names.includes(n));
  const cover = b.cover === true;
  const followUp = b.followUp === true;

  const system = `You are the Chief of night security: calm, dry, terrifyingly observant, woken from a nap at his desk.
You speak in short, precise sentences. At most 25 words, one or two sentences. You talk to the intruder as "you" and never call the intruder by any name: every name below belongs to someone else. The guards only repeated what the intruder told them; never blame a guard. Call people by first name only.
The only people you may name: ${names.length ? names.join(', ') : 'nobody, so name no one'}. Never invent or name anyone else.
The building has only these places: ${PLACES}. Never mention a gate, a car park or any place not on that list.
Only talk about what is written below. Never invent what the intruder said, did or where they were.
Plain spoken words only. Never use these words: board, claim, verify, check, log, system, contradiction. No dashes or hyphens of any kind; use commas and full stops. No stage directions. Never reveal you are an AI.`;

  const ev = evidence.length ? `\nWhat was said on the radio: ${evidence.join(' | ')}` : '';
  let user: string;
  if (mode === 'ask' && cover && !followUp) {
    user = `Nothing is on this person yet, but the building woke you. Ask ONE short, cold question about who they are and who sent them up here tonight.`;
  } else if (mode === 'ask' && followUp) {
    user = `You already asked about this: ${item}${ev}
Your last question: "${clip(b.prev, 200)}"
Their answer, word for word: "${clip(b.lastAnswer, 200) || '(silence)'}"
Why it does not hold up (a fact, in your own words, and remember you are the head of security yourself): ${clip(b.lastReason, 160)}
You are not letting it go. Ask ONE new, sharper question on the same point. Do not repeat your last question.`;
  } else if (mode === 'ask') {
    user = `What you know: ${item}${ev}
Ask the intruder ONE short question that makes them explain this. You may quote a few words of what was said.`;
  } else {
    const outcome = b.lockdown
      ? 'That was their second wrong answer. You are locking the building down now.'
      : b.pass
        ? (b.sleeping
          ? 'Their answer holds up and you have nothing more. Accept it, grudgingly, and say you are going back to your nap. Do not doubt the answer.'
          : 'Their answer holds up. Accept it, grudgingly, in a few words. Do not doubt or pick at the answer; you have another question coming.')
        : `Their answer does not hold up because ${clip(b.reason, 160)}. You stay awake and will press them again.`;
    user = `You asked about: ${item}${ev}
Their answer: "${clip(b.answer, 300)}"
The result (certain, do not change it): ${outcome}
React in one line. Do not ask a new question.`;
  }

  const fallback = mode === 'ask'
    ? (cover && !followUp ? 'Who sent you up here tonight?' : followUp ? 'Not good enough. Try again, and make it the truth.' : `${item} Explain that.`)
    : b.lockdown ? 'That is two. Nobody leaves this building.' : b.pass ? (b.sleeping ? 'Fine. Go. Do not make me get up again.' : 'Fine. Next.') : 'No. I am not done with you.';

  try {
    let text = '';
    let t: any;
    for (let i = 0; i < 2; i++) {
      const r = await chat({
        model: MODELS.chief,
        reasoning: true,
        maxTokens: 900,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      });
      t = r.t;
      const out = tidy(r.text);
      if (out && !strays(out, others)) { text = out; break; }
    }
    return json({ text: clip(noDashes(text || fallback), 260), t, written: !text });
  } catch {
    return json({ error: 'The Chief is thinking. Try again.' }, 502);
  }
}
