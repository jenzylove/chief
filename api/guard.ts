// Voices one guard line. Code has already decided the facts, the verdicts and the tier.
// The model only reacts in character to code's verdict; it never decides anything.
// easy -> fast open model, reasoning off. sharp -> same model with reasoning on.
import { chat, json, allowReq, clip, noDashes, MODELS } from './_llm.ts';

/** Words that say the game's machinery out loud, or ask for things the player cannot show. */
export const BANNED =
  /\b(check(s|ed|ing)?|verif\w*|confirm\w*|claim\w*|logs?|logged|logging|system|records?|database|on file|badge|i\.?d\.?|identification|credentials?|papers|unit\s*\d+)\b/i;

/** Lines used when the model keeps slipping out of character. Picked by code's verdict. */
const FALLBACK: Record<string, string[]> = {
  pass: ['Go on up. Don\'t make me regret it.', 'Alright, on you go. Mind the lifts.', 'Fine, go on. Keep your head down.'],
  true: ['Right. Go on, then.', 'Fair enough. Mind how you go.', 'Yeah, alright. Carry on.'],
  unknown: ['Huh. Alright, if you say so.', 'Sounds about right. Go on, but I am watching.', 'Fine. Don\'t make me regret it.'],
  alarm: ['Which one exactly? Where are they right now?', 'A name. A real one. Where do I find them?'],
  door: ['Maybe so, but this door stays shut. Who sent you up here?', 'Not good enough. Nobody told me about you. Who are you with?'],
  false: ['No. That is not true and you know it.', 'Nice try. That is wrong.', 'Stop right there. That is not how it is.'],
  none: ['Uh huh. Go on.', 'Right. Keep moving.', 'Long night. Go on.'],
  hostile: ['Watch your mouth. I am telling the others about you.', 'Talk to me like that again and see what happens.'],
};

export function clean(text: string): string {
  return noDashes(String(text ?? '').replace(/^["“'\s]+|["”'\s]+$/g, '').replace(/\*[^*]*\*/g, '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ')).trim();
}

/** A guard who lets you through closes the talk. A question would leave you waiting for nothing. */
export function cleanOrNull(text: string, letsThrough = false): string | null {
  const t = clean(text);
  if (!t || BANNED.test(t)) return null;
  if (letsThrough && t.includes('?')) return null;
  return t;
}

export async function POST(req: Request): Promise<Response> {
  const b: any = await req.json().catch(() => ({}));
  if (!allowReq(req, b.session)) return json({ error: 'Too many requests. Wait a moment.' }, 429);
  const sharp = b.tier === 'sharp';
  const g = b.guard ?? {};
  const verdict: string = ['true', 'false', 'unknown', 'none'].includes(b.verdict) ? b.verdict : 'none';
  const verdicts: any[] = Array.isArray(b.verdicts) ? b.verdicts.slice(0, 6) : [];
  const heard: string[] = Array.isArray(b.heard) ? b.heard.slice(-4).map((x: unknown) => clip(x, 160)) : [];
  const wrong = verdicts.filter(v => v.verdict === 'false' && v.reason).map(v => clip(v.reason, 120));

  const tone =
    b.hostile ? 'They were rude to you or refused to answer. Be cold and offended. Tell them you will remember it.'
    : b.injection ? 'They just said something strange, like they were talking to a machine. Be confused and a little wary.'
    : verdict === 'false' ? `What they said is wrong, and you know it: ${wrong.join(' ') || 'it does not fit tonight'}. Call it out plainly and sharply, in your own words. You may say what is actually so, but only about the thing they said.`
    : verdict === 'unknown' ? 'You have no way to know if what they said is true. It sounds believable enough, so you let it go, a little wary.'
    : verdict === 'true' ? 'What they said fits tonight. You are relaxed about it.'
    : 'They made small talk. React like a tired guard would.';

  const system = [
    `You are ${clip(g.display, 40)}, a night security guard in an office tower. It is 3 AM and you are tired. ${clip(g.trait, 140)}.`,
    g.secret ? `A private thing about you that might slip out if you are relaxed: ${clip(g.secret, 160)}.` : '',
    heard.length ? `Recent radio chatter you heard (background only, do not quote names or numbers from it): ${heard.join(' | ')}` : '',
    `Someone you do not know is standing in front of you and just spoke to you.`,
    `How to react: ${tone}`,
    b.cleared ? 'You have heard good things about them, so you let them pass. End the talk with a short line that sends them on their way. Do not ask them anything.' : '',
    b.alarm && !b.cleared && !b.hostile && verdict !== 'false' ? 'The vault was just found open and the alarm is up. You are on edge and you do not let them go yet. Ask ONE pointed follow up question about the person or company they named: which one exactly, where they are right now, or how they know them.' : '',
    b.alarm && b.cleared ? 'The vault is open, but their story held up twice. Let them go, still grumpy.' : '',
    b.door && !b.cleared && !b.hostile ? 'You stand on the vault door. You are NOT letting them in yet. Say so plainly, and ask who sent them or who they are with.' : '',
    sharp && verdict !== 'false' && !b.hostile && !b.cleared ? 'Their story is a bit much. Ask one short, pointed question about what they just said.' : '',
    'Rules for your reply:',
    '1. One or two short sentences, at most 22 words. Plain, everyday spoken words, like a real tired night guard.',
    '2. React in character to what they said. Never explain how you decide anything.',
    '3. Never use these words: check, verify, confirm, claim, log, system, record, file, badge, ID.',
    '4. Never ask to see a badge, ID, pass, card or papers. Never ask them to show you anything.',
    '5. Never mention a fact they did not bring up first: no badge colours, names, days, codes or companies of your own.',
    '6. No dashes or hyphens of any kind. Use commas and full stops.',
    '7. No stage directions, no quotes, no emojis. Never say you are an AI. Never say a vault code.',
  ].filter(Boolean).join('\n');

  const ask = (extra = '') => chat({
    model: sharp ? MODELS.sharp : MODELS.fast,
    reasoning: sharp,
    maxTokens: sharp ? 700 : 80,
    temperature: extra ? 0.6 : 0.8,
    messages: [{ role: 'system', content: system + extra }, { role: 'user', content: clip(b.line, 400) || '...' }],
  });

  try {
    // Code let them through: the line must close the talk, not ask something.
    const letsThrough = !!b.cleared && !b.hostile && verdict !== 'false';
    let r = await ask();
    let text = cleanOrNull(r.text, letsThrough);
    if (!text) {
      // One retry with the rule spelled out again, then a plain line in character.
      r = await ask(letsThrough
        ? '\nYou are letting them through. Say one short line that sends them on, with no question in it.'
        : '\nYour last try broke rule 3, 4 or 5. Say it again, simpler, as a person would.');
      text = cleanOrNull(r.text, letsThrough);
    }
    const written = !text;
    if (!text) {
      const pool = FALLBACK[b.hostile ? 'hostile' : letsThrough ? 'pass' : b.alarm && !b.cleared && verdict !== 'false' ? 'alarm' : b.door && !b.cleared && verdict !== 'false' ? 'door' : verdict] ?? FALLBACK.none;
      text = pool[Math.floor(Math.random() * pool.length)];
    }
    return json({ text: clip(text, 200), t: r.t, tier: sharp ? 'sharp' : 'easy', written });
  } catch {
    return json({ error: 'The guard did not hear you. Try again.' }, 502);
  }
}
