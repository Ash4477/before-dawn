import * as THREE from "three";
import { sightBlocked, type Box } from "../engine/collision";
import type { VisorStage } from "../game/state";
import type { Actor } from "./actor";

/**
 * Vigil, the combat visor. It is the HUD and the lie: it decides how people
 * look. Four stages from the design doc:
 *
 * - clean: enemies are red silhouettes labelled HOSTILE, civilians grey shapes.
 * - flicker: now and then the silhouette drops for a split second and shows the person.
 * - fracture: cracks across the screen, labels mismatch, flickers come often.
 * - broken: the visor is off. Full colour, no labels, everyone is a person.
 *
 * "Memory" mode is the Act 3 replay of Act 1 with the filter off.
 */

export type VisorMode = "visor" | "off" | "memory";
export type GradeName = "visor" | "fracture" | "clear" | "memory";

const LABELS: Record<string, string> = { hostile: "HOSTILE", civilian: "NON-COMBATANT", ally: "CONCORD" };
const MISMATCH = ["CIVILIAN?", "ERROR", "HOSTILE", "UNKNOWN", "MEDIC", "CHILD?"];

export class Visor {
  mode: VisorMode = "visor";
  /**
   * The network link the filter runs on, 0..1. At 1 Vigil paints every
   * hostile as a monster. As it drops (thick walls, jamming, distance) the
   * filter stutters: real faces show through for moments, longer and more
   * often as the signal weakens, and labels turn to static.
   */
  uplink = 1;
  private shownUplink = 1;
  private glitches = new WeakMap<Actor, { t: number; m: number }>();
  private glass: HTMLElement;
  private noise: HTMLElement;
  private signal: HTMLElement;
  private stage: VisorStage = "clean";
  private flickerTimer = 4;
  private labelsRoot: HTMLElement;
  private labelEls = new Map<Actor, HTMLElement>();
  private scan: HTMLElement;
  private cracks: HTMLElement;
  private glitch: HTMLElement;
  private glitchTimer = 0;
  private mismatchTimer = 0;
  private v = new THREE.Vector3();
  private lastGrade: GradeName | "" = "";
  onGlitch: () => void = () => undefined;
  /** Called when the colour grade should change (the post-processing does the work). */
  onGrade: (grade: GradeName) => void = () => undefined;

  constructor(overlay: HTMLElement) {
    overlay.insertAdjacentHTML(
      "afterbegin",
      `<div class="visor-glass" aria-hidden="true"></div>
       <div class="visor-scan" aria-hidden="true"></div>
       <div class="visor-noise" aria-hidden="true"></div>
       <div class="visor-cracks" aria-hidden="true">${CRACKS_SVG}</div>
       <div class="visor-signal" aria-hidden="true"><span class="bars"><i></i><i></i><i></i><i></i></span><b>UPLINK</b></div>
       <div class="visor-glitch" aria-hidden="true"></div>
       <div class="labels" aria-hidden="true"></div>`,
    );
    this.scan = overlay.querySelector(".visor-scan")!;
    this.cracks = overlay.querySelector(".visor-cracks")!;
    this.glitch = overlay.querySelector(".visor-glitch")!;
    this.labelsRoot = overlay.querySelector(".labels")!;
    this.glass = overlay.querySelector(".visor-glass")!;
    this.noise = overlay.querySelector(".visor-noise")!;
    this.signal = overlay.querySelector(".visor-signal")!;
  }

  /** Forces someone to show their true look for a few seconds (scripted reveals). */
  reveal(actor: Actor, seconds: number): void {
    actor.flicker = Math.max(actor.flicker, seconds);
    this.flash();
  }

  flash(): void {
    this.glitchTimer = 0.18;
    this.glitch.classList.add("is-on");
    this.onGlitch();
  }

  /** Removes all labels, e.g. when a chapter ends. */
  clear(): void {
    for (const el of this.labelEls.values()) el.remove();
    this.labelEls.clear();
  }

  update(
    dt: number,
    stage: VisorStage,
    actors: readonly Actor[],
    camera: THREE.Camera,
    width: number,
    height: number,
    walls: readonly Box[] = [],
  ): void {
    this.stage = stage;
    const active = this.mode === "visor" && stage !== "broken";

    this.applyGrade(active);
    // The helmet: its glass edges frame the view until Aren takes it off.
    this.glass.classList.toggle("is-on", this.mode === "visor" && stage !== "broken");
    this.scan.classList.toggle("is-on", active);
    // Uplink: a readout on the glass, and static as it fails.
    this.shownUplink = THREE.MathUtils.damp(this.shownUplink, this.uplink, 3, dt);
    const lost = active ? 1 - this.shownUplink : 0;
    this.noise.style.opacity = (lost * (0.35 + Math.random() * 0.4)).toFixed(3);
    this.signal.classList.toggle("is-on", active);
    this.signal.dataset.bars = String(Math.round(this.shownUplink * 4));
    this.signal.classList.toggle("is-lost", active && this.shownUplink < 0.12);
    const label = this.signal.querySelector("b")!;
    const text = this.shownUplink < 0.12 ? "UPLINK LOST" : `UPLINK ${Math.round(this.shownUplink * 100)}%`;
    if (label.textContent !== text) label.textContent = text;
    this.cracks.classList.toggle("is-on", active && stage === "fracture");
    this.cracks.dataset.level = stage;

    if (this.glitchTimer > 0) {
      this.glitchTimer -= dt;
      if (this.glitchTimer <= 0) this.glitch.classList.remove("is-on");
    }

    // Random flickers once doubt sets in.
    if (active && stage !== "clean") {
      this.flickerTimer -= dt;
      if (this.flickerTimer <= 0) {
        const fracture = stage === "fracture";
        this.flickerTimer = fracture ? 3 + Math.random() * 3 : 7 + Math.random() * 6;
        const candidates = actors.filter(
          (a) => (a.tag === "hostile" || a.tag === "civilian") && !a.down && a.position.distanceTo(camera.position) < 25,
        );
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        if (pick) this.reveal(pick, fracture ? 0.4 : 0.2);
      }
    }
    this.mismatchTimer -= dt;
    const reshuffle = this.mismatchTimer <= 0;
    if (reshuffle) this.mismatchTimer = 0.6 + Math.random() * 0.8;

    const seen = new Set<Actor>();
    for (const a of actors) {
      if (a.flicker > 0) a.flicker -= dt;
      let look: "true" | "hostile" | "civilian" = "true";
      if (active && a.flicker <= 0) {
        if (a.tag === "hostile") look = "hostile";
        else if (a.tag === "civilian") look = "civilian";
      }
      // A weak uplink makes the monster stutter: the real person shows for a moment, then the filter reasserts.
      let monster = 1;
      let instant = a.flicker > 0;
      if (look === "hostile" && this.uplink < 0.999) {
        const g = this.glitches.get(a) ?? { t: 0, m: 1 };
        g.t -= dt;
        if (g.t <= 0) {
          const weak = 1 - this.uplink;
          if (Math.random() < 0.2 + weak * 0.75) {
            g.m = Math.random() * this.uplink * 0.5;
            g.t = 0.06 + Math.random() * (0.15 + weak * 0.6);
          } else {
            g.m = 1;
            g.t = 0.1 + Math.random() * 0.8 * this.uplink;
          }
        }
        this.glitches.set(a, g);
        monster = g.m;
        instant = true;
      }
      a.setLook(look, monster, instant);

      // Labels.
      let text: string | null = null;
      if (active && a.tag !== "none" && !a.down) {
        text = a.labelOverride ?? LABELS[a.tag] ?? null;
        if (stage === "fracture" && a.tag !== "ally") {
          if (reshuffle || !a.labelText) text = Math.random() < 0.45 ? MISMATCH[Math.floor(Math.random() * MISMATCH.length)]! : text;
          else text = a.labelText;
        }
        if (a.flicker > 0) text = "DISPLAY ERROR";
        else if (this.uplink < 0.5 && a.tag === "hostile" && Math.random() < 0.6 - this.uplink) text = Math.random() < 0.5 ? "NO DATA" : "▒▒▒▒▒▒";
      }
      a.labelText = text;
      if (!text) continue;

      a.headPosition(this.v);
      const dist = this.v.distanceTo(camera.position);
      // No labels through walls.
      if (sightBlocked(camera.position.x, camera.position.z, a.position.x, a.position.z, 2.4, walls)) continue;
      this.v.project(camera);
      if (this.v.z > 1 || dist > 30 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) continue;
      let el = this.labelEls.get(a);
      if (!el) {
        el = document.createElement("div");
        el.className = "vlabel";
        this.labelsRoot.appendChild(el);
        this.labelEls.set(a, el);
      }
      if (el.textContent !== text) el.textContent = text;
      el.dataset.tag = a.tag;
      const x = (this.v.x * 0.5 + 0.5) * width;
      const y = (-this.v.y * 0.5 + 0.5) * height;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${Math.max(0.6, 1.2 - dist / 40).toFixed(2)})`;
      seen.add(a);
    }
    for (const [a, el] of this.labelEls) {
      if (!seen.has(a)) {
        el.remove();
        this.labelEls.delete(a);
      }
    }
  }

  private applyGrade(active: boolean): void {
    const grade: GradeName = this.mode === "memory" ? "memory" : active ? (this.stage === "fracture" ? "fracture" : "visor") : "clear";
    if (grade !== this.lastGrade) {
      this.lastGrade = grade;
      this.onGrade(grade);
    }
  }
}

/** Hand-drawn crack lines from the top-left and bottom-right corners. */
const CRACKS_SVG = `<svg viewBox="0 0 1000 600" preserveAspectRatio="none" fill="none" stroke="rgba(230,240,245,0.55)" stroke-width="1.4">
  <path d="M0 40 L120 90 L180 70 L260 140 L300 130 L380 210"/>
  <path d="M120 90 L140 160 L210 220"/>
  <path d="M180 70 L230 20 L260 0"/>
  <path d="M260 140 L250 230 L300 300"/>
  <path d="M1000 520 L880 470 L840 500 L760 430 L700 450 L640 380"/>
  <path d="M880 470 L900 400 L960 360"/>
  <path d="M760 430 L770 360 L720 300"/>
  <path d="M840 500 L820 600"/>
</svg>`;
