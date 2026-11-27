/**
 * Keyboard + mouse and touch input, merged into one set of actions so the
 * rest of the game never cares which device is used.
 *
 * Desktop: WASD / arrows move, mouse looks (click to lock the pointer),
 * right mouse aims, left mouse fires, Shift runs, C crouches, E interacts.
 * Touch: left joystick moves (push it all the way to run), drag on the right
 * half to look, buttons for aim, fire, crouch and interact.
 */

export interface MoveVector {
  /** Right is +1. */
  x: number;
  /** Forward is +1. */
  y: number;
}

const KEY_FORWARD = ["KeyW", "ArrowUp"];
const KEY_BACK = ["KeyS", "ArrowDown"];
const KEY_LEFT = ["KeyA", "ArrowLeft"];
const KEY_RIGHT = ["KeyD", "ArrowRight"];

/** Look sensitivity in radians per pixel. */
const MOUSE_SENSITIVITY = 0.0024;
const TOUCH_SENSITIVITY = 0.0065;
/** Joystick radius in CSS pixels. */
const STICK_RADIUS = 56;

export function isTouchDevice(): boolean {
  const forced = new URLSearchParams(location.search).get("touch");
  if (forced === "1") return true;
  if (forced === "0") return false;
  return window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
}

export class Input {
  readonly touch: boolean;

  /** Movement from keys or the joystick, length 0–1. */
  readonly move: MoveVector = { x: 0, y: 0 };
  /** True while the player wants to run. */
  running = false;
  aiming = false;
  /** Look speed multiplier from settings. */
  sensitivity = 1;
  invertY = false;
  private useHeld = false;

  private look = { x: 0, y: 0 };
  private fireQueued = false;
  private crouchQueued = false;
  private interactQueued = false;
  private keys = new Set<string>();
  private stickMove: MoveVector = { x: 0, y: 0 };
  private enabled = false;
  private touchAimToggle = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLElement,
  ) {
    this.touch = isTouchDevice();
    this.bindKeyboardAndMouse();
    if (this.touch) this.buildTouchControls();
  }

  /** Input is ignored while paused. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.stickMove = { x: 0, y: 0 };
      this.look = { x: 0, y: 0 };
      this.aiming = false;
      this.useHeld = false;
      this.fireQueued = false;
      this.crouchQueued = false;
      this.interactQueued = false;
      this.touchAimToggle = false;
      this.overlay.querySelector('[data-btn="aim"]')?.classList.remove("is-on");
    }
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  requestPointerLock(): void {
    if (this.touch) return;
    // Some browsers return a promise that rejects if the user leaves too fast.
    const result = this.canvas.requestPointerLock?.() as unknown;
    if (result instanceof Promise) result.catch(() => undefined);
  }

  /** Call once per frame before reading inputs. */
  update(): void {
    let x = 0;
    let y = 0;
    if (KEY_FORWARD.some((k) => this.keys.has(k))) y += 1;
    if (KEY_BACK.some((k) => this.keys.has(k))) y -= 1;
    if (KEY_RIGHT.some((k) => this.keys.has(k))) x += 1;
    if (KEY_LEFT.some((k) => this.keys.has(k))) x -= 1;
    const keyLen = Math.hypot(x, y);
    if (keyLen > 0) {
      this.move.x = x / keyLen;
      this.move.y = y / keyLen;
      this.running = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    } else {
      this.move.x = this.stickMove.x;
      this.move.y = this.stickMove.y;
      this.running = Math.hypot(this.stickMove.x, this.stickMove.y) > 0.95;
    }
    if (this.touch) this.aiming = this.touchAimToggle;
  }

  /** Look movement since the last call, in radians. */
  consumeLook(): { x: number; y: number } {
    const out = { x: this.look.x * this.sensitivity, y: this.look.y * this.sensitivity * (this.invertY ? -1 : 1) };
    this.look = { x: 0, y: 0 };
    return out;
  }

  /** True while E or the USE button is held (for "hold to resist"). */
  get interactHeld(): boolean {
    return this.keys.has("KeyE") || this.useHeld;
  }

  /** Shows or hides the touch fire/aim buttons when the rifle is slung. */
  setWeaponButtons(visible: boolean): void {
    for (const name of ["aim", "fire"]) {
      const el = this.overlay.querySelector<HTMLElement>(`[data-btn="${name}"]`);
      if (el) el.hidden = !visible;
    }
  }

  consumeFire(): boolean {
    const v = this.fireQueued;
    this.fireQueued = false;
    return v;
  }

  consumeCrouch(): boolean {
    const v = this.crouchQueued;
    this.crouchQueued = false;
    return v;
  }

  consumeInteract(): boolean {
    const v = this.interactQueued;
    this.interactQueued = false;
    return v;
  }

  private bindKeyboardAndMouse(): void {
    window.addEventListener("keydown", (e) => {
      if (!this.enabled || e.repeat) return;
      this.keys.add(e.code);
      if (e.code === "KeyC" || e.code === "ControlLeft") this.crouchQueued = true;
      if (e.code === "KeyE") this.interactQueued = true;
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => this.keys.clear());

    document.addEventListener("mousemove", (e) => {
      if (!this.enabled || !this.pointerLocked) return;
      this.look.x += e.movementX * MOUSE_SENSITIVITY;
      this.look.y += e.movementY * MOUSE_SENSITIVITY;
    });
    this.canvas.addEventListener("mousedown", (e) => {
      if (!this.enabled || this.touch) return;
      if (!this.pointerLocked) {
        this.requestPointerLock();
        return;
      }
      if (e.button === 0) this.fireQueued = true;
      if (e.button === 2) this.aiming = true;
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 2 && !this.touch) this.aiming = false;
    });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  private buildTouchControls(): void {
    const root = document.createElement("div");
    root.className = "touch";
    root.innerHTML = `
      <div class="touch-move" data-zone="move"></div>
      <div class="touch-look" data-zone="look"></div>
      <div class="stick" hidden><div class="stick-knob"></div></div>
      <div class="touch-buttons">
        <button type="button" class="tbtn tbtn-small" data-btn="crouch" aria-label="Crouch">CROUCH</button>
        <button type="button" class="tbtn tbtn-small" data-btn="interact" aria-label="Interact">USE</button>
        <button type="button" class="tbtn" data-btn="aim" aria-label="Aim">AIM</button>
        <button type="button" class="tbtn tbtn-fire" data-btn="fire" aria-label="Fire">FIRE</button>
      </div>`;
    this.overlay.appendChild(root);

    const stick = root.querySelector<HTMLElement>(".stick")!;
    const knob = root.querySelector<HTMLElement>(".stick-knob")!;
    let stickId: number | null = null;
    let stickOrigin = { x: 0, y: 0 };
    let lookId: number | null = null;
    let lookLast = { x: 0, y: 0 };

    const moveZone = root.querySelector<HTMLElement>('[data-zone="move"]')!;
    const lookZone = root.querySelector<HTMLElement>('[data-zone="look"]')!;

    moveZone.addEventListener("pointerdown", (e) => {
      if (!this.enabled || stickId !== null) return;
      stickId = e.pointerId;
      capture(moveZone, e.pointerId);
      stickOrigin = { x: e.clientX, y: e.clientY };
      stick.hidden = false;
      stick.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      knob.style.transform = "translate(0px, 0px)";
    });
    moveZone.addEventListener("pointermove", (e) => {
      if (e.pointerId !== stickId) return;
      let dx = e.clientX - stickOrigin.x;
      let dy = e.clientY - stickOrigin.y;
      const len = Math.hypot(dx, dy);
      if (len > STICK_RADIUS) {
        dx = (dx / len) * STICK_RADIUS;
        dy = (dy / len) * STICK_RADIUS;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      // Small dead zone so a resting thumb doesn't drift.
      const amount = Math.hypot(dx, dy) / STICK_RADIUS;
      const scale = amount < 0.12 ? 0 : 1;
      this.stickMove = { x: (dx / STICK_RADIUS) * scale, y: (-dy / STICK_RADIUS) * scale };
    });
    const endStick = (e: PointerEvent) => {
      if (e.pointerId !== stickId) return;
      stickId = null;
      stick.hidden = true;
      this.stickMove = { x: 0, y: 0 };
    };
    moveZone.addEventListener("pointerup", endStick);
    moveZone.addEventListener("pointercancel", endStick);

    lookZone.addEventListener("pointerdown", (e) => {
      if (!this.enabled || lookId !== null) return;
      lookId = e.pointerId;
      capture(lookZone, e.pointerId);
      lookLast = { x: e.clientX, y: e.clientY };
    });
    lookZone.addEventListener("pointermove", (e) => {
      if (e.pointerId !== lookId) return;
      this.look.x += (e.clientX - lookLast.x) * TOUCH_SENSITIVITY;
      this.look.y += (e.clientY - lookLast.y) * TOUCH_SENSITIVITY;
      lookLast = { x: e.clientX, y: e.clientY };
    });
    const endLook = (e: PointerEvent) => {
      if (e.pointerId === lookId) lookId = null;
    };
    lookZone.addEventListener("pointerup", endLook);
    lookZone.addEventListener("pointercancel", endLook);

    const button = (name: string, onPress: (el: HTMLElement) => void) => {
      const el = root.querySelector<HTMLElement>(`[data-btn="${name}"]`)!;
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.enabled) return;
        el.classList.add("is-pressed");
        onPress(el);
      });
      const release = () => {
        el.classList.remove("is-pressed");
        if (name === "interact") this.useHeld = false;
      };
      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
      el.addEventListener("pointerleave", release);
    };
    button("fire", () => (this.fireQueued = true));
    button("crouch", () => (this.crouchQueued = true));
    button("interact", () => {
      this.interactQueued = true;
      this.useHeld = true;
    });
    button("aim", (el) => {
      this.touchAimToggle = !this.touchAimToggle;
      el.classList.toggle("is-on", this.touchAimToggle);
    });
  }
}

/** Keeps receiving a finger's moves after it leaves the zone. Never throws. */
function capture(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // The pointer may already be gone; the zone still gets events while the finger stays on it.
  }
}
