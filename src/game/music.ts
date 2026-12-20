// Procedural WebAudio heist music bed. No audio files or dependencies.
type StingKind = "briefing" | "code" | "stop" | "vault" | "wake" | "win" | "caught";

interface BedNodes {
  gain: GainNode;
  padOsc1: OscillatorNode;
  padOsc2: OscillatorNode;
  padFilter: BiquadFilterNode;
  padGain: GainNode;
  sirenOsc: OscillatorNode;
  sirenPitch: OscillatorNode;
  sirenPulse: OscillatorNode;
  sirenPulseGain: GainNode;
  sirenGate: GainNode;
}

const MASTER_VOLUME = 0.35;
const LOOKAHEAD = 0.1;
const TICK_MS = 25;
const TENSION_TAU = 2 / 3;

export class HeistMusic {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private bed: BedNodes | null = null;
  private muted = false;
  private running = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private tension = 0;
  private tensionSmooth = 0;
  private step = 0;
  private nextNoteTime = 0;
  private lastTickMs = 0;

  constructor() {
    // All audio resources are created lazily on first use.
  }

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
      this.master.gain.value = this.muted ? 0 : MASTER_VOLUME;
      this.master.connect(this.ctx.destination);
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
    if (ctx && this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : MASTER_VOLUME, ctx.currentTime, 0.02);
    }
  }

  setTension(x: number): void {
    const v = Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0;
    this.tension = v;
    const ctx = this.ctx;
    const bed = this.bed;
    if (!ctx || !bed) return;
    const t = ctx.currentTime;
    bed.padFilter.frequency.setTargetAtTime(220 + v * 1000, t, TENSION_TAU);
    bed.sirenGate.gain.setTargetAtTime(v > 0.85 ? 0.055 : 0, t, TENSION_TAU);
  }

  start(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    if (ctx.state === "suspended") void ctx.resume();
    this.destroyBed();
    const t = ctx.currentTime;

    const gain = ctx.createGain();
    gain.gain.value = 1;
    gain.connect(this.master);

    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = 220 + this.tension * 1000;
    padFilter.Q.value = 1.2;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.05;
    padFilter.connect(padGain).connect(gain);

    const padOsc1 = ctx.createOscillator();
    padOsc1.type = "sawtooth";
    padOsc1.frequency.value = 110;
    padOsc1.detune.value = -7;
    padOsc1.connect(padFilter);
    padOsc1.start(t);

    const padOsc2 = ctx.createOscillator();
    padOsc2.type = "sawtooth";
    padOsc2.frequency.value = 164.81;
    padOsc2.detune.value = 9;
    padOsc2.connect(padFilter);
    padOsc2.start(t);

    const sirenOsc = ctx.createOscillator();
    sirenOsc.type = "triangle";
    sirenOsc.frequency.value = 164.81;
    const sirenFilter = ctx.createBiquadFilter();
    sirenFilter.type = "lowpass";
    sirenFilter.frequency.value = 520;
    sirenFilter.Q.value = 2;

    const sirenPulseGain = ctx.createGain();
    sirenPulseGain.gain.value = 0.5;
    const sirenPulse = ctx.createOscillator();
    sirenPulse.type = "sine";
    sirenPulse.frequency.value = 0.55;
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = 0.5;
    sirenPulse.connect(pulseDepth).connect(sirenPulseGain.gain);

    const sirenPitch = ctx.createOscillator();
    sirenPitch.type = "sine";
    sirenPitch.frequency.value = 0.4;
    const pitchDepth = ctx.createGain();
    pitchDepth.gain.value = 5;
    sirenPitch.connect(pitchDepth).connect(sirenOsc.frequency);

    const sirenGate = ctx.createGain();
    sirenGate.gain.value = this.tension > 0.85 ? 0.055 : 0;
    sirenOsc.connect(sirenFilter).connect(sirenPulseGain).connect(sirenGate).connect(gain);
    sirenOsc.start(t);
    sirenPulse.start(t);
    sirenPitch.start(t);

    this.bed = {
      gain,
      padOsc1,
      padOsc2,
      padFilter,
      padGain,
      sirenOsc,
      sirenPitch,
      sirenPulse,
      sirenPulseGain,
      sirenGate,
    };

    this.running = true;
    this.tensionSmooth = this.tension;
    this.step = 0;
    this.nextNoteTime = t + 0.08;
    this.lastTickMs = Date.now();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(1, t + 0.4);
    this.clearTimer();
    this.tick();
  }

  stop(): void {
    this.running = false;
    this.clearTimer();
    const ctx = this.ctx;
    const bed = this.bed;
    if (!ctx || !bed) return;
    const t = ctx.currentTime;
    const g = bed.gain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.0001, t + 1);
    if (this.stopTimer !== null) clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(() => {
      this.stopTimer = null;
      if (!this.running) this.destroyBed();
    }, 1100);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private destroyBed(): void {
    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    const bed = this.bed;
    if (!bed) return;
    this.bed = null;
    const oscs: OscillatorNode[] = [
      bed.padOsc1,
      bed.padOsc2,
      bed.sirenOsc,
      bed.sirenPitch,
      bed.sirenPulse,
    ];
    for (const o of oscs) {
      try {
        o.stop();
      } catch {
        // Already stopped.
      }
    }
    try {
      bed.gain.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  private tick = (): void => {
    const ctx = this.ctx;
    const bed = this.bed;
    if (!ctx || !bed || !this.running) return;
    const nowMs = Date.now();
    const dt = Math.min(0.25, Math.max(0, (nowMs - this.lastTickMs) / 1000));
    this.lastTickMs = nowMs;
    this.tensionSmooth += (this.tension - this.tensionSmooth) * (1 - Math.exp(-dt / TENSION_TAU));

    const horizon = ctx.currentTime + LOOKAHEAD;
    while (this.nextNoteTime < horizon) {
      const x = this.tensionSmooth;
      const bpm = 84 + x * 28;
      const eighth = 60 / bpm / 2;
      this.scheduleStep(ctx, bed.gain, this.nextNoteTime, eighth, x);
      this.nextNoteTime += eighth;
      this.step++;
    }
    this.timer = setTimeout(this.tick, TICK_MS);
  };

  private scheduleStep(ctx: AudioContext, out: AudioNode, t: number, eighth: number, x: number): void {
    this.scheduleBass(ctx, out, t, eighth, this.step % 8 === 0, x);
    if (x > 0.3) {
      this.scheduleHat(ctx, out, t, Math.min(1, (x - 0.3) / 0.5));
    }
    if (x > 0.6 && this.step % 2 === 0) {
      this.scheduleTick(ctx, out, t);
    }
  }

  private scheduleBass(ctx: AudioContext, out: AudioNode, t: number, eighth: number, accent: boolean, x: number): void {
    const pattern = [0, 0, 3, 0, 7, 0, 10, 7];
    const semi = pattern[this.step % pattern.length];
    const freq = 55 * Math.pow(2, semi / 12);
    const dur = Math.max(0.12, eighth * 0.85);

    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, t);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(220 + x * 180, t);
    lp.Q.value = 1.4;
    const g = ctx.createGain();
    const peak = (accent ? 0.2 : 0.13) + x * 0.04;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(lp).connect(g).connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private scheduleHat(ctx: AudioContext, out: AudioNode, t: number, level: number): void {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 7500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035 * level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    src.connect(hp).connect(g).connect(out);
    src.start(t, Math.random() * 0.4);
    src.stop(t + 0.05);
  }

  private scheduleTick(ctx: AudioContext, out: AudioNode, t: number): void {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1800, t);
    osc.frequency.exponentialRampToValueAtTime(900, t + 0.015);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.045, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noise) {
      const len = Math.floor(ctx.sampleRate * 1.0);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    return this.noise;
  }

  private addOsc(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    freq: number,
    start: number,
    stopAt: number,
    detune = 0,
  ): OscillatorNode {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    o.connect(dest);
    o.start(start);
    o.stop(stopAt);
    return o;
  }

  private noiseHit(
    ctx: AudioContext,
    dest: AudioNode,
    t: number,
    dur: number,
    type: BiquadFilterType,
    f0: number,
    f1: number,
    peak: number,
    q = 1,
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  sting(kind: StingKind): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const out = this.master;
    const t = ctx.currentTime;

    switch (kind) {
      case "briefing": {
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.Q.value = 1;
        lp.frequency.setValueAtTime(180, t);
        lp.frequency.linearRampToValueAtTime(1100, t + 1.1);
        lp.frequency.linearRampToValueAtTime(350, t + 2.1);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.22, t + 0.9);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
        lp.connect(g).connect(out);
        this.addOsc(ctx, lp, "sawtooth", 55, t, t + 2.25, -6);
        this.addOsc(ctx, lp, "sawtooth", 82.41, t, t + 2.25, 6);
        this.addOsc(ctx, g, "sine", 55, t, t + 2.25);
        break;
      }
      case "code": {
        const notes = [880, 1174.66, 1567.98];
        for (let i = 0; i < notes.length; i++) {
          const at = t + i * 0.11;
          const lp = ctx.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.value = 4500;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, at);
          g.gain.exponentialRampToValueAtTime(0.09, at + 0.006);
          g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
          lp.connect(g).connect(out);
          this.addOsc(ctx, lp, "square", notes[i], at, at + 0.14);
        }
        break;
      }
      case "stop": {
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 420;
        lp.Q.value = 1.5;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.24, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        lp.connect(g).connect(out);
        const osc = this.addOsc(ctx, lp, "sawtooth", 82.41, t, t + 0.24);
        osc.frequency.setValueAtTime(82.41, t);
        osc.frequency.exponentialRampToValueAtTime(55, t + 0.12);
        const sub = ctx.createGain();
        sub.gain.setValueAtTime(0.0001, t);
        sub.gain.exponentialRampToValueAtTime(0.12, t + 0.008);
        sub.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        sub.connect(out);
        this.addOsc(ctx, sub, "sine", 55, t, t + 0.24);
        break;
      }
      case "vault": {
        const thud = ctx.createGain();
        thud.gain.setValueAtTime(0.0001, t);
        thud.gain.exponentialRampToValueAtTime(0.3, t + 0.012);
        thud.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
        thud.connect(out);
        const drop = this.addOsc(ctx, thud, "sine", 130, t, t + 0.4);
        drop.frequency.setValueAtTime(130, t);
        drop.frequency.exponentialRampToValueAtTime(42, t + 0.25);
        this.noiseHit(ctx, out, t, 0.25, "bandpass", 900, 600, 0.18, 4);
        const partials = [310, 467, 739, 1042];
        for (const freq of partials) {
          const pg = ctx.createGain();
          pg.gain.setValueAtTime(0.0001, t);
          pg.gain.exponentialRampToValueAtTime(0.03, t + 0.004);
          pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
          pg.connect(out);
          this.addOsc(ctx, pg, "square", freq, t, t + 0.2, 3);
        }

        const at = t + 0.15;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.Q.value = 1.2;
        lp.frequency.setValueAtTime(500, at);
        lp.frequency.linearRampToValueAtTime(2200, at + 0.9);
        lp.frequency.linearRampToValueAtTime(900, at + 1.6);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.0001, at);
        cg.gain.linearRampToValueAtTime(0.14, at + 0.9);
        cg.gain.exponentialRampToValueAtTime(0.0001, at + 1.8);
        lp.connect(cg).connect(out);
        const chord = [220, 261.63, 329.63, 440];
        for (let i = 0; i < chord.length; i++) {
          const o = this.addOsc(ctx, lp, "sawtooth", chord[i], at, at + 1.85, i % 2 === 0 ? -6 : 6);
          o.frequency.setValueAtTime(chord[i], at);
          o.frequency.exponentialRampToValueAtTime(chord[i] * 1.5, at + 1.4);
        }
        break;
      }
      case "wake": {
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.0001, t);
        og.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
        og.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
        og.connect(out);
        const o = this.addOsc(ctx, og, "sine", 150, t, t + 3.3);
        o.frequency.setValueAtTime(150, t);
        o.frequency.exponentialRampToValueAtTime(32, t + 1.6);

        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(320, t);
        lp.frequency.exponentialRampToValueAtTime(80, t + 1.6);
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.0001, t);
        sg.gain.exponentialRampToValueAtTime(0.14, t + 0.03);
        sg.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
        lp.connect(sg).connect(out);
        const s = this.addOsc(ctx, lp, "sawtooth", 75, t, t + 2.9);
        s.frequency.setValueAtTime(75, t);
        s.frequency.exponentialRampToValueAtTime(24, t + 1.6);
        this.noiseHit(ctx, out, t, 2.4, "lowpass", 520, 80, 0.12, 1);
        break;
      }
      case "win": {
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.Q.value = 1;
        lp.frequency.setValueAtTime(500, t);
        lp.frequency.linearRampToValueAtTime(2400, t + 0.9);
        lp.frequency.linearRampToValueAtTime(900, t + 2.4);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.18, t + 0.8);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
        lp.connect(g).connect(out);
        const chord = [220, 277.18, 329.63, 440];
        for (let i = 0; i < chord.length; i++) {
          this.addOsc(ctx, lp, "sawtooth", chord[i], t, t + 2.65, i % 2 === 0 ? -5 : 5);
        }
        this.addOsc(ctx, g, "sine", 110, t, t + 2.65);
        break;
      }
      case "caught": {
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(1400, t);
        lp.Q.value = 1.5;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(0.18, t + 0.015);
        env.gain.setValueAtTime(0.18, t + 0.8);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
        const trem = ctx.createGain();
        trem.gain.value = 0.65;
        const lfo = ctx.createOscillator();
        lfo.type = "sine";
        lfo.frequency.value = 14;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.35;
        lfo.connect(lfoGain).connect(trem.gain);
        lfo.start(t);
        lfo.stop(t + 1.12);
        lp.connect(env).connect(trem).connect(out);
        this.addOsc(ctx, lp, "square", 130.81, t, t + 1.12, -8);
        this.addOsc(ctx, lp, "square", 138.59, t, t + 1.12, 8);
        this.addOsc(ctx, lp, "sawtooth", 65.41, t, t + 1.12, 4);
        break;
      }
    }
  }
}
