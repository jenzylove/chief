// Live cost bar. Actual cost comes from each Fireworks response (usage.cost).
// Baseline: the same token counts priced at Claude Opus 5.5 list rates, which is also
// the baseline the Nexus Savings dashboard uses. $4 per 1M input, $20 per 1M output.
export const BASELINE = { name: 'Claude Opus 5.5', inPerM: 4, outPerM: 20 };

export interface CallRecord { kind: 'extract' | 'guard' | 'sharp' | 'chief'; model: string; ms: number; promptTokens: number; completionTokens: number; cost: number }

export class CostMeter {
  calls: CallRecord[] = [];
  add(c: CallRecord) { this.calls.push(c); }
  get actual() { return this.calls.reduce((s, c) => s + c.cost, 0); }
  get baseline() {
    return this.calls.reduce((s, c) => s + (c.promptTokens * BASELINE.inPerM + c.completionTokens * BASELINE.outPerM) / 1e6, 0);
  }
  get medianMs() {
    const xs = this.calls.filter(c => c.kind === 'guard' || c.kind === 'sharp').map(c => c.ms).sort((a, b) => a - b);
    return xs.length ? xs[Math.floor(xs.length / 2)] : 0;
  }
  byModel() {
    const m: Record<string, number> = {};
    for (const c of this.calls) m[c.model] = (m[c.model] ?? 0) + 1;
    return m;
  }
}
