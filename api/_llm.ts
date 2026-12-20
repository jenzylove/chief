// Server side model calls through Fireworks Nexus. The key never leaves the server.
const URL = 'https://api.fireworks.ai/inference/v1/chat/completions';

export const MODELS = {
  auto: 'auto', // Nexus Auto picks the model per turn
  fast: 'accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast',
  // Sharp turns: same ultrafast model with reasoning switched on. Measured live Dec 20: 0.5 to 0.9 s, $0.0005 to $0.0009 a turn.
  // (kimi k3.1 pro ultrafast cost $0.0083 on the same turn, more than the Opus baseline, so it was dropped.)
  sharp: 'accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast',
  // The Chief: the bigger GLM 5.3 (not flash), reasoning on. Measured: 1.0 s, $0.0007 a question.
  chief: 'accounts/fireworks/routers/glm-5p3-fast',
} as const;

export interface Msg { role: 'system' | 'user' | 'assistant'; content: string }
export interface Telemetry { model: string; ms: number; promptTokens: number; completionTokens: number; cost: number }
export interface LlmResult { text: string; t: Telemetry }

export async function chat(opts: {
  model: string; messages: Msg[]; maxTokens: number; reasoning?: boolean; json?: boolean; temperature?: number;
}): Promise<LlmResult> {
  const key = process.env.FIREWORKS_API_KEY;
  if (!key) throw new Error('missing key');
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    max_tokens: opts.maxTokens,
    temperature: opts.temperature ?? 0.8,
  };
  if (!opts.reasoning) body.reasoning_effort = 'none';
  if (opts.json) body.response_format = { type: 'json_object' };

  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    const ms = Date.now() - t0;
    const served = r.headers.get('x-firerouter-served-model') || opts.model.split('/').pop() || opts.model;
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`model ${r.status}`);
    const text = String(j.choices?.[0]?.message?.content ?? '').trim();
    return {
      text,
      t: {
        model: served.replace(/^accounts\/fireworks\/(routers|models)\//, ''),
        ms,
        promptTokens: j.usage?.prompt_tokens ?? 0,
        completionTokens: j.usage?.completion_tokens ?? 0,
        cost: Number(j.usage?.cost ?? 0),
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

// Tiny per session rate limit (per server instance). Enough to stop a loop hammering the key.
const hits = new Map<string, number[]>();
export function allow(session: string, perMinute = 90): boolean {
  const now = Date.now();
  const arr = (hits.get(session) ?? []).filter(x => now - x < 60000);
  arr.push(now);
  hits.set(session, arr);
  return arr.length <= perMinute;
}

/** Per session and per network address, so a client that makes up a new session id each call is still capped. */
export function allowReq(req: Request, session: unknown): boolean {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  return allow('ip:' + ip, 150) && allow('s:' + (clip(session, 64) || 'anon'), 90);
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export function clip(s: unknown, n: number): string {
  return String(s ?? '').slice(0, n);
}

/**
 * Players never see a dash. Em and en dashes, and a hyphen with a space on either side, become a comma
 * (or a full stop when a capital letter follows). Hyphens inside words (e.g. "twenty-one") are kept as spaces.
 */
export function noDashes(text: string): string {
  return String(text ?? '')
    .replace(/\s*[\u2014\u2013\u2012\u2015]\s*(?=[A-Z])/g, '. ')
    .replace(/\s*[\u2014\u2013\u2012\u2015]+\s*/g, ', ')
    .replace(/\s+-{1,3}\s*(?=[A-Z])/g, '. ')
    .replace(/\s*-{2,3}\s*/g, ', ')
    .replace(/\s+-\s+/g, ', ')
    .replace(/(\w)-(?=\w)/g, '$1 ')
    .replace(/\s+-|-\s+/g, ', ')
    .replace(/,\s*([.,!?])/g, '$1')
    .replace(/\.\s*\./g, '.')
    .replace(/^[,.\s]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
