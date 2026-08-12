import * as THREE from 'three';
import {
  ECLIPSE_CONTACTS,
  ECLIPSE_GEOMETRY,
  type EclipseSnapshot,
} from './EclipseSimulation';

/**
 * The solar angular semidiameter and lunar path use the official A Coruna
 * circumstances documented in EclipseSimulation.ts. NASA source:
 * https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm2001/SE2026Aug12Tbeselm.html
 */

export interface EclipseSkyOptions {
  /** Camera-to-Sun billboard distance; it must be inside the camera far plane. */
  readonly distance?: number;
  readonly domeRadius?: number;
  /** Half-width of the shader field in solar radii. Default: 8. */
  readonly fieldRadiusInSolarRadii?: number;
  readonly solarRadiance?: number;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vSkyDirection;

  void main() {
    vSkyDirection = normalize(position);
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunDirection;
  uniform float uSkyBrightness;
  uniform float uPhotosphere;
  varying vec3 vSkyDirection;

  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  void main() {
    vec3 direction = normalize(vSkyDirection);
    float horizon = smoothstep(-0.12, 0.34, direction.y);
    float zenith = smoothstep(0.02, 0.92, direction.y);
    vec3 sky = mix(uGroundColor, uHorizonColor, horizon);
    sky = mix(sky, uTopColor, zenith);

    float sunAlignment = max(dot(direction, normalize(uSunDirection)), 0.0);
    float horizonHaze = exp(-abs(direction.y) * 7.0);
    float aureole = pow(sunAlignment, 1800.0) * (0.08 + 0.28 * uPhotosphere);
    sky += vec3(1.0, 0.55, 0.2) * aureole * (0.45 + 0.55 * horizonHaze);

    // Stars appear only when the analytic photospheric response reaches totality.
    vec3 starCell = floor(direction * 720.0);
    float starSeed = hash13(starCell);
    float star = smoothstep(0.9995, 1.0, starSeed);
    float starVisibility = (1.0 - smoothstep(0.012, 0.11, uSkyBrightness))
      * smoothstep(0.02, 0.28, direction.y);
    sky += vec3(0.7, 0.82, 1.0) * star * starVisibility * 1.8;

    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const ECLIPSE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ECLIPSE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec2 uMoonOffset;
  uniform float uMoonRadius;
  uniform float uFieldRadius;
  uniform float uPhotosphere;
  uniform float uCoverage;
  uniform float uIsTotality;
  uniform float uTotalityDepth;
  uniform float uContactProximity;
  uniform float uContactSide;
  uniform float uTime;
  uniform float uSolarRadiance;
  uniform vec3 uSolarColor;
  varying vec2 vUv;

  float angleDelta(float a, float b) {
    return atan(sin(a - b), cos(a - b));
  }

  void overLayer(inout vec3 premultiplied, inout float alpha, vec3 color, float layerAlpha) {
    premultiplied = color * layerAlpha + premultiplied * (1.0 - layerAlpha);
    alpha = layerAlpha + alpha * (1.0 - layerAlpha);
  }

  void main() {
    vec2 point = (vUv - 0.5) * (2.0 * uFieldRadius);
    float solarDistance = length(point);
    float lunarDistance = length(point - uMoonOffset);
    float solarAA = max(fwidth(solarDistance), 0.0025);
    float lunarAA = max(fwidth(lunarDistance), 0.0025);
    float solarMask = 1.0 - smoothstep(1.0 - solarAA, 1.0 + solarAA, solarDistance);
    float lunarMask = 1.0 - smoothstep(
      uMoonRadius - lunarAA,
      uMoonRadius + lunarAA,
      lunarDistance
    );

    vec3 premultiplied = vec3(0.0);
    float alpha = 0.0;

    // A multi-lobed, radially decaying K-corona replaces generic glow. It is
    // strictly gated to the C2 <= time < C3 totality interval.
    float angle = atan(point.y, point.x);
    float rayPattern = 0.30
      + 0.30 * pow(0.5 + 0.5 * sin(angle * 6.0 + sin(angle * 3.0) * 1.7), 5.0)
      + 0.24 * pow(0.5 + 0.5 * sin(angle * 11.0 - uTime * 0.018), 9.0);
    float coronaInner = smoothstep(0.94, 1.08, solarDistance);
    float coronaOuter = 1.0 - smoothstep(6.6, 7.9, solarDistance);
    float coronaRadial = exp(-max(0.0, solarDistance - 1.0) * 0.36)
      / (0.76 + solarDistance * 0.20);
    float coronaAlpha = uIsTotality * coronaInner * coronaOuter * coronaRadial
      * (0.20 + rayPattern) * (0.72 + 0.28 * uTotalityDepth);
    vec3 coronaColor = vec3(0.67, 0.77, 1.0)
      + vec3(0.36, 0.25, 0.08) * exp(-max(0.0, solarDistance - 1.0) * 1.8);
    overLayer(premultiplied, alpha, coronaColor * 2.15, clamp(coronaAlpha * 1.24, 0.0, 0.9));

    // Luminous photosphere with radial limb darkening. The Moon is evaluated
    // in the same angular coordinate system, so the crescent is real geometry.
    float visiblePhotosphere = solarMask * (1.0 - lunarMask);
    float mu = sqrt(max(0.0, 1.0 - solarDistance * solarDistance));
    float limbDarkening = 1.0 - 0.62 * (1.0 - mu);
    vec3 photosphereColor = uSolarColor * uSolarRadiance
      * (0.42 + 0.58 * limbDarkening);
    overLayer(premultiplied, alpha, photosphereColor, visiblePhotosphere);

    // Scarlet chromosphere/prominence impressions appear at the inner contacts
    // and during totality, just outside the solar limb.
    float prominenceRing = exp(-pow((solarDistance - 1.025) / 0.018, 2.0));
    float prominenceSpots =
      exp(-pow(angleDelta(angle, -1.13) / 0.085, 2.0))
      + 0.72 * exp(-pow(angleDelta(angle, 1.82) / 0.065, 2.0))
      + 0.55 * exp(-pow(angleDelta(angle, 2.56) / 0.055, 2.0));
    float prominenceGate = max(uIsTotality * 0.82, uContactProximity * 0.72);
    float prominenceAlpha = clamp(
      prominenceRing * prominenceSpots * prominenceGate * (1.0 - lunarMask * 0.48),
      0.0,
      0.92
    );
    overLayer(
      premultiplied,
      alpha,
      vec3(3.2, 0.055, 0.018),
      prominenceAlpha
    );

    // During partiality only the portion overlapping the Sun is silhouetted;
    // close to totality the complete lunar limb becomes perceptible.
    float occultedPhotosphere = solarMask * lunarMask;
    float nearTotalMoon = lunarMask * max(
      uIsTotality,
      smoothstep(0.94, 0.997, uCoverage) * 0.78
    );
    float moonAlpha = max(occultedPhotosphere, nearTotalMoon);
    vec3 lunarColor = mix(vec3(0.0004, 0.0007, 0.0015), vec3(0.006, 0.009, 0.017), uTotalityDepth * 0.28);
    overLayer(premultiplied, alpha, lunarColor, moonAlpha);

    // The final/first photospheric points become an irregular Baily-bead and
    // diamond-ring impression near C2 and C3 rather than a uniform white rim.
    float contactAngle = uContactSide < 0.0 ? 0.0 : 3.14159265359;
    vec2 contactDirection = vec2(cos(contactAngle), sin(contactAngle));
    vec2 tangent = vec2(-contactDirection.y, contactDirection.x);
    vec2 beadA = contactDirection * 0.995;
    vec2 beadB = contactDirection * 0.991 + tangent * 0.032;
    vec2 beadC = contactDirection * 0.989 - tangent * 0.044;
    float beads = exp(-dot(point - beadA, point - beadA) / 0.00018)
      + 0.72 * exp(-dot(point - beadB, point - beadB) / 0.00011)
      + 0.48 * exp(-dot(point - beadC, point - beadC) / 0.00009);
    float diamondHalo = exp(-dot(point - beadA, point - beadA) / 0.0065) * 0.25;
    float beadAlpha = clamp((beads + diamondHalo) * uContactProximity, 0.0, 1.0);
    overLayer(premultiplied, alpha, vec3(7.5, 4.7, 1.5), beadAlpha);

    if (alpha < 0.001) discard;
    gl_FragColor = vec4(premultiplied / max(alpha, 0.001), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const TOTALITY_TOP = new THREE.Color('#01030a');
const TOTALITY_HORIZON = new THREE.Color('#321523');
const TOTALITY_GROUND = new THREE.Color('#030307');
const DAY_TOP = new THREE.Color('#236fa8');
const TWILIGHT_TOP = new THREE.Color('#162a4a');
const DAY_HORIZON = new THREE.Color('#8bc7df');
const TWILIGHT_HORIZON = new THREE.Color('#f08a4b');
const DAY_GROUND = new THREE.Color('#526b68');
const TWILIGHT_GROUND = new THREE.Color('#332a31');
const HIGH_SUN_COLOR = new THREE.Color('#fff0b5');
const LOW_SUN_COLOR = new THREE.Color('#ff9d42');

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = THREE.MathUtils.clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export class EclipseSky {
  readonly root = new THREE.Group();
  readonly skyDome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly solarSurface: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly sunDirection = new THREE.Vector3(0, 1, 0);

  private readonly cameraPosition = new THREE.Vector3();
  private readonly activeCamera: THREE.Camera;
  private readonly distance: number;
  private readonly fieldRadius: number;
  private readonly topColor = new THREE.Color();
  private readonly horizonColor = new THREE.Color();
  private readonly groundColor = new THREE.Color();
  private readonly uneclipsedTop = new THREE.Color();
  private readonly uneclipsedHorizon = new THREE.Color();
  private readonly uneclipsedGround = new THREE.Color();
  private readonly solarColor = new THREE.Color();

  private readonly skyTopUniform = { value: this.topColor };
  private readonly skyHorizonUniform = { value: this.horizonColor };
  private readonly skyGroundUniform = { value: this.groundColor };
  private readonly skySunDirectionUniform = { value: this.sunDirection };
  private readonly skyBrightnessUniform = { value: 1 };
  private readonly skyPhotosphereUniform = { value: 1 };
  private readonly moonOffsetUniform = { value: new THREE.Vector2() };
  private readonly moonRadiusUniform = { value: ECLIPSE_GEOMETRY.lunarRadiusRatio };
  private readonly fieldRadiusUniform = { value: 8 };
  private readonly photosphereUniform = { value: 1 };
  private readonly coverageUniform = { value: 0 };
  private readonly totalityUniform = { value: 0 };
  private readonly totalityDepthUniform = { value: 0 };
  private readonly contactProximityUniform = { value: 0 };
  private readonly contactSideUniform = { value: -1 };
  private readonly timeUniform = { value: 0 };
  private readonly solarRadianceUniform = { value: 10 };
  private readonly solarColorUniform = { value: this.solarColor };

  constructor(
    private readonly scene: THREE.Scene,
    camera: THREE.Camera,
    options: EclipseSkyOptions = {},
  ) {
    this.root.name = 'astronomical-eclipse-sky';
    this.activeCamera = camera;
    this.distance = Math.max(1, options.distance ?? 52);
    this.fieldRadius = THREE.MathUtils.clamp(options.fieldRadiusInSolarRadii ?? 8, 5, 12);
    const domeRadius = Math.max(this.distance + 2, options.domeRadius ?? 70);
    this.fieldRadiusUniform.value = this.fieldRadius;
    this.solarRadianceUniform.value = Math.max(1, options.solarRadiance ?? 10);

    const domeMaterial = new THREE.ShaderMaterial({
      name: 'eclipse-atmosphere-material',
      uniforms: {
        uTopColor: this.skyTopUniform,
        uHorizonColor: this.skyHorizonUniform,
        uGroundColor: this.skyGroundUniform,
        uSunDirection: this.skySunDirectionUniform,
        uSkyBrightness: this.skyBrightnessUniform,
        uPhotosphere: this.skyPhotosphereUniform,
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(domeRadius, 48, 24), domeMaterial);
    this.skyDome.name = 'eclipse-atmosphere-dome';
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -1000;
    this.root.add(this.skyDome);

    const solarAngularRadius = THREE.MathUtils.degToRad(
      ECLIPSE_GEOMETRY.solarAngularSemidiameterDeg,
    );
    const halfSize = Math.tan(solarAngularRadius * this.fieldRadius) * this.distance;
    const eclipseMaterial = new THREE.ShaderMaterial({
      name: 'analytic-eclipse-disc-material',
      uniforms: {
        uMoonOffset: this.moonOffsetUniform,
        uMoonRadius: this.moonRadiusUniform,
        uFieldRadius: this.fieldRadiusUniform,
        uPhotosphere: this.photosphereUniform,
        uCoverage: this.coverageUniform,
        uIsTotality: this.totalityUniform,
        uTotalityDepth: this.totalityDepthUniform,
        uContactProximity: this.contactProximityUniform,
        uContactSide: this.contactSideUniform,
        uTime: this.timeUniform,
        uSolarRadiance: this.solarRadianceUniform,
        uSolarColor: this.solarColorUniform,
      },
      vertexShader: ECLIPSE_VERTEX_SHADER,
      fragmentShader: ECLIPSE_FRAGMENT_SHADER,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.solarSurface = new THREE.Mesh(
      new THREE.PlaneGeometry(halfSize * 2, halfSize * 2),
      eclipseMaterial,
    );
    this.solarSurface.name = 'angular-sun-moon-corona-surface';
    this.solarSurface.frustumCulled = false;
    this.solarSurface.renderOrder = 100;
    this.root.add(this.solarSurface);
    this.scene.add(this.root);
  }

  update(snapshot: EclipseSnapshot, camera: THREE.Camera = this.activeCamera): void {
    this.sunDirection
      .set(snapshot.sunDirection.x, snapshot.sunDirection.y, snapshot.sunDirection.z)
      .normalize();
    camera.getWorldPosition(this.cameraPosition);
    this.skyDome.position.copy(this.cameraPosition);
    this.solarSurface.position
      .copy(this.cameraPosition)
      .addScaledVector(this.sunDirection, this.distance);
    this.solarSurface.lookAt(this.cameraPosition);

    this.moonOffsetUniform.value.set(snapshot.moonOffset.x, snapshot.moonOffset.y);
    this.photosphereUniform.value = snapshot.photosphereFraction;
    this.coverageUniform.value = snapshot.coverage;
    this.totalityUniform.value = snapshot.isTotality ? 1 : 0;
    this.totalityDepthUniform.value = snapshot.totalityDepth;
    this.timeUniform.value = snapshot.gameSeconds;

    const c2Distance = Math.abs(snapshot.gameSeconds - ECLIPSE_CONTACTS.C2.gameSeconds);
    const c3Distance = Math.abs(snapshot.gameSeconds - ECLIPSE_CONTACTS.C3.gameSeconds);
    const contactDistance = Math.min(c2Distance, c3Distance);
    this.contactProximityUniform.value = 1 - smoothstep(0, 8, contactDistance);
    this.contactSideUniform.value = c2Distance <= c3Distance ? -1 : 1;

    const altitudeBlend = smoothstep(-3, 24, snapshot.sunAltitudeDeg);
    this.uneclipsedTop.lerpColors(TWILIGHT_TOP, DAY_TOP, altitudeBlend);
    this.uneclipsedHorizon.lerpColors(TWILIGHT_HORIZON, DAY_HORIZON, altitudeBlend);
    this.uneclipsedGround.lerpColors(TWILIGHT_GROUND, DAY_GROUND, altitudeBlend);
    this.topColor.lerpColors(TOTALITY_TOP, this.uneclipsedTop, snapshot.skyBrightness);
    this.horizonColor.lerpColors(
      TOTALITY_HORIZON,
      this.uneclipsedHorizon,
      snapshot.skyBrightness,
    );
    this.groundColor.lerpColors(TOTALITY_GROUND, this.uneclipsedGround, snapshot.skyBrightness);
    this.skyBrightnessUniform.value = snapshot.skyBrightness;
    this.skyPhotosphereUniform.value = snapshot.photosphereFraction;

    const lowSun = 1 - smoothstep(3, 22, snapshot.sunAltitudeDeg);
    this.solarColor.lerpColors(HIGH_SUN_COLOR, LOW_SUN_COLOR, lowSun);
  }

  getSunWorldDirection(target: THREE.Vector3): THREE.Vector3 {
    return target.copy(this.sunDirection);
  }

  dispose(): void {
    this.scene.remove(this.root);
    this.skyDome.geometry.dispose();
    this.skyDome.material.dispose();
    this.solarSurface.geometry.dispose();
    this.solarSurface.material.dispose();
  }
}
