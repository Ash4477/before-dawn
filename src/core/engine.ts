import * as THREE from "three";
import { Sfx } from "../engine/audio";
import { FirstPersonCamera } from "../engine/fpcamera";
import { Viewmodel } from "../engine/viewmodel";
import { Input } from "../engine/input";
import { PLAYER_LOOK, PLAYER_RADIUS, Player } from "../engine/player";
import { createBody } from "./models";
import type { Ending } from "../game/rules";
import { browserStore, SaveSystem } from "../game/save";
import { Preferences } from "../game/settings";
import { GameState, type ChapterId } from "../game/state";
import { Cancelled, Hud, type InspectCard, type Slide } from "../ui/hud";
import { CHAPTER_TITLES, Menu, type MenuAction } from "../ui/menu";
import type { Point, World, WorldOptions } from "../world/kit";
import { buildRailYard } from "../world/railYard";
import { Actor, type ActorContext, type ActorSpec, type PatrolPoint } from "./actor";
import { Goto, Quit, Restart, type ChapterDef, type Director, type InteractOptions, type NextChapter } from "./director";
import { Visor } from "./visor";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GRADES, PostFX } from "../render/post";
import { loadCharacterLibrary } from "./models";
import { loadPeopleLibrary } from "./people";
import { loadPropLibrary } from "../world/props";
import { loadPhotoSurfaces } from "../render/photo";
import { loadSkyPhotos } from "../render/sky";

/** Longest frame step we simulate, so a hitch never teleports anyone through walls. */
const MAX_STEP = 1 / 20;

interface Waiter {
  check: () => boolean;
  resolve: () => void;
  reject: (e: unknown) => void;
}

interface Interactable {
  opts: InteractOptions;
  use: () => void;
}

/** Everything that belongs to one attempt at a step, thrown away on restart. */
class Scope {
  actors: Actor[] = [];
  waiters = new Set<Waiter>();
  interactables = new Set<Interactable>();
  aborted: unknown = null;

  abort(reason: unknown): void {
    if (this.aborted) return;
    this.aborted = reason;
    for (const w of this.waiters) w.reject(reason);
    this.waiters.clear();
    this.interactables.clear();
  }
}

/**
 * The game: renderer, loop, player, camera, input, HUD, menus, saving, and
 * the chapter runner. Implements the `Director` API that story scripts use.
 */
/** Tone-mapping exposure at brightness 1 (Settings → Brightness scales it). */
const BASE_EXPOSURE = 1.7;

export class Engine implements Director {
  readonly state: GameState;
  readonly prefs: Preferences;
  readonly player = new Player();
  readonly hud: Hud;
  readonly sfx = new Sfx();

  readonly visor: Visor;
  world!: World;
  chapter: ChapterId = "prologue";

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam: FirstPersonCamera;
  /** Aren's arms and carbine in first person. */
  private viewmodel = new Viewmodel();
  private clearance = 5;
  private uplinkTarget = 1;
  /** Strict stealth: one clear sighting and you're caught. */
  private stealthStrict = false;
  private uplinkRate = Infinity;
  private clearanceTick = 0;
  private input: Input;
  private menu: Menu;
  private saves: SaveSystem;
  private timer = new THREE.Timer();
  private raycaster = new THREE.Raycaster();
  private chapters: Record<ChapterId, ChapterDef>;

  private mode: "title" | "play" = "title";
  private paused = false;
  private modalOpen = false;
  private expectUnlock = false;
  private locked = false;
  private stealthOn = false;
  private combatOn = false;
  private cine: { pos: THREE.Vector3; look: THREE.Vector3; curLook: THREE.Vector3 } | null = null;
  private keepActors: Actor[] = [];
  private scope = new Scope();
  private objectiveMarker: Point | null = null;
  private hurtCooldown = 0;
  private titleTime = 0;
  private runToken = 0;
  private muzzle: THREE.PointLight;
  private pmrem: THREE.PMREMGenerator;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private envDawn = -1;
  private tracer: THREE.Line;
  private tracerTimer = 0;
  private muzzleTimer = 0;
  private enemyFlash!: THREE.PointLight;
  private enemyTracer!: THREE.Mesh;
  private enemyFireTimer = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private v = new THREE.Vector3();

  constructor(
    private canvas: HTMLCanvasElement,
    overlay: HTMLElement,
    chapters: Record<ChapterId, ChapterDef>,
  ) {
    this.chapters = chapters;
    const store = browserStore();
    this.saves = new SaveSystem(store);
    this.prefs = new Preferences(store);
    this.state = new GameState(this.saves.load() ?? undefined);

    this.input = new Input(canvas, overlay);
    this.visor = new Visor(overlay);
    this.visor.onGlitch = () => this.sfx.glitch();
    this.visor.onGrade = (g) => {
      this.grade = g;
      this.post?.setGrade(GRADES[g]);
    };
    this.hud = new Hud(overlay, this.input.touch);
    this.menu = new Menu(overlay, this.prefs, this.input.touch);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.lowSpec, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = BASE_EXPOSURE;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Soft studio reflections so wet ground, metal and skin pick up light from all around.
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;

    this.cam = new FirstPersonCamera(window.innerWidth / window.innerHeight);
    // The camera is in the scene so the viewmodel (its child) renders with the world's lights.
    this.cam.camera.add(this.viewmodel.root);
    this.scene.add(this.cam.camera);
    this.applyQuality();
    this.scene.add(this.player.object);

    this.muzzle = new THREE.PointLight(0xffc27a, 0, 7, 2);
    this.scene.add(this.muzzle);
    this.tracer = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.9 }),
    );
    this.tracer.visible = false;
    this.tracer.frustumCulled = false;
    this.scene.add(this.tracer);
    // Enemy fire: its own flash and a hotter tracer, so you see who's shooting at you.
    this.enemyFlash = new THREE.PointLight(0xffa860, 0, 9, 2);
    this.scene.add(this.enemyFlash);
    // A glowing streak (a 1px line is too thin to notice at speed).
    this.enemyTracer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.8, 0.65, 0.2),
        toneMapped: false,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    this.enemyTracer.visible = false;
    this.enemyTracer.frustumCulled = false;
    this.scene.add(this.enemyTracer);

    this.applySettings();
    this.prefs.onChange(() => this.applySettings());
    this.state.on((e) => {
      if (e.type === "checkpoint") this.saveNow();
      if (e.type === "doubt") {
        if (e.stage !== e.previousStage && e.stage !== "clean") this.visor.flash();
        this.renderVigilStatus();
      }
      if (e.type === "load" || e.type === "reset") this.renderVigilStatus();
    });

    this.hud.onModalChange = (open, needsCursor) => {
      this.modalOpen = open;
      if (open && needsCursor && this.input.pointerLocked) {
        this.expectUnlock = true;
        document.exitPointerLock();
      }
    };
    this.hud.onSound = (k) => (k === "success" ? this.sfx.success() : k === "fail" ? this.sfx.fail() : this.sfx.click());
    this.hud.buildDebug(this.state, {
      restartStep: () => this.scope.abort(new Restart("Restarting step")),
      resetSave: () => {
        this.saves.clear();
        this.state.reset();
        this.hud.showToast("Save cleared");
      },
      jump: (c) => void this.startChapter(c as ChapterId, null),
    });
    this.hud.setDebugVisible(new URLSearchParams(location.search).has("debug") || import.meta.env.DEV);

    this.menu.onAction = (a) => void this.onMenu(a);
    this.menu.onSound = () => {
      this.sfx.unlock();
      this.sfx.click();
    };

    this.bindLifecycle();
    this.resize();
    this.showTitle();
    // Character models load in the background; chapters wait for them.
    this.modelsReady = Promise.all([
      // Realistic cast first; the stylised Quaternius bodies only if it's missing.
      loadPeopleLibrary()
        .then((real): Promise<unknown> => (real ? Promise.resolve(real) : loadCharacterLibrary()))
        .then((lib) => {
          if (!lib) return;
          this.player.rebuild();
          this.viewmodel.build(createBody, PLAYER_LOOK);
        })
        .catch((e) => console.warn("[models] using placeholder bodies:", e)),
      loadPropLibrary().catch((e) => console.warn("[props] using box worlds:", e)),
      loadPhotoSurfaces(Math.min(8, this.renderer.capabilities.getMaxAnisotropy())).catch((e) =>
        console.warn("[textures] using procedural surfaces:", e),
      ),
      loadSkyPhotos().catch((e) => console.warn("[sky] using painted skies:", e)),
    ]).then(() => undefined);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private get lowSpec(): boolean {
    const q = this.prefs.settings.quality;
    return q === "low" || (q === "auto" && (this.input.touch || this.slowDevice));
  }

  /** Set when "auto" quality sees a sustained low frame rate; switches to the low tier. */
  private slowDevice = false;
  private slowSeconds = 0;
  private grade: keyof typeof GRADES | null = null;

  private get worldOptions(): WorldOptions {
    return { shadows: !this.lowSpec, lowSpec: this.lowSpec };
  }

  private post: PostFX | null = null;
  private postLow: boolean | null = null;

  private applyQuality(): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.lowSpec ? 1.25 : 1.75));
    this.renderer.shadowMap.enabled = !this.lowSpec;
    // Rebuild the post-processing chain when the quality tier changes.
    if (this.postLow !== this.lowSpec) {
      this.post?.dispose();
      this.post = new PostFX(this.renderer, this.scene, this.cam.camera, { bloom: !this.lowSpec });
      this.post.setAtmosphere(this.world?.atmosphere ?? null);
      this.postLow = this.lowSpec;
      if (this.grade) this.post.setGrade(GRADES[this.grade]);
    }
    this.post?.setSize(window.innerWidth, window.innerHeight);
  }

  private applySettings(): void {
    const s = this.prefs.settings;
    this.input.sensitivity = s.sensitivity;
    this.input.invertY = s.invertY;
    this.hud.qteAuto = s.qteAuto;
    this.hud.setLargeSubtitles(s.subtitlesLarge);
    this.sfx.setVolume(s.volume);
    this.renderer.toneMappingExposure = BASE_EXPOSURE * s.brightness;
  }

  // ---------- Title, menus, pause ----------

  private showTitle(): void {
    this.mode = "title";
    this.hud.setGameplayVisible(false);
    this.hud.setObjective(null);
    this.setWorld(buildRailYard(this.scene, this.worldOptions, "night"));
    this.player.object.visible = false;
    this.visor.mode = "visor";
    this.menu.showTitle(this.saves.load() !== null);
    this.input.setEnabled(false);
    this.paused = false;
    this.hud.root.classList.remove("is-paused");
    void this.hud.fade(0, 1.2);
  }

  private async onMenu(action: MenuAction): Promise<void> {
    this.sfx.unlock();
    switch (action.type) {
      case "continue": {
        const save = this.saves.load();
        if (!save) return;
        this.state.load(save);
        this.menu.hide();
        await this.startChapter(save.chapter, save.step);
        break;
      }
      case "new":
        this.state.reset();
        this.menu.hide();
        await this.startChapter("prologue", null);
        break;
      case "chapter":
        this.state.reset();
        this.applyChapterDefaults(action.chapter);
        this.menu.hide();
        await this.startChapter(action.chapter, null);
        break;
      case "resume":
        this.setPaused(false);
        break;
      case "restart-step":
        this.setPaused(false);
        this.scope.abort(new Restart("Restarting from checkpoint"));
        break;
      case "quit":
        if (this.mode === "play") {
          this.runToken++;
          this.scope.abort(new Quit());
          this.hud.cancelAll();
          this.clearChapter();
          this.menu.hide();
          this.showTitle();
        } else this.menu.showTitle(this.saves.load() !== null);
        break;
    }
  }

  /** Starting mid-story from the chapter menu: sensible Doubt for that point. */
  private applyChapterDefaults(chapter: ChapterId): void {
    const doubt: Partial<Record<ChapterId, number>> = { act2: 20, act3: 50, memory: 70, act4: 100, tower: 100, finale: 100 };
    this.state.setDoubt(doubt[chapter] ?? 0);
  }

  private setPaused(paused: boolean): void {
    if (this.mode !== "play") return;
    this.paused = paused;
    this.input.setEnabled(!paused);
    this.hud.root.classList.toggle("is-paused", paused);
    if (paused) {
      this.menu.showPause();
      this.saveNow();
    } else {
      this.menu.hide();
      if (!this.input.touch && !this.modalOpen) this.input.requestPointerLock();
    }
    this.timer.update();
  }

  private saveNow(): void {
    if (this.mode === "play") this.saves.save(this.state.snapshot());
  }

  // ---------- Chapters ----------

  private setWorld(world: World): void {
    this.world?.dispose();
    this.world = world;
    this.envDawn = -1;
    this.refreshReflections(0);
    this.post?.setAtmosphere(world.atmosphere ?? null);
  }

  private clearChapter(): void {
    for (const a of [...this.keepActors, ...this.scope.actors]) a.dispose();
    this.keepActors = [];
    this.scope = new Scope();
    this.visor.clear();
    this.cine = null;
    this.stealthOn = false;
    this.combatOn = false;
    this.objectiveMarker = null;
    this.sfx.alarm(false);
  }

  private modelsReady: Promise<void> = Promise.resolve();

  async startChapter(id: ChapterId, step: string | null): Promise<void> {
    const token = ++this.runToken;
    await this.modelsReady;
    this.scope.abort(new Quit());
    this.hud.cancelAll();
    this.menu.hide();
    this.mode = "play";
    this.paused = false;
    this.hud.root.classList.remove("is-paused");
    this.input.setEnabled(true);
    if (!this.input.touch) this.input.requestPointerLock();

    let chapterId: ChapterId = id;
    let stepId = step;
    while (token === this.runToken) {
      const result = await this.runChapter(chapterId, stepId, token);
      if (token !== this.runToken || result === "quit") return;
      if (typeof result === "object" && "ending" in result) {
        await this.playEnding(result.ending);
        return;
      }
      if (typeof result === "object") {
        chapterId = result.chapter;
        stepId = result.step;
      } else {
        chapterId = result;
        stepId = null;
      }
    }
  }

  private stepSnapshot: ReturnType<GameState["snapshot"]> | null = null;

  private async runChapter(id: ChapterId, startStep: string | null, token: number): Promise<NextChapter | "quit"> {
    const def = this.chapters[id];
    await this.hud.fade(1, 0.5);
    this.clearChapter();
    this.applyQuality();
    this.chapter = id;
    this.prefs.unlock(id);
    this.setWorld(def.build(this.scene, this.worldOptions));
    this.player.object.visible = true;
    this.visor.mode = def.visor ?? "visor";
    this.sfx.setAmbience(def.ambience);
    this.renderVigilStatus();
    this.hud.setGameplayVisible(true);
    this.lock(false);
    this.armed(true);

    let index = Math.max(
      0,
      def.steps.findIndex((s) => s.id === startStep),
    );
    if (startStep === null) index = 0;
    const first = def.steps[index]!;
    this.placePlayer(first.spawn);
    try {
      await def.setup?.(this);
    } catch (e) {
      if (e instanceof Quit) return "quit";
      throw e;
    }

    for (; index < def.steps.length; index++) {
      const s = def.steps[index]!;
      this.state.reachCheckpoint(id, s.id);
      this.stepSnapshot = this.state.snapshot();
      for (;;) {
        if (token !== this.runToken) return "quit";
        this.scope = new Scope();
        this.placePlayer(s.spawn);
        this.player.health = 100;
        this.stealthOn = false;
        this.combatOn = false;
        this.cine = null;
        this.lock(false);
        this.uplink(1);
        def.beforeStep?.(this, s.id);
        void this.hud.fade(0, 0.6);
        try {
          await s.run(this);
          this.disposeScope();
          break;
        } catch (e) {
          this.disposeScope();
          this.hud.cancelAll();
          if (e instanceof Quit || token !== this.runToken) return "quit";
          if (e instanceof Goto) return { chapter: e.chapter, step: e.step };
          if (e instanceof Restart || e instanceof Cancelled) {
            await this.hud.fade(1, 0.5);
            if (this.stepSnapshot) this.state.load(this.stepSnapshot);
            continue;
          }
          throw e;
        }
      }
    }
    return def.next(this);
  }

  private disposeScope(): void {
    for (const a of this.scope.actors) a.dispose();
    this.scope.actors = [];
    this.scope.abort(new Quit());
    this.objective(null);
  }

  private placePlayer(spawn: string): void {
    const p = this.point(spawn);
    this.player.teleport(p.x, p.z, p.yaw ?? 0);
    this.player.crouching = false;
    this.cam.snap(this.player.position, this.player.eyeLevel, p.yaw ?? 0);
  }

  private async playEnding(ending: Ending): Promise<void> {
    this.prefs.sawEnding(ending);
    this.saves.clear();
    this.mode = "title";
    this.hud.setGameplayVisible(false);
    this.clearChapter();
    this.sfx.setAmbience("silence");
    this.sfx.theme(true);
    if (document.pointerLockElement) {
      this.expectUnlock = true;
      document.exitPointerLock();
    }
    await this.hud.fade(1, 1);
    await this.menu.showEnding(ending);
    this.menu.hide();
    this.showTitle();
  }

  // ---------- Director API ----------

  point(name: string): Point {
    const p = this.world.points[name];
    if (!p) throw new Error(`Unknown point "${name}" in ${this.chapter}`);
    return p;
  }

  spawn(spec: ActorSpec): Actor {
    const a = new Actor(spec);
    this.scene.add(a.object);
    this.scope.actors.push(a);
    return a;
  }

  spawnKeep(spec: ActorSpec): Actor {
    const a = new Actor(spec);
    this.scene.add(a.object);
    this.keepActors.push(a);
    return a;
  }

  remove(actor: Actor): void {
    actor.dispose();
    this.scope.actors = this.scope.actors.filter((a) => a !== actor);
    this.keepActors = this.keepActors.filter((a) => a !== actor);
  }

  patrol(actor: Actor, points: PatrolPoint[], vision?: { range: number; fovDeg: number }): void {
    actor.patrol(points);
    actor.setVision(vision ?? { range: 11, fovDeg: 70 });
  }

  private guard<T>(p: Promise<T>): Promise<T> {
    const scope = this.scope;
    if (scope.aborted) return Promise.reject(scope.aborted);
    return new Promise<T>((resolve, reject) => {
      const w: Waiter = { check: () => false, resolve: () => undefined, reject };
      scope.waiters.add(w);
      p.then(
        (v) => {
          scope.waiters.delete(w);
          if (scope.aborted) reject(scope.aborted);
          else resolve(v);
        },
        (e) => {
          scope.waiters.delete(w);
          reject(scope.aborted ?? e);
        },
      );
    });
  }

  say(speaker: string, text: string, opts: { radio?: boolean; seconds?: number } = {}): Promise<void> {
    if (opts.radio) this.sfx.radio();
    return this.guard(this.hud.say(speaker, text, opts));
  }

  vigil(text: string): Promise<void> {
    const stage = this.state.visorStage;
    this.sfx.vigil(stage === "fracture" || stage === "broken");
    return this.guard(this.hud.say("VIGIL", text, { vigil: true, glitch: stage === "fracture" }));
  }

  vessan(speaker: string, threat: string, real: string, opts: { seconds?: number } = {}): Promise<void> {
    const filtered = this.visor.mode === "visor" && this.state.visorStage !== "broken";
    const link = this.visor.uplink;
    if (filtered && link > 0.55) {
      this.sfx.glitch();
      return this.guard(this.hud.say(`${speaker} · VIGIL TRANSLATION`, threat, { translated: true, seconds: opts.seconds }));
    }
    if (filtered && link > 0.15) {
      // The translation breaking up: the real words show through the threat.
      this.sfx.glitch();
      return this.guard(this.hud.say(`${speaker} · TRANSLATION ERROR`, breakUp(threat, real, link), { translated: true, seconds: opts.seconds }));
    }
    return this.guard(this.hud.say(speaker, real, opts));
  }

  shake(amount: number): void {
    this.cam.kick(amount);
  }

  uplink(level: number, seconds = 0): void {
    this.uplinkTarget = THREE.MathUtils.clamp(level, 0, 1);
    this.uplinkRate = seconds > 0 ? Math.abs(this.uplinkTarget - this.visor.uplink) / seconds : Infinity;
  }

  choice(prompt: string, options: { label: string; detail?: string }[]): Promise<number> {
    return this.guard(this.hud.choice(prompt, options));
  }

  qte(opts: { label: string; mode?: "press" | "hold" | "mash"; seconds?: number; count?: number }): Promise<boolean> {
    return this.guard(this.hud.qte(opts));
  }

  timing(opts: { label: string; hits?: number; speed?: number; zone?: number; seconds?: number }): Promise<boolean> {
    return this.guard(this.hud.timing(opts));
  }

  keypad(code: string, hint: string): Promise<boolean> {
    return this.guard(this.hud.keypad(code, hint));
  }

  async inspect(card: InspectCard, effect: { doubt?: number; resistDoubt?: number } = {}) {
    const vigilActive = this.visor.mode === "visor" && this.state.visorStage !== "broken" && this.state.visorStage !== "fracture";
    const result = await this.guard(this.hud.inspect(card, { vigilActive, holding: () => this.input.interactHeld }));
    this.state.addDoubt((effect.doubt ?? 0) + (result.resisted ? (effect.resistDoubt ?? 0) : 0));
    // Swallow the Use press that closed the card so it doesn't trigger something else.
    this.input.consumeInteract();
    return result;
  }

  objective(text: string | null, marker: Point | null = null): void {
    this.hud.setObjective(text);
    this.objectiveMarker = marker;
  }

  wait(seconds: number): Promise<void> {
    let left = seconds;
    let last = -1;
    return this.until(() => {
      const now = this.gameTime;
      if (last >= 0) left -= now - last;
      last = now;
      return left <= 0;
    });
  }

  private gameTime = 0;

  until(predicate: () => boolean): Promise<void> {
    const scope = this.scope;
    if (scope.aborted) return Promise.reject(scope.aborted);
    return new Promise((resolve, reject) => {
      const w: Waiter = { check: predicate, resolve, reject };
      scope.waiters.add(w);
    });
  }

  reach(p: Point, radius = 2): Promise<void> {
    return this.until(() => Math.hypot(this.player.position.x - p.x, this.player.position.z - p.z) < radius);
  }

  interact(opts: InteractOptions): Promise<void> {
    return this.interactAny([opts]).then(() => undefined);
  }

  interactAny(options: InteractOptions[]): Promise<number> {
    const scope = this.scope;
    if (scope.aborted) return Promise.reject(scope.aborted);
    return new Promise((resolve, reject) => {
      const items: Interactable[] = [];
      const waiter: Waiter = { check: () => false, resolve: () => undefined, reject };
      scope.waiters.add(waiter);
      options.forEach((opts, i) => {
        const item: Interactable = {
          opts,
          use: () => {
            for (const it of items) scope.interactables.delete(it);
            scope.waiters.delete(waiter);
            this.sfx.click();
            resolve(i);
          },
        };
        items.push(item);
        scope.interactables.add(item);
      });
    });
  }

  fail(reason: string): never {
    throw new Restart(reason);
  }

  checkpoint(): void {
    this.stepSnapshot = this.state.snapshot();
    this.saveNow();
  }

  goto(chapter: ChapterId, step: string | null = null): never {
    throw new Goto(chapter, step);
  }

  private failSoon(reason: string): void {
    if (this.scope.aborted) return;
    this.sfx.fail();
    this.hud.showToast(reason, 2.4);
    this.scope.abort(new Restart(reason));
  }

  lock(locked: boolean): void {
    this.locked = locked;
    if (locked) this.hud.setPrompt(null);
  }

  armed(armed: boolean): void {
    this.player.armed = armed;
    this.input.setWeaponButtons(armed);
  }

  stealth(on: boolean, opts: { strict?: boolean } = {}): void {
    this.stealthOn = on;
    this.stealthStrict = on && !!opts.strict;
  }

  combat(on: boolean): void {
    this.combatOn = on;
  }

  teleport(p: Point): void {
    this.player.teleport(p.x, p.z, p.yaw ?? this.player.yaw);
    this.cam.snap(this.player.position, this.player.eyeLevel, p.yaw ?? this.player.yaw);
  }

  /**
   * A scripted look. In first person the camera never leaves Aren's eyes: the
   * view turns toward `lookAt` and controls lock until release(). (`from` was
   * the old third-person camera position; it's kept for the scripts' sake.)
   */
  cinematic(from: { x: number; y: number; z: number }, lookAt: { x: number; y: number; z: number }, snap = false): void {
    const pos = new THREE.Vector3(from.x, from.y, from.z);
    const look = new THREE.Vector3(lookAt.x, lookAt.y, lookAt.z);
    this.cine = { pos, look, curLook: look.clone() };
    if (snap) {
      this.cam.update(0, this.player.position, this.player.eyeLevel, false, 0);
      this.cam.turnToward(look, 10, 10);
    }
  }

  release(): void {
    if (!this.cine) return;
    this.cine = null;
    // Carry on from wherever the scene left the view.
    this.player.yaw = this.cam.yaw;
    this.player.object.rotation.y = this.cam.yaw;
  }

  fade(to: 0 | 1, seconds = 0.6): Promise<void> {
    return this.guard(this.hud.fade(to, seconds));
  }

  /** Not tied to the step: a title card finishing after a restart is harmless. */
  titleCard(title: string, subtitle: string): Promise<void> {
    return this.hud.titleCard(title, subtitle);
  }

  slides(list: Slide[]): Promise<void> {
    return this.guard(this.hud.slides(list));
  }

  reveal(actor: Actor, seconds: number): void {
    this.visor.reveal(actor, seconds);
  }

  setDawn(t: number): void {
    this.world.setDawn?.(t);
    if (Math.abs(t - this.envDawn) > 0.08) this.refreshReflections(t);
  }

  /**
   * Reflections and ambient light come from the world's own sky (dark at
   * night, warm at dawn), so wet ground reflects the night instead of a studio.
   */
  private refreshReflections(dawn: number): void {
    const sky = this.world?.sky;
    if (!sky) return;
    this.envDawn = dawn;
    const envScene = new THREE.Scene();
    const copy = new THREE.Mesh(sky.geometry, sky.material as THREE.Material);
    envScene.add(copy);
    const target = this.pmrem.fromScene(envScene, 0.02, 0.1, 1000);
    this.envTarget?.dispose();
    this.envTarget = target;
    this.scene.environment = target.texture;
  }

  alarm(on: boolean): void {
    this.world.setAlarm?.(on);
    this.sfx.alarm(on);
  }

  ambience(kind: import("../engine/audio").Ambience): void {
    this.sfx.setAmbience(kind);
  }

  toast(text: string, seconds = 2.5): void {
    this.hud.showToast(text, seconds);
  }

  // ---------- Loop ----------

  private frame(): void {
    this.timer.update();
    const realDt = this.timer.getDelta();
    const dt = Math.min(realDt, MAX_STEP);

    this.fpsFrames++;
    this.fpsTime += realDt;
    if (this.fpsTime >= 0.5) {
      const fps = this.fpsFrames / this.fpsTime;
      this.hud.setFps(fps);
      // "Auto" quality: about five seconds under 24 fps during play drops to the low tier.
      if (this.mode === "play" && !this.paused && !this.slowDevice && this.prefs.settings.quality === "auto") {
        this.slowSeconds = fps < 24 ? this.slowSeconds + this.fpsTime : 0;
        if (this.slowSeconds > 5) {
          this.slowDevice = true;
          console.info("[quality] low frame rate: switching to the low tier");
          this.applyQuality();
        }
      }
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    if (this.mode === "title") this.titleFrame(dt);
    else if (!this.paused) this.simulate(dt);

    this.world.update(dt, this.cam.camera);
    const actors = this.mode === "play" ? [...this.keepActors, ...this.scope.actors] : [];
    this.visor.update(dt, this.state.visorStage, actors, this.cam.camera, window.innerWidth, window.innerHeight, this.world.colliders);
    this.post!.render(realDt);
  }

  private titleFrame(dt: number): void {
    this.titleTime += dt;
    const t = this.titleTime * 0.05;
    this.cam.camera.position.set(Math.sin(t) * 14, 4.5, 8 + Math.cos(t) * 10);
    this.cam.camera.lookAt(0, 1.5, -8);
  }

  private simulate(dt: number): void {
    this.gameTime += dt;
    this.input.update();
    if (this.visor.uplink !== this.uplinkTarget) {
      const step = this.uplinkRate * dt;
      const d = this.uplinkTarget - this.visor.uplink;
      this.visor.uplink = Math.abs(d) <= step ? this.uplinkTarget : this.visor.uplink + Math.sign(d) * step;
    }
    const look = this.input.consumeLook();
    const controls = !this.locked && !this.modalOpen && !this.cine;
    if (controls) this.cam.addLook(look.x, look.y);

    const actors = [...this.keepActors, ...this.scope.actors];
    if (controls) {
      this.player.update(
        dt,
        {
          move: this.input.move,
          running: this.input.running,
          aiming: this.input.aiming,
          toggleCrouch: this.input.consumeCrouch(),
          cameraYaw: this.cam.yaw,
        },
        this.world.colliders,
      );
      // People are solid too.
      for (const a of actors) {
        if (a.down || a.pose === "lie") continue;
        const dx = this.player.position.x - a.position.x;
        const dz = this.player.position.z - a.position.z;
        const d = Math.hypot(dx, dz);
        const min = PLAYER_RADIUS + 0.3;
        if (d < min && d > 1e-4) {
          this.player.position.x = a.position.x + (dx / d) * min;
          this.player.position.z = a.position.z + (dz / d) * min;
        }
      }
    } else {
      this.input.consumeCrouch();
      this.player.idle(dt);
    }

    if (this.cine) {
      this.cam.turnToward(this.cine.look, dt, 2.6);
      this.cam.update(dt, this.player.position, this.player.eyeLevel, false, 0);
    } else {
      this.cam.update(dt, this.player.position, this.player.eyeLevel, this.input.aiming && this.player.armed && controls, this.player.speed);
    }
    // What's in front of the muzzle (a few times a second): walls make the rifle tuck.
    if (--this.clearanceTick <= 0) {
      this.clearanceTick = 4;
      this.raycaster.set(this.cam.camera.position, this.cam.forward);
      this.raycaster.far = 2;
      this.clearance = this.raycaster.intersectObjects(this.world.solids, false)[0]?.distance ?? 2;
    }
    this.viewmodel.update(dt, {
      visible: this.player.armed && this.mode === "play",
      aim: this.cam.aim,
      yaw: this.cam.yaw,
      pitch: this.cam.pitch,
      bobPhase: this.cam.bobPhase,
      bobAmount: this.cam.bobAmount,
      clearance: this.clearance,
      running: this.input.running && this.player.speed > 3.5,
      crouch: this.player.crouch,
    });

    // Actors.
    const ctx: ActorContext = {
      colliders: this.world.colliders,
      playerPos: this.player.position,
      playerEye: this.player.eyeHeight,
      playerCrouching: this.player.crouching,
      forgiving: this.prefs.settings.difficulty === "story",
      stealthActive: this.stealthOn && !this.scope.aborted,
      stealthStrict: this.stealthStrict,
      combatActive: this.combatOn && !this.scope.aborted,
      onShot: (a, hit) => this.enemyShot(a, hit),
    };
    let detection = 0;
    const camPos = this.cam.camera.position;
    for (const a of actors) {
      a.update(dt, ctx);
      // Hide anyone the camera is passing through (usually a companion beside the player).
      a.object.visible = Math.hypot(a.position.x - camPos.x, a.position.z - camPos.z) > 0.75 || camPos.y > 2.6;
      if (a.vision && this.stealthOn) detection = Math.max(detection, a.vision.meter);
    }
    if (this.stealthOn && detection >= 1) this.failSoon("You were spotted. Back to the checkpoint.");

    // Shooting.
    if (this.input.consumeFire() && controls && this.player.armed) this.fire(actors);

    // Health.
    this.hurtCooldown -= dt;
    if (this.hurtCooldown <= 0 && this.player.health < 100) this.player.health = Math.min(100, this.player.health + 22 * dt);

    // Interactables: show the nearest prompt.
    let nearest: Interactable | null = null;
    let best = Infinity;
    if (controls) {
      for (const it of this.scope.interactables) {
        const d = Math.hypot(this.player.position.x - it.opts.x, this.player.position.z - it.opts.z);
        if (d < (it.opts.radius ?? 1.8) && d < best) {
          best = d;
          nearest = it;
        }
      }
    }
    this.hud.setPrompt(nearest ? nearest.opts.prompt : null);
    if (this.input.consumeInteract() && nearest) nearest.use();

    // Waiters.
    for (const w of [...this.scope.waiters]) {
      if (w.check()) {
        this.scope.waiters.delete(w);
        w.resolve();
      }
    }

    this.updateMarker();
    this.player.setLensVisible(this.state.visorStage !== "broken");

    if (this.tracerTimer > 0) {
      this.tracerTimer -= dt;
      if (this.tracerTimer <= 0) this.tracer.visible = false;
    }
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) this.muzzle.intensity = 0;
    }
    if (this.enemyFireTimer > 0) {
      this.enemyFireTimer -= dt;
      if (this.enemyFireTimer <= 0) {
        this.enemyFlash.intensity = 0;
        this.enemyTracer.visible = false;
      }
    }

    this.hud.update(dt, {
      aiming: this.input.aiming,
      armed: this.player.armed && controls,
      crouching: this.player.crouching,
      inCover: this.player.inCover,
      detection: this.stealthOn ? detection : 0,
      health: this.player.health,
      combat: this.combatOn,
    });
  }

  private updateMarker(): void {
    const m = this.objectiveMarker;
    if (!m || this.cine || this.modalOpen) {
      this.hud.setMarker(null);
      return;
    }
    const dist = Math.hypot(this.player.position.x - m.x, this.player.position.z - m.z);
    if (dist < 2.5) {
      this.hud.setMarker(null);
      return;
    }
    this.v.set(m.x, 1.6, m.z).project(this.cam.camera);
    const w = window.innerWidth;
    const h = window.innerHeight;
    let x = this.v.x;
    let y = this.v.y;
    const behind = this.v.z > 1;
    if (behind) {
      x = -x;
      y = -1;
    }
    // Keep the marker clear of the touch buttons at the bottom of the screen.
    const bottom = this.input.touch ? -0.55 : -0.85;
    const offscreen = behind || Math.abs(x) > 0.92 || y > 0.85 || y < bottom;
    x = Math.max(-0.92, Math.min(0.92, x));
    y = Math.max(bottom, Math.min(0.85, y));
    this.hud.setMarker({ x: (x * 0.5 + 0.5) * w, y: (-y * 0.5 + 0.5) * h, dist, offscreen });
  }

  private enemyShot(a: Actor, hit: boolean): void {
    this.sfx.shot(true);
    a.rig.recoil?.();
    // From the barrel if the body has one (otherwise chest height).
    const from = a.rig.muzzle ? a.rig.muzzle.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(a.position.x, 1.45, a.position.z);
    this.enemyFlash.position.copy(from);
    this.enemyFlash.intensity = 30;
    // At Aren's head if it hits; past it, close enough to hear, if it misses.
    const head = this.cam.camera.position;
    const toHead = head.clone().sub(from);
    const side = new THREE.Vector3(-toHead.z, 0, toHead.x).normalize();
    const to = hit
      ? head.clone().add(new THREE.Vector3(0, -0.25, 0))
      : head
          .clone()
          .addScaledVector(side, (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.8))
          .add(new THREE.Vector3(0, (Math.random() - 0.3) * 0.7, 0))
          .addScaledVector(toHead.normalize(), 6);
    // A short glowing dash partway along the bullet's path (a streak that reaches the camera fills the view).
    const path = to.clone().sub(from);
    const length = path.length();
    path.normalize();
    const start = from.clone().addScaledVector(path, Math.min(2, length * 0.15));
    this.enemyTracer.position.copy(start);
    this.enemyTracer.lookAt(start.clone().add(path));
    this.enemyTracer.scale.set(1, 1, Math.min(3, length * 0.3));
    this.enemyTracer.visible = true;
    this.enemyFireTimer = 0.07;
    if (!hit) {
      this.sfx.ricochet();
      return;
    }
    this.sfx.hurt();
    this.cam.kick(1);
    // Where it came from, relative to where Aren is looking.
    const bearing = Math.atan2(-(a.position.x - this.player.position.x), -(a.position.z - this.player.position.z));
    let rel = this.cam.yaw - bearing;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    this.hud.hitFrom(rel);
    const story = this.prefs.settings.difficulty === "story";
    this.player.health -= story ? 10 : 16;
    this.hurtCooldown = 4;
    // Story keeps Aren alive (the fight still hurts); Soldier doesn't.
    if (story) this.player.health = Math.max(12, this.player.health);
    else if (this.player.health <= 0) this.failSoon("You were killed. Back to the checkpoint.");
  }

  private fire(actors: Actor[]): void {
    this.sfx.shot();
    this.player.shoot(this.cam.yaw);
    this.viewmodel.fire();
    this.cam.kick(0.35);
    const p = this.player.position;
    const yaw = this.player.yaw;
    const fromView = this.viewmodel.muzzleWorld(new THREE.Vector3());
    const muzzle = fromView
      ? fromView
      : new THREE.Vector3(
          p.x - Math.sin(yaw) * 0.75 + Math.cos(yaw) * 0.12,
          p.y + this.player.shoulderHeight - 0.15,
          p.z - Math.cos(yaw) * 0.75 - Math.sin(yaw) * 0.12,
        );
    this.muzzle.position.copy(muzzle);
    this.muzzle.intensity = 25;
    this.muzzleTimer = 0.05;

    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.cam.camera);
    this.raycaster.far = 120;
    const targets: THREE.Object3D[] = [...this.world.solids];
    const owners = new Map<THREE.Object3D, Actor>();
    for (const a of actors) {
      if (a.down || a.tag === "ally" || a.tag === "none") continue;
      for (const part of a.rig.parts) {
        targets.push(part);
        owners.set(part, a);
      }
    }
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    const end = hit ? hit.point : this.raycaster.ray.at(120, new THREE.Vector3());
    this.showTracer(muzzle, end);
    const victim = hit ? owners.get(hit.object) : undefined;
    if (victim && this.combatOn) {
      this.hud.flashHit();
      victim.hp -= 1;
      if (victim.hp <= 0) {
        victim.setPose("down");
        this.sfx.thud();
      }
    }
  }

  private showTracer(from: THREE.Vector3, to: THREE.Vector3): void {
    const positions = this.tracer.geometry.attributes.position as THREE.BufferAttribute;
    positions.setXYZ(0, from.x, from.y, from.z);
    positions.setXYZ(1, to.x, to.y, to.z);
    positions.needsUpdate = true;
    this.tracer.visible = true;
    this.tracerTimer = 0.05;
  }

  private renderVigilStatus(): void {
    const stage = this.state.visorStage;
    if (this.visor.mode === "memory") this.hud.setVigil("RAW FEED // PLAYBACK", "memory");
    else if (stage === "broken") this.hud.setVigil("", "broken");
    else
      this.hud.setVigil(`VIGIL // ${{ clean: "ONLINE", flicker: "DISPLAY ERROR", fracture: "INTEGRITY LOW", broken: "" }[stage]}`, stage);
  }

  // ---------- Browser events ----------

  private bindLifecycle(): void {
    window.addEventListener("resize", () => this.resize());
    document.addEventListener("pointerlockchange", () => {
      if (this.input.pointerLocked) {
        this.expectUnlock = false;
        return;
      }
      if (this.expectUnlock) {
        this.expectUnlock = false;
        return;
      }
      if (this.mode === "play" && !this.paused && !this.modalOpen && !this.input.touch) this.setPaused(true);
    });
    window.addEventListener("keydown", (e) => {
      if (this.mode !== "play") return;
      if ((e.code === "Escape" || e.code === "KeyP") && !this.modalOpen) {
        if (!this.paused && !this.input.pointerLocked) this.setPaused(true);
        else if (e.code === "KeyP") this.setPaused(!this.paused);
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.mode === "play" && !this.paused) this.setPaused(true);
      if (document.hidden) this.saveNow();
    });
    window.addEventListener("pagehide", () => this.saveNow());
    if (this.input.touch) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pause-btn";
      btn.setAttribute("aria-label", "Pause");
      btn.textContent = "II";
      btn.addEventListener("click", () => this.setPaused(true));
      this.hud.root.appendChild(btn);
    }
    // Clicking the game after a menu or card recaptures the mouse.
    this.canvas.addEventListener("click", () => {
      this.sfx.unlock();
      if (this.mode === "play" && !this.paused && !this.input.pointerLocked && !this.input.touch) this.input.requestPointerLock();
    });
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.cam.resize(w / h);
    this.post?.setSize(w, h);
  }

  /** Chapter title for the HUD and menus. */
  static chapterLabel(id: ChapterId): string {
    const t = CHAPTER_TITLES[id];
    return `${t.title} — ${t.sub}`;
  }
}

/**
 * A translation breaking up as the uplink fails: word by word, the threat
 * Vigil wrote gives way to what was really said (more of it the weaker the link).
 */
function breakUp(threat: string, real: string, link: number): string {
  const t = threat.split(" ");
  const r = real.split(" ");
  const n = Math.max(t.length, r.length);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const roll = Math.random();
    if (roll < (link - 0.15) * 1.6) out.push(t[i] ?? "");
    else if (roll < (link - 0.15) * 1.6 + 0.18) out.push("▒".repeat(2 + Math.floor(Math.random() * 4)));
    else out.push(r[i] ?? "");
  }
  return out.filter(Boolean).join(" ");
}
