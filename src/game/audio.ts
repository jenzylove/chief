// Procedural WebAudio sound effects for the game. No audio files or dependencies.
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private staticNodes: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private muted = false;

  // Lazily create the context on first use (browsers block audio before a gesture).
  private ensure(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.6;
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  // Call from a user gesture to resume the context.
  unlock(): void {
    const ctx = this.ensure();
    if (ctx && ctx.state === "suspended") void ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    const ctx = this.ensure();
    if (ctx && this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.6, ctx.currentTime, 0.02);
    }
  }

  // Shared buffer of white noise, generated once.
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

  // Short band-passed noise burst with a click, ~0.25s.
  squelch(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1800;
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.15, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 0.27);

    // Quick click at the start.
    const click = ctx.createOscillator();
    const cg = ctx.createGain();
    click.type = "square";
    click.frequency.setValueAtTime(1200, t);
    cg.gain.setValueAtTime(0.08, t);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
    click.connect(cg).connect(this.master);
    click.start(t);
    click.stop(t + 0.03);
  }

  // Very quiet looping radio static.
  staticBed(on: boolean): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    if (on) {
      if (this.staticNodes) return;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer(ctx);
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 2400;
      bp.Q.value = 0.7;
      const g = ctx.createGain();
      g.gain.value = 0.012;
      src.connect(bp).connect(g).connect(this.master);
      src.start();
      this.staticNodes = { src, gain: g };
    } else if (this.staticNodes) {
      const { src, gain } = this.staticNodes;
      this.staticNodes = null;
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      src.stop(ctx.currentTime + 0.25);
    }
  }

  // Soft, filtered thump for footsteps.
  footstep(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    src.playbackRate.value = 0.8;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    src.connect(lp).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 0.14);
  }

  // Soft low snore; intensity 0..1 changes pitch and volume.
  snore(intensity: number): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const k = Math.max(0, Math.min(1, intensity));
    const t = ctx.currentTime;
    const dur = 0.7 + k * 0.4;

    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(55 + k * 25, t);
    osc.frequency.linearRampToValueAtTime(45 + k * 15, t + dur);

    // Low-pass + slow tremolo to sound breathy rather than buzzy.
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(160 + k * 80, t);
    lp.frequency.linearRampToValueAtTime(110 + k * 40, t + dur);

    const g = ctx.createGain();
    const peak = 0.05 + k * 0.12;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 18;
    lfoGain.gain.value = peak * 0.25;
    lfo.connect(lfoGain).connect(g.gain);

    osc.connect(lp).connect(g).connect(this.master);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.02);
    lfo.stop(t + dur + 0.02);
  }

  // Two-tone alarm for ~2s.
  alarm(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = "square";
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.02);

    // Alternate between two tones every 0.25s.
    const step = 0.25;
    for (let i = 0; i * step < 2; i++) {
      osc.frequency.setValueAtTime(i % 2 === 0 ? 660 : 880, t + i * step);
    }
    g.gain.setValueAtTime(0.06, t + 1.95);
    g.gain.linearRampToValueAtTime(0.0001, t + 2.0);

    osc.connect(lp).connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 2.02);
  }

  // Low dramatic hit for when the Chief wakes.
  stinger(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;

    // Low sine sweep + noise swell.
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.9);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.28, t + 0.015);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + 1.15);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.6);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.12, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    src.connect(lp).connect(ng).connect(this.master);
    src.start(t);
    src.stop(t + 0.65);
  }

  // Tiny click for buttons.
  uiTick(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1400, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.07, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.05);
  }
}
