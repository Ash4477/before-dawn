/**
 * Every sound in the game, synthesised with Web Audio so there are no audio
 * files to load. Replace with recorded or generated sounds later; the method
 * names are the contract.
 */
export type Ambience = "rain" | "wind" | "hum" | "silence";

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private ambience: { kind: Ambience; stop: () => void } | null = null;
  private wantedAmbience: Ambience = "silence";
  private alarmStop: (() => void) | null = null;
  private volume = 0.8;

  /** Browsers only allow audio after a user gesture: call this from one. */
  unlock(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const length = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.setAmbience(this.wantedAmbience, true);
    }
    void this.ctx.resume().catch(() => undefined);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** The audio graph, once the browser allows sound (for voice playback). */
  get output(): { ctx: AudioContext; out: GainNode } | null {
    return this.ready;
  }

  private get ready(): { ctx: AudioContext; out: GainNode } | null {
    if (!this.ctx || !this.master || this.ctx.state !== "running") return null;
    return { ctx: this.ctx, out: this.master };
  }

  private noiseBurst(opts: { type: BiquadFilterType; from: number; to: number; gain: number; length: number; delay?: number }) {
    const r = this.ready;
    if (!r || !this.noise) return;
    const t = r.ctx.currentTime + (opts.delay ?? 0);
    const src = r.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = r.ctx.createBiquadFilter();
    filter.type = opts.type;
    filter.frequency.setValueAtTime(opts.from, t);
    filter.frequency.exponentialRampToValueAtTime(opts.to, t + opts.length);
    const g = r.ctx.createGain();
    g.gain.setValueAtTime(opts.gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + opts.length);
    src.connect(filter).connect(g).connect(r.out);
    src.start(t, Math.random());
    src.stop(t + opts.length + 0.05);
  }

  private tone(freq: number, length: number, opts: { type?: OscillatorType; gain?: number; delay?: number; slideTo?: number } = {}) {
    const r = this.ready;
    if (!r) return;
    const t = r.ctx.currentTime + (opts.delay ?? 0);
    const osc = r.ctx.createOscillator();
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(freq, t);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(opts.slideTo, t + length);
    const g = r.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.12, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(g).connect(r.out);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  shot(distant = false): void {
    this.noiseBurst({ type: "lowpass", from: distant ? 1400 : 3200, to: 260, gain: distant ? 0.18 : 0.55, length: distant ? 0.4 : 0.3 });
  }

  ricochet(): void {
    this.tone(2400, 0.18, { type: "triangle", gain: 0.05, slideTo: 900 });
  }

  hurt(): void {
    this.noiseBurst({ type: "bandpass", from: 500, to: 120, gain: 0.35, length: 0.25 });
  }

  checkpoint(): void {
    this.tone(660, 0.18, { gain: 0.1 });
    this.tone(880, 0.25, { gain: 0.1, delay: 0.09 });
  }

  /** Short static burst before radio lines. */
  radio(): void {
    this.noiseBurst({ type: "bandpass", from: 2400, to: 1800, gain: 0.08, length: 0.12 });
  }

  /** Vigil's chime. Lower and rougher as it degrades. */
  vigil(broken: boolean): void {
    if (broken) this.tone(330, 0.2, { type: "square", gain: 0.04, slideTo: 200 });
    else {
      this.tone(988, 0.12, { gain: 0.06 });
      this.tone(1318, 0.16, { gain: 0.05, delay: 0.07 });
    }
  }

  glitch(): void {
    this.tone(180 + Math.random() * 200, 0.12, { type: "square", gain: 0.05, slideTo: 60 });
    this.noiseBurst({ type: "highpass", from: 4000, to: 6000, gain: 0.08, length: 0.1 });
  }

  click(): void {
    this.tone(1200, 0.04, { type: "triangle", gain: 0.05 });
  }

  success(): void {
    this.tone(523, 0.15, { gain: 0.09 });
    this.tone(784, 0.3, { gain: 0.09, delay: 0.08 });
  }

  fail(): void {
    this.tone(220, 0.35, { type: "sawtooth", gain: 0.06, slideTo: 140 });
  }

  /** Heavy thump for doors, falls and the artillery. */
  thud(): void {
    this.tone(90, 0.35, { gain: 0.25, slideTo: 40 });
    this.noiseBurst({ type: "lowpass", from: 600, to: 80, gain: 0.25, length: 0.3 });
  }

  /** A breath inside a sealed helmet: in, then out. */
  breath(): void {
    this.noiseBurst({ type: "bandpass", from: 600, to: 900, gain: 0.07, length: 1.1 });
    this.noiseBurst({ type: "bandpass", from: 700, to: 380, gain: 0.06, length: 1.4, delay: 1.25 });
  }

  /** The helmet sealing: a clunk of the latch and a hiss of air. */
  seal(): void {
    this.tone(140, 0.2, { gain: 0.22, slideTo: 70 });
    this.noiseBurst({ type: "highpass", from: 3000, to: 5200, gain: 0.12, length: 0.9, delay: 0.08 });
  }

  /** The visor powering up: a rising hum. */
  powerUp(): void {
    this.tone(70, 1.6, { type: "sawtooth", gain: 0.04, slideTo: 280 });
    this.tone(440, 0.5, { gain: 0.03, delay: 1.3, slideTo: 880 });
  }

  /** One character typed onto the glass. */
  tick(): void {
    this.tone(1800 + Math.random() * 400, 0.015, { type: "square", gain: 0.012 });
  }

  /** A heartbeat (biometrics). */
  heartbeat(): void {
    this.tone(60, 0.12, { gain: 0.2, slideTo: 40 });
    this.tone(55, 0.1, { gain: 0.14, slideTo: 40, delay: 0.18 });
  }

  /** Distant artillery. */
  boom(): void {
    this.noiseBurst({ type: "lowpass", from: 260, to: 40, gain: 0.5, length: 1.6 });
  }

  alarm(on: boolean): void {
    this.alarmStop?.();
    this.alarmStop = null;
    const r = this.ready;
    if (!on || !r) return;
    const osc = r.ctx.createOscillator();
    osc.type = "sawtooth";
    const lfo = r.ctx.createOscillator();
    lfo.frequency.value = 0.8;
    const lfoGain = r.ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain).connect(osc.frequency);
    osc.frequency.value = 620;
    const g = r.ctx.createGain();
    g.gain.value = 0.035;
    osc.connect(g).connect(r.out);
    osc.start();
    lfo.start();
    this.alarmStop = () => {
      osc.stop();
      lfo.stop();
    };
  }

  setAmbience(kind: Ambience, force = false): void {
    this.wantedAmbience = kind;
    if (!force && this.ambience?.kind === kind) return;
    this.ambience?.stop();
    this.ambience = null;
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || kind === "silence") return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    if (kind === "rain") {
      filter.type = "highpass";
      filter.frequency.value = 1200;
      g.gain.value = 0.06;
    } else if (kind === "wind") {
      filter.type = "lowpass";
      filter.frequency.value = 380;
      g.gain.value = 0.12;
    } else {
      filter.type = "lowpass";
      filter.frequency.value = 140;
      g.gain.value = 0.1;
    }
    src.connect(filter).connect(g).connect(this.master);
    src.start();
    this.ambience = { kind, stop: () => src.stop() };
  }

  /**
   * The game's one piano theme. `full` plays the whole phrase (endings only);
   * otherwise just the opening notes.
   */
  theme(full: boolean): void {
    const notes = [57, 64, 62, 60, 59, 60, 64, 57, 0, 55, 62, 60, 59, 57];
    const count = full ? notes.length : 4;
    let t = 0;
    for (let i = 0; i < count; i++) {
      const n = notes[i]!;
      const len = i === count - 1 ? 2.4 : 0.6;
      if (n > 0) {
        const f = 440 * Math.pow(2, (n - 69) / 12);
        this.tone(f, len + 0.8, { type: "triangle", gain: 0.07, delay: t });
        this.tone(f / 2, len + 0.8, { type: "sine", gain: 0.05, delay: t });
      }
      t += len;
    }
  }
}
