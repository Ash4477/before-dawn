import { CHAPTERS, type ChapterId } from "../game/state";
import { ENDING_TITLES, type Ending } from "../game/rules";
import type { Preferences, Settings } from "../game/settings";
import { escapeHtml } from "./hud";

export const CHAPTER_TITLES: Record<ChapterId, { title: string; sub: string }> = {
  prologue: { title: "Prologue", sub: "Boot" },
  act1: { title: "Act 1", sub: "The Believer" },
  act2: { title: "Act 2", sub: "The Crack" },
  act3: { title: "Act 3", sub: "The Truth" },
  memory: { title: "Act 3", sub: "Rewind" },
  act4: { title: "Act 4", sub: "Atonement" },
  tower: { title: "Act 4", sub: "The Tower" },
  finale: { title: "Act 4", sub: "Before Dawn" },
};

export type MenuAction =
  | { type: "continue" }
  | { type: "new" }
  | { type: "chapter"; chapter: ChapterId }
  | { type: "resume" }
  | { type: "restart-step" }
  | { type: "quit" };

/** Title screen, pause menu, settings, chapter select and credits. */
export class Menu {
  private el: HTMLElement;
  onAction: (action: MenuAction) => void = () => undefined;
  onSound: () => void = () => undefined;

  constructor(
    root: HTMLElement,
    private prefs: Preferences,
    private touch: boolean,
  ) {
    this.el = document.createElement("div");
    this.el.className = "menu";
    this.el.hidden = true;
    root.appendChild(this.el);
    this.el.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
      if (btn) {
        this.onSound();
        this.handle(btn.dataset.act!, btn.dataset.arg);
      }
    });
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  hide(): void {
    this.el.hidden = true;
  }

  showTitle(hasSave: boolean): void {
    const endings = this.prefs.profile.endingsSeen;
    this.show(`<div class="menu-title">
        <h1>BEFORE DAWN</h1>
        <p class="menu-tag">A soldier. A visor. One night to undo it.</p>
        <nav>
          ${hasSave ? `<button type="button" data-act="continue" class="is-primary">Continue</button>` : ""}
          <button type="button" data-act="new" ${hasSave ? "" : 'class="is-primary"'}>New game</button>
          <button type="button" data-act="chapters">Chapters</button>
          <button type="button" data-act="settings" data-arg="title">Settings</button>
          <button type="button" data-act="credits">Credits</button>
        </nav>
        <p class="menu-foot">${endings.length ? `Endings seen: ${endings.map((e) => ENDING_TITLES[e]).join(", ")} (${endings.length} of 3)` : "About 40 minutes · 3 endings"}</p>
      </div>`);
  }

  showPause(): void {
    this.show(`<div class="menu-pause">
        <h2>Paused</h2>
        <nav>
          <button type="button" data-act="resume" class="is-primary">Resume</button>
          <button type="button" data-act="restart-step">Restart from checkpoint</button>
          <button type="button" data-act="settings" data-arg="pause">Settings</button>
          <button type="button" data-act="quit">Quit to title</button>
        </nav>
        <ul class="menu-help">${
          this.touch
            ? "<li>Left thumb: move · push all the way to run</li><li>Right side: drag to look</li><li>USE: interact · hold USE to resist Vigil</li>"
            : "<li>WASD move · Shift run · C crouch · Mouse look</li><li>Right click aim · Left click fire</li><li>E use · hold E to resist Vigil · Esc pause</li>"
        }</ul>
      </div>`);
  }

  private showChapters(): void {
    const unlocked = this.prefs.profile.unlocked;
    const list = CHAPTERS.filter((c) => c !== "memory");
    this.show(`<div class="menu-pause">
        <h2>Chapters</h2>
        <nav class="menu-chapters">${list
          .map((c) => {
            const t = CHAPTER_TITLES[c];
            const open = unlocked.includes(c);
            return `<button type="button" data-act="${open ? "chapter" : ""}" data-arg="${c}" ${open ? "" : "disabled"}><b>${t.title}</b> ${escapeHtml(
              t.sub,
            )}${open ? "" : " · locked"}</button>`;
          })
          .join("")}</nav>
        <p class="menu-note">Starting a chapter replaces your current save. Choices from earlier chapters use their defaults.</p>
        <button type="button" data-act="back-title" class="menu-back">Back</button>
      </div>`);
  }

  private showSettings(from: string): void {
    const s = this.prefs.settings;
    const row = (label: string, control: string, note = "") =>
      `<label class="set-row"><span>${label}${note ? `<small>${note}</small>` : ""}</span>${control}</label>`;
    const select = (key: keyof Settings, options: [string, string][]) =>
      `<select data-set="${key}">${options.map(([v, l]) => `<option value="${v}" ${String(s[key]) === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
    const toggle = (key: keyof Settings) => `<input type="checkbox" data-set="${key}" ${s[key] ? "checked" : ""}>`;
    this.show(`<div class="menu-pause menu-settings">
        <h2>Settings</h2>
        ${row(
          "Difficulty",
          select("difficulty", [
            ["story", "Story"],
            ["soldier", "Soldier"],
          ]),
          "Story: combat can't kill you, guards are slower to notice",
        )}
        ${row("Auto-complete quick-time events", toggle("qteAuto"))}
        ${row("Large subtitles", toggle("subtitlesLarge"))}
        ${row("Look sensitivity", `<input type="range" min="0.4" max="2" step="0.1" value="${s.sensitivity}" data-set="sensitivity">`)}
        ${row("Invert look up/down", toggle("invertY"))}
        ${row(
          "Graphics",
          select("quality", [
            ["auto", "Auto"],
            ["low", "Low (phones)"],
            ["high", "High"],
          ]),
          "Takes effect on the next chapter",
        )}
        ${row("Brightness", `<input type="range" min="0.6" max="1.8" step="0.05" value="${s.brightness}" data-set="brightness">`, "Raise it if night scenes look too dark on your screen")}
        ${row("Volume", `<input type="range" min="0" max="1" step="0.05" value="${s.volume}" data-set="volume">`)}
        <button type="button" data-act="${from === "pause" ? "back-pause" : "back-title"}" class="menu-back">Back</button>
      </div>`);
    this.el.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-set]").forEach((input) => {
      input.addEventListener("change", () => this.applySetting(input));
      input.addEventListener("input", () => this.applySetting(input));
    });
  }

  private applySetting(input: HTMLInputElement | HTMLSelectElement): void {
    const key = input.dataset.set as keyof Settings;
    let value: unknown;
    if (input instanceof HTMLInputElement && input.type === "checkbox") value = input.checked;
    else if (input instanceof HTMLInputElement && input.type === "range") value = Number(input.value);
    else value = input.value;
    this.prefs.update({ [key]: value } as Partial<Settings>);
  }

  private showCredits(): void {
    this.show(`<div class="menu-pause">
        <h2>Credits</h2>
        <p class="menu-credits">A short story game about propaganda, obedience and repair.<br><br>
        Design, story and direction: the Before Dawn team<br>
        Built with Three.js and TypeScript<br>
        Characters and animations: Mixamo (Adobe)<br>
        Houses, village and nature models: Quaternius (CC0), Medieval Village MegaKit, Medieval Village,
        Ultimate Nature, Survival and Ultimate House Interior packs<br>
        Surfaces, skies and scanned props: Poly Haven (CC0)<br>
        "Lee Enfield Rifle (Game-Ready)" by Talamander, CC BY 4.0<br>
        "radio" by photon (that one larry), CC BY 4.0<br>
        Concord carbine: Quaternius Modular Sci-Fi Guns (CC0)<br>
        Vigil's voice: Piper text-to-speech, "Amy" voice<br>
        Sound is synthesized in code.<br><br>
        The Concord, Vessa and everyone in them are fictional.</p>
        <button type="button" data-act="back-title" class="menu-back">Back</button>
      </div>`);
  }

  /** The screen after an ending. Resolves when the player returns to the title. */
  showEnding(ending: Ending): Promise<void> {
    const seen = this.prefs.profile.endingsSeen.length;
    this.show(`<div class="menu-title menu-ending">
        <p class="menu-tag">Ending</p>
        <h1>${escapeHtml(ENDING_TITLES[ending].toUpperCase())}</h1>
        <p class="menu-foot">You have seen ${seen} of 3 endings.${seen < 3 ? " Different choices in Acts 2 and 4 lead elsewhere." : ""}</p>
        <nav><button type="button" data-act="ending-done" class="is-primary">Return to title</button></nav>
      </div>`);
    return new Promise((resolve) => (this.endingDone = resolve));
  }

  private endingDone: (() => void) | null = null;

  private handle(act: string, arg?: string): void {
    switch (act) {
      case "continue":
      case "new":
      case "resume":
      case "restart-step":
      case "quit":
        this.onAction({ type: act === "restart-step" ? "restart-step" : act } as MenuAction);
        break;
      case "chapter":
        this.onAction({ type: "chapter", chapter: arg as ChapterId });
        break;
      case "chapters":
        this.showChapters();
        break;
      case "settings":
        this.showSettings(arg ?? "title");
        break;
      case "credits":
        this.showCredits();
        break;
      case "back-title":
        this.onAction({ type: "quit" });
        break;
      case "back-pause":
        this.showPause();
        break;
      case "ending-done":
        this.endingDone?.();
        this.endingDone = null;
        break;
    }
  }

  private show(html: string): void {
    this.el.innerHTML = html;
    this.el.hidden = false;
    this.el.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }
}
