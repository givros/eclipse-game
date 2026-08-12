/**
 * Astronomy-driven playback for the 12 August 2026 total solar eclipse at
 * Parque de Bens, A Coruna, Spain (43.36681 N, 8.44025 W).
 *
 * Contact circumstances and geometry were derived from the official NASA
 * Besselian elements/circumstances implementation and cross-checked against
 * Spain's Instituto Geografico Nacional eclipse portal:
 * - https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm2001/SE2026Aug12Tbeselm.html
 * - https://eclipse.gsfc.nasa.gov/SEgoogle/SEcirc.js
 * - https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2026Aug12Tpath.html
 * - https://eclipses.ign.es/eclipse-total-sol-de-12-de-agosto-2026.html
 *
 * The authored timeline preserves the official event order and local clock,
 * but warps the nearly two-hour eclipse into 9m35s. The default playback rate
 * is 2 authored seconds per real second, producing a roughly five-minute game.
 */

export const ECLIPSE_SOURCES = Object.freeze({
  nasaBesselianElements:
    'https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm2001/SE2026Aug12Tbeselm.html',
  nasaLocalCircumstances: 'https://eclipse.gsfc.nasa.gov/SEgoogle/SEcirc.js',
  nasaCentralPath:
    'https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2026Aug12Tpath.html',
  ignSpain: 'https://eclipses.ign.es/eclipse-total-sol-de-12-de-agosto-2026.html',
});

export const ECLIPSE_LOCATION = Object.freeze({
  name: 'Parque de Bens, A Coruna, Spain',
  latitudeDeg: 43.36681,
  longitudeDeg: -8.44025,
  timeZone: 'Europe/Madrid',
  utcOffset: 'UTC+02:00',
  localZoneAbbreviation: 'CEST',
  date: '2026-08-12',
});

export const ECLIPSE_GEOMETRY = Object.freeze({
  solarRadius: 1,
  lunarRadiusRatio: 1.0342716474,
  minimumSeparationSolarRadii: 0.0258003276,
  solarAngularSemidiameterDeg: 0.2630556,
});

export type EclipseContactId = 'C1' | 'C2' | 'MAX' | 'C3' | 'C4';

export interface EclipseContactAnchor {
  readonly id: EclipseContactId;
  readonly label: string;
  readonly localClock: string;
  /** Official elapsed real-world seconds from C1. */
  readonly realSecondsFromC1: number;
  /** Position on the accelerated authored timeline. */
  readonly gameSeconds: number;
  /** Lunar centre offset in solar-radius units; y is the impact parameter. */
  readonly moonX: number;
  readonly sunAltitudeDeg: number;
  /** Degrees clockwise from true north. */
  readonly sunAzimuthDeg: number;
}

export const ECLIPSE_CONTACTS: Readonly<Record<EclipseContactId, EclipseContactAnchor>> =
  Object.freeze({
    C1: Object.freeze({
      id: 'C1',
      label: 'First contact',
      localClock: '19:30:55.2 CEST',
      realSecondsFromC1: 0,
      gameSeconds: 30,
      moonX: -2.0341080302,
      sunAltitudeDeg: 22.365,
      sunAzimuthDeg: 269.506,
    }),
    C2: Object.freeze({
      id: 'C2',
      label: 'Totality begins',
      localClock: '20:27:41.1 CEST',
      realSecondsFromC1: 3405.9,
      gameSeconds: 273.3,
      moonX: -0.0225585663,
      sunAltitudeDeg: 12.08,
      sunAzimuthDeg: 279.031,
    }),
    MAX: Object.freeze({
      id: 'MAX',
      label: 'Maximum eclipse',
      localClock: '20:28:18.1 CEST',
      realSecondsFromC1: 3442.9,
      gameSeconds: 310.3,
      moonX: 0,
      sunAltitudeDeg: 11.969,
      sunAzimuthDeg: 279.133,
    }),
    C3: Object.freeze({
      id: 'C3',
      label: 'Totality ends',
      localClock: '20:28:54.8 CEST',
      realSecondsFromC1: 3479.6,
      gameSeconds: 347,
      moonX: 0.0225585663,
      sunAltitudeDeg: 11.859,
      sunAzimuthDeg: 279.235,
    }),
    C4: Object.freeze({
      id: 'C4',
      label: 'Fourth contact',
      localClock: '21:21:59.2 CEST',
      realSecondsFromC1: 6664,
      gameSeconds: 574.5,
      moonX: 2.0341080302,
      sunAltitudeDeg: 2.486,
      sunAzimuthDeg: 288.074,
    }),
  });

export const ECLIPSE_TIMELINE = Object.freeze({
  startGameSeconds: 0,
  endGameSeconds: 600,
  authoredDurationSeconds: 600,
  defaultTimeScale: 2,
  defaultWallDurationSeconds: 300,
  contactOrder: Object.freeze<EclipseContactId[]>(['C1', 'C2', 'MAX', 'C3', 'C4']),
});

export type EclipsePhase =
  | 'pre-eclipse'
  | 'partial-ingress'
  | 'totality'
  | 'partial-egress'
  | 'post-eclipse';

export interface EclipseVector3Snapshot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface EclipseMoonOffset {
  readonly x: number;
  readonly y: number;
  readonly separation: number;
}

export type EclipseContactCountdowns = Readonly<Record<EclipseContactId, number>>;

export interface EclipseNextContact {
  readonly id: EclipseContactId;
  readonly label: string;
  /** Seconds at the current playback rate, suitable for the HUD. */
  readonly seconds: number;
  readonly localClock: string;
}

export interface EclipseSnapshot {
  /** Position on the accelerated 0..600 authored timeline. */
  readonly gameSeconds: number;
  /** Official elapsed real-world eclipse time, where C1 is zero. */
  readonly realSecondsFromC1: number;
  readonly phase: EclipsePhase;
  readonly phaseLabel: string;
  readonly clockString: string;
  readonly moonOffset: EclipseMoonOffset;
  /** Analytic overlapped solar-disc area, 0..1. */
  readonly obscuration: number;
  /** Clamped fraction of the solar diameter covered, 0..1. */
  readonly coverage: number;
  /** Unclamped eclipse magnitude; it exceeds 1 during totality. */
  readonly magnitude: number;
  /** Analytic visible photospheric area, 0..1. */
  readonly photosphereFraction: number;
  /** Perceptual sky response driven by the same photosphere fraction. */
  readonly skyBrightness: number;
  readonly sunAltitudeDeg: number;
  readonly sunAzimuthDeg: number;
  /** Observer-to-Sun unit vector: +X north, +Y up, +Z east. */
  readonly sunDirection: EclipseVector3Snapshot;
  /** True only from C2 inclusive until C3 exclusive. */
  readonly safeForDirectViewing: boolean;
  readonly contactCountdowns: EclipseContactCountdowns;
  readonly nextContact: EclipseNextContact | null;
  /** 0 at C2, 1 at C3; zero outside totality. */
  readonly totalityProgress: number;
  /** 0 at C2/C3 and 1 at maximum; zero outside totality. */
  readonly totalityDepth: number;
  readonly isTotality: boolean;
  readonly hasStarted: boolean;
  readonly hasEnded: boolean;
}

export interface EclipseSimulationOptions {
  /** Authored timeline seconds advanced per wall-clock second. Default: 2. */
  readonly timeScale?: number;
  readonly initialGameSeconds?: number;
  readonly paused?: boolean;
  readonly loop?: boolean;
}

interface InterpolationAnchor {
  readonly realSecondsFromC1: number;
  readonly gameSeconds: number;
  readonly moonX: number;
  readonly sunAltitudeDeg: number;
  readonly sunAzimuthDeg: number;
}

const ANCHORS: readonly InterpolationAnchor[] = ECLIPSE_TIMELINE.contactOrder.map(
  (id) => ECLIPSE_CONTACTS[id],
);
const C1_LOCAL_SECONDS = 19 * 3600 + 30 * 60 + 55.2;
const EPSILON = 1e-10;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

function interpolateSegment(
  value: number,
  anchors: readonly InterpolationAnchor[],
  key: 'realSecondsFromC1' | 'gameSeconds',
  output: 'realSecondsFromC1' | 'moonX' | 'sunAltitudeDeg' | 'sunAzimuthDeg',
): number {
  let left = anchors[0];
  let right = anchors[1];
  if (value >= anchors[anchors.length - 1][key]) {
    left = anchors[anchors.length - 2];
    right = anchors[anchors.length - 1];
  } else if (value > anchors[0][key]) {
    for (let index = 1; index < anchors.length; index += 1) {
      if (value <= anchors[index][key]) {
        left = anchors[index - 1];
        right = anchors[index];
        break;
      }
    }
  }

  const span = right[key] - left[key];
  const alpha = span === 0 ? 0 : (value - left[key]) / span;
  return left[output] + (right[output] - left[output]) * alpha;
}

/** Exact analytic intersection area for two circles. */
export function circleOverlapArea(radiusA: number, radiusB: number, separation: number): number {
  const r = Math.max(0, radiusA);
  const R = Math.max(0, radiusB);
  const d = Math.max(0, separation);
  if (r === 0 || R === 0 || d >= r + R - EPSILON) return 0;
  if (d <= Math.abs(R - r) + EPSILON) {
    const smaller = Math.min(r, R);
    return Math.PI * smaller * smaller;
  }

  const rSquared = r * r;
  const RSquared = R * R;
  const dSquared = d * d;
  const angleA = Math.acos(clamp((dSquared + rSquared - RSquared) / (2 * d * r), -1, 1));
  const angleB = Math.acos(clamp((dSquared + RSquared - rSquared) / (2 * d * R), -1, 1));
  const lens = 0.5 * Math.sqrt(
    Math.max(0, (-d + r + R) * (d + r - R) * (d - r + R) * (d + r + R)),
  );
  return rSquared * angleA + RSquared * angleB - lens;
}

export function eclipsePerceptualSkyBrightness(photosphereFraction: number): number {
  // The direct beam still reaches exactly zero at totality. This small diffuse
  // floor represents horizon/coronal light plus human dark adaptation, keeping
  // the park at deep-twilight visibility instead of collapsing to black.
  return Math.max(0.05, Math.pow(clamp(photosphereFraction, 0, 1), 0.4));
}

function getPhase(realSecondsFromC1: number): EclipsePhase {
  if (realSecondsFromC1 < ECLIPSE_CONTACTS.C1.realSecondsFromC1) return 'pre-eclipse';
  if (realSecondsFromC1 < ECLIPSE_CONTACTS.C2.realSecondsFromC1) return 'partial-ingress';
  if (realSecondsFromC1 < ECLIPSE_CONTACTS.C3.realSecondsFromC1) return 'totality';
  if (realSecondsFromC1 < ECLIPSE_CONTACTS.C4.realSecondsFromC1) return 'partial-egress';
  return 'post-eclipse';
}

function getPhaseLabel(phase: EclipsePhase): string {
  switch (phase) {
    case 'pre-eclipse':
      return 'Before first contact';
    case 'partial-ingress':
      return 'Partial eclipse - Moon advancing';
    case 'totality':
      return 'Totality - direct viewing is safe';
    case 'partial-egress':
      return 'Partial eclipse - Sun returning';
    case 'post-eclipse':
      return 'Eclipse complete';
  }
}

function formatLocalClock(realSecondsFromC1: number): string {
  const totalTenths = Math.round((C1_LOCAL_SECONDS + realSecondsFromC1) * 10);
  const wrappedTenths = ((totalTenths % 864000) + 864000) % 864000;
  const wholeSeconds = Math.floor(wrappedTenths / 10);
  const tenths = wrappedTenths % 10;
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const seconds = wholeSeconds % 60;
  return `${hours.toString().padStart(2, '0')}:${minutes
    .toString()
    .padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${tenths} CEST`;
}

function createSunDirection(altitudeDeg: number, azimuthDeg: number): EclipseVector3Snapshot {
  const altitude = (altitudeDeg * Math.PI) / 180;
  const azimuth = (azimuthDeg * Math.PI) / 180;
  const horizontal = Math.cos(altitude);
  return {
    // The picnic world faces the Atlantic along -Z. This north/up/east basis
    // therefore places an official azimuth of 270 degrees (west) at world -Z.
    x: Math.cos(azimuth) * horizontal,
    y: Math.sin(altitude),
    z: Math.sin(azimuth) * horizontal,
  };
}

export class EclipseSimulation {
  private gameTime: number;
  private playbackRate: number;
  private playbackPaused: boolean;
  private readonly shouldLoop: boolean;
  private currentSnapshot: EclipseSnapshot;

  constructor(options: EclipseSimulationOptions = {}) {
    this.playbackRate = Math.max(
      0,
      finiteOr(options.timeScale, ECLIPSE_TIMELINE.defaultTimeScale),
    );
    this.gameTime = clamp(
      finiteOr(options.initialGameSeconds, ECLIPSE_TIMELINE.startGameSeconds),
      ECLIPSE_TIMELINE.startGameSeconds,
      ECLIPSE_TIMELINE.endGameSeconds,
    );
    this.playbackPaused = options.paused ?? false;
    this.shouldLoop = options.loop ?? false;
    this.currentSnapshot = this.createSnapshot();
  }

  get timeScale(): number {
    return this.playbackRate;
  }

  get paused(): boolean {
    return this.playbackPaused;
  }

  update(deltaSeconds: number): EclipseSnapshot {
    const delta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
    if (!this.playbackPaused && this.playbackRate > 0 && delta > 0) {
      this.gameTime += delta * this.playbackRate;
      if (this.shouldLoop) {
        const duration = ECLIPSE_TIMELINE.authoredDurationSeconds;
        this.gameTime =
          ECLIPSE_TIMELINE.startGameSeconds +
          (((this.gameTime - ECLIPSE_TIMELINE.startGameSeconds) % duration) + duration) % duration;
      } else {
        this.gameTime = clamp(
          this.gameTime,
          ECLIPSE_TIMELINE.startGameSeconds,
          ECLIPSE_TIMELINE.endGameSeconds,
        );
      }
      this.currentSnapshot = this.createSnapshot();
    }
    return this.currentSnapshot;
  }

  read(): EclipseSnapshot {
    return this.currentSnapshot;
  }

  seek(gameSeconds: number): EclipseSnapshot {
    this.gameTime = clamp(
      finiteOr(gameSeconds, this.gameTime),
      ECLIPSE_TIMELINE.startGameSeconds,
      ECLIPSE_TIMELINE.endGameSeconds,
    );
    this.currentSnapshot = this.createSnapshot();
    return this.currentSnapshot;
  }

  reset(gameSeconds = ECLIPSE_TIMELINE.startGameSeconds): EclipseSnapshot {
    return this.seek(gameSeconds);
  }

  setTimeScale(timeScale: number): void {
    if (Number.isFinite(timeScale)) this.playbackRate = Math.max(0, timeScale);
    this.currentSnapshot = this.createSnapshot();
  }

  setPaused(paused: boolean): void {
    this.playbackPaused = paused;
  }

  private createSnapshot(): EclipseSnapshot {
    const realSecondsFromC1 = interpolateSegment(
      this.gameTime,
      ANCHORS,
      'gameSeconds',
      'realSecondsFromC1',
    );
    const moonX = interpolateSegment(
      realSecondsFromC1,
      ANCHORS,
      'realSecondsFromC1',
      'moonX',
    );
    const moonY = ECLIPSE_GEOMETRY.minimumSeparationSolarRadii;
    const separation = Math.hypot(moonX, moonY);
    const solarRadius = ECLIPSE_GEOMETRY.solarRadius;
    const lunarRadius = ECLIPSE_GEOMETRY.lunarRadiusRatio;
    const overlap = circleOverlapArea(solarRadius, lunarRadius, separation);
    const obscuration = clamp(overlap / (Math.PI * solarRadius * solarRadius), 0, 1);
    const magnitude = Math.max(0, (solarRadius + lunarRadius - separation) / (2 * solarRadius));
    const coverage = clamp(magnitude, 0, 1);
    const photosphereFraction = clamp(1 - obscuration, 0, 1);
    const sunAltitudeDeg = interpolateSegment(
      realSecondsFromC1,
      ANCHORS,
      'realSecondsFromC1',
      'sunAltitudeDeg',
    );
    const sunAzimuthDeg =
      ((interpolateSegment(
        realSecondsFromC1,
        ANCHORS,
        'realSecondsFromC1',
        'sunAzimuthDeg',
      ) % 360) +
        360) %
      360;
    const phase = getPhase(realSecondsFromC1);
    const safeForDirectViewing = phase === 'totality';

    const contactCountdowns = {} as Record<EclipseContactId, number>;
    let nextContact: EclipseNextContact | null = null;
    for (const id of ECLIPSE_TIMELINE.contactOrder) {
      const contact = ECLIPSE_CONTACTS[id];
      const seconds = this.playbackRate > 0
        ? (contact.gameSeconds - this.gameTime) / this.playbackRate
        : Number.POSITIVE_INFINITY;
      contactCountdowns[id] = seconds;
      if (!nextContact && contact.gameSeconds > this.gameTime + EPSILON) {
        nextContact = {
          id,
          label: contact.label,
          seconds,
          localClock: contact.localClock,
        };
      }
    }

    let totalityProgress = 0;
    let totalityDepth = 0;
    if (phase === 'totality') {
      const totalitySpan = ECLIPSE_CONTACTS.C3.gameSeconds - ECLIPSE_CONTACTS.C2.gameSeconds;
      totalityProgress = clamp(
        (this.gameTime - ECLIPSE_CONTACTS.C2.gameSeconds) / totalitySpan,
        0,
        1,
      );
      const maximumProgress =
        (ECLIPSE_CONTACTS.MAX.gameSeconds - ECLIPSE_CONTACTS.C2.gameSeconds) / totalitySpan;
      totalityDepth = totalityProgress <= maximumProgress
        ? totalityProgress / Math.max(EPSILON, maximumProgress)
        : (1 - totalityProgress) / Math.max(EPSILON, 1 - maximumProgress);
      totalityDepth = clamp(totalityDepth, 0, 1);
    }

    return {
      gameSeconds: this.gameTime,
      realSecondsFromC1,
      phase,
      phaseLabel: getPhaseLabel(phase),
      clockString: formatLocalClock(realSecondsFromC1),
      moonOffset: { x: moonX, y: moonY, separation },
      obscuration,
      coverage,
      magnitude,
      photosphereFraction,
      skyBrightness: eclipsePerceptualSkyBrightness(photosphereFraction),
      sunAltitudeDeg,
      sunAzimuthDeg,
      sunDirection: createSunDirection(sunAltitudeDeg, sunAzimuthDeg),
      safeForDirectViewing,
      contactCountdowns: Object.freeze(contactCountdowns),
      nextContact,
      totalityProgress,
      totalityDepth,
      isTotality: phase === 'totality',
      hasStarted: realSecondsFromC1 >= ECLIPSE_CONTACTS.C1.realSecondsFromC1,
      hasEnded: realSecondsFromC1 >= ECLIPSE_CONTACTS.C4.realSecondsFromC1,
    };
  }
}
