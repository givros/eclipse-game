import * as THREE from 'three';
import type { InputController } from '../core/InputController';

export type CameraRigOptions = {
  eyeHeight?: number;
  mouseSensitivity?: number;
  lookSmoothing?: number;
  minPitch?: number;
  maxPitch?: number;
  initialYaw?: number;
  initialPitch?: number;
};

const HALF_PI = Math.PI / 2;

function normalizeAngle(angle: number): number {
  return THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI;
}

/** Smooth, pitch-clamped first-person camera rig driven by pointer-lock deltas. */
export class CameraRig {
  private readonly lookDelta = new THREE.Vector2();
  private readonly rotationEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly options: Required<CameraRigOptions>;
  private currentYaw: number;
  private currentPitch: number;
  private desiredYaw: number;
  private desiredPitch: number;

  constructor(camera: THREE.PerspectiveCamera, options?: CameraRigOptions);
  /** Compatibility overload for the previous follow-camera offset argument. */
  constructor(camera: THREE.PerspectiveCamera, legacyOffset: THREE.Vector3);
  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    optionsOrLegacyOffset: CameraRigOptions | THREE.Vector3 = {},
  ) {
    const options: CameraRigOptions = optionsOrLegacyOffset instanceof THREE.Vector3
      ? { eyeHeight: Math.max(0.1, optionsOrLegacyOffset.y) }
      : optionsOrLegacyOffset;
    const minPitch = THREE.MathUtils.clamp(options.minPitch ?? THREE.MathUtils.degToRad(-85), -HALF_PI, 0);
    const maxPitch = THREE.MathUtils.clamp(options.maxPitch ?? THREE.MathUtils.degToRad(85), 0, HALF_PI);
    this.options = {
      eyeHeight: Math.max(0.1, options.eyeHeight ?? 1.68),
      mouseSensitivity: Math.max(0.0001, options.mouseSensitivity ?? 0.00215),
      lookSmoothing: Math.max(0, options.lookSmoothing ?? 24),
      minPitch: Math.min(minPitch, maxPitch),
      maxPitch: Math.max(minPitch, maxPitch),
      initialYaw: normalizeAngle(options.initialYaw ?? 0),
      initialPitch: THREE.MathUtils.clamp(options.initialPitch ?? 0, minPitch, maxPitch),
    };
    this.currentYaw = this.options.initialYaw;
    this.currentPitch = this.options.initialPitch;
    this.desiredYaw = this.currentYaw;
    this.desiredPitch = this.currentPitch;
    this.camera.rotation.order = 'YXZ';
    this.applyRotation();
  }

  get yaw(): number {
    return this.currentYaw;
  }

  get pitch(): number {
    return this.currentPitch;
  }

  get targetYaw(): number {
    return this.desiredYaw;
  }

  get targetPitch(): number {
    return this.desiredPitch;
  }

  get eyeHeight(): number {
    return this.options.eyeHeight;
  }

  get viewCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  /** Adds raw pointer motion in CSS pixels. */
  addLookDelta(deltaX: number, deltaY: number): void {
    this.desiredYaw = normalizeAngle(this.desiredYaw - deltaX * this.options.mouseSensitivity);
    this.desiredPitch = THREE.MathUtils.clamp(
      this.desiredPitch - deltaY * this.options.mouseSensitivity,
      this.options.minPitch,
      this.options.maxPitch,
    );
  }

  setOrientation(yaw: number, pitch: number, snap = true): void {
    this.desiredYaw = normalizeAngle(yaw);
    this.desiredPitch = THREE.MathUtils.clamp(pitch, this.options.minPitch, this.options.maxPitch);
    if (snap) {
      this.currentYaw = this.desiredYaw;
      this.currentPitch = this.desiredPitch;
      this.applyRotation();
    }
  }

  snapTo(feetPosition: THREE.Vector3): void {
    this.camera.position.set(feetPosition.x, feetPosition.y + this.options.eyeHeight, feetPosition.z);
    this.currentYaw = this.desiredYaw;
    this.currentPitch = this.desiredPitch;
    this.applyRotation();
  }

  update(
    delta: number,
    feetPosition: THREE.Vector3,
    inputOrLegacyLag?: InputController | number,
    movementSpeed = 0,
  ): void {
    void movementSpeed;
    if (typeof inputOrLegacyLag !== 'number' && inputOrLegacyLag) {
      inputOrLegacyLag.consumeLookDelta(this.lookDelta);
      this.addLookDelta(this.lookDelta.x, this.lookDelta.y);
    }

    const deltaSeconds = THREE.MathUtils.clamp(Number.isFinite(delta) ? delta : 0, 0, 0.1);
    const blend = this.options.lookSmoothing <= 0 ? 1 : 1 - Math.exp(-this.options.lookSmoothing * deltaSeconds);
    this.currentYaw = normalizeAngle(
      this.currentYaw + normalizeAngle(this.desiredYaw - this.currentYaw) * blend,
    );
    this.currentPitch = THREE.MathUtils.lerp(this.currentPitch, this.desiredPitch, blend);
    this.camera.position.set(feetPosition.x, feetPosition.y + this.options.eyeHeight, feetPosition.z);
    this.applyRotation();
  }

  getHorizontalForward(target: THREE.Vector3): THREE.Vector3 {
    return target.set(-Math.sin(this.currentYaw), 0, -Math.cos(this.currentYaw));
  }

  getHorizontalRight(target: THREE.Vector3): THREE.Vector3 {
    return target.set(Math.cos(this.currentYaw), 0, -Math.sin(this.currentYaw));
  }

  getViewDirection(target: THREE.Vector3): THREE.Vector3 {
    return this.camera.getWorldDirection(target);
  }

  private applyRotation(): void {
    this.rotationEuler.set(this.currentPitch, this.currentYaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this.rotationEuler);
  }
}
