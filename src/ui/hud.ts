import type { Companion, GameState, TrustLevel, VisorStage } from "../game/state";

const STAGE_LABEL: Record<VisorStage, string> = {
  clean: "ONLINE",
  flicker: "DISPLAY ERROR",
  fracture: "INTEGRITY LOW",
  broken: "OFFLINE",
};

/** The on-screen overlay: crosshair, Vigil status, toasts, pause screen and debug panel. */
export class Hud {
  private crosshair: HTMLElement;
  private vigil: HTMLElement;
  private status: HTMLElement;
  private toast: HTMLElement;
  private pause: HTMLElement;
  private debug: HTMLElement | null = null;
  private fps: HTMLElement | null = null;
  private toastTimer = 0;
  private hitTimer = 0;

  constructor(private root: HTMLElement, private state: GameState, touch: boolean) {
    root.insertAdjacentHTML(
      "beforeend",
      `<div class="crosshair" aria-hidden="true"></div>
       <div class="vigil" aria-live="polite"></div>
       <div class="status"></div>
       <div class="toast" role="status"></div>
       <div class="pause">
         <div class="pause-card">
           <h1>BEFORE DAWN</h1>
           <p class="pause-sub">Act 1 — The Rail Yard · Foundation build</p>
           <button type="button" class="pause-play">${touch ? "Tap to play" : "Click to play"}</button>
           <ul class="pause-help">${
             touch
               ? "<li>Left thumb: move (push all the way to run)</li><li>Right side: drag to look</li><li>AIM toggles aiming; FIRE shoots</li><li>CROUCH next to a crate to take cover</li>"
               : "<li>WASD: move · Shift: run · C: crouch</li><li>Mouse: look · Right click: aim · Left click: fire</li><li>E: use · Esc: pause · ` (backquote): debug panel</li>"
           }</ul>
         </div>
       </div>`,
    );
    this.crosshair = root.querySelector(".crosshair")!;
    this.vigil = root.querySelector(".vigil")!;
    this.status = root.querySelector(".status")!;
    this.toast = root.querySelector(".toast")!;
    this.pause = root.querySelector(".pause")!;
    this.renderVigil();
    state.on((e) => {
      if (e.type === "doubt" || e.type === "reset") this.renderVigil();
      this.syncDebug();
    });
  }

  onPlay(handler: () => void): void {
    this.pause.querySelector(".pause-play")!.addEventListener("click", handler);
  }

  setPaused(paused: boolean): void {
    this.pause.classList.toggle("is-hidden", !paused);
  }

  update(dt: number, view: { aiming: boolean; crouching: boolean; inCover: boolean }): void {
    this.crosshair.classList.toggle("is-aiming", view.aiming);
    const chips = [view.inCover ? "IN COVER" : view.crouching ? "CROUCHED" : ""].filter(Boolean);
    const text = chips.join(" · ");
    if (this.status.textContent !== text) this.status.textContent = text;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove("is-shown");
    }
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.crosshair.classList.remove("is-hit");
    }
  }

  showToast(text: string, seconds = 2.5): void {
    this.toast.textContent = text;
    this.toast.classList.add("is-shown");
    this.toastTimer = seconds;
  }

  flashHit(): void {
    this.crosshair.classList.add("is-hit");
    this.hitTimer = 0.15;
  }

  setFps(fps: number): void {
    if (this.fps) this.fps.textContent = `${Math.round(fps)} fps`;
  }

  /** Debug panel for testing story state. Toggle with the backquote key or the DEV button. */
  buildDebug(actions: { respawn: () => void; resetSave: () => void }): void {
    this.root.insertAdjacentHTML(
      "beforeend",
      `<button type="button" class="dev-toggle" aria-label="Toggle debug panel">DEV</button>
       <section class="debug" hidden>
         <div class="debug-row"><strong>Debug</strong><span class="debug-fps"></span></div>
         <label class="debug-row">Doubt <input type="range" min="0" max="100" step="1" data-k="doubt"><output data-k="doubt-out"></output></label>
         <div class="debug-row">Visor <span data-k="stage"></span></div>
         <label class="debug-row">Lena trust ${trustSelect("lena")}</label>
         <label class="debug-row">Theo trust ${trustSelect("theo")}</label>
         <div class="debug-row">Checkpoint <span data-k="checkpoint"></span></div>
         <div class="debug-row debug-buttons">
           <button type="button" data-k="respawn">Respawn</button>
           <button type="button" data-k="reset">Reset save</button>
         </div>
       </section>`,
    );
    const panel = this.root.querySelector<HTMLElement>(".debug")!;
    this.debug = panel;
    this.fps = panel.querySelector(".debug-fps");
    const toggle = () => {
      panel.hidden = !panel.hidden;
      this.syncDebug();
    };
    this.root.querySelector(".dev-toggle")!.addEventListener("click", toggle);
    window.addEventListener("keydown", (e) => {
      if (e.code === "Backquote") toggle();
    });

    const slider = panel.querySelector<HTMLInputElement>('[data-k="doubt"]')!;
    slider.addEventListener("input", () => this.state.setDoubt(Number(slider.value)));
    for (const who of ["lena", "theo"] as const) {
      const select = panel.querySelector<HTMLSelectElement>(`[data-k="trust-${who}"]`)!;
      select.addEventListener("change", () => this.state.setTrust(who, select.value as TrustLevel));
    }
    panel.querySelector('[data-k="respawn"]')!.addEventListener("click", actions.respawn);
    panel.querySelector('[data-k="reset"]')!.addEventListener("click", actions.resetSave);
    this.syncDebug();
  }

  private syncDebug(): void {
    const panel = this.debug;
    if (!panel || panel.hidden) return;
    panel.querySelector<HTMLInputElement>('[data-k="doubt"]')!.value = String(this.state.doubt);
    panel.querySelector('[data-k="doubt-out"]')!.textContent = String(this.state.doubt);
    panel.querySelector('[data-k="stage"]')!.textContent = this.state.visorStage;
    for (const who of ["lena", "theo"] as const) {
      panel.querySelector<HTMLSelectElement>(`[data-k="trust-${who}"]`)!.value = this.state.trust(who);
    }
    panel.querySelector('[data-k="checkpoint"]')!.textContent = this.state.checkpoint ?? "none";
  }

  private renderVigil(): void {
    const stage = this.state.visorStage;
    this.vigil.textContent = `VIGIL // ${STAGE_LABEL[stage]}`;
    this.vigil.dataset.stage = stage;
  }
}

function trustSelect(who: Companion): string {
  return `<select data-k="trust-${who}">${(["low", "medium", "high"] as const)
    .map((v) => `<option value="${v}">${v}</option>`)
    .join("")}</select>`;
}
