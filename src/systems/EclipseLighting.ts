import * as THREE from 'three';
import type { EclipseSnapshot } from './EclipseSimulation';

/**
 * Scene illumination driven by the analytic photospheric area from
 * EclipseSimulation. There is no parallel hand-authored darkness animation.
 * Official event sources:
 * https://eclipse.gsfc.nasa.gov/SEgoogle/SEcirc.js
 * https://eclipses.ign.es/eclipse-total-sol-de-12-de-agosto-2026.html
 */

export interface EclipseLightingOptions {
  readonly renderer?: THREE.WebGLRenderer;
  readonly directionalLight?: THREE.DirectionalLight;
  readonly hemisphereLight?: THREE.HemisphereLight;
  readonly ambientLight?: THREE.AmbientLight;
  readonly target?: THREE.Object3D;
  readonly baseSunIntensity?: number;
  readonly baseHemisphereIntensity?: number;
  readonly baseAmbientIntensity?: number;
  readonly sunDistance?: number;
  readonly shadowMapSize?: number;
  readonly shadowCameraExtent?: number;
  readonly shadowCameraFar?: number;
  readonly manageBackground?: boolean;
  readonly manageFog?: boolean;
  readonly fog?: THREE.Fog | THREE.FogExp2;
  readonly fogNear?: number;
  readonly fogFar?: number;
}

export interface EclipseLightingState {
  readonly directLightFraction: number;
  readonly directLightIntensity: number;
  readonly skyBrightness: number;
  readonly shadowRadius: number;
  readonly shadowBias: number;
  readonly sunDirection: Readonly<{ x: number; y: number; z: number }>;
}

const DAY_SKY_HIGH = new THREE.Color('#4d92bd');
const DAY_SKY_LOW = new THREE.Color('#d07853');
const TOTALITY_SKY = new THREE.Color('#060913');
const DAY_HORIZON_HIGH = new THREE.Color('#a9d3d8');
const DAY_HORIZON_LOW = new THREE.Color('#d77a4d');
const TOTALITY_HORIZON = new THREE.Color('#351724');
const DAY_GROUND = new THREE.Color('#4c5949');
const TWILIGHT_GROUND = new THREE.Color('#302b2c');
const TOTALITY_GROUND = new THREE.Color('#07080b');
const SUN_HIGH = new THREE.Color('#fff4d2');
const SUN_WARM = new THREE.Color('#ffad62');
const AMBIENT_DAY = new THREE.Color('#e7edf0');
const AMBIENT_TOTALITY = new THREE.Color('#28304a');

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = THREE.MathUtils.clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export class EclipseLighting {
  readonly root = new THREE.Group();
  readonly directionalLight: THREE.DirectionalLight;
  readonly hemisphereLight: THREE.HemisphereLight;
  readonly ambientLight: THREE.AmbientLight;
  readonly target: THREE.Object3D;

  private readonly ownsDirectionalLight: boolean;
  private readonly ownsHemisphereLight: boolean;
  private readonly ownsAmbientLight: boolean;
  private readonly ownsTarget: boolean;
  private readonly baseSunIntensity: number;
  private readonly baseHemisphereIntensity: number;
  private readonly baseAmbientIntensity: number;
  private readonly sunDistance: number;
  private readonly manageBackground: boolean;
  private readonly manageFog: boolean;
  private readonly previousBackground: THREE.Scene['background'];
  private readonly previousFog: THREE.Scene['fog'];
  private readonly backgroundColor = new THREE.Color();
  private readonly fogColor = new THREE.Color();
  private readonly normalSky = new THREE.Color();
  private readonly normalHorizon = new THREE.Color();
  private readonly normalGround = new THREE.Color();
  private readonly sunColor = new THREE.Color();
  private readonly ambientColor = new THREE.Color();
  private readonly sunDirection = new THREE.Vector3(0, 1, 0);
  private readonly managedFog: THREE.Fog | THREE.FogExp2 | null;
  private currentState: EclipseLightingState = {
    directLightFraction: 1,
    directLightIntensity: 0,
    skyBrightness: 1,
    shadowRadius: 2.8,
    shadowBias: -0.0006,
    sunDirection: { x: 0, y: 1, z: 0 },
  };

  constructor(
    private readonly scene: THREE.Scene,
    options: EclipseLightingOptions = {},
  ) {
    this.root.name = 'eclipse-lighting-rig';
    this.previousBackground = scene.background;
    this.previousFog = scene.fog;
    this.manageBackground = options.manageBackground ?? true;
    this.manageFog = options.manageFog ?? true;
    this.baseSunIntensity = Math.max(0, options.baseSunIntensity ?? 4.1);
    this.baseHemisphereIntensity = Math.max(0, options.baseHemisphereIntensity ?? 1.35);
    this.baseAmbientIntensity = Math.max(0, options.baseAmbientIntensity ?? 0.28);
    this.sunDistance = Math.max(10, options.sunDistance ?? 65);

    this.ownsDirectionalLight = !options.directionalLight;
    this.ownsHemisphereLight = !options.hemisphereLight;
    this.ownsAmbientLight = !options.ambientLight;
    this.ownsTarget = !options.target;
    this.directionalLight = options.directionalLight ?? new THREE.DirectionalLight('#fff4d2', 0);
    this.hemisphereLight = options.hemisphereLight
      ?? new THREE.HemisphereLight('#4d92bd', '#4c5949', 0);
    this.ambientLight = options.ambientLight ?? new THREE.AmbientLight('#e7edf0', 0);
    this.target = options.target ?? new THREE.Object3D();

    this.directionalLight.name = this.directionalLight.name || 'analytic-eclipse-sun-light';
    this.hemisphereLight.name = this.hemisphereLight.name || 'eclipse-sky-fill';
    this.ambientLight.name = this.ambientLight.name || 'eclipse-adaptation-fill';
    this.target.name = this.target.name || 'eclipse-sun-shadow-target';
    this.directionalLight.target = this.target;
    this.directionalLight.castShadow = true;

    const mapSize = Math.round(THREE.MathUtils.clamp(options.shadowMapSize ?? 2048, 256, 4096));
    const extent = Math.max(4, options.shadowCameraExtent ?? 28);
    const shadowCamera = this.directionalLight.shadow.camera;
    this.directionalLight.shadow.mapSize.set(mapSize, mapSize);
    shadowCamera.near = 0.5;
    shadowCamera.far = Math.max(this.sunDistance + 10, options.shadowCameraFar ?? 140);
    shadowCamera.left = -extent;
    shadowCamera.right = extent;
    shadowCamera.top = extent;
    shadowCamera.bottom = -extent;
    shadowCamera.updateProjectionMatrix();
    this.directionalLight.shadow.bias = -0.0006;
    this.directionalLight.shadow.normalBias = 0.018;
    this.directionalLight.shadow.radius = 2.8;
    this.directionalLight.shadow.blurSamples = 8;

    if (options.renderer) {
      options.renderer.shadowMap.enabled = true;
      options.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    if (!this.directionalLight.parent) this.root.add(this.directionalLight);
    if (!this.hemisphereLight.parent) this.root.add(this.hemisphereLight);
    if (!this.ambientLight.parent) this.root.add(this.ambientLight);
    if (!this.target.parent) this.root.add(this.target);
    this.scene.add(this.root);

    if (this.manageBackground) {
      this.scene.background = this.backgroundColor;
    }

    if (this.manageFog) {
      this.managedFog = options.fog ?? new THREE.Fog(
        '#8bb8bd',
        Math.max(0, options.fogNear ?? 28),
        Math.max((options.fogNear ?? 28) + 1, options.fogFar ?? 105),
      );
      this.scene.fog = this.managedFog;
    } else {
      this.managedFog = null;
    }
  }

  /** Compatibility alias for integrations that call the key light `sunLight`. */
  get sunLight(): THREE.DirectionalLight {
    return this.directionalLight;
  }

  read(): EclipseLightingState {
    return this.currentState;
  }

  update(snapshot: EclipseSnapshot): EclipseLightingState {
    const photosphere = THREE.MathUtils.clamp(snapshot.photosphereFraction, 0, 1);
    const skyBrightness = THREE.MathUtils.clamp(snapshot.skyBrightness, 0.003, 1);
    const eclipseDepth = 1 - photosphere;
    const altitudeDaylight = smoothstep(-3, 23, snapshot.sunAltitudeDeg);

    this.sunDirection
      .set(snapshot.sunDirection.x, snapshot.sunDirection.y, snapshot.sunDirection.z)
      .normalize();
    this.directionalLight.position
      .copy(this.target.position)
      .addScaledVector(this.sunDirection, this.sunDistance);

    // Direct irradiance is modulated only by the analytic uncovered solar area.
    // Altitude and eclipse depth affect hue, never a second intensity curve.
    this.directionalLight.intensity = this.baseSunIntensity * photosphere;
    const altitudeWarmth = 1 - smoothstep(2, 24, snapshot.sunAltitudeDeg);
    const eclipseWarmth = 1 - Math.pow(photosphere, 0.18);
    this.sunColor.lerpColors(
      SUN_HIGH,
      SUN_WARM,
      Math.max(altitudeWarmth, eclipseWarmth * 0.78),
    );
    this.directionalLight.color.copy(this.sunColor);

    // Diffuse sky light follows the same analytic state with the documented
    // perceptual exponent from the research pass (snapshot.skyBrightness).
    this.hemisphereLight.intensity = this.baseHemisphereIntensity * skyBrightness;
    this.ambientLight.intensity = this.baseAmbientIntensity * skyBrightness;
    this.normalSky.lerpColors(DAY_SKY_LOW, DAY_SKY_HIGH, altitudeDaylight);
    this.normalHorizon.lerpColors(DAY_HORIZON_LOW, DAY_HORIZON_HIGH, altitudeDaylight);
    this.normalGround.lerpColors(TWILIGHT_GROUND, DAY_GROUND, altitudeDaylight);
    this.backgroundColor.lerpColors(TOTALITY_SKY, this.normalSky, skyBrightness);
    this.fogColor.lerpColors(TOTALITY_HORIZON, this.normalHorizon, skyBrightness);
    this.hemisphereLight.color.copy(this.backgroundColor);
    this.hemisphereLight.groundColor.lerpColors(
      TOTALITY_GROUND,
      this.normalGround,
      skyBrightness,
    );
    this.ambientColor.lerpColors(AMBIENT_TOTALITY, AMBIENT_DAY, skyBrightness);
    this.ambientLight.color.copy(this.ambientColor);

    if (this.manageBackground && this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(this.backgroundColor);
    }
    if (this.managedFog) {
      this.managedFog.color.copy(this.fogColor);
    }

    // As the extended solar source narrows to a crescent, penumbrae tighten.
    // At totality the direct intensity reaches zero and its shadows are disabled.
    const shadowRadius = THREE.MathUtils.lerp(3.1, 0.42, Math.pow(eclipseDepth, 0.55));
    const shadowBias = THREE.MathUtils.lerp(-0.00055, -0.00115, eclipseDepth);
    this.directionalLight.shadow.radius = shadowRadius;
    this.directionalLight.shadow.bias = shadowBias;
    this.directionalLight.shadow.normalBias = THREE.MathUtils.lerp(0.014, 0.027, eclipseDepth);
    this.directionalLight.castShadow = photosphere > 0.00001;

    this.currentState = {
      directLightFraction: photosphere,
      directLightIntensity: this.directionalLight.intensity,
      skyBrightness,
      shadowRadius,
      shadowBias,
      sunDirection: {
        x: this.sunDirection.x,
        y: this.sunDirection.y,
        z: this.sunDirection.z,
      },
    };
    return this.currentState;
  }

  dispose(): void {
    this.scene.remove(this.root);
    if (this.manageBackground && this.scene.background === this.backgroundColor) {
      this.scene.background = this.previousBackground;
    }
    if (this.manageFog && this.scene.fog === this.managedFog) {
      this.scene.fog = this.previousFog;
    }
    if (this.ownsDirectionalLight) this.directionalLight.dispose();
    if (this.ownsHemisphereLight) this.hemisphereLight.dispose();
    if (this.ownsAmbientLight) this.ambientLight.dispose();
    if (this.ownsTarget) this.target.removeFromParent();
  }
}
