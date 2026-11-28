/**
 * The helmet booting up: what Aren sees the first time Vigil switches on.
 *
 * A black glass with a start-up log typing onto it, a targeting reticle that
 * calibrates, a heartbeat trace, Vigil's lines, and four "motivational
 * context" images it plays on the glass. Everything here is drawn in code.
 *
 * The prologue drives it step by step (it doesn't run on its own timers), so
 * the director's waits keep it cancellable; `dispose()` removes it.
 */

export type ContextImage = "funeral" | "ostra" | "crowd" | "poster";

export class BootScreen {
  readonly el: HTMLElement;
  private log: HTMLElement;
  private reticle: HTMLElement;
  private ecg: HTMLCanvasElement;
  private context: HTMLElement;
  private contextCanvas: HTMLCanvasElement;
  private contextCaption: HTMLElement;
  private contextHead: HTMLElement;
  private voice: HTMLElement;
  private skipHint: HTMLElement;
  private raf = 0;
  private beat = 0;
  private bpm = 0;
  private timers = new Set<number>();
  /** Resolves when the player holds to skip. */
  readonly skipped: Promise<void>;
  isSkipped = false;

  constructor(
    parent: HTMLElement,
    private onTick: () => void,
    touch: boolean,
  ) {
    this.el = document.createElement("div");
    this.el.className = "boot";
    this.el.innerHTML = `
      <div class="boot-log" aria-live="polite"></div>
      <div class="boot-reticle" aria-hidden="true">
        <i class="r1"></i><i class="r2"></i><i class="r3"></i><b></b>
      </div>
      <canvas class="boot-ecg" width="360" height="70" aria-hidden="true"></canvas>
      <div class="boot-context" aria-hidden="true">
        <p class="boot-context-head"></p>
        <canvas width="960" height="540"></canvas>
        <p class="boot-context-caption"></p>
      </div>
      <p class="boot-voice" aria-live="polite"></p>
      <button class="boot-skip" type="button">${touch ? "Hold to skip" : "Hold Space to skip"}</button>`;
    parent.appendChild(this.el);
    this.log = this.el.querySelector(".boot-log")!;
    this.reticle = this.el.querySelector(".boot-reticle")!;
    this.ecg = this.el.querySelector(".boot-ecg")!;
    this.context = this.el.querySelector(".boot-context")!;
    this.contextCanvas = this.context.querySelector("canvas")!;
    this.contextCaption = this.el.querySelector(".boot-context-caption")!;
    this.contextHead = this.el.querySelector(".boot-context-head")!;
    this.voice = this.el.querySelector(".boot-voice")!;
    this.skipHint = this.el.querySelector(".boot-skip")!;

    // Hold (not tap) to skip, so a stray key doesn't throw the scene away. The hold is measured
    // from the events' own timestamps, so a slow frame that delivers the press and the release
    // together still counts a long-enough hold.
    this.skipped = new Promise<void>((resolve) => {
      const HOLD_MS = 900;
      let heldAt = 0;
      let timer = 0;
      const skip = () => {
        if (this.isSkipped) return;
        this.isSkipped = true;
        resolve();
      };
      const start = (stamp: number) => {
        if (heldAt) return;
        heldAt = stamp;
        this.skipHint.classList.add("is-holding");
        timer = window.setTimeout(skip, HOLD_MS);
      };
      const stop = (stamp: number) => {
        if (heldAt && stamp - heldAt >= HOLD_MS) skip();
        heldAt = 0;
        this.skipHint.classList.remove("is-holding");
        clearTimeout(timer);
      };
      const down = (e: KeyboardEvent) => {
        if (e.code !== "Space") return;
        e.preventDefault();
        start(e.timeStamp);
      };
      const up = (e: KeyboardEvent) => {
        if (e.code === "Space") stop(e.timeStamp);
      };
      window.addEventListener("keydown", down);
      window.addEventListener("keyup", up);
      this.skipHint.addEventListener("pointerdown", (e) => start(e.timeStamp));
      this.skipHint.addEventListener("pointerup", (e) => stop(e.timeStamp));
      this.skipHint.addEventListener("pointerleave", (e) => stop(e.timeStamp));
      this.cleanup.push(() => {
        window.removeEventListener("keydown", down);
        window.removeEventListener("keyup", up);
        clearTimeout(timer);
      });
    });

    const frame = (t: number) => {
      this.drawEcg(t);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  private cleanup: (() => void)[] = [];

  /** The glass: 0 = black (helmet dark), 1 = see-through. */
  setClear(amount: number, seconds = 1): void {
    this.el.style.transition = `background-color ${seconds}s ease`;
    this.el.style.backgroundColor = `rgba(0, 0, 0, ${1 - amount})`;
  }

  /** Types a line into the start-up log. Returns how long it takes (seconds). */
  line(text: string, opts: { ok?: string; warn?: boolean } = {}): number {
    const row = document.createElement("p");
    if (opts.warn) row.className = "is-warn";
    this.log.appendChild(row);
    while (this.log.children.length > 11) this.log.firstElementChild!.remove();
    const full = text + (opts.ok ? ` <b>${opts.ok}</b>` : "");
    return this.typeInto(row, text, 0.022, () => {
      row.innerHTML = full;
    });
  }

  clearLog(): void {
    this.log.innerHTML = "";
  }

  /** Vigil speaks on the glass. Returns how long the line takes to read. */
  say(text: string): number {
    this.voice.classList.remove("is-in");
    void this.voice.offsetWidth;
    this.voice.classList.add("is-in");
    const typing = this.typeInto(this.voice, text, 0.03);
    return typing + 1.2 + text.length * 0.035;
  }

  hideVoice(): void {
    this.voice.classList.remove("is-in");
  }

  /** The reticle: hidden, calibrating (rings swing into line) or locked. */
  setReticle(state: "off" | "calibrating" | "locked"): void {
    this.reticle.dataset.state = state;
  }

  /** The heartbeat trace (0 hides it). */
  setHeartRate(bpm: number): void {
    this.bpm = bpm;
    this.ecg.classList.toggle("is-on", bpm > 0);
  }

  /** Plays a "motivational context" image on the glass, with a caption that types out. */
  showContext(image: ContextImage, head: string, caption: string): number {
    const ctx = this.contextCanvas.getContext("2d")!;
    DRAW[image](ctx, this.contextCanvas.width, this.contextCanvas.height);
    this.contextHead.textContent = head;
    this.context.classList.remove("is-in");
    void this.context.offsetWidth;
    this.context.classList.add("is-in");
    this.contextCaption.textContent = "";
    return this.typeInto(this.contextCaption, caption, 0.028) + 2.2;
  }

  hideContext(): void {
    this.context.classList.remove("is-in");
  }

  /** A burst of interference across the glass. */
  glitch(): void {
    this.el.classList.remove("is-glitch");
    void this.el.offsetWidth;
    this.el.classList.add("is-glitch");
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    for (const t of this.timers) clearTimeout(t);
    for (const c of this.cleanup) c();
    this.el.remove();
  }

  private typeInto(el: HTMLElement, text: string, perChar: number, done?: () => void): number {
    el.textContent = "";
    let i = 0;
    const step = () => {
      i++;
      el.textContent = text.slice(0, i);
      if (i % 2 === 0) this.onTick();
      if (i < text.length) this.later(step, perChar);
      else done?.();
    };
    if (text.length) this.later(step, perChar);
    else done?.();
    return text.length * perChar;
  }

  private later(fn: () => void, seconds: number): void {
    const t = window.setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, seconds * 1000);
    this.timers.add(t);
  }

  private drawEcg(t: number): void {
    if (!this.bpm) return;
    const c = this.ecg.getContext("2d")!;
    const w = this.ecg.width;
    const h = this.ecg.height;
    c.clearRect(0, 0, w, h);
    c.strokeStyle = "rgba(255, 80, 70, 0.9)";
    c.lineWidth = 2;
    c.beginPath();
    const period = 60000 / this.bpm;
    for (let x = 0; x <= w; x += 2) {
      const ms = t - (w - x) * 6;
      const phase = (((ms % period) + period) % period) / period;
      let y = 0;
      if (phase < 0.04) y = Math.sin((phase / 0.04) * Math.PI) * 0.12;
      else if (phase > 0.1 && phase < 0.13) y = -0.15;
      else if (phase >= 0.13 && phase < 0.16) y = 0.95;
      else if (phase >= 0.16 && phase < 0.19) y = -0.3;
      else if (phase > 0.32 && phase < 0.42) y = Math.sin(((phase - 0.32) / 0.1) * Math.PI) * 0.22;
      const py = h * 0.6 - y * h * 0.5;
      if (x === 0) c.moveTo(x, py);
      else c.lineTo(x, py);
    }
    c.stroke();
    c.fillStyle = "rgba(255, 120, 110, 0.9)";
    c.font = "600 12px ui-monospace, monospace";
    c.fillText(`${Math.round(this.bpm)} BPM`, 4, 14);
    // The heartbeat sound is the prologue's job; this only marks the beat.
    const beatNow = Math.floor(t / period);
    if (beatNow !== this.beat) this.beat = beatNow;
  }
}

// ---------- The context images (drawn, red duotone, like old footage on the glass) ----------

type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;

function rand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** A standing person seen from behind or front: head, shoulders, coat. */
function person(c: CanvasRenderingContext2D, x: number, base: number, h: number, opts: { umbrella?: boolean; hunch?: number } = {}): void {
  const hw = h * 0.16;
  const hunch = opts.hunch ?? 0;
  c.beginPath();
  c.moveTo(x - hw, base);
  c.quadraticCurveTo(x - hw * 1.1, base - h * 0.55, x - hw * 0.85 + hunch, base - h * 0.78);
  c.quadraticCurveTo(x + hunch, base - h * 0.86, x + hw * 0.85 + hunch, base - h * 0.78);
  c.quadraticCurveTo(x + hw * 1.1, base - h * 0.55, x + hw, base);
  c.closePath();
  c.fill();
  c.beginPath();
  c.ellipse(x + hunch * 1.4, base - h * 0.89, h * 0.075, h * 0.095, 0, 0, Math.PI * 2);
  c.fill();
  if (opts.umbrella) {
    c.beginPath();
    c.moveTo(x - h * 0.32, base - h * 1.02);
    c.quadraticCurveTo(x, base - h * 1.3, x + h * 0.32, base - h * 1.02);
    c.closePath();
    c.fill();
    c.fillRect(x - 1, base - h * 1.05, 2, h * 0.35);
  }
}

/** Scanlines, grain and a vignette over the whole image: it's footage on a visor. */
function finish(c: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  const r = rand(seed);
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = `rgba(255, 220, 210, ${r() * 0.05})`;
    c.fillRect(r() * w, r() * h, 1.5, 1.5);
  }
  c.fillStyle = "rgba(0, 0, 0, 0.18)";
  for (let y = 0; y < h; y += 3) c.fillRect(0, y, w, 1);
  const v = c.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, h * 0.85);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.75)");
  c.fillStyle = v;
  c.fillRect(0, 0, w, h);
}

const DRAW: Record<ContextImage, Draw> = {
  /** Rain over a cemetery: a flag on a coffin, his photograph, mourners under umbrellas. */
  funeral(c, w, h) {
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#2a1414");
    sky.addColorStop(1, "#0c0606");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    const r = rand(7);
    // Headstones in the distance.
    c.fillStyle = "#1c0e0e";
    for (let i = 0; i < 26; i++) {
      const x = r() * w;
      const y = h * 0.56 + r() * 40;
      c.fillRect(x, y - 26, 18, 26);
      c.beginPath();
      c.arc(x + 9, y - 26, 9, Math.PI, 0);
      c.fill();
    }
    c.fillStyle = "#140909";
    c.fillRect(0, h * 0.64, w, h);
    // The coffin under a flag, and his photograph on a stand.
    c.fillStyle = "#3a1d1a";
    c.fillRect(w * 0.36, h * 0.6, w * 0.28, h * 0.09);
    c.fillStyle = "#6e2f28";
    c.fillRect(w * 0.36, h * 0.6, w * 0.28, h * 0.035);
    c.fillStyle = "#b8a49c";
    c.fillRect(w * 0.47, h * 0.605, w * 0.06, h * 0.02);
    c.fillStyle = "#2c1513";
    c.fillRect(w * 0.705, h * 0.4, w * 0.075, h * 0.14);
    c.fillStyle = "#5a3a34";
    c.fillRect(w * 0.712, h * 0.41, w * 0.061, h * 0.12);
    c.fillStyle = "#24110f";
    person(c, w * 0.742, h * 0.53, h * 0.11);
    c.fillRect(w * 0.738, h * 0.54, 3, h * 0.12);
    // Mourners at either side, leaving the coffin and his photograph in view.
    c.fillStyle = "#050202";
    for (const fx of [0.04, 0.13, 0.22, 0.3, 0.82, 0.9, 0.98]) person(c, w * fx + r() * 16, h + 10, h * (0.46 + r() * 0.1), { umbrella: r() < 0.7 });
    c.fillStyle = "#0a0404";
    for (const fx of [0.38, 0.46, 0.55, 0.63]) person(c, w * fx + r() * 10, h + 30, h * 0.3, {});
    // Rain.
    c.strokeStyle = "rgba(255, 190, 180, 0.12)";
    c.lineWidth = 1;
    for (let i = 0; i < 420; i++) {
      const x = r() * w;
      const y = r() * h;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x - 4, y + 16);
      c.stroke();
    }
    finish(c, w, h, 11);
  },

  /** Ostra burning: a skyline, a bus on fire at the depot, smoke. */
  ostra(c, w, h) {
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#1a0806");
    sky.addColorStop(0.6, "#5a1a0c");
    sky.addColorStop(1, "#140604");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    const r = rand(23);
    // Smoke columns.
    for (let i = 0; i < 70; i++) {
      const x = w * 0.5 + (r() - 0.5) * w * 0.3 + i * 2;
      const y = h * 0.6 - i * 6 - r() * 30;
      c.fillStyle = `rgba(20, 8, 6, ${0.25 + r() * 0.2})`;
      c.beginPath();
      c.arc(x, y, 30 + i * 1.2, 0, Math.PI * 2);
      c.fill();
    }
    // Skyline.
    c.fillStyle = "#0a0302";
    let x = 0;
    while (x < w) {
      const bw = 30 + r() * 70;
      const bh = 80 + r() * 160;
      c.fillRect(x, h * 0.7 - bh, bw, bh + 10);
      x += bw + 4;
    }
    // Fire glow and the burning bus.
    const glow = c.createRadialGradient(w * 0.5, h * 0.72, 10, w * 0.5, h * 0.72, w * 0.35);
    glow.addColorStop(0, "rgba(255, 160, 60, 0.9)");
    glow.addColorStop(0.3, "rgba(255, 80, 20, 0.45)");
    glow.addColorStop(1, "rgba(255, 40, 0, 0)");
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#070201";
    c.fillRect(0, h * 0.78, w, h);
    c.fillRect(w * 0.36, h * 0.66, w * 0.28, h * 0.12);
    c.fillStyle = "rgba(255, 150, 60, 0.85)";
    for (let i = 0; i < 6; i++) c.fillRect(w * (0.38 + i * 0.042), h * 0.68, w * 0.028, h * 0.035);
    for (let i = 0; i < 14; i++) {
      c.fillStyle = `rgba(255, ${120 + r() * 100}, 40, ${0.5 + r() * 0.4})`;
      c.beginPath();
      const fx = w * 0.38 + r() * w * 0.24;
      c.moveTo(fx - 14, h * 0.67);
      c.quadraticCurveTo(fx, h * (0.52 + r() * 0.06), fx + 14, h * 0.67);
      c.fill();
    }
    finish(c, w, h, 29);
  },

  /** "What they are": a crowd of hunched shapes, red eyes, target brackets. */
  crowd(c, w, h) {
    c.fillStyle = "#0a0405";
    c.fillRect(0, 0, w, h);
    const fog = c.createLinearGradient(0, h * 0.3, 0, h);
    fog.addColorStop(0, "rgba(90, 20, 18, 0)");
    fog.addColorStop(1, "rgba(90, 20, 18, 0.5)");
    c.fillStyle = fog;
    c.fillRect(0, 0, w, h);
    const r = rand(41);
    const rows = [
      { n: 16, base: h * 0.62, size: h * 0.22, shade: "#1e0b0b" },
      { n: 11, base: h * 0.8, size: h * 0.36, shade: "#120606" },
      { n: 7, base: h * 1.08, size: h * 0.62, shade: "#060202" },
    ];
    const eyes: [number, number, number][] = [];
    for (const row of rows) {
      c.fillStyle = row.shade;
      for (let i = 0; i < row.n; i++) {
        const x = (i + 0.5 + (r() - 0.5) * 0.6) * (w / row.n);
        const hunch = row.size * (0.06 + r() * 0.08) * (r() < 0.5 ? -1 : 1);
        person(c, x, row.base, row.size, { hunch });
        eyes.push([x + hunch * 1.4, row.base - row.size * 0.9, row.size]);
      }
    }
    for (const [x, y, s] of eyes) {
      c.fillStyle = "rgba(255, 50, 30, 0.95)";
      c.shadowColor = "rgba(255, 40, 20, 1)";
      c.shadowBlur = s * 0.08;
      c.fillRect(x - s * 0.035, y, s * 0.02, s * 0.012);
      c.fillRect(x + s * 0.015, y, s * 0.02, s * 0.012);
    }
    c.shadowBlur = 0;
    // Target brackets on a few of them.
    c.strokeStyle = "rgba(255, 70, 60, 0.85)";
    c.lineWidth = 2;
    c.font = "600 13px ui-monospace, monospace";
    c.fillStyle = "rgba(255, 90, 80, 0.95)";
    for (const [x, y, s] of eyes.filter((_, i) => i % 4 === 1)) {
      const bw = s * 0.32;
      const top = y - s * 0.12;
      const k = bw * 0.25;
      for (const [sx, sy, dx, dy] of [
        [x - bw / 2, top, 1, 1],
        [x + bw / 2, top, -1, 1],
        [x - bw / 2, top + bw * 1.3, 1, -1],
        [x + bw / 2, top + bw * 1.3, -1, -1],
      ] as const) {
        c.beginPath();
        c.moveTo(sx + dx * k, sy);
        c.lineTo(sx, sy);
        c.lineTo(sx, sy + dy * k);
        c.stroke();
      }
      c.fillText("HOSTILE", x - bw / 2, top - 6);
    }
    finish(c, w, h, 43);
  },

  /** The recruitment poster: a soldier with a lit visor, sunburst, slogan. */
  poster(c, w, h) {
    c.fillStyle = "#2a0c0a";
    c.fillRect(0, 0, w, h);
    // Sunburst.
    c.save();
    c.translate(w * 0.32, h * 0.42);
    for (let i = 0; i < 24; i++) {
      c.rotate((Math.PI * 2) / 24);
      c.fillStyle = i % 2 ? "rgba(140, 40, 30, 0.55)" : "rgba(60, 16, 12, 0.4)";
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(w, -60);
      c.lineTo(w, 60);
      c.closePath();
      c.fill();
    }
    c.restore();
    // The soldier: helmet, shoulders, the visor's red line.
    c.fillStyle = "#0c0404";
    const sx = w * 0.32;
    const base = h * 1.02;
    c.beginPath();
    c.moveTo(sx - w * 0.2, base);
    c.quadraticCurveTo(sx - w * 0.21, h * 0.6, sx - w * 0.08, h * 0.55);
    c.lineTo(sx + w * 0.08, h * 0.55);
    c.quadraticCurveTo(sx + w * 0.21, h * 0.6, sx + w * 0.2, base);
    c.fill();
    c.beginPath();
    c.ellipse(sx, h * 0.4, w * 0.075, h * 0.15, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.ellipse(sx, h * 0.3, w * 0.095, h * 0.11, 0, Math.PI, 0);
    c.fill();
    c.fillStyle = "rgba(255, 60, 40, 1)";
    c.shadowColor = "rgba(255, 40, 20, 1)";
    c.shadowBlur = 22;
    c.fillRect(sx - w * 0.06, h * 0.355, w * 0.12, h * 0.025);
    c.shadowBlur = 0;
    // Slogan.
    c.fillStyle = "#e8d8c8";
    c.font = "900 76px Georgia, serif";
    c.fillText("VESSA", w * 0.56, h * 0.3);
    c.fillText("MUST BE", w * 0.56, h * 0.45);
    c.fillStyle = "#ff4b3a";
    c.fillText("FREED", w * 0.56, h * 0.6);
    c.fillStyle = "#c9b8a8";
    c.font = "600 22px ui-monospace, monospace";
    c.fillText("ENLIST · PROTECT · BELIEVE", w * 0.56, h * 0.7);
    c.font = "500 15px ui-monospace, monospace";
    c.fillStyle = "rgba(201, 184, 168, 0.6)";
    c.fillText("THE CONCORD REMEMBERS ITS OWN", w * 0.56, h * 0.76);
    finish(c, w, h, 53);
  },
};
