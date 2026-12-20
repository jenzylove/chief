// Procedural Web Audio heist score. Swung spy jazz in D minor, 104 BPM. No audio files.
//
// The band: plucked upright bass walking an 8 bar minor turnaround, brushes and ride with swing,
// a feathered kick and rim on 2 and 4, Rhodes stabs on the off-beats, a muted trumpet motif every
// 16 bars, and a tremolo string pad at high tension. All notes go through a look-ahead scheduler.
export type StingKind = "briefing" | "code" | "stop" | "vault" | "wake" | "win" | "caught";

export const BPM = 104;
const BEAT = 60 / BPM;
const SWING = 0.64; // where the swung "and" lands inside a beat
const FORM_BARS = 8;
const LOOKAHEAD = 0.12;
const TICK_MS = 25;
const MASTER_VOLUME = 0.9;

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);

// Comp slots are swung eighths: slot k sits on beat floor(k/2), offbeat when k is odd.
interface FormBar { bass: number[]; chords: number[][]; comp: number[][] }

const DM6 = [53, 57, 59, 62]; // F A B D
const GM9 = [58, 62, 65, 69]; // Bb D F A
const BB13 = [56, 60, 62, 67]; // Ab C D G
const A7ALT = [55, 58, 61, 65]; // G Bb C# F
const EHALF = [52, 55, 58, 62]; // E G Bb D

// Dm6 | Dm6 | Gm7 | Gm7 | Bb7 | A7 | Dm6 | Em7b5 A7
const FORM: FormBar[] = [
  { bass: [38, 41, 45, 47], chords: [DM6], comp: [[1, 5], [3, 6]] },
  { bass: [50, 48, 47, 44], chords: [DM6], comp: [[3], [1, 4]] },
  { bass: [43, 46, 50, 53], chords: [GM9], comp: [[1, 5], [3, 7]] },
  { bass: [53, 50, 46, 45], chords: [GM9], comp: [[3, 6], [1]] },
  { bass: [46, 50, 48, 46], chords: [BB13], comp: [[1, 5], [3, 6]] },
  { bass: [45, 49, 52, 51], chords: [A7ALT], comp: [[3], [1, 5]] },
  { bass: [50, 47, 45, 41], chords: [DM6], comp: [[1, 5], [3, 6]] },
  { bass: [40, 46, 45, 39], chords: [EHALF, A7ALT], comp: [[1, 5], [3, 5]] },
];

// Muted trumpet: [beat offset, length in beats, midi]. Call over bars 1-2, answer over bars 5-6.
const S = SWING;
const MOTIF_CALL: number[][] = [
  [0, 0.5, 69], [S, 0.3, 70], [1, 0.9, 69], [2 + S, 0.3, 74], [3, 0.3, 77], [3 + S, 0.3, 76],
  [4, 0.3, 74], [4 + S, 0.3, 73], [5, 1.4, 74], [6 + S, 0.3, 69], [7, 0.8, 62],
];
const MOTIF_ANSWER: number[][] = [
  [0, 0.3, 77], [S, 0.3, 74], [1, 0.3, 70], [1 + S, 0.9, 72], [3 + S, 0.3, 70],
  [4, 0.3, 73], [4 + S, 0.3, 76], [5, 0.3, 79], [5 + S, 0.3, 77], [6, 1.6, 76],
];

const STING_LEN: Record<StingKind, number> = {
  briefing: 8 * BEAT + 0.6,
  code: 1.6,
  stop: 0.9,
  vault: 2.4,
  wake: 2.6,
  win: 3.4,
  caught: 3.0,
};

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseOf(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (!b) {
    const len = Math.floor(ctx.sampleRate * 1.5);
    b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

// Small dark room: stereo noise with an exponential tail, lowpassed as it is generated.
function roomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 1.7);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const pre = t < 0.012 ? 0 : 1;
      const k = 0.25 + 0.6 * Math.exp(-t * 2); // darker as it decays
      lp += k * (Math.random() * 2 - 1 - lp);
      d[i] = lp * Math.exp(-t * 3.4) * pre;
    }
  }
  return buf;
}

// The band and the mix. Works on a live AudioContext or an OfflineAudioContext.
class HeistEngine {
  readonly out: GainNode;
  private readonly inst: GainNode;
  private readonly bedTone: BiquadFilterNode;
  private readonly bedGain: GainNode;
  private readonly duck: GainNode;
  private readonly stingBus: GainNode;
  private readonly bassBus: AudioNode;
  private readonly drumBus: AudioNode;
  private readonly compBus: AudioNode;
  private readonly leadBus: AudioNode;
  private readonly strBus: AudioNode;
  target = 0;
  private barT = 0;
  private beat = 0;
  nextBeatTime = 0;

  constructor(private readonly ctx: BaseAudioContext, dest: AudioNode) {
    const c = ctx;
    const mix = c.createGain();

    // Bed: instruments -> tension tone -> start/stop fade -> sting duck -> mix
    this.inst = c.createGain();
    this.bedTone = c.createBiquadFilter();
    this.bedTone.type = "lowpass";
    this.bedTone.frequency.value = 11000;
    this.bedTone.Q.value = 0.5;
    this.bedGain = c.createGain();
    this.bedGain.gain.value = 0;
    this.duck = c.createGain();
    this.inst.connect(this.bedTone).connect(this.bedGain).connect(this.duck).connect(mix);

    this.stingBus = c.createGain();
    this.stingBus.connect(mix);

    // Room reverb fed from the bed and the stings, without the low end.
    const send = c.createGain();
    send.gain.value = 0.32;
    const sendHp = c.createBiquadFilter();
    sendHp.type = "highpass";
    sendHp.frequency.value = 280;
    const verb = c.createConvolver();
    verb.buffer = roomImpulse(c);
    const ret = c.createGain();
    ret.gain.value = 0.55;
    this.duck.connect(send);
    this.stingBus.connect(send);
    send.connect(sendHp).connect(verb).connect(ret).connect(mix);

    // Master: rumble cut, gentle top cut, glue compressor, safety limiter.
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 38;
    hp.Q.value = 0.7;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 11500;
    lp.Q.value = 0.5;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 10;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.2;
    const makeup = c.createGain();
    makeup.gain.value = 1.0;
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -4;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.001;
    limit.release.value = 0.08;
    this.out = c.createGain();
    this.out.gain.value = MASTER_VOLUME;
    mix.connect(hp).connect(lp).connect(comp).connect(makeup).connect(limit).connect(this.out).connect(dest);

    const bus = (pan: number, hpHz: number) => {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      const f = c.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = hpHz;
      f.connect(p).connect(this.inst);
      return f;
    };
    // Bass sits about 3 dB back so laptop speakers don't hum.
    const bassGain = c.createGain(); bassGain.gain.value = 0.7; bassGain.connect(bus(0, 55));
    this.bassBus = bassGain;
    this.drumBus = bus(-0.2, 40);
    this.compBus = bus(0.3, 180);
    this.leadBus = bus(-0.1, 300);
    this.strBus = bus(0.15, 160);
  }

  // ---------- transport ----------

  begin(t: number): void {
    this.beat = 0;
    this.nextBeatTime = t;
    this.barT = this.target;
    this.applyBarTone(t);
    const g = this.bedGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(1, t, 0.15); // from whatever level it is at, so a restart never clicks
  }

  fadeIn(t: number): void {
    const g = this.bedGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(1, t, 0.15);
  }

  fadeOut(t: number, secs: number): void {
    const g = this.bedGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0, t, secs / 4);
  }

  scheduleUntil(until: number): void {
    while (this.nextBeatTime < until) {
      this.scheduleBeat(this.beat, this.nextBeatTime);
      this.nextBeatTime += BEAT;
      this.beat++;
    }
  }

  private applyBarTone(t: number): void {
    const T = this.barT;
    this.bedTone.frequency.setTargetAtTime(lerp(11000, 6500, T), t, 0.25);
    this.inst.gain.setTargetAtTime(lerp(0.85, 1.05, T), t, 0.25);
  }

  private scheduleBeat(b: number, t: number): void {
    const barIdx = Math.floor(b / 4);
    const bi = b % 4;
    if (bi === 0) {
      // Tension changes land on the bar line, at most half the range per bar.
      const d = this.target - this.barT;
      this.barT += Math.max(-0.5, Math.min(0.5, d));
      this.applyBarTone(t);
    }
    const T = this.barT;
    const fb = barIdx % FORM_BARS;
    const bar = FORM[fb];
    const cycle = Math.floor(barIdx / FORM_BARS) % 2;
    const off = t + SWING * BEAT;

    // Walking bass, with a ghosted swung skip into beat 4 on some bars.
    const ghost = bi === 2 && (fb === 1 || fb === 5 || fb === 3);
    const accent = bi === 0 ? 1 : bi === 2 ? 0.92 : 0.85;
    this.bass(this.bassBus, t, bar.bass[bi], accent, ghost ? SWING * BEAT * 0.85 : BEAT * 0.82);
    if (ghost) this.bass(this.bassBus, off, bar.bass[bi], 0.45, (1 - SWING) * BEAT * 0.8);

    // Ride and brushes. Low tension: soft brush strokes; high tension: tight, busier ride.
    const rideV = lerp(0.3, 0.75, T);
    const decay = lerp(0.16, 0.05, T);
    this.ride(this.drumBus, t, rideV * (bi % 2 ? 1 : 0.8), decay);
    if (bi % 2 === 1 || T > 0.7) this.ride(this.drumBus, off, rideV * 0.6, decay * 0.8);
    this.brush(this.drumBus, t, (1 - T) * (bi % 2 ? 0.9 : 0.55));
    if (bi % 2 === 1) this.hatFoot(this.drumBus, t, lerp(0.25, 0.5, T));

    // Feathered kick and rim from mid tension.
    if (T >= 0.35) {
      const kv = lerp(0.35, 0.75, (T - 0.35) / 0.65);
      if (bi % 2 === 0) this.kick(this.drumBus, t, kv);
      else if (T > 0.8) this.kick(this.drumBus, t, kv * 0.6);
    }
    if (T >= 0.4 && bi % 2 === 1) this.rim(this.drumBus, t, lerp(0.45, 0.85, (T - 0.4) / 0.6));

    // Rhodes stabs on the off-beats.
    const pat = bar.comp[cycle];
    for (const slot of pat) {
      if (Math.floor(slot / 2) !== bi) continue;
      const st = slot % 2 ? off : t;
      const chord = bar.chords.length > 1 && slot >= 4 ? bar.chords[1] : bar.chords[0];
      this.rhodes(this.compBus, st, chord, lerp(0.65, 0.9, T), BEAT * (slot === 7 ? 0.35 : 0.5));
    }

    // Muted trumpet motif every 16 bars, from mid tension.
    if (bi === 0 && cycle === 1 && T >= 0.35) {
      const phrase = fb === 0 ? MOTIF_CALL : fb === 4 ? MOTIF_ANSWER : null;
      if (phrase) {
        const v = lerp(0.7, 1, T);
        for (const [o, l, m] of phrase) this.lead(this.leadBus, t + o * BEAT, m, l * BEAT, v);
      }
    }

    // Tremolo strings at high tension, one chord tone per bar.
    if (bi === 0 && T > 0.7) {
      const k = (T - 0.7) / 0.3;
      const ch = bar.chords[0];
      this.strings(this.strBus, t, [ch[0] - 12, ch[1]], 4 * BEAT, 0.5 + 0.5 * k);
    }
  }

  // ---------- instruments ----------

  private env(g: AudioParam, t: number, peak: number, attack: number, decayTau: number, sustain: number, end: number, release: number): void {
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(peak, t + attack);
    g.setTargetAtTime(peak * sustain, t + attack, decayTau);
    g.setTargetAtTime(0, end, release);
  }

  private noiseSrc(t: number, rate = 1): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = noiseOf(this.ctx);
    s.playbackRate.value = rate;
    // Random start point so repeated hits are not identical.
    s.start(t, Math.random() * 1.2);
    return s;
  }

  bass(dest: AudioNode, t: number, midi: number, vel: number, dur: number): void {
    const c = this.ctx;
    const f = mtof(midi);
    const tri = c.createOscillator();
    tri.type = "triangle";
    const saw = c.createOscillator();
    saw.type = "sawtooth";
    for (const o of [tri, saw]) {
      o.frequency.setValueAtTime(f * 1.05, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.03);
    }
    const sawG = c.createGain();
    sawG.gain.value = 0.5;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 0.9;
    lp.frequency.setValueAtTime(1600, t);
    lp.frequency.setTargetAtTime(f * 4 + 320, t + 0.005, 0.06);
    const g = c.createGain();
    this.env(g.gain, t, 0.2 * vel, 0.004, 0.09, 0.4, t + dur, 0.035);
    tri.connect(lp);
    saw.connect(sawG).connect(lp);
    lp.connect(g).connect(dest);
    const stop = t + dur + 0.25;
    tri.start(t); saw.start(t); tri.stop(stop); saw.stop(stop);

    // Finger pluck: a tiny band of noise right on the attack.
    const n = this.noiseSrc(t);
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 900;
    bp.Q.value = 1.2;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.12 * vel, t);
    ng.gain.setTargetAtTime(0, t + 0.002, 0.008);
    n.connect(bp).connect(ng).connect(dest);
    n.stop(t + 0.06);
  }

  private ride(dest: AudioNode, t: number, vel: number, decay: number): void {
    const c = this.ctx;
    const n = this.noiseSrc(t);
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 5200;
    const pk = c.createBiquadFilter();
    pk.type = "peaking";
    pk.frequency.value = 7800;
    pk.gain.value = 4;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.17 * vel, t + 0.002);
    g.gain.setTargetAtTime(0, t + 0.002, decay / 3);
    n.connect(hp).connect(pk).connect(g).connect(dest);
    n.stop(t + decay * 2 + 0.05);
  }

  private brush(dest: AudioNode, t: number, vel: number): void {
    if (vel < 0.03) return;
    const c = this.ctx;
    const n = this.noiseSrc(t, 0.7);
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(2200, t);
    bp.frequency.linearRampToValueAtTime(3800, t + 0.12);
    bp.Q.value = 0.7;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.09 * vel, t + 0.025);
    g.gain.setTargetAtTime(0, t + 0.03, 0.05);
    n.connect(bp).connect(g).connect(dest);
    n.stop(t + 0.3);
  }

  private hatFoot(dest: AudioNode, t: number, vel: number): void {
    const c = this.ctx;
    const n = this.noiseSrc(t);
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 7000;
    bp.Q.value = 1.5;
    const g = c.createGain();
    g.gain.setValueAtTime(0.12 * vel, t);
    g.gain.setTargetAtTime(0, t + 0.001, 0.012);
    n.connect(bp).connect(g).connect(dest);
    n.stop(t + 0.08);
  }

  private kick(dest: AudioNode, t: number, vel: number): void {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(72, t + 0.05);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.55 * vel, t + 0.003);
    g.gain.setTargetAtTime(0, t + 0.01, 0.045);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + 0.35);
    // Felt beater click so it reads on small speakers.
    const n = this.noiseSrc(t);
    const lp = c.createBiquadFilter();
    lp.type = "bandpass";
    lp.frequency.value = 1200;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.05 * vel, t);
    ng.gain.setTargetAtTime(0, t + 0.001, 0.006);
    n.connect(lp).connect(ng).connect(dest);
    n.stop(t + 0.04);
  }

  private rim(dest: AudioNode, t: number, vel: number): void {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0.2 * vel, t);
    g.gain.setTargetAtTime(0, t + 0.001, 0.014);
    g.connect(dest);
    for (const [f, a] of [[1750, 0.6], [560, 1]] as const) {
      const o = c.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      const og = c.createGain();
      og.gain.value = a;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 0.08);
    }
    const n = this.noiseSrc(t);
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2600;
    bp.Q.value = 2;
    const ng = c.createGain();
    ng.gain.value = 0.9;
    n.connect(bp).connect(ng).connect(g);
    n.stop(t + 0.08);
  }

  // Rhodes-like electric piano: 1:1 FM with a decaying index, shared tremolo.
  rhodes(dest: AudioNode, t: number, notes: number[], vel: number, dur: number): void {
    const c = this.ctx;
    const chordG = c.createGain();
    chordG.gain.value = 0.8;
    const trem = c.createOscillator();
    trem.frequency.value = 4.8;
    const tremD = c.createGain();
    tremD.gain.value = 0.2;
    trem.connect(tremD).connect(chordG.gain);
    chordG.connect(dest);
    const stop = t + dur + 0.6;
    trem.start(t);
    trem.stop(stop);
    const per = (0.3 * vel) / Math.sqrt(notes.length);
    notes.forEach((m, i) => {
      const f = mtof(m);
      const nt = t + i * 0.006; // tiny roll
      const car = c.createOscillator();
      car.frequency.value = f;
      const mod = c.createOscillator();
      mod.frequency.value = f;
      const idx = c.createGain();
      idx.gain.setValueAtTime(f * 1.6, nt);
      idx.gain.setTargetAtTime(f * 0.25, nt, 0.12);
      mod.connect(idx).connect(car.frequency);
      const g = c.createGain();
      this.env(g.gain, nt, per, 0.004, 0.35, 0.5, t + dur, 0.09);
      car.connect(g).connect(chordG);
      car.start(nt); mod.start(nt); car.stop(stop); mod.stop(stop);
    });
  }

  // Vibraphone: sine with a quiet 4x partial, long ring, motor tremolo.
  vibe(dest: AudioNode, t: number, midi: number, vel: number, ring: number): void {
    const c = this.ctx;
    const f = mtof(midi);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.2 * vel, t + 0.003);
    g.gain.setTargetAtTime(0, t + 0.01, ring / 3);
    const trem = c.createOscillator();
    trem.frequency.value = 5.5;
    const tremD = c.createGain();
    tremD.gain.value = 0.25;
    const tg = c.createGain();
    tg.gain.value = 0.75;
    trem.connect(tremD).connect(tg.gain);
    const o1 = c.createOscillator();
    o1.frequency.value = f;
    const o2 = c.createOscillator();
    o2.frequency.value = f * 4;
    const g2 = c.createGain();
    g2.gain.setValueAtTime(0.35, t);
    g2.gain.setTargetAtTime(0, t, 0.08);
    o1.connect(tg);
    o2.connect(g2).connect(tg);
    tg.connect(g).connect(dest);
    const stop = t + ring * 1.4 + 0.1;
    for (const o of [o1, o2, trem]) { o.start(t); o.stop(stop); }
  }

  // Muted trumpet: saw plus a little square, nasal resonant filter, scoop and delayed vibrato.
  lead(dest: AudioNode, t: number, midi: number, dur: number, vel: number, open = 0): void {
    const c = this.ctx;
    const f = mtof(midi);
    const saw = c.createOscillator();
    saw.type = "sawtooth";
    const sq = c.createOscillator();
    sq.type = "square";
    sq.detune.value = 4;
    const sqG = c.createGain();
    sqG.gain.value = 0.25;
    const vib = c.createOscillator();
    vib.frequency.value = 5.3;
    const vibD = c.createGain();
    vibD.gain.setValueAtTime(0, t);
    if (dur > 0.3) vibD.gain.linearRampToValueAtTime(f * 0.011, t + Math.min(dur, 0.5));
    vib.connect(vibD);
    for (const o of [saw, sq]) {
      o.frequency.setValueAtTime(f * 0.975, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.045);
      vibD.connect(o.frequency);
    }
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 5;
    const top = 1700 + open * 1500;
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.linearRampToValueAtTime(top, t + 0.04);
    lp.frequency.setTargetAtTime(top * 0.75, t + 0.05, 0.15);
    const g = c.createGain();
    this.env(g.gain, t, 0.12 * vel, 0.025, 0.2, 0.75, t + dur, 0.05);
    saw.connect(lp);
    sq.connect(sqG).connect(lp);
    lp.connect(g).connect(dest);
    const stop = t + dur + 0.3;
    for (const o of [saw, sq, vib]) { o.start(t); o.stop(stop); }
  }

  // Brass section hit: three detuned saws per note through an opening filter.
  brass(dest: AudioNode, t: number, notes: number[], dur: number, vel: number, bright = 2400): void {
    const c = this.ctx;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.linearRampToValueAtTime(bright, t + 0.035);
    lp.frequency.setTargetAtTime(bright * 0.45, t + 0.04, 0.12);
    const g = c.createGain();
    this.env(g.gain, t, (0.15 * vel) / Math.sqrt(notes.length), 0.018, 0.1, 0.65, t + dur, 0.05);
    lp.connect(g).connect(dest);
    const stop = t + dur + 0.3;
    for (const m of notes) {
      for (const d of [-7, 0, 7]) {
        const o = c.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = mtof(m);
        o.detune.value = d;
        o.connect(lp);
        o.start(t);
        o.stop(stop);
      }
    }
  }

  // Bowed strings in sixteenth-note tremolo.
  strings(dest: AudioNode, t: number, notes: number[], dur: number, vel: number, cutoff = 1300): void {
    const c = this.ctx;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = cutoff;
    lp.Q.value = 0.7;
    const trem = c.createOscillator();
    trem.frequency.value = (BPM / 60) * 4;
    const tremD = c.createGain();
    tremD.gain.value = 0.4;
    const tg = c.createGain();
    tg.gain.value = 0.6;
    trem.connect(tremD).connect(tg.gain);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime((0.07 * vel) / Math.sqrt(notes.length), t + 0.25);
    g.gain.setValueAtTime((0.07 * vel) / Math.sqrt(notes.length), t + dur - 0.2);
    g.gain.linearRampToValueAtTime(0, t + dur);
    lp.connect(tg).connect(g).connect(dest);
    const stop = t + dur + 0.05;
    trem.start(t);
    trem.stop(stop);
    for (const m of notes) {
      for (const d of [-9, 9]) {
        const o = c.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = mtof(m);
        o.detune.value = d;
        o.connect(lp);
        o.start(t);
        o.stop(stop);
      }
    }
  }

  // ---------- stings ----------

  sting(kind: StingKind, t: number): number {
    const d = this.stingBus;
    const b = BEAT;
    const len = STING_LEN[kind];
    // Duck the bed under the phrase, then bring it back.
    const dg = this.duck.gain;
    dg.cancelScheduledValues(t);
    dg.setTargetAtTime(kind === "briefing" ? 0.45 : 0.3, t, 0.03);
    dg.setTargetAtTime(1, t + len * 0.85, 0.35);

    switch (kind) {
      case "briefing": {
        // Sly two bar pickup: chromatic bass walk-up, rim snaps, trumpet line into a Dm6 stab.
        const walk = [45, 46, 47, 48, 49, 45];
        walk.forEach((m, i) => this.bass(d, t + i * b, m, 0.9, b * 0.8));
        this.bass(d, t + 6 * b, 38, 1, b * 1.6);
        for (const i of [1, 3, 5, 7]) this.rim(d, t + i * b, 0.6);
        for (let i = 0; i < 8; i++) this.ride(d, t + i * b, 0.35, 0.12);
        const line = [[4 + S, 0.3, 69], [5, 0.3, 74], [5 + S, 0.3, 77], [6, 0.25, 76], [6 + 0.33, 1.4, 74]];
        for (const [o, l, m] of line) this.lead(d, t + o * b, m, l * b, 1);
        this.rhodes(d, t + 6 * b, DM6, 0.8, b * 1.2);
        break;
      }
      case "code": {
        // Bright vibraphone arpeggio rising through D minor-major 9.
        [62, 65, 69, 73, 76, 81].forEach((m, i) => this.vibe(d, t + i * 0.075, m, 0.8 + i * 0.04, i === 5 ? 1.4 : 0.7));
        break;
      }
      case "stop": {
        // Two staccato low brass hits on an altered A7.
        const ch = [45, 52, 55, 58];
        this.brass(d, t, ch, 0.13, 0.9, 1500);
        this.brass(d, t + 0.33, ch, 0.16, 1.1, 1700);
        this.kick(d, t, 0.6);
        this.kick(d, t + 0.33, 0.7);
        this.bass(d, t, 33 + 12, 1, 0.13);
        this.bass(d, t + 0.33, 33 + 12, 1, 0.16);
        break;
      }
      case "vault": {
        // Bb - C - D major: the minor key lifts for the score.
        const s = 0.27;
        this.brass(d, t, [58, 62, 65, 70], 0.2, 1, 2600);
        this.brass(d, t + s, [60, 64, 67, 72], 0.2, 1, 2600);
        this.brass(d, t + 2 * s, [62, 66, 69, 74], 1.2, 1.1, 3000);
        this.bass(d, t, 46, 1, 0.2);
        this.bass(d, t + s, 48, 1, 0.2);
        this.bass(d, t + 2 * s, 38, 1, 1.0);
        this.lead(d, t + 2 * s, 78, 1.1, 1, 1);
        [74, 78, 81, 86].forEach((m, i) => this.vibe(d, t + 2 * s + 0.1 + i * 0.07, m, 0.7, 1.2));
        this.kick(d, t + 2 * s, 0.8);
        break;
      }
      case "wake": {
        // Dissonant stab, then a low string swell that opens up.
        this.brass(d, t, [50, 51, 56, 61, 63], 0.35, 1.2, 2200);
        this.kick(d, t, 0.9);
        this.bass(d, t, 39, 1, 0.3);
        this.strings(d, t + 0.1, [38, 45, 51], 2.3, 1.2, 900);
        this.vibe(d, t + 0.02, 75, 0.6, 1.0);
        this.vibe(d, t + 0.02, 74, 0.6, 1.0);
        break;
      }
      case "win": {
        // ii - V - I: Em7b5, A7b9, D6/9 major. Resolved, warm, a little smug.
        const s = 0.62;
        this.rhodes(d, t, EHALF, 0.9, s * 0.9);
        this.rhodes(d, t + s, A7ALT, 0.9, s * 0.9);
        this.rhodes(d, t + 2 * s, [54, 59, 64, 69], 1, 1.6);
        this.bass(d, t, 40, 1, s * 0.9);
        this.bass(d, t + s, 45, 1, s * 0.9);
        this.bass(d, t + 2 * s, 38, 1, 1.4);
        this.vibe(d, t, 74, 0.8, 0.6);
        this.vibe(d, t + s, 73, 0.8, 0.6);
        this.vibe(d, t + 2 * s, 78, 0.9, 1.6);
        this.vibe(d, t + 2 * s + 0.2, 81, 0.6, 1.6);
        this.ride(d, t + 2 * s, 0.8, 0.9);
        break;
      }
      case "caught": {
        // Descending minor line over a chromatic bass fall, landing on low D minor.
        const s = 0.3;
        [74, 72, 70, 69, 67, 65].forEach((m, i) => this.lead(d, t + i * s, m, s * 0.85, 1));
        this.lead(d, t + 6 * s, 62, 1.0, 0.9);
        [50, 49, 48, 47, 46, 45].forEach((m, i) => this.bass(d, t + i * s, m, 0.9, s * 0.85));
        this.bass(d, t + 6 * s, 38, 1, 1.0);
        this.rhodes(d, t + 6 * s, [53, 57, 62], 0.8, 0.9);
        break;
      }
    }
    return len;
  }
}

// Render a section or a sting without speakers, for tests and listening exports.
export async function renderHeistOffline(opts: { tension?: number; bars?: number; sting?: StingKind; sampleRate?: number }): Promise<AudioBuffer> {
  const sr = opts.sampleRate ?? 44100;
  const bars = opts.bars ?? 16;
  const dur = opts.sting ? STING_LEN[opts.sting] + 2 : bars * 4 * BEAT + 2;
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
  const eng = new HeistEngine(ctx, ctx.destination);
  if (opts.sting) {
    eng.sting(opts.sting, 0.05);
  } else {
    eng.target = clamp01(opts.tension ?? 0);
    eng.begin(0.05);
    eng.scheduleUntil(0.05 + bars * 4 * BEAT - 0.01);
    eng.fadeOut(0.05 + bars * 4 * BEAT, 0.6);
  }
  return ctx.startRendering();
}

export class HeistMusic {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engine: HeistEngine | null = null;
  private muted = false;
  private running = false;
  private tension = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTick = 0;

  private ensure(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AC();
      } catch {
        return null;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(this.ctx.destination);
      this.engine = new HeistEngine(this.ctx, this.master);
      this.engine.target = this.tension;
    }
    return this.ctx;
  }

  unlock(): void {
    const ctx = this.ensure();
    if (ctx && ctx.state === "suspended") void ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    const ctx = this.ensure();
    if (ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.02);
  }

  // 0 = sparse and cool, 0.5 = full band with the trumpet, 1 = tight ride and tremolo strings.
  setTension(x: number): void {
    this.tension = clamp01(x);
    if (this.engine) this.engine.target = this.tension;
  }

  start(): void {
    const ctx = this.ensure();
    const eng = this.engine;
    if (!ctx || !eng) return;
    if (ctx.state === "suspended") void ctx.resume();
    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.running && this.timer !== null) {
      eng.fadeIn(ctx.currentTime);
      return;
    }
    this.running = true;
    eng.target = this.tension;
    eng.begin(ctx.currentTime + 0.08);
    this.lastTick = performance.now();
    if (this.timer === null) this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  stop(): void {
    this.running = false;
    const ctx = this.ctx;
    const eng = this.engine;
    if (!ctx || !eng) return;
    eng.fadeOut(ctx.currentTime, 1);
    if (this.stopTimer !== null) clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(() => {
      this.stopTimer = null;
      if (!this.running && this.timer !== null) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }, 1200);
  }

  private tick(): void {
    const ctx = this.ctx;
    const eng = this.engine;
    if (!ctx || !eng) return;
    // Background tabs throttle timers; look further ahead when ticks arrive late.
    const now = performance.now();
    const gap = (now - this.lastTick) / 1000;
    this.lastTick = now;
    const ahead = Math.min(1.5, Math.max(LOOKAHEAD, gap * 1.5));
    if (eng.nextBeatTime < ctx.currentTime) eng.nextBeatTime = ctx.currentTime + 0.05;
    eng.scheduleUntil(ctx.currentTime + ahead);
  }

  sting(kind: StingKind): void {
    const ctx = this.ensure();
    if (!ctx || !this.engine) return;
    if (ctx.state === "suspended") void ctx.resume();
    this.engine.sting(kind, ctx.currentTime + 0.03);
  }
}
