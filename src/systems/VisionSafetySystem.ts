import * as THREE from 'three';

export type VisionSafetyInput = {
  deltaSeconds: number;
  sunAlignment: number;
  photosphereFraction: number;
  isTotality: boolean;
  glassesWorn: boolean;
};

export type VisionSafetySnapshot = {
  gazeRisk: number;
  glare: number;
  damage: number;
  afterimage: number;
  unsafeExposureSeconds: number;
  level: 'clear' | 'warning' | 'injured' | 'severe';
  message: string;
};

const OUTER_GAZE_COS = Math.cos(THREE.MathUtils.degToRad(11));
const INNER_GAZE_COS = Math.cos(THREE.MathUtils.degToRad(2.25));

/**
 * Non-gory eye-safety feedback driven by the real view/Sun angle.
 *
 * This is deliberately a communication mechanic, not a medical model. Damage
 * rises only while uncovered photosphere is in the player's central gaze and
 * the certified-filter state is off. Totality is the sole direct-view-safe
 * phase, matching the eclipse safety guidance used by the simulation.
 */
export class VisionSafetySystem {
  private glare = 0;
  private damage = 0;
  private afterimage = 0;
  private exposureSeconds = 0;
  private gazeRisk = 0;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly effectsRoot: HTMLElement) {
    this.applyCss();
  }

  update(input: VisionSafetyInput): VisionSafetySnapshot {
    const delta = THREE.MathUtils.clamp(input.deltaSeconds, 0, 0.1);
    const gaze = THREE.MathUtils.smoothstep(input.sunAlignment, OUTER_GAZE_COS, INNER_GAZE_COS);
    const hasVisiblePhotosphere = input.photosphereFraction > 0.00005;
    const unsafePhase = !input.isTotality && hasVisiblePhotosphere;
    const exposed = unsafePhase && !input.glassesWorn;
    const photosphereEnergy = Math.pow(THREE.MathUtils.clamp(input.photosphereFraction, 0, 1), 0.16);
    this.gazeRisk = exposed ? gaze * (0.68 + photosphereEnergy * 0.32) : 0;

    const glareTarget = THREE.MathUtils.clamp(this.gazeRisk * 1.25, 0, 1);
    const glareRate = glareTarget > this.glare ? 15 : 2.4;
    this.glare = THREE.MathUtils.lerp(this.glare, glareTarget, 1 - Math.exp(-glareRate * delta));

    if (this.gazeRisk > 0.015) {
      this.exposureSeconds += delta * this.gazeRisk;
      const escalatingRate = 0.09 + Math.min(0.22, this.exposureSeconds * 0.018);
      this.damage = Math.min(1, this.damage + delta * this.gazeRisk * escalatingRate);
      this.afterimage = Math.min(1, this.afterimage + delta * this.gazeRisk * 0.34);
    } else {
      this.exposureSeconds = Math.max(0, this.exposureSeconds - delta * 0.48);
      // Glare recovers quickly; central afterimages and desaturation recover slowly.
      this.afterimage = Math.max(this.damage * 0.58, this.afterimage - delta * 0.026);
      this.damage = Math.max(0, this.damage - delta * 0.0018);
    }

    this.applyCss();
    return this.snapshot(input);
  }

  reset(): void {
    this.glare = 0;
    this.damage = 0;
    this.afterimage = 0;
    this.exposureSeconds = 0;
    this.gazeRisk = 0;
    this.applyCss();
  }

  private snapshot(input: VisionSafetyInput): VisionSafetySnapshot {
    let level: VisionSafetySnapshot['level'] = 'clear';
    if (this.damage > 0.68) level = 'severe';
    else if (this.damage > 0.2) level = 'injured';
    else if (this.gazeRisk > 0.08 || this.damage > 0.035) level = 'warning';

    let message = '';
    if (this.gazeRisk > 0.58) message = 'LOOK AWAY — raise your eclipse glasses';
    else if (this.gazeRisk > 0.08) message = 'Unfiltered sunlight is entering your central vision';
    else if (input.isTotality && input.glassesWorn) message = 'Totality — lower the glasses to see the corona';
    else if (input.isTotality) message = 'Totality — direct viewing is safe only until third contact';
    else if (input.glassesWorn) message = 'Filtered solar-viewing simulation';
    else if (this.damage > 0.2) message = 'Persistent afterimage — avoid further exposure';

    return {
      gazeRisk: this.gazeRisk,
      glare: this.glare,
      damage: this.damage,
      afterimage: this.afterimage,
      unsafeExposureSeconds: this.exposureSeconds,
      level,
      message,
    };
  }

  private applyCss(): void {
    const motionScale = this.reducedMotion ? 0 : 1;
    this.effectsRoot.style.setProperty('--vision-glare', this.glare.toFixed(4));
    this.effectsRoot.style.setProperty('--vision-damage', this.damage.toFixed(4));
    this.effectsRoot.style.setProperty('--vision-afterimage', this.afterimage.toFixed(4));
    this.effectsRoot.style.setProperty('--vision-motion', String(motionScale));
    this.effectsRoot.dataset.level = this.damage > 0.68 ? 'severe' : this.damage > 0.2 ? 'injured' : 'clear';
  }
}
