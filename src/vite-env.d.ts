/// <reference types="vite/client" />

interface ThreeGameDiagnostics {
  frame: number;
  elapsed: number;
  started: boolean;
  player: {
    position: { x: number; y: number; z: number };
    speed: number;
    yaw: number;
    pitch: number;
  };
  eclipse: {
    gameSeconds: number;
    clock: string;
    phase: string;
    obscuration: number;
    magnitude: number;
    photosphereFraction: number;
    moonOffset: {
      x: number;
      y: number;
      separation: number;
    };
    sunAltitudeDeg: number;
    sunAzimuthDeg: number;
    safeForDirectViewing: boolean;
  };
  glasses: {
    state: 'table' | 'carried' | 'worn';
    hasGlasses: boolean;
    worn: boolean;
    pickupAvailable: boolean;
  };
  vision: {
    gazeRisk: number;
    damage: number;
    glare: number;
  };
  npcs: {
    count: number;
    loaded: boolean;
    animationsReady: boolean;
    animationClipCount: number;
    activeActionCount: number;
    walkingActorCount: number;
    actors: ReadonlyArray<{
      name: string;
      action: 'idle' | 'walk' | 'run' | 'jump' | null;
      x: number;
      y: number;
      z: number;
      yaw: number;
      pathProgress: number;
      pathPointCount: number;
      pathClosed: boolean;
      arrived: boolean;
      groundSpeed: number;
      desiredWalkSpeed: number;
      walkTimeScale: number;
      nativeWalkSpeed: number;
      strideSyncError: number;
    }>;
    fallback: boolean;
  };
  audio: {
    muted: boolean;
    unlocked: boolean;
  };
  renderer: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
  };
  canvas: {
    clientWidth: number;
    clientHeight: number;
    width: number;
    height: number;
    dpr: number;
  };
}

interface EclipseQaControls {
  start(): void;
  seek(gameSeconds: number): void;
  teleportToGlasses(): void;
  observeNpc(name: string): boolean;
  getNpcFeet(name: string): {
    groundY: number;
    rootX: number;
    rootZ: number;
    yaw: number;
    groundSpeed: number;
    actionTime: number;
    clipDuration: number;
    left: { x: number; y: number; z: number } | null;
    right: { x: number; y: number; z: number } | null;
    leftSole: ReadonlyArray<{ x: number; y: number; z: number }>;
    rightSole: ReadonlyArray<{ x: number; y: number; z: number }>;
  } | null;
  sampleNpcWalk(name: string, durationSeconds?: number): Array<{
    groundY: number;
    rootX: number;
    rootZ: number;
    yaw: number;
    groundSpeed: number;
    actionTime: number;
    clipDuration: number;
    left: { x: number; y: number; z: number } | null;
    right: { x: number; y: number; z: number } | null;
    leftSole: ReadonlyArray<{ x: number; y: number; z: number }>;
    rightSole: ReadonlyArray<{ x: number; y: number; z: number }>;
  }>;
  setGlasses(state: 'table' | 'carried' | 'worn'): void;
  lookAtSun(): void;
  lookAway(): void;
  getState(): ThreeGameDiagnostics | undefined;
}

interface Window {
  __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
  __ECLIPSE_QA__?: EclipseQaControls;
}
