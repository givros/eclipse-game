import * as THREE from 'three';
import {
  ECLIPSE_GLASSES_POSES,
  applyEclipseGlassesPose,
  createEclipseGlasses,
  type EclipseGlassesAsset,
  type EclipseGlassesPoseName,
} from '../assets/EclipseGlasses';

export type GlassesState = 'table' | 'carried' | 'worn';

export type GlassesInteractionResult = 'none' | 'picked-up' | 'raised' | 'lowered';

export type GlassesSystemOptions = {
  pickupDistance?: number;
  filterElement?: HTMLElement;
};

/** Owns the single glasses object as it transfers table -> carry -> wear. */
export class GlassesSystem {
  readonly asset: EclipseGlassesAsset;
  private stateValue: GlassesState = 'table';
  private targetPose: EclipseGlassesPoseName = 'table';
  private readonly pickupDistance: number;
  private readonly filterElement: HTMLElement;
  private readonly glassesWorldPosition = new THREE.Vector3();
  private transition = 1;
  private cameraMounted = false;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly tableAnchor: THREE.Object3D,
    options: GlassesSystemOptions = {},
  ) {
    this.pickupDistance = options.pickupDistance ?? 2.15;
    this.filterElement = options.filterElement ?? this.requireElement('#glasses-filter');
    // The viewer uses layered transparent decals and filter films. Let it receive the
    // table shadow, but keep those layers out of the depth pass; Chromium's WebGL
    // validator rejects the automatically-derived depth shader for the decal stack.
    this.asset = createEclipseGlasses({ pose: 'table', castShadow: false, receiveShadow: true });
    this.tableAnchor.add(this.asset.root);
    applyEclipseGlassesPose(this.asset.root, 'table', 1);
    this.asset.setFold(0.08);
  }

  get state(): GlassesState {
    return this.stateValue;
  }

  get hasGlasses(): boolean {
    return this.stateValue !== 'table';
  }

  get isWorn(): boolean {
    return this.stateValue === 'worn';
  }

  get worldPosition(): THREE.Vector3 {
    return this.asset.root.getWorldPosition(this.glassesWorldPosition);
  }

  canPickUp(playerPosition: THREE.Vector3): boolean {
    if (this.stateValue !== 'table') return false;
    this.asset.root.getWorldPosition(this.glassesWorldPosition);
    const dx = playerPosition.x - this.glassesWorldPosition.x;
    const dz = playerPosition.z - this.glassesWorldPosition.z;
    return dx * dx + dz * dz <= this.pickupDistance * this.pickupDistance;
  }

  interactionText(playerPosition: THREE.Vector3): string {
    if (this.canPickUp(playerPosition)) return 'Pick up the eclipse glasses';
    if (this.stateValue === 'carried') return 'Raise eclipse glasses';
    if (this.stateValue === 'worn') return 'Lower eclipse glasses';
    return '';
  }

  interact(playerPosition: THREE.Vector3): GlassesInteractionResult {
    if (this.stateValue === 'table') {
      if (!this.canPickUp(playerPosition)) return 'none';
      this.mountToCamera();
      this.stateValue = 'carried';
      this.targetPose = 'carry';
      this.transition = 0;
      this.asset.setFold(0.58);
      this.updateFilter();
      return 'picked-up';
    }

    if (this.stateValue === 'carried') {
      this.stateValue = 'worn';
      this.targetPose = 'wear';
      this.transition = 0;
      this.asset.setFold(0.02);
      this.updateFilter();
      return 'raised';
    }

    this.stateValue = 'carried';
    this.targetPose = 'carry';
    this.transition = 0;
    this.asset.setFold(0.58);
    this.updateFilter();
    return 'lowered';
  }

  update(deltaSeconds: number): void {
    if (!this.cameraMounted) return;
    const delta = THREE.MathUtils.clamp(deltaSeconds, 0, 0.1);
    const blend = 1 - Math.exp(-10.5 * delta);
    applyEclipseGlassesPose(this.asset.root, this.targetPose, blend);
    this.transition = Math.min(1, this.transition + delta * 4.2);

    // A restrained hand-held sway makes the carry state legible without
    // destabilizing the filtered view while worn.
    if (this.stateValue === 'carried' && this.transition > 0.7) {
      const time = performance.now() * 0.001;
      this.asset.root.rotation.z += Math.sin(time * 1.7) * 0.00045;
      this.asset.root.position.y += Math.sin(time * 2.1) * 0.000025;
    }
  }

  forceState(state: GlassesState): void {
    if (state === 'table') {
      this.tableAnchor.add(this.asset.root);
      this.cameraMounted = false;
      this.setOverlayRendering(false);
      this.stateValue = 'table';
      this.targetPose = 'table';
      applyEclipseGlassesPose(this.asset.root, 'table', 1);
      this.asset.setFold(0.08);
    } else {
      this.mountToCamera();
      this.stateValue = state;
      this.targetPose = state === 'worn' ? 'wear' : 'carry';
      applyEclipseGlassesPose(this.asset.root, this.targetPose, 1);
      this.asset.setFold(state === 'worn' ? 0.02 : 0.58);
    }
    this.updateFilter();
  }

  dispose(): void {
    this.filterElement.classList.remove('active');
    this.asset.root.removeFromParent();
    this.asset.dispose();
  }

  private mountToCamera(): void {
    if (this.cameraMounted) return;
    this.camera.add(this.asset.root);
    this.cameraMounted = true;
    this.setOverlayRendering(true);
    // Start at the authored carry target. The subsequent transitions remain
    // model-authored through the img2threejs pose contract.
    const carry = ECLIPSE_GLASSES_POSES.carry;
    this.asset.root.position.fromArray(carry.position);
    this.asset.root.rotation.set(...carry.rotation);
    this.asset.root.scale.setScalar(carry.scale);
  }

  private updateFilter(): void {
    // At face distance the authored 145 mm model correctly fills the camera,
    // but rendering its opaque printed front would cover the view itself. Keep
    // the same mounted object at the wear transform while the CSS aperture layer
    // represents the view through its two filter windows.
    this.asset.root.visible = this.stateValue !== 'worn';
    this.filterElement.classList.toggle('active', this.stateValue === 'worn');
  }

  private setOverlayRendering(enabled: boolean): void {
    this.asset.root.traverse((object: THREE.Object3D) => {
      object.frustumCulled = !enabled;
      if (!(object instanceof THREE.Mesh)) return;
      object.renderOrder = enabled ? 900 : 0;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        material.depthTest = !enabled;
        material.depthWrite = !enabled;
        material.needsUpdate = true;
      }
    });
  }

  private requireElement(selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing glasses UI element: ${selector}`);
    return element;
  }
}
