import * as THREE from 'three';
import type { InputController } from '../core/InputController';

export type PlayerTuning = {
  /** Walking speed in world units per second. */
  speed: number;
  /** Sprint speed multiplier; retained as dashMultiplier for scaffold compatibility. */
  dashMultiplier: number;
  /** Responsiveness while movement input is held. */
  acceleration: number;
  /** Responsiveness when input is released. Defaults slightly below acceleration. */
  deceleration?: number;
};

export type ArenaBounds = {
  halfWidth: number;
  halfDepth: number;
  centerX?: number;
  centerZ?: number;
  margin?: number;
};

export type CircularBlocker = {
  x: number;
  z: number;
  radius: number;
  enabled?: boolean;
  id?: string;
};

export type PlayerCollisionContext = {
  readonly deltaSeconds: number;
  readonly bounds: ArenaBounds;
  readonly radius: number;
  readonly velocity: THREE.Vector3;
  readonly blockers: readonly CircularBlocker[];
};

/** Mutate proposedPosition to resolve any project-specific collision geometry. */
export type PlayerCollisionResolver = (
  startPosition: THREE.Vector3,
  proposedPosition: THREE.Vector3,
  context: PlayerCollisionContext,
) => void;

export type PlayerOptions = {
  radius?: number;
  eyeHeight?: number;
  initialPosition?: THREE.Vector3;
};

const UP = new THREE.Vector3(0, 1, 0);

/** Bodyless first-person player with custom lightweight planar collision. */
export class Player {
  /** Empty transform kept as the canonical player transform and attachment anchor. */
  readonly group = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  readonly radius: number;
  readonly eyeHeight: number;

  private readonly moveIntent = new THREE.Vector2();
  private readonly targetVelocity = new THREE.Vector3();
  private readonly candidatePosition = new THREE.Vector3();
  private readonly stepStart = new THREE.Vector3();
  private blockers: readonly CircularBlocker[] = [];
  private collisionResolver: PlayerCollisionResolver | null = null;

  constructor(options: PlayerOptions = {}) {
    this.radius = Math.max(0.05, options.radius ?? 0.36);
    this.eyeHeight = Math.max(this.radius, options.eyeHeight ?? 1.68);
    if (options.initialPosition) this.group.position.copy(options.initialPosition);
  }

  get position(): THREE.Vector3 {
    return this.group.position;
  }

  get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get isMoving(): boolean {
    return this.velocity.x * this.velocity.x + this.velocity.z * this.velocity.z > 0.0025;
  }

  get circularBlockers(): readonly CircularBlocker[] {
    return this.blockers;
  }

  setCircularBlockers(blockers: readonly CircularBlocker[]): void {
    this.blockers = blockers;
  }

  /** Short alias for scene setup code. */
  setBlockers(blockers: readonly CircularBlocker[]): void {
    this.setCircularBlockers(blockers);
  }

  addCircularBlocker(blocker: CircularBlocker): void {
    this.blockers = [...this.blockers, blocker];
  }

  clearCircularBlockers(): void {
    this.blockers = [];
  }

  setCollisionResolver(resolver: PlayerCollisionResolver | null): void {
    this.collisionResolver = resolver;
  }

  getEyePosition(target: THREE.Vector3): THREE.Vector3 {
    return target.copy(this.group.position).addScaledVector(UP, this.eyeHeight);
  }

  teleport(position: THREE.Vector3, clearVelocity = true): void {
    this.group.position.copy(position);
    if (clearVelocity) this.velocity.set(0, 0, 0);
  }

  update(
    delta: number,
    elapsed: number,
    input: InputController,
    tuning: PlayerTuning,
    bounds: ArenaBounds,
    yaw = 0,
  ): void {
    void elapsed;
    const deltaSeconds = THREE.MathUtils.clamp(Number.isFinite(delta) ? delta : 0, 0, 0.1);
    input.readMovement(this.moveIntent);

    const sprintMultiplier = input.isSprintHeld() ? Math.max(1, tuning.dashMultiplier) : 1;
    const speed = Math.max(0, tuning.speed) * sprintMultiplier;
    const sinYaw = Math.sin(yaw);
    const cosYaw = Math.cos(yaw);
    const localX = this.moveIntent.x;
    const localZ = this.moveIntent.y;

    this.targetVelocity.set(
      (localX * cosYaw + localZ * sinYaw) * speed,
      0,
      (-localX * sinYaw + localZ * cosYaw) * speed,
    );

    const hasMovementInput = this.moveIntent.lengthSq() > 0;
    const response = hasMovementInput
      ? Math.max(0, tuning.acceleration)
      : Math.max(0, tuning.deceleration ?? tuning.acceleration * 0.82);
    const blend = 1 - Math.exp(-response * deltaSeconds);
    this.velocity.lerp(this.targetVelocity, blend);
    this.velocity.y = 0;
    if (!hasMovementInput && this.velocity.lengthSq() < 0.0001) this.velocity.set(0, 0, 0);

    this.group.rotation.y = yaw;
    this.moveWithCollisions(deltaSeconds, bounds);
  }

  dispose(): void {
    this.clearCircularBlockers();
    this.collisionResolver = null;
  }

  private moveWithCollisions(deltaSeconds: number, bounds: ArenaBounds): void {
    const distance = this.horizontalSpeed * deltaSeconds;
    const steps = THREE.MathUtils.clamp(Math.ceil(distance / Math.max(0.05, this.radius * 0.45)), 1, 12);
    const stepX = (this.velocity.x * deltaSeconds) / steps;
    const stepZ = (this.velocity.z * deltaSeconds) / steps;
    const collisionContext: PlayerCollisionContext | null = this.collisionResolver
      ? {
          deltaSeconds: deltaSeconds / steps,
          bounds,
          radius: this.radius,
          velocity: this.velocity,
          blockers: this.blockers,
        }
      : null;

    for (let index = 0; index < steps; index += 1) {
      this.stepStart.copy(this.group.position);
      this.candidatePosition.copy(this.group.position);
      this.candidatePosition.x += stepX;
      this.candidatePosition.z += stepZ;
      this.constrainToArena(this.candidatePosition, bounds);
      this.resolveCircularBlockers(this.candidatePosition);
      this.constrainToArena(this.candidatePosition, bounds);

      if (this.collisionResolver && collisionContext) {
        this.collisionResolver(this.stepStart, this.candidatePosition, collisionContext);
        this.constrainToArena(this.candidatePosition, bounds);
        this.resolveCircularBlockers(this.candidatePosition);
      }

      this.group.position.copy(this.candidatePosition);
    }
  }

  private constrainToArena(position: THREE.Vector3, bounds: ArenaBounds): void {
    const centerX = bounds.centerX ?? 0;
    const centerZ = bounds.centerZ ?? 0;
    const inset = this.radius + Math.max(0, bounds.margin ?? 0);
    const availableHalfWidth = Math.max(0, bounds.halfWidth - inset);
    const availableHalfDepth = Math.max(0, bounds.halfDepth - inset);
    const minX = centerX - availableHalfWidth;
    const maxX = centerX + availableHalfWidth;
    const minZ = centerZ - availableHalfDepth;
    const maxZ = centerZ + availableHalfDepth;
    const nextX = THREE.MathUtils.clamp(position.x, minX, maxX);
    const nextZ = THREE.MathUtils.clamp(position.z, minZ, maxZ);

    if ((nextX <= minX && this.velocity.x < 0) || (nextX >= maxX && this.velocity.x > 0)) {
      this.velocity.x = 0;
    }
    if ((nextZ <= minZ && this.velocity.z < 0) || (nextZ >= maxZ && this.velocity.z > 0)) {
      this.velocity.z = 0;
    }
    position.x = nextX;
    position.z = nextZ;
  }

  private resolveCircularBlockers(position: THREE.Vector3): void {
    for (let pass = 0; pass < 3; pass += 1) {
      let resolvedAny = false;
      for (const blocker of this.blockers) {
        if (blocker.enabled === false || blocker.radius <= 0) continue;
        const minimumDistance = this.radius + blocker.radius;
        let dx = position.x - blocker.x;
        let dz = position.z - blocker.z;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared >= minimumDistance * minimumDistance) continue;

        let distance = Math.sqrt(distanceSquared);
        if (distance < 0.00001) {
          const speed = this.horizontalSpeed;
          dx = speed > 0.00001 ? -this.velocity.x / speed : 1;
          dz = speed > 0.00001 ? -this.velocity.z / speed : 0;
          distance = 1;
        }
        const normalX = dx / distance;
        const normalZ = dz / distance;
        position.x = blocker.x + normalX * minimumDistance;
        position.z = blocker.z + normalZ * minimumDistance;

        const inwardSpeed = this.velocity.x * normalX + this.velocity.z * normalZ;
        if (inwardSpeed < 0) {
          this.velocity.x -= normalX * inwardSpeed;
          this.velocity.z -= normalZ * inwardSpeed;
        }
        resolvedAny = true;
      }
      if (!resolvedAny) break;
    }
  }
}
