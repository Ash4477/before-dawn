import * as THREE from "three";
import "./styles.css";
import { Sfx } from "./engine/audio";
import { ThirdPersonCamera } from "./engine/camera";
import { Input } from "./engine/input";
import { Player } from "./engine/player";
import { checkpointToReach } from "./game/checkpoints";
import { browserStore, SaveSystem } from "./game/save";
import { GameState } from "./game/state";
import { Hud } from "./ui/hud";
import { buildRailYard, type Level } from "./world/railYard";

/** Longest frame step we simulate, so a hitch never teleports the player through walls. */
const MAX_STEP = 1 / 20;

class Game {
  readonly state: GameState;
  readonly player = new Player();
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam: ThirdPersonCamera;
  private input: Input;
  private hud: Hud;
  private saves = new SaveSystem(browserStore());
  private sfx = new Sfx();
  private level: Level;
  private timer = new THREE.Timer();
  private paused = true;
  private raycaster = new THREE.Raycaster();
  private muzzle: THREE.PointLight;
  private muzzleTimer = 0;
  private tracer: THREE.Line;
  private tracerTimer = 0;
  private saveTimer = 0;
  private fpsFrames = 0;
  private fpsTime = 0;

  constructor(canvas: HTMLCanvasElement, overlay: HTMLElement) {
    this.input = new Input(canvas, overlay);
    const lowSpec = this.input.touch;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowSpec, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowSpec ? 1.5 : 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = !lowSpec;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.cam = new ThirdPersonCamera(window.innerWidth / window.innerHeight);
    this.level = buildRailYard(this.scene, { shadows: !lowSpec, rainDrops: lowSpec ? 500 : 1400 });
    this.scene.add(this.player.object);
    this.player.object.traverse((o) => ((o as THREE.Mesh).castShadow = !lowSpec && (o as THREE.Mesh).isMesh));

    this.muzzle = new THREE.PointLight(0xffc27a, 0, 7, 2);
    this.scene.add(this.muzzle);
    this.tracer = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.9 }),
    );
    this.tracer.visible = false;
    this.tracer.frustumCulled = false;
    this.scene.add(this.tracer);

    // Load saved progress, then keep saving as it changes.
    const saved = this.saves.load();
    this.state = new GameState(saved ?? undefined);
    this.state.on((e) => {
      if (e.type === "checkpoint") {
        // The first checkpoint is where you start, so it saves without a toast.
        const first = this.level.checkpoints.find((c) => c.id === e.id)?.order === 0;
        if (!first) {
          this.sfx.checkpoint();
          this.hud.showToast("Checkpoint reached · progress saved");
        }
        this.saveNow();
      } else {
        this.saveTimer = 0.5; // Debounce slider drags in the debug panel.
      }
    });

    this.hud = new Hud(overlay, this.state, this.input.touch);
    this.hud.buildDebug({
      respawn: () => this.respawn(),
      resetSave: () => {
        this.saves.clear();
        this.state.reset();
        this.respawn();
        this.hud.showToast("Save cleared");
      },
    });
    this.hud.onPlay(() => this.resume());
    if (this.input.touch) this.addTouchPauseButton(overlay);

    this.respawn();
    if (saved?.checkpoint) this.hud.showToast("Continuing from your last checkpoint", 3);
    if (!this.saves.available) this.hud.showToast("Saving is off in this browser (private mode?)", 4);

    this.bindLifecycle();
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  respawn(): void {
    const at = this.state.respawn ?? { x: this.level.start.x, y: 0, z: this.level.start.z };
    const yaw = this.state.respawn ? this.state.respawnYaw : this.level.start.yaw;
    this.player.teleport(at.x, at.z, yaw);
    this.player.crouching = false;
    this.cam.snap(this.player.position, this.player.shoulderHeight, yaw, this.level.solids);
  }

  private resume(): void {
    this.sfx.unlock();
    if (this.input.touch) {
      // Best effort: fullscreen and landscape on phones. Many browsers refuse; that's fine.
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) {
        el.requestFullscreen({ navigationUI: "hide" })
          .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"))
          .catch(() => undefined);
      }
    } else {
      this.input.requestPointerLock();
    }
    this.setPaused(false);
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    this.input.setEnabled(!paused);
    this.hud.setPaused(paused);
    if (paused) this.saveNow();
    this.timer.update(); // Don't count paused time as one long frame.
  }

  private saveNow(): void {
    this.saveTimer = 0;
    this.saves.save(this.state.snapshot());
  }

  private frame(): void {
    this.timer.update();
    const realDt = this.timer.getDelta();
    const dt = Math.min(realDt, MAX_STEP);

    this.fpsFrames++;
    this.fpsTime += realDt;
    if (this.fpsTime >= 0.5) {
      this.hud.setFps(this.fpsFrames / this.fpsTime);
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    if (!this.paused) this.simulate(dt);
    this.level.update(dt, this.cam.camera);
    this.renderer.render(this.scene, this.cam.camera);
  }

  private simulate(dt: number): void {
    this.input.update();
    const look = this.input.consumeLook();
    this.cam.addLook(look.x, look.y);

    this.player.update(
      dt,
      {
        move: this.input.move,
        running: this.input.running,
        aiming: this.input.aiming,
        toggleCrouch: this.input.consumeCrouch(),
        cameraYaw: this.cam.yaw,
      },
      this.level.colliders,
    );
    this.cam.update(dt, this.player.position, this.player.shoulderHeight, this.input.aiming, this.player.crouching, this.level.solids);

    if (this.input.consumeFire()) this.fire();
    this.input.consumeInteract(); // Inspect arrives with Milestone 2/3.

    const zone = checkpointToReach(this.level.checkpoints, this.state.checkpoint, this.player.position.x, this.player.position.z);
    if (zone) this.state.reachCheckpoint(zone.id, zone.respawn, zone.yaw);

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) this.muzzle.intensity = 0;
    }
    if (this.tracerTimer > 0) {
      this.tracerTimer -= dt;
      if (this.tracerTimer <= 0) this.tracer.visible = false;
    }
    if (this.saveTimer > 0) {
      this.saveTimer -= dt;
      if (this.saveTimer <= 0) this.saveNow();
    }

    this.hud.update(dt, { aiming: this.input.aiming, crouching: this.player.crouching, inCover: this.player.inCover });
  }

  /** Hitscan from the centre of the screen. Hits practice targets or scenery. */
  private fire(): void {
    this.sfx.shot();
    const p = this.player.position;
    const yaw = this.player.yaw;
    const muzzle = new THREE.Vector3(
      p.x - Math.sin(yaw) * 0.75 + Math.cos(yaw) * 0.12,
      p.y + this.player.shoulderHeight - 0.15,
      p.z - Math.cos(yaw) * 0.75 - Math.sin(yaw) * 0.12,
    );
    this.muzzle.position.copy(muzzle);
    this.muzzle.intensity = 25;
    this.muzzleTimer = 0.05;

    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.cam.camera);
    this.raycaster.far = 120;
    const hit = this.raycaster.intersectObjects(this.level.solids, false)[0];
    const end = hit ? hit.point : this.raycaster.ray.at(120, new THREE.Vector3());

    const positions = this.tracer.geometry.attributes.position as THREE.BufferAttribute;
    positions.setXYZ(0, muzzle.x, muzzle.y, muzzle.z);
    positions.setXYZ(1, end.x, end.y, end.z);
    positions.needsUpdate = true;
    this.tracer.visible = true;
    this.tracerTimer = 0.05;

    if (!hit) return;
    const target = this.level.targets.find((t) => t.hitboxes.includes(hit.object as THREE.Mesh));
    if (target) {
      target.hit();
      this.hud.flashHit();
    }
  }

  private addTouchPauseButton(overlay: HTMLElement): void {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pause-btn";
    btn.setAttribute("aria-label", "Pause");
    btn.textContent = "II";
    btn.addEventListener("click", () => this.setPaused(true));
    overlay.appendChild(btn);
  }

  private bindLifecycle(): void {
    window.addEventListener("resize", () => this.resize());
    document.addEventListener("pointerlockchange", () => {
      if (!this.input.touch && !this.input.pointerLocked && !this.paused) this.setPaused(true);
    });
    window.addEventListener("keydown", (e) => {
      // Esc releases the pointer (handled above); on desktop P also pauses.
      if (e.code === "KeyP" && !this.paused) this.setPaused(true);
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && !this.paused) this.setPaused(true);
      if (document.hidden) this.saveNow();
    });
    window.addEventListener("pagehide", () => this.saveNow());
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.cam.resize(w / h);
  }
}

function start(): void {
  const canvas = document.querySelector<HTMLCanvasElement>("#game");
  const overlay = document.querySelector<HTMLElement>("#overlay");
  if (!canvas || !overlay) throw new Error("Missing #game canvas or #overlay");
  try {
    const game = new Game(canvas, overlay);
    // Handy in the browser console while building: beforeDawn.state.setDoubt(60)
    (window as unknown as { beforeDawn: Game }).beforeDawn = game;
  } catch (error) {
    console.error(error);
    overlay.innerHTML = `<div class="fatal"><h1>BEFORE DAWN</h1><p>This browser can't run the game (WebGL may be turned off). Try the latest Chrome, Edge, Firefox or Safari.</p></div>`;
  }
}

start();
