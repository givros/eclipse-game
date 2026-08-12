import * as THREE from 'three';

export type InputControllerOptions = {
  /** Request pointer lock when the primary pointer presses the target element. */
  autoLock?: boolean;
  /** Prevent browser scrolling/actions for movement keys while the game is active. */
  preventDefaultMovement?: boolean;
  /** Caps a single frame's mouse delta so focus changes cannot whip the camera. */
  maxLookDeltaPerFrame?: number;
};

const MOVEMENT_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowLeft',
  'ArrowDown',
  'ArrowRight',
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName;
  return target.isContentEditable || tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT';
}

/**
 * Desktop keyboard and pointer-lock input collection.
 *
 * Movement is returned in player-local X/Z coordinates: X is strafe and Y maps
 * to local Z, so W produces (0, -1). Mouse motion is accumulated until consumed
 * by the camera rig.
 */
export class InputController {
  private readonly keys = new Set<string>();
  private readonly pressedKeys = new Set<string>();
  private readonly lookDelta = new THREE.Vector2();
  private readonly options: Required<InputControllerOptions>;

  private pointerLocked = false;
  private disposed = false;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (isEditableTarget(event.target)) return;

    if (event.code === 'Escape') {
      this.unlockPointer();
      this.clearState();
      return;
    }

    if (!this.keys.has(event.code)) this.pressedKeys.add(event.code);
    this.keys.add(event.code);

    if (this.options.preventDefaultMovement && this.pointerLocked && MOVEMENT_CODES.has(event.code)) {
      event.preventDefault();
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this.options.autoLock || event.button !== 0 || this.pointerLocked) return;
    void this.requestPointerLock();
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    if (!this.pointerLocked) return;
    this.lookDelta.x += event.movementX;
    this.lookDelta.y += event.movementY;
  };

  private readonly onPointerLockChange = (): void => {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.target;
    if (wasLocked && !this.pointerLocked) this.clearState();
  };

  private readonly onPointerLockError = (): void => {
    this.pointerLocked = false;
    this.clearState();
  };

  private readonly onWindowBlur = (): void => {
    this.clearState();
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) this.clearState();
  };

  private readonly onContextMenu = (event: MouseEvent): void => {
    if (this.pointerLocked) event.preventDefault();
  };

  constructor(target: HTMLElement, options?: InputControllerOptions);
  /** Compatibility overload for the previous touch-control scaffold. */
  constructor(target: HTMLElement, legacyKnob: HTMLElement, legacyDashButton: HTMLElement);
  constructor(
    private readonly target: HTMLElement,
    optionsOrLegacyKnob: InputControllerOptions | HTMLElement = {},
    legacyDashButton?: HTMLElement,
  ) {
    const options = optionsOrLegacyKnob instanceof HTMLElement ? {} : optionsOrLegacyKnob;
    void legacyDashButton;
    this.options = {
      autoLock: options.autoLock ?? true,
      preventDefaultMovement: options.preventDefaultMovement ?? true,
      maxLookDeltaPerFrame: Math.max(1, options.maxLookDeltaPerFrame ?? 360),
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.target.addEventListener('pointerdown', this.onPointerDown);
    this.target.addEventListener('contextmenu', this.onContextMenu);
    this.onPointerLockChange();
  }

  /** Writes normalized local strafe/forward input into target without allocating. */
  readMovement(target: THREE.Vector2): THREE.Vector2 {
    target.set(0, 0);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) target.x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) target.x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) target.y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) target.y += 1;
    if (target.lengthSq() > 1) target.normalize();
    return target;
  }

  /** Returns and clears mouse movement collected since the previous call. */
  consumeLookDelta(target: THREE.Vector2): THREE.Vector2 {
    const limit = this.options.maxLookDeltaPerFrame;
    target.set(
      THREE.MathUtils.clamp(this.lookDelta.x, -limit, limit),
      THREE.MathUtils.clamp(this.lookDelta.y, -limit, limit),
    );
    this.lookDelta.set(0, 0);
    return target;
  }

  isKeyDown(code: string): boolean {
    return this.keys.has(code);
  }

  /** Edge-triggered key read, suitable for interactions such as E. */
  consumeKeyPress(code: string): boolean {
    const pressed = this.pressedKeys.has(code);
    this.pressedKeys.delete(code);
    return pressed;
  }

  isSprintHeld(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  /** Previous scaffold alias retained for compatible tuning/game code. */
  isDashHeld(): boolean {
    return this.isSprintHeld();
  }

  get isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  get element(): HTMLElement {
    return this.target;
  }

  async requestPointerLock(): Promise<void> {
    if (this.disposed || document.pointerLockElement === this.target) return;
    try {
      await this.target.requestPointerLock();
    } catch {
      // Browsers can reject when the call is not inside a trusted user gesture.
    }
  }

  unlockPointer(): void {
    if (document.pointerLockElement === this.target) document.exitPointerLock();
  }

  /** Clears unconsumed edge events at an explicit frame boundary. */
  endFrame(): void {
    this.pressedKeys.clear();
  }

  clearState(): void {
    this.keys.clear();
    this.pressedKeys.clear();
    this.lookDelta.set(0, 0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unlockPointer();
    this.clearState();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.target.removeEventListener('pointerdown', this.onPointerDown);
    this.target.removeEventListener('contextmenu', this.onContextMenu);
  }
}
