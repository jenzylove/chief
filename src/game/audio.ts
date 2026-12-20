// Procedural WebAudio sound effects for the game. No audio files or dependencies.
const SFX_VOLUME = 0.5;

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
      this.master.gain.value = this.muted ? 0 : SFX_VOLUME;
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
      this.master.gain.setTargetAtTime(m ? 0 : SFX_VOLUME, ctx.currentTime, 0.02);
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

  // Walkie-talkie key-up: click, a burst of band-limited hiss through a gritty little speaker,
  // and a short roger beep on release.
  squelch(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;

    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; curve[i] = Math.tanh(x * 3) * 0.8; }
    shaper.curve = curve;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 500;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3200;
    const out = ctx.createGain();
    out.gain.value = 0.5;
    shaper.connect(hp).connect(lp).connect(out).connect(this.master);

    // Key click.
    const click = ctx.createBufferSource();
    click.buffer = this.noiseBuffer(ctx);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.5, t);
    cg.gain.setTargetAtTime(0, t + 0.001, 0.004);
    click.connect(cg).connect(shaper);
    click.start(t, 0.3);
    click.stop(t + 0.03);

    // Squelch hiss: opens, flutters, cuts.
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1900;
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t + 0.01);
    g.gain.linearRampToValueAtTime(0.3, t + 0.02);
    g.gain.setValueAtTime(0.22, t + 0.09);
    g.gain.setValueAtTime(0.3, t + 0.12);
    g.gain.linearRampToValueAtTime(0.18, t + 0.2);
    g.gain.linearRampToValueAtTime(0, t + 0.22);
    src.connect(bp).connect(g).connect(shaper);
    src.start(t + 0.01, Math.random() * 0.5);
    src.stop(t + 0.24);

    // Roger beep.
    const beep = ctx.createOscillator();
    beep.type = "square";
    beep.frequency.value = 1250;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0, t + 0.23);
    bg.gain.linearRampToValueAtTime(0.06, t + 0.235);
    bg.gain.setValueAtTime(0.06, t + 0.29);
    bg.gain.linearRampToValueAtTime(0, t + 0.295);
    beep.connect(bg).connect(shaper);
    beep.start(t + 0.22);
    beep.stop(t + 0.31);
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

  // Soft shoe on carpet tile: a muffled heel thump and a faint scuff.
  footstep(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const v = 0.85 + Math.random() * 0.3;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 700 + Math.random() * 200;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 90;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22 * v, t + 0.004);
    g.gain.setTargetAtTime(0, t + 0.006, 0.018);
    src.connect(lp).connect(hp).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.8);
    src.stop(t + 0.12);

    const scuff = ctx.createBufferSource();
    scuff.buffer = this.noiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2400;
    bp.Q.value = 0.8;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0, t + 0.03);
    sg.gain.linearRampToValueAtTime(0.015 * v, t + 0.05);
    sg.gain.linearRampToValueAtTime(0, t + 0.11);
    scuff.connect(bp).connect(sg).connect(this.master);
    scuff.start(t + 0.03, Math.random() * 0.8);
    scuff.stop(t + 0.12);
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

  // Office alarm panel: four electronic beeps, two tones stacked, about 1.3s.
  alarm(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3500;
    const g = ctx.createGain();
    g.gain.value = 0;
    lp.connect(g).connect(this.master);
    for (const [f, type, a] of [[960, "square", 0.6], [1920, "sine", 0.4]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = a;
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + 1.35);
    }
    for (let i = 0; i < 4; i++) {
      const s = t + i * 0.32;
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(0.045, s + 0.008);
      g.gain.setValueAtTime(0.045, s + 0.18);
      g.gain.linearRampToValueAtTime(0, s + 0.19);
    }
  }

  // Short tense hit: a tight tom-like body under a choked metallic crack.
  stinger(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.18);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.22, t + 0.004);
    og.gain.setTargetAtTime(0, t + 0.01, 0.09);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.5);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 3200;
    bp.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.16, t);
    ng.gain.setTargetAtTime(0, t + 0.002, 0.03);
    src.connect(bp).connect(ng).connect(this.master);
    src.start(t, 0.1);
    src.stop(t + 0.2);
  }

  // Tiny click for buttons: a short tick with a soft woody body.
  uiTick(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 3800;
    bp.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.setTargetAtTime(0, t + 0.001, 0.004);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.03);

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 1100;
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.04, t);
    og.gain.setTargetAtTime(0, t + 0.001, 0.008);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.04);
  }
}
