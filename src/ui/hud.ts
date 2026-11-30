import type { Companion, GameState, TrustLevel } from "../game/state";

/**
 * Everything drawn over the game: crosshair, objective, subtitles, choice
 * cards, quick-time events, evidence close-ups, keypad, slides, fades, toasts,
 * the detection meter and the debug panel.
 *
 * Each interactive piece returns a Promise and can be driven by keyboard,
 * mouse or touch. `cancelAll()` rejects whatever is open (used when a step is
 * restarted).
 */

export interface InspectCard {
  title: string;
  /** Paragraphs. Wrap words in [[double brackets]] to have Vigil redact them. */
  body: string[];
  /** Small caption, e.g. "Letter, found on a table". */
  kind?: string;
  /** Aren's line after reading. */
  line?: string;
  /** Vigil's cover story shown over redacted words. */
  redaction?: string;
}

export interface InspectResult {
  /** True if the player held to see past Vigil's redaction. */
  resisted: boolean;
}

export interface Slide {
  title?: string;
  text: string;
  /** Simple CSS art: "funeral", "poster", "visor", "dawn", "fire", "radio", "grave", "road", "none". */
  art?: string;
  caption?: string;
}

type Cancel = (reason: unknown) => void;

export class Cancelled extends Error {
  constructor() {
    super("cancelled");
  }
}

export class Hud {
  readonly root: HTMLElement;
  private crosshair: HTMLElement;
  private objective: HTMLElement;
  private vigil: HTMLElement;
  private status: HTMLElement;
  private toast: HTMLElement;
  private prompt: HTMLElement;
  private subtitle: HTMLElement;
  private detect: HTMLElement;
  private hurt: HTMLElement;
  private hitDir: HTMLElement;
  private hitDirTimer = 0;
  private vitals: HTMLElement;
  private shownHealth = -1;
  private fadeEl: HTMLElement;
  private modal: HTMLElement;
  private marker: HTMLElement;
  private toastTimer = 0;
  private hitTimer = 0;
  private hurtLevel = 0;
  private cancels = new Set<Cancel>();
  private debug: HTMLElement | null = null;
  private fps: HTMLElement | null = null;
  /** Set by the engine: true while a modal needs the mouse cursor. */
  onModalChange: (open: boolean, needsCursor: boolean) => void = () => undefined;
  onSound: (kind: "click" | "success" | "fail" | "tick") => void = () => undefined;
  qteAuto = false;
  touch: boolean;

  constructor(root: HTMLElement, touch: boolean) {
    this.root = root;
    this.touch = touch;
    root.insertAdjacentHTML(
      "beforeend",
      `<div class="crosshair" aria-hidden="true"></div>
       <div class="marker" aria-hidden="true" hidden></div>
       <div class="vigil" aria-live="polite"></div>
       <div class="objective" aria-live="polite"></div>
       <div class="status"></div>
       <div class="detect" aria-hidden="true"><div class="detect-fill"></div><span>WATCHED</span></div>
       <div class="hurt" aria-hidden="true"></div>
       <div class="hit-dir" aria-hidden="true"><i></i></div>
       <div class="vitals" aria-hidden="true"><b>VITALS</b><span><i></i></span><em>100</em></div>
       <div class="prompt" hidden></div>
       <div class="subtitle" aria-live="polite" hidden></div>
       <div class="toast" role="status"></div>
       <div class="modal" hidden></div>
       <div class="fade"></div>`,
    );
    this.crosshair = root.querySelector(".crosshair")!;
    this.marker = root.querySelector(".marker")!;
    this.vigil = root.querySelector(".vigil")!;
    this.objective = root.querySelector(".objective")!;
    this.status = root.querySelector(".status")!;
    this.detect = root.querySelector(".detect")!;
    this.hurt = root.querySelector(".hurt")!;
    this.hitDir = root.querySelector(".hit-dir")!;
    this.vitals = root.querySelector(".vitals")!;
    this.prompt = root.querySelector(".prompt")!;
    this.subtitle = root.querySelector(".subtitle")!;
    this.toast = root.querySelector(".toast")!;
    this.modal = root.querySelector(".modal")!;
    this.fadeEl = root.querySelector(".fade")!;
  }

  /** Rejects every open prompt; used when a step restarts or the player quits. */
  cancelAll(): void {
    for (const c of [...this.cancels]) c(new Cancelled());
    this.cancels.clear();
    this.closeModal();
    this.subtitle.hidden = true;
    this.prompt.hidden = true;
  }

  setLargeSubtitles(large: boolean): void {
    this.root.classList.toggle("subs-large", large);
  }

  /** Hides the gameplay HUD in menus and cutscenes. */
  setGameplayVisible(visible: boolean): void {
    this.root.classList.toggle("hud-hidden", !visible);
  }

  // ---------- Per-frame HUD ----------

  update(
    dt: number,
    view: { aiming: boolean; armed: boolean; crouching: boolean; inCover: boolean; detection: number; health: number; combat?: boolean },
  ): void {
    // Vitals: shown in a fight or whenever Aren is hurt.
    const hp = Math.max(0, Math.round(view.health));
    this.vitals.classList.toggle("is-on", !!view.combat || hp < 100);
    if (hp !== this.shownHealth) {
      this.shownHealth = hp;
      (this.vitals.querySelector("span i") as HTMLElement).style.transform = `scaleX(${(hp / 100).toFixed(3)})`;
      this.vitals.querySelector("em")!.textContent = String(hp);
      this.vitals.classList.toggle("is-low", hp < 35);
    }
    if (this.hitDirTimer > 0) {
      this.hitDirTimer -= dt;
      if (this.hitDirTimer <= 0) this.hitDir.classList.remove("is-on");
    }
    this.crosshair.classList.toggle("is-aiming", view.aiming && view.armed);
    this.crosshair.hidden = !view.armed;
    const text = view.inCover ? "IN COVER" : view.crouching ? "CROUCHED" : "";
    if (this.status.textContent !== text) this.status.textContent = text;

    this.detect.classList.toggle("is-on", view.detection > 0.02);
    (this.detect.firstElementChild as HTMLElement).style.transform = `scaleX(${view.detection.toFixed(3)})`;

    const hurt = Math.max(0, 1 - view.health / 100);
    this.hurtLevel += (hurt - this.hurtLevel) * Math.min(1, dt * 6);
    this.hurt.style.opacity = this.hurtLevel.toFixed(3);

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove("is-shown");
    }
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.crosshair.classList.remove("is-hit");
    }
  }

  setVigil(text: string, stage: string): void {
    this.vigil.textContent = text;
    this.vigil.dataset.stage = stage;
  }

  setObjective(text: string | null): void {
    this.objective.textContent = text ?? "";
    this.objective.classList.toggle("is-shown", !!text);
    if (text) {
      this.objective.classList.remove("is-new");
      void this.objective.offsetWidth;
      this.objective.classList.add("is-new");
    }
  }

  /** Places the objective marker at screen coords, or hides it. */
  setMarker(screen: { x: number; y: number; dist: number; offscreen: boolean } | null): void {
    if (!screen) {
      this.marker.hidden = true;
      return;
    }
    this.marker.hidden = false;
    this.marker.classList.toggle("is-edge", screen.offscreen);
    this.marker.style.transform = `translate(${screen.x.toFixed(0)}px, ${screen.y.toFixed(0)}px)`;
    this.marker.dataset.dist = `${Math.round(screen.dist)} m`;
  }

  setPrompt(text: string | null): void {
    if (!text) {
      this.prompt.hidden = true;
      return;
    }
    this.prompt.hidden = false;
    const key = this.touch ? "USE" : "E";
    const html = `<kbd>${key}</kbd> ${escapeHtml(text)}`;
    if (this.prompt.innerHTML !== html) this.prompt.innerHTML = html;
  }

  showToast(text: string, seconds = 2.5): void {
    this.toast.textContent = text;
    this.toast.classList.add("is-shown");
    this.toastTimer = seconds;
  }

  /** A hit from an enemy: a red arc on the edge of the view, pointing where it came from (radians, 0 = ahead, + = right). */
  hitFrom(angle: number): void {
    this.hitDir.style.transform = `rotate(${angle}rad)`;
    this.hitDir.classList.remove("is-on");
    void this.hitDir.offsetWidth;
    this.hitDir.classList.add("is-on");
    this.hitDirTimer = 1.1;
  }

  flashHit(): void {
    this.crosshair.classList.add("is-hit");
    this.hitTimer = 0.15;
  }

  setFps(fps: number): void {
    if (this.fps) this.fps.textContent = `${Math.round(fps)} fps`;
  }

  // ---------- Subtitles ----------

  /**
   * Shows a line of dialogue. Resolves after a reading time, or early when the
   * player presses Space/Enter or taps the subtitle.
   */
  say(
    speaker: string,
    text: string,
    opts: { radio?: boolean; vigil?: boolean; glitch?: boolean; translated?: boolean; seconds?: number } = {},
  ): Promise<void> {
    const seconds = opts.seconds ?? Math.min(7, 1.6 + text.length * 0.045);
    const shown = opts.glitch ? glitchText(text) : text;
    this.subtitle.hidden = false;
    this.subtitle.className = `subtitle${opts.radio ? " is-radio" : ""}${opts.vigil ? " is-vigil" : ""}${opts.translated ? " is-translated" : ""}`;
    this.subtitle.innerHTML = `${speaker ? `<b>${escapeHtml(speaker)}</b>` : ""}<span>${escapeHtml(shown)}</span>`;
    return new Promise<void>((resolve, reject) => {
      let left = seconds;
      let last = performance.now();
      let timer = 0;
      const finish = () => {
        cleanup();
        this.subtitle.hidden = true;
        resolve();
      };
      const onKey = (e: KeyboardEvent) => {
        if ((e.code === "Space" || e.code === "Enter") && !this.modal.childElementCount && seconds - left > 0.35) finish();
      };
      const onTap = () => {
        if (seconds - left > 0.35) finish();
      };
      // Count time with frames, so paused time doesn't count.
      const tick = () => {
        const now = performance.now();
        if (!document.hidden && !this.root.classList.contains("is-paused")) left -= (now - last) / 1000;
        last = now;
        if (left <= 0) finish();
        else timer = requestAnimationFrame(tick);
      };
      const cancel: Cancel = (r) => {
        cleanup();
        reject(r);
      };
      const cleanup = () => {
        cancelAnimationFrame(timer);
        window.removeEventListener("keydown", onKey);
        this.subtitle.removeEventListener("pointerdown", onTap);
        this.cancels.delete(cancel);
      };
      this.cancels.add(cancel);
      window.addEventListener("keydown", onKey);
      this.subtitle.addEventListener("pointerdown", onTap);
      timer = requestAnimationFrame(tick);
    });
  }

  // ---------- Modals ----------

  private openModal(html: string, cls: string, needsCursor: boolean): HTMLElement {
    this.modal.hidden = false;
    this.modal.className = `modal ${cls}`;
    this.modal.innerHTML = html;
    this.onModalChange(true, needsCursor);
    return this.modal;
  }

  private closeModal(): void {
    if (this.modal.hidden) return;
    this.modal.hidden = true;
    this.modal.innerHTML = "";
    this.onModalChange(false, false);
  }

  private track<T>(setup: (resolve: (v: T) => void, cleanup: (fn: () => void) => void) => void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const cleanups: (() => void)[] = [];
      const done = () => {
        for (const c of cleanups) c();
        this.cancels.delete(cancel);
      };
      const cancel: Cancel = (r) => {
        done();
        reject(r);
      };
      this.cancels.add(cancel);
      setup(
        (v) => {
          done();
          this.closeModal();
          resolve(v);
        },
        (fn) => cleanups.push(fn),
      );
    });
  }

  /** Up to three choice cards. Resolves with the index picked. */
  choice(prompt: string, options: { label: string; detail?: string }[]): Promise<number> {
    const html = `<div class="choice">
        <p class="choice-prompt">${escapeHtml(prompt)}</p>
        <div class="choice-cards">${options
          .map(
            (o, i) =>
              `<button type="button" class="choice-card" data-i="${i}"><kbd>${i + 1}</kbd><strong>${escapeHtml(o.label)}</strong>${
                o.detail ? `<span>${escapeHtml(o.detail)}</span>` : ""
              }</button>`,
          )
          .join("")}</div></div>`;
    const el = this.openModal(html, "is-choice", true);
    return this.track<number>((resolve, cleanup) => {
      const pick = (i: number) => {
        this.onSound("click");
        resolve(i);
      };
      const onKey = (e: KeyboardEvent) => {
        const n = Number(e.key) - 1;
        if (n >= 0 && n < options.length) pick(n);
      };
      window.addEventListener("keydown", onKey);
      cleanup(() => window.removeEventListener("keydown", onKey));
      el.querySelectorAll<HTMLButtonElement>(".choice-card").forEach((b) => b.addEventListener("click", () => pick(Number(b.dataset.i))));
      el.querySelector<HTMLButtonElement>(".choice-card")?.focus({ preventScroll: true });
    });
  }

  /**
   * Quick-time event. "press": tap once before time runs out. "hold": keep
   * holding until the ring fills. "mash": press `count` times. Resolves true on success.
   */
  qte(opts: { label: string; mode?: "press" | "hold" | "mash"; seconds?: number; count?: number }): Promise<boolean> {
    const mode = opts.mode ?? "press";
    const seconds = opts.seconds ?? 2.5;
    const count = opts.count ?? 6;
    const key = this.touch ? "" : `<kbd>${mode === "hold" ? "Hold Space" : "Space"}</kbd>`;
    const html = `<div class="qte" data-mode="${mode}">
        <svg viewBox="0 0 100 100" class="qte-ring"><circle cx="50" cy="50" r="44" class="qte-track"/><circle cx="50" cy="50" r="44" class="qte-fill" pathLength="1"/></svg>
        <button type="button" class="qte-btn">${escapeHtml(opts.label)}</button>
        <p class="qte-hint">${key} ${mode === "hold" ? "hold" : mode === "mash" ? "press repeatedly" : ""}</p>
      </div>`;
    const el = this.openModal(html, "is-qte", false);
    const fill = el.querySelector<SVGCircleElement>(".qte-fill")!;
    const btn = el.querySelector<HTMLButtonElement>(".qte-btn")!;
    return this.track<boolean>((resolve, cleanup) => {
      let held = false;
      let progress = 0;
      let presses = 0;
      let left = seconds;
      let last = performance.now();
      let raf = 0;
      let finished = false;
      const end = (ok: boolean) => {
        if (finished) return;
        finished = true;
        el.querySelector(".qte")!.classList.add(ok ? "is-hit" : "is-missed");
        this.onSound(ok ? "success" : "fail");
        setTimeout(() => resolve(ok), 380);
      };
      const press = () => {
        if (finished) return;
        if (mode === "press") end(true);
        else if (mode === "mash") {
          presses++;
          this.onSound("tick");
          if (presses >= count) end(true);
        } else held = true;
      };
      const release = () => (held = false);
      const onDown = (e: KeyboardEvent) => {
        if (e.repeat) return;
        if (e.code === "Space" || e.code === "Enter" || e.code === "KeyE") {
          e.preventDefault();
          press();
        }
      };
      const onUp = (e: KeyboardEvent) => {
        if (e.code === "Space" || e.code === "Enter" || e.code === "KeyE") release();
      };
      const tick = () => {
        const now = performance.now();
        const dt = this.root.classList.contains("is-paused") ? 0 : (now - last) / 1000;
        last = now;
        if (!finished) {
          if (this.qteAuto) {
            progress += dt / 0.9;
            if (progress >= 1) end(true);
          } else if (mode === "hold") {
            progress = held ? progress + dt / seconds : Math.max(0, progress - dt / (seconds * 2));
            if (progress >= 1) end(true);
          } else {
            left -= dt;
            progress = mode === "mash" ? presses / count : 1 - left / seconds;
            if (left <= 0) end(false);
          }
          fill.style.strokeDashoffset = String(1 - Math.min(1, progress));
          if (mode === "press") el.querySelector(".qte")!.classList.toggle("is-late", left < seconds * 0.3);
        }
        raf = requestAnimationFrame(tick);
      };
      window.addEventListener("keydown", onDown);
      window.addEventListener("keyup", onUp);
      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        press();
      });
      btn.addEventListener("pointerup", release);
      btn.addEventListener("pointerleave", release);
      btn.addEventListener("pointercancel", release);
      raf = requestAnimationFrame(tick);
      cleanup(() => {
        cancelAnimationFrame(raf);
        window.removeEventListener("keydown", onDown);
        window.removeEventListener("keyup", onUp);
      });
    });
  }

  /**
   * Timing bar: a needle sweeps back and forth; stop it in the green zone
   * `hits` times. Misses cost a little time. Resolves true on success, false if time runs out.
   */
  timing(opts: { label: string; hits?: number; speed?: number; zone?: number; seconds?: number }): Promise<boolean> {
    const hits = opts.hits ?? 3;
    const speed = opts.speed ?? 1.1;
    const zoneSize = opts.zone ?? 0.16;
    const seconds = opts.seconds ?? 14;
    const html = `<div class="timing">
        <p class="timing-label">${escapeHtml(opts.label)}</p>
        <div class="timing-bar"><div class="timing-zone"></div><div class="timing-needle"></div></div>
        <div class="timing-pips">${Array.from({ length: hits }, () => "<i></i>").join("")}</div>
        <button type="button" class="qte-btn timing-btn">${this.touch ? "TAP" : "<kbd>Space</kbd>"}</button>
      </div>`;
    const el = this.openModal(html, "is-qte", false);
    const zone = el.querySelector<HTMLElement>(".timing-zone")!;
    const needle = el.querySelector<HTMLElement>(".timing-needle")!;
    const pips = [...el.querySelectorAll<HTMLElement>(".timing-pips i")];
    return this.track<boolean>((resolve, cleanup) => {
      let pos = 0;
      let dir = 1;
      let zoneStart = 0;
      let got = 0;
      let left = seconds;
      let last = performance.now();
      let raf = 0;
      let finished = false;
      const placeZone = () => {
        zoneStart = 0.1 + Math.random() * (0.8 - zoneSize);
        zone.style.left = `${zoneStart * 100}%`;
        zone.style.width = `${zoneSize * 100}%`;
      };
      placeZone();
      const end = (ok: boolean) => {
        if (finished) return;
        finished = true;
        this.onSound(ok ? "success" : "fail");
        setTimeout(() => resolve(ok), 350);
      };
      const hit = () => {
        if (finished) return;
        if (this.qteAuto || (pos >= zoneStart && pos <= zoneStart + zoneSize)) {
          pips[got]?.classList.add("is-on");
          got++;
          this.onSound("tick");
          if (got >= hits) end(true);
          else placeZone();
        } else {
          left -= 1.5;
          el.querySelector(".timing-bar")!.classList.remove("is-miss");
          void (el.querySelector(".timing-bar") as HTMLElement).offsetWidth;
          el.querySelector(".timing-bar")!.classList.add("is-miss");
          this.onSound("fail");
        }
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.repeat) return;
        if (e.code === "Space" || e.code === "Enter" || e.code === "KeyE") {
          e.preventDefault();
          hit();
        }
      };
      const tick = () => {
        const now = performance.now();
        // Capped so a slow frame can't jump the needle over the zone (slow phones get a slower needle).
        const dt = this.root.classList.contains("is-paused") ? 0 : Math.min(0.06, (now - last) / 1000);
        last = now;
        if (!finished) {
          const prev = pos;
          pos += dir * speed * dt;
          if (pos > 1) {
            pos = 1;
            dir = -1;
          } else if (pos < 0) {
            pos = 0;
            dir = 1;
          }
          needle.style.left = `${pos * 100}%`;
          left -= dt;
          // Auto mode: hit if the needle touched the zone at any point this frame.
          const lo = Math.min(prev, pos);
          const hi = Math.max(prev, pos);
          if (this.qteAuto && hi >= zoneStart && lo <= zoneStart + zoneSize) hit();
          if (left <= 0) end(false);
        }
        raf = requestAnimationFrame(tick);
      };
      window.addEventListener("keydown", onKey);
      el.querySelector(".timing-btn")!.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        hit();
      });
      raf = requestAnimationFrame(tick);
      cleanup(() => {
        cancelAnimationFrame(raf);
        window.removeEventListener("keydown", onKey);
      });
    });
  }

  /**
   * Evidence close-up. If the card has [[redacted]] words and Vigil is still
   * in control, they show as Vigil's cover story until the player holds
   * Use to resist. `holding()` reports whether the Use input is held.
   */
  inspect(card: InspectCard, opts: { vigilActive: boolean; holding: () => boolean }): Promise<InspectResult> {
    const hasRedaction = card.body.some((p) => p.includes("[["));
    const redact = hasRedaction && opts.vigilActive;
    const render = (reveal: boolean) =>
      card.body
        .map((p) => {
          const safe = escapeHtml(p);
          return `<p>${safe.replace(/\[\[(.+?)\]\]/g, (_m, words: string) =>
            reveal || !redact
              ? `<mark class="is-revealed">${words}</mark>`
              : `<mark class="is-redacted" data-cover="${escapeHtml(card.redaction ?? "CLASSIFIED")}">${"█".repeat(Math.min(24, words.length))}</mark>`,
          )}</p>`;
        })
        .join("");
    const html = `<div class="inspect">
        ${card.kind ? `<p class="inspect-kind">${escapeHtml(card.kind)}</p>` : ""}
        <h2>${escapeHtml(card.title)}</h2>
        <div class="inspect-body">${render(false)}</div>
        ${
          redact
            ? `<div class="inspect-resist"><button type="button" class="resist-btn"><span class="resist-fill"></span><span class="resist-text">VIGIL: ${escapeHtml(
                card.redaction ?? "CLASSIFIED",
              )} · ${this.touch ? "hold here" : "hold E"} to look closer</span></button></div>`
            : ""
        }
        ${card.line ? `<p class="inspect-line" hidden>${escapeHtml(card.line)}</p>` : ""}
        <button type="button" class="inspect-close">${this.touch ? "Close" : "<kbd>Space</kbd> Close"}</button>
      </div>`;
    const el = this.openModal(html, "is-inspect", true);
    return this.track<InspectResult>((resolve, cleanup) => {
      let resisted = false;
      let progress = 0;
      let pressing = false;
      let raf = 0;
      let last = performance.now();
      const line = el.querySelector<HTMLElement>(".inspect-line");
      // Show Aren's line shortly after opening, or right after resisting.
      const lineTimer = window.setTimeout(() => {
        if (line && !redact) line.hidden = false;
      }, 700);
      const fill = el.querySelector<HTMLElement>(".resist-fill");
      const tick = () => {
        const now = performance.now();
        const dt = (now - last) / 1000;
        last = now;
        if (redact && !resisted) {
          const holding = pressing || opts.holding();
          progress = holding ? progress + dt / 1.6 : Math.max(0, progress - dt);
          if (fill) fill.style.transform = `scaleX(${Math.min(1, progress)})`;
          if (progress >= 1) {
            resisted = true;
            this.onSound("success");
            el.querySelector(".inspect-body")!.innerHTML = render(true);
            el.querySelector(".inspect-resist")!.classList.add("is-done");
            el.querySelector(".resist-text")!.textContent = "Vigil overridden";
            if (line) line.hidden = false;
          }
        }
        raf = requestAnimationFrame(tick);
      };
      const close = () => {
        if (line) line.hidden = false;
        resolve({ resisted });
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.repeat) return;
        if (e.code === "Space" || e.code === "Enter" || e.code === "Escape") {
          e.preventDefault();
          close();
        }
      };
      const btn = el.querySelector<HTMLElement>(".resist-btn");
      btn?.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        pressing = true;
      });
      for (const ev of ["pointerup", "pointerleave", "pointercancel"]) btn?.addEventListener(ev, () => (pressing = false));
      el.querySelector(".inspect-close")!.addEventListener("click", close);
      window.addEventListener("keydown", onKey);
      raf = requestAnimationFrame(tick);
      cleanup(() => {
        cancelAnimationFrame(raf);
        clearTimeout(lineTimer);
        window.removeEventListener("keydown", onKey);
      });
    });
  }

  /** A door keypad. Resolves true when the right code is entered, false if the player backs off. */
  keypad(code: string, hint: string): Promise<boolean> {
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "OK"];
    const html = `<div class="keypad">
        <p class="keypad-hint">${escapeHtml(hint)}</p>
        <div class="keypad-screen">····</div>
        <div class="keypad-keys">${keys.map((k) => `<button type="button" data-k="${k}">${k}</button>`).join("")}</div>
        <button type="button" class="keypad-leave">${this.touch ? "Step back" : "<kbd>Esc</kbd> Step back"}</button>
      </div>`;
    const el = this.openModal(html, "is-keypad", true);
    const screen = el.querySelector<HTMLElement>(".keypad-screen")!;
    return this.track<boolean>((resolve, cleanup) => {
      let entry = "";
      const show = () => (screen.textContent = entry.padEnd(code.length, "·"));
      const press = (k: string) => {
        this.onSound("click");
        if (k === "C") entry = "";
        else if (k === "OK") {
          if (entry === code) {
            screen.classList.add("is-ok");
            this.onSound("success");
            setTimeout(() => resolve(true), 400);
            return;
          }
          screen.classList.remove("is-bad");
          void screen.offsetWidth;
          screen.classList.add("is-bad");
          this.onSound("fail");
          entry = "";
        } else if (entry.length < code.length) entry += k;
        show();
        if (entry.length === code.length && entry === code) press("OK");
      };
      const onKey = (e: KeyboardEvent) => {
        if (/^[0-9]$/.test(e.key)) press(e.key);
        else if (e.key === "Backspace") {
          entry = entry.slice(0, -1);
          show();
        } else if (e.key === "Enter") press("OK");
        else if (e.key === "Escape") resolve(false);
      };
      el.querySelectorAll<HTMLButtonElement>("[data-k]").forEach((b) => b.addEventListener("click", () => press(b.dataset.k!)));
      el.querySelector(".keypad-leave")!.addEventListener("click", () => resolve(false));
      window.addEventListener("keydown", onKey);
      cleanup(() => window.removeEventListener("keydown", onKey));
    });
  }

  /** Full-screen story slides (prologue, chapter cards, epilogue). Resolves after the last. */
  slides(list: Slide[], opts: { auto?: number } = {}): Promise<void> {
    let index = 0;
    const el = this.openModal(`<div class="slides"><div class="slide"></div><p class="slides-next"></p></div>`, "is-slides", true);
    const slideEl = el.querySelector<HTMLElement>(".slide")!;
    const nextEl = el.querySelector<HTMLElement>(".slides-next")!;
    const render = () => {
      const s = list[index]!;
      slideEl.classList.remove("is-in");
      void slideEl.offsetWidth;
      slideEl.innerHTML = `<div class="art art-${s.art ?? "none"}">${artHtml(s.art)}</div>
        ${s.title ? `<h2>${escapeHtml(s.title)}</h2>` : ""}
        <p>${escapeHtml(s.text)}</p>
        ${s.caption ? `<p class="slide-caption">${escapeHtml(s.caption)}</p>` : ""}`;
      slideEl.classList.add("is-in");
      nextEl.textContent = this.touch ? "Tap to continue" : "Space or click to continue";
    };
    render();
    return this.track<void>((resolve, cleanup) => {
      let shownAt = performance.now();
      let autoTimer = 0;
      const next = () => {
        if (performance.now() - shownAt < 450) return;
        this.onSound("click");
        index++;
        if (index >= list.length) resolve();
        else {
          shownAt = performance.now();
          render();
          schedule();
        }
      };
      const schedule = () => {
        clearTimeout(autoTimer);
        if (opts.auto) autoTimer = window.setTimeout(next, opts.auto * 1000);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.code === "Space" || e.code === "Enter") {
          e.preventDefault();
          next();
        }
      };
      el.addEventListener("click", next);
      window.addEventListener("keydown", onKey);
      schedule();
      cleanup(() => {
        clearTimeout(autoTimer);
        window.removeEventListener("keydown", onKey);
      });
    });
  }

  /** A chapter title card that fades in and out on its own. */
  async titleCard(title: string, subtitle: string): Promise<void> {
    const el = document.createElement("div");
    el.className = "title-card";
    el.innerHTML = `<h2>${escapeHtml(title)}</h2><p>${escapeHtml(subtitle)}</p>`;
    this.root.appendChild(el);
    await sleep(3200);
    el.classList.add("is-out");
    await sleep(800);
    el.remove();
  }

  /** Fades to black (1) or back (0). */
  fade(to: 0 | 1, seconds = 0.6): Promise<void> {
    this.fadeEl.style.transitionDuration = `${seconds}s`;
    this.fadeEl.classList.toggle("is-black", to === 1);
    return sleep(seconds * 1000);
  }

  setFadeColor(color: string): void {
    this.fadeEl.style.background = color;
  }

  // ---------- Debug panel ----------

  buildDebug(state: GameState, actions: { restartStep: () => void; resetSave: () => void; jump: (chapter: string) => void }): void {
    this.root.insertAdjacentHTML(
      "beforeend",
      `<button type="button" class="dev-toggle" aria-label="Toggle debug panel">DEV</button>
       <section class="debug" hidden>
         <div class="debug-row"><strong>Debug</strong><span class="debug-fps"></span></div>
         <label class="debug-row">Doubt <input type="range" min="0" max="100" step="1" data-k="doubt"><output data-k="doubt-out"></output></label>
         <div class="debug-row">Visor <span data-k="stage"></span></div>
         <label class="debug-row">Lena trust ${trustSelect("lena")}</label>
         <label class="debug-row">Theo trust ${trustSelect("theo")}</label>
         <div class="debug-row">Where <span data-k="where"></span></div>
         <label class="debug-row">Jump to <select data-k="jump"><option value="">…</option>${[
           "prologue",
           "act1",
           "act2",
           "act3",
           "memory",
           "act4",
           "tower",
           "finale",
         ]
           .map((c) => `<option>${c}</option>`)
           .join("")}</select></label>
         <div class="debug-row debug-buttons">
           <button type="button" data-k="restart">Restart step</button>
           <button type="button" data-k="reset">Reset save</button>
         </div>
       </section>`,
    );
    const panel = this.root.querySelector<HTMLElement>(".debug")!;
    this.debug = panel;
    this.fps = panel.querySelector(".debug-fps");
    const sync = () => {
      if (panel.hidden) return;
      panel.querySelector<HTMLInputElement>('[data-k="doubt"]')!.value = String(state.doubt);
      panel.querySelector('[data-k="doubt-out"]')!.textContent = String(state.doubt);
      panel.querySelector('[data-k="stage"]')!.textContent = state.visorStage;
      for (const who of ["lena", "theo"] as const)
        panel.querySelector<HTMLSelectElement>(`[data-k="trust-${who}"]`)!.value = state.trust(who);
      panel.querySelector('[data-k="where"]')!.textContent = `${state.chapter} / ${state.step ?? "start"}`;
    };
    const toggle = () => {
      panel.hidden = !panel.hidden;
      sync();
    };
    this.root.querySelector(".dev-toggle")!.addEventListener("click", toggle);
    window.addEventListener("keydown", (e) => {
      if (e.code === "Backquote") toggle();
    });
    state.on(sync);
    const slider = panel.querySelector<HTMLInputElement>('[data-k="doubt"]')!;
    slider.addEventListener("input", () => state.setDoubt(Number(slider.value)));
    for (const who of ["lena", "theo"] as const) {
      const select = panel.querySelector<HTMLSelectElement>(`[data-k="trust-${who}"]`)!;
      select.addEventListener("change", () => state.setTrust(who, select.value as TrustLevel));
    }
    const jump = panel.querySelector<HTMLSelectElement>('[data-k="jump"]')!;
    jump.addEventListener("change", () => {
      if (jump.value) actions.jump(jump.value);
      jump.value = "";
    });
    panel.querySelector('[data-k="restart"]')!.addEventListener("click", actions.restartStep);
    panel.querySelector('[data-k="reset"]')!.addEventListener("click", actions.resetSave);
  }

  setDebugVisible(visible: boolean): void {
    this.root.querySelector<HTMLElement>(".dev-toggle")?.toggleAttribute("hidden", !visible);
    if (!visible && this.debug) this.debug.hidden = true;
  }
}

function trustSelect(who: Companion): string {
  return `<select data-k="trust-${who}">${(["low", "medium", "high"] as const).map((v) => `<option value="${v}">${v}</option>`).join("")}</select>`;
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Breaks up Vigil's lines as the visor degrades. */
function glitchText(text: string): string {
  const chars = "█▓▒░#%&";
  return text
    .split("")
    .map((c) => (c !== " " && Math.random() < 0.12 ? chars[Math.floor(Math.random() * chars.length)] : c))
    .join("");
}

/** Simple CSS/SVG compositions for slides. No image files needed. */
function artHtml(art?: string): string {
  switch (art) {
    case "funeral":
      return `<div class="frame"><div class="photo"><i class="head"></i><i class="shoulders"></i></div></div><i class="candle"></i><i class="candle c2"></i>`;
    case "poster":
      return `<div class="poster"><b>VESSA</b><b>MUST BE</b><b class="red">FREED</b><small>ENLIST · PROTECT · BELIEVE</small></div>`;
    case "visor":
      return `<div class="visor-boot"><span>VIGIL v4.2</span><span>CALIBRATING TARGET RECOGNITION…</span><span class="ok">READY</span></div>`;
    case "radio":
      return `<div class="radio-wave">${Array.from({ length: 24 }, (_, i) => `<i style="--i:${i}"></i>`).join("")}</div>`;
    case "fire":
      return `<div class="fire-glow"></div>`;
    case "dawn":
      return `<div class="dawn-sky"><i class="sun"></i></div>`;
    case "grave":
      return `<div class="graves"><i></i><i></i><i></i></div>`;
    case "road":
      return `<div class="road"><i></i></div>`;
    default:
      return "";
  }
}
