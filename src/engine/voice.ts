import type { Sfx } from "./audio";

/** How Vigil's voice reaches Aren. */
export type VoiceMode = "clean" | "breaking" | "distant";

interface Line {
  file: string;
  seconds: number;
}

/**
 * Vigil's spoken lines (built by scripts/build-voice.py with Piper). Lines are
 * looked up by their exact text; a line with no clip just stays silent, so the
 * game works without the audio files.
 *
 * The voice follows the story: clean through a working visor; breaking up
 * (dropouts, a wavering pitch) once the visor cracks; and small and muffled
 * once the helmet is off and Vigil is talking from Aren's hands.
 */
export class VigilVoice {
  private lines: Record<string, Line> = {};
  private bytes = new Map<string, Promise<ArrayBuffer | null>>();
  private decoded = new Map<string, AudioBuffer>();
  private playing: AudioBufferSourceNode | null = null;
  private base = `${import.meta.env.BASE_URL}audio/vigil/`;

  constructor(private sfx: Sfx) {}

  /** Loads the line list and starts fetching the clips in the background. */
  async load(): Promise<void> {
    try {
      const res = await fetch(`${this.base}lines.json`);
      if (!res.ok) return;
      this.lines = await res.json();
    } catch {
      return;
    }
    for (const line of Object.values(this.lines)) this.fetch(line.file);
  }

  /** Seconds the clip for this line runs (0 if there's none). */
  seconds(text: string): number {
    return this.lines[text]?.seconds ?? 0;
  }

  /** Speaks a line (after `delay` seconds); returns how long it runs, or 0 if it has no clip. */
  speak(text: string, mode: VoiceMode = "clean", delay = 0.12): number {
    const line = this.lines[text];
    if (!line) return 0;
    this.stop();
    void this.play(line.file, mode, delay);
    return line.seconds + delay;
  }

  stop(): void {
    try {
      this.playing?.stop();
    } catch {
      // already stopped
    }
    this.playing = null;
  }

  private fetch(file: string): Promise<ArrayBuffer | null> {
    let p = this.bytes.get(file);
    if (!p) {
      p = fetch(this.base + file)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null);
      this.bytes.set(file, p);
    }
    return p;
  }

  private async play(file: string, mode: VoiceMode, delay: number): Promise<void> {
    const out = this.sfx.output;
    if (!out) return;
    let buffer = this.decoded.get(file);
    if (!buffer) {
      const data = await this.fetch(file);
      if (!data) return;
      try {
        // decodeAudioData detaches its input, so hand it a copy.
        buffer = await out.ctx.decodeAudioData(data.slice(0));
      } catch {
        return;
      }
      this.decoded.set(file, buffer);
    }
    const { ctx } = out;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    let node: AudioNode = src;
    const t = ctx.currentTime + delay;
    if (mode === "distant") {
      // The helmet in his hands: small, muffled.
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1300;
      node.connect(lp);
      node = lp;
      gain.gain.value = 0.45;
    } else {
      gain.gain.value = 1.15;
    }
    if (mode === "breaking") {
      // Dropouts and a wavering pitch, like the signal and the filter failing.
      let at = t + 0.25;
      while (at < t + buffer.duration - 0.2) {
        const gap = 0.05 + Math.random() * 0.12;
        gain.gain.setValueAtTime(1.15, at);
        gain.gain.setValueAtTime(0.02, at + 0.005);
        gain.gain.setValueAtTime(1.15, at + gap);
        at += gap + 0.35 + Math.random() * 0.7;
      }
      src.detune.setValueAtTime(0, t);
      for (let k = 0.3; k < buffer.duration; k += 0.4) src.detune.linearRampToValueAtTime((Math.random() - 0.5) * 140, t + k);
    }
    node.connect(gain).connect(out.out);
    src.start(t);
    this.playing = src;
    src.onended = () => {
      if (this.playing === src) this.playing = null;
    };
  }
}
