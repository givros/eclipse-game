import * as THREE from 'three';
import { createPicnicWorld, type PicnicWorld } from '../assets/PicnicWorld';
import { InputController } from '../core/InputController';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { Player, type ArenaBounds, type PlayerTuning } from '../entities/Player';
import { AudioSystem } from '../systems/AudioSystem';
import { CameraRig } from '../systems/CameraRig';
import { EclipseLighting } from '../systems/EclipseLighting';
import {
  ECLIPSE_CONTACTS,
  ECLIPSE_TIMELINE,
  EclipseSimulation,
  type EclipseContactId,
  type EclipseSnapshot,
} from '../systems/EclipseSimulation';
import { EclipseSky } from '../systems/EclipseSky';
import { GlassesSystem, type GlassesState } from '../systems/GlassesSystem';
import { Hud } from '../systems/Hud';
import { NpcSystem } from '../systems/NpcSystem';
import { VisionSafetySystem, type VisionSafetySnapshot } from '../systems/VisionSafetySystem';

const PLAYER_TUNING: PlayerTuning = {
  speed: 4.35,
  dashMultiplier: 1.62,
  acceleration: 14.5,
  deceleration: 11.5,
};

const CONTACT_ORDER: readonly EclipseContactId[] = ['C1', 'C2', 'MAX', 'C3', 'C4'];

type Diagnostics = NonNullable<Window['__THREE_GAME_DIAGNOSTICS__']>;

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(55, 1, 0.025, 420);
  private readonly input: InputController;
  private readonly player = new Player({ eyeHeight: 1.68, radius: 0.36 });
  private readonly cameraRig = new CameraRig(this.camera, {
    eyeHeight: 1.68,
    mouseSensitivity: 0.00205,
    lookSmoothing: 27,
  });
  private readonly world: PicnicWorld;
  private readonly npcSystem: NpcSystem;
  private readonly simulation: EclipseSimulation;
  private readonly eclipseSky: EclipseSky;
  private readonly eclipseLighting: EclipseLighting;
  private readonly glasses: GlassesSystem;
  private readonly audio = new AudioSystem();
  private readonly hud = new Hud();
  private readonly vision: VisionSafetySystem;
  private readonly loop = new Loop(
    (delta, elapsed) => this.update(delta, elapsed),
    () => this.render(),
  );

  private readonly viewDirection = new THREE.Vector3();
  private readonly sunDirection = new THREE.Vector3();
  private readonly qaMode = new URLSearchParams(window.location.search).has('qa');
  private readonly arena: ArenaBounds;
  private frame = 0;
  private started = false;
  private lastGameSeconds = 0;
  private glassesHintSeconds = 0;
  private currentSnapshot: EclipseSnapshot;
  private currentVision: VisionSafetySnapshot = {
    gazeRisk: 0,
    glare: 0,
    damage: 0,
    afterimage: 0,
    unsafeExposureSeconds: 0,
    level: 'clear',
    message: '',
  };

  private readonly onCanvasPointerDown = (): void => {
    void this.audio.unlock();
  };

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.renderer.toneMappingExposure = 1.08;
    this.scene.add(this.camera);

    this.world = createPicnicWorld();
    this.scene.add(this.world.root);
    this.arena = {
      halfWidth: this.world.bounds.halfWidth,
      halfDepth: this.world.bounds.halfDepth,
      centerX: this.world.bounds.centerX,
      centerZ: this.world.bounds.centerZ,
      margin: 0.1,
    };

    this.player.teleport(this.world.playerSpawn);
    this.player.setCircularBlockers(this.world.blockers);
    this.scene.add(this.player.group);
    this.cameraRig.setOrientation(this.world.initialYaw, -0.035, true);
    this.cameraRig.snapTo(this.player.position);

    this.input = new InputController(canvas);
    const parameters = new URLSearchParams(window.location.search);
    const requestedPace = Number(parameters.get('pace'));
    const pace = Number.isFinite(requestedPace) && requestedPace > 0
      ? THREE.MathUtils.clamp(requestedPace, 0.25, 12)
      : ECLIPSE_TIMELINE.defaultTimeScale;
    const requestedTime = Number(parameters.get('time'));
    const initialGameSeconds = Number.isFinite(requestedTime)
      ? THREE.MathUtils.clamp(requestedTime, 0, ECLIPSE_TIMELINE.endGameSeconds)
      : ECLIPSE_TIMELINE.startGameSeconds;
    this.simulation = new EclipseSimulation({
      timeScale: pace,
      initialGameSeconds,
      paused: true,
    });
    this.currentSnapshot = this.simulation.read();
    this.lastGameSeconds = this.currentSnapshot.gameSeconds;

    this.eclipseSky = new EclipseSky(this.scene, this.camera);
    this.eclipseLighting = new EclipseLighting(this.scene);
    this.glasses = new GlassesSystem(this.camera, this.world.glassesAnchor);
    this.npcSystem = new NpcSystem(this.scene);
    this.vision = new VisionSafetySystem(this.getElement('#vision-effects'));

    this.canvas.addEventListener('pointerdown', this.onCanvasPointerDown);
    this.hud.onAudioToggle(() => {
      const muted = this.audio.toggleMuted();
      if (!muted) void this.audio.unlock();
    });

    resizeRenderer(this.renderer, this.camera, 1.75);
    this.eclipseSky.update(this.currentSnapshot, this.camera);
    this.eclipseLighting.update(this.currentSnapshot);
    this.updateHud();
    this.publishDiagnostics();
    if (this.qaMode) this.installQaControls();
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
    this.input.dispose();
    this.audio.dispose();
    this.glasses.dispose();
    this.npcSystem.dispose();
    this.eclipseSky.dispose();
    this.eclipseLighting.dispose();
    this.world.dispose();
    this.player.dispose();
    this.renderer.dispose();
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
    window.__ECLIPSE_QA__ = undefined;
  }

  private update(deltaSeconds: number, elapsedSeconds: number): void {
    this.frame += 1;
    const delta = THREE.MathUtils.clamp(deltaSeconds, 0, 0.05);
    resizeRenderer(this.renderer, this.camera, 1.75);

    if (!this.started && this.input.isPointerLocked) this.started = true;
    const active = this.started && (this.input.isPointerLocked || this.qaMode);
    this.simulation.setPaused(!active);

    if (active) {
      this.player.update(delta, elapsedSeconds, this.input, PLAYER_TUNING, this.arena, this.cameraRig.yaw);
      this.cameraRig.update(delta, this.player.position, this.input, this.player.horizontalSpeed);
      this.handleInteraction();
      if (this.input.consumeKeyPress('KeyR') && this.currentSnapshot.gameSeconds >= ECLIPSE_CONTACTS.C4.gameSeconds) {
        this.resetExperience();
      }
    } else {
      this.cameraRig.update(delta, this.player.position, undefined, 0);
    }

    this.currentSnapshot = this.simulation.update(delta);
    this.handleContactCrossings(this.lastGameSeconds, this.currentSnapshot.gameSeconds);
    this.lastGameSeconds = this.currentSnapshot.gameSeconds;
    this.glassesHintSeconds = Math.max(0, this.glassesHintSeconds - delta);

    this.world.update(elapsedSeconds);
    this.eclipseSky.update(this.currentSnapshot, this.camera);
    this.eclipseLighting.update(this.currentSnapshot);
    this.glasses.update(delta);
    this.npcSystem.update(delta, elapsedSeconds, {
      obscuration: this.currentSnapshot.obscuration,
      coverage: this.currentSnapshot.coverage,
      phase: this.currentSnapshot.phase,
      isTotality: this.currentSnapshot.isTotality,
      sunDirection: this.sunDirectionFromSnapshot(this.currentSnapshot),
      playerPosition: this.player.position,
    });

    this.camera.getWorldDirection(this.viewDirection);
    this.sunDirectionFromSnapshot(this.currentSnapshot);
    const sunAlignment = this.viewDirection.dot(this.sunDirection);
    this.currentVision = this.vision.update({
      deltaSeconds: delta,
      sunAlignment,
      photosphereFraction: this.currentSnapshot.photosphereFraction,
      isTotality: this.currentSnapshot.isTotality,
      glassesWorn: this.glasses.isWorn,
    });

    this.audio.update(delta, {
      obscuration: this.currentSnapshot.obscuration,
      isTotality: this.currentSnapshot.isTotality,
      playerSpeed: this.player.horizontalSpeed,
      visionRisk: this.currentVision.gazeRisk,
    });
    this.updateHud();
    this.publishDiagnostics();
    this.input.endFrame();
  }

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private handleInteraction(): void {
    if (!this.input.consumeKeyPress('KeyE')) return;
    const result = this.glasses.interact(this.player.position);
    if (result === 'picked-up') {
      this.audio.pickup();
      this.hud.flashPickup();
      this.glassesHintSeconds = 7;
    } else if (result === 'raised') {
      this.audio.glassesRaise();
      this.glassesHintSeconds = 3.5;
    } else if (result === 'lowered') {
      this.audio.glassesLower();
      this.glassesHintSeconds = 3.5;
    }
  }

  private handleContactCrossings(previous: number, current: number): void {
    if (current < previous) return;
    for (const id of CONTACT_ORDER) {
      const contact = ECLIPSE_CONTACTS[id];
      if (!(previous < contact.gameSeconds && current >= contact.gameSeconds)) continue;
      this.hud.flashContact();
      if (id === 'C1') this.audio.contact(1);
      else if (id === 'C2') {
        this.audio.contact(2);
        this.audio.crowdReaction();
      } else if (id === 'MAX') {
        this.audio.crowdReaction();
      } else if (id === 'C3') this.audio.contact(3);
      else if (id === 'C4') this.audio.contact(4);
    }
  }

  private updateHud(): void {
    const snapshot = this.currentSnapshot;
    const next = snapshot.nextContact;
    let countdownLabel = next ? `${next.label} in` : 'Event complete';
    let countdownValue = next ? this.formatDuration(next.seconds) : 'R · REPLAY';
    if (!this.started) {
      countdownLabel = 'Timeline ready';
      countdownValue = 'CLICK TO START';
    }

    let interaction = '';
    if (this.glasses.canPickUp(this.player.position)) {
      interaction = 'Pick up the eclipse glasses';
    } else if (this.glasses.hasGlasses && (this.glassesHintSeconds > 0 || snapshot.hasStarted)) {
      interaction = this.glasses.isWorn ? 'Lower eclipse glasses' : 'Raise eclipse glasses';
    } else if (snapshot.hasEnded) {
      interaction = 'Press R to replay the eclipse';
    }

    let safetyMessage = this.currentVision.message;
    if (
      !safetyMessage &&
      !snapshot.isTotality &&
      !this.glasses.isWorn &&
      snapshot.nextContact?.id === 'C1' &&
      snapshot.nextContact.seconds < 8
    ) {
      safetyMessage = 'Collect and raise the solar viewer before looking toward the Sun';
    }

    this.hud.update({
      localClock: snapshot.clockString,
      countdownLabel,
      countdownValue,
      phaseName: snapshot.phaseLabel,
      obscuration: snapshot.obscuration,
      eventProgress: snapshot.gameSeconds / ECLIPSE_TIMELINE.endGameSeconds,
      glasses: this.glasses.state,
      interaction,
      safetyMessage,
      safetyLevel: this.currentVision.level,
      started: this.started,
      pointerLocked: this.input.isPointerLocked || this.qaMode,
      totality: snapshot.isTotality,
      muted: this.audio.muted,
    });
  }

  private resetExperience(): void {
    this.simulation.reset(ECLIPSE_TIMELINE.startGameSeconds);
    this.vision.reset();
    this.glasses.forceState('table');
    this.player.teleport(this.world.playerSpawn);
    this.cameraRig.setOrientation(this.world.initialYaw, -0.035, true);
    this.cameraRig.snapTo(this.player.position);
    this.lastGameSeconds = ECLIPSE_TIMELINE.startGameSeconds;
    this.glassesHintSeconds = 0;
  }

  private sunDirectionFromSnapshot(snapshot: EclipseSnapshot): THREE.Vector3 {
    return this.sunDirection
      .set(snapshot.sunDirection.x, snapshot.sunDirection.y, snapshot.sunDirection.z)
      .normalize();
  }

  private formatDuration(seconds: number): string {
    if (!Number.isFinite(seconds)) return 'PAUSED';
    const total = Math.max(0, Math.ceil(seconds));
    const minutes = Math.floor(total / 60);
    const remainder = total % 60;
    return `${minutes.toString().padStart(2, '0')}:${remainder.toString().padStart(2, '0')}`;
  }

  private publishDiagnostics(): void {
    const info = this.renderer.info;
    const diagnostics: Diagnostics = {
      frame: this.frame,
      elapsed: this.currentSnapshot.gameSeconds,
      started: this.started,
      player: {
        position: {
          x: this.player.position.x,
          y: this.player.position.y,
          z: this.player.position.z,
        },
        speed: this.player.horizontalSpeed,
        yaw: this.cameraRig.yaw,
        pitch: this.cameraRig.pitch,
      },
      eclipse: {
        gameSeconds: this.currentSnapshot.gameSeconds,
        clock: this.currentSnapshot.clockString,
        phase: this.currentSnapshot.phase,
        obscuration: this.currentSnapshot.obscuration,
        magnitude: this.currentSnapshot.magnitude,
        photosphereFraction: this.currentSnapshot.photosphereFraction,
        moonOffset: {
          x: this.currentSnapshot.moonOffset.x,
          y: this.currentSnapshot.moonOffset.y,
          separation: this.currentSnapshot.moonOffset.separation,
        },
        sunAltitudeDeg: this.currentSnapshot.sunAltitudeDeg,
        sunAzimuthDeg: this.currentSnapshot.sunAzimuthDeg,
        safeForDirectViewing: this.currentSnapshot.safeForDirectViewing,
      },
      glasses: {
        state: this.glasses.state,
        hasGlasses: this.glasses.hasGlasses,
        worn: this.glasses.isWorn,
        pickupAvailable: this.glasses.canPickUp(this.player.position),
      },
      vision: {
        gazeRisk: this.currentVision.gazeRisk,
        damage: this.currentVision.damage,
        glare: this.currentVision.glare,
      },
      npcs: {
        count: this.npcSystem.npcCount,
        loaded: this.npcSystem.loaded,
        animationsReady: this.npcSystem.animationsReady,
        animationClipCount: this.npcSystem.animationClipCount,
        activeActionCount: this.npcSystem.activeActionCount,
        walkingActorCount: this.npcSystem.walkingActorCount,
        actors: this.npcSystem.readActorStates(),
        fallback: this.npcSystem.usingFallback,
      },
      audio: {
        muted: this.audio.muted,
        unlocked: this.audio.isUnlocked,
      },
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
        dpr: Math.min(window.devicePixelRatio || 1, 1.75),
      },
    };
    window.__THREE_GAME_DIAGNOSTICS__ = diagnostics;
  }

  private installQaControls(): void {
    window.__ECLIPSE_QA__ = {
      start: () => {
        this.started = true;
        this.simulation.setPaused(false);
      },
      seek: (gameSeconds: number) => {
        this.currentSnapshot = this.simulation.seek(gameSeconds);
        this.lastGameSeconds = this.currentSnapshot.gameSeconds;
        this.eclipseSky.update(this.currentSnapshot, this.camera);
        this.eclipseLighting.update(this.currentSnapshot);
        this.updateHud();
        this.publishDiagnostics();
      },
      teleportToGlasses: () => {
        const target = this.glasses.worldPosition;
        this.player.teleport(new THREE.Vector3(target.x, 0, target.z + 1.7));
        this.cameraRig.snapTo(this.player.position);
      },
      observeNpc: (name: string) => {
        const actor = this.npcSystem.readActorStates().find((candidate) => candidate.name === name);
        if (!actor) return false;
        const facing = new THREE.Vector3(-Math.sin(actor.yaw), 0, -Math.cos(actor.yaw));
        const observer = new THREE.Vector3(actor.x, actor.y, actor.z).addScaledVector(facing, 3.2);
        this.player.teleport(observer);
        const eye = observer.clone().add(new THREE.Vector3(0, this.player.eyeHeight, 0));
        const direction = new THREE.Vector3(actor.x, actor.y + 1.2, actor.z).sub(eye).normalize();
        this.cameraRig.setOrientation(
          Math.atan2(-direction.x, -direction.z),
          Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1)),
          true,
        );
        this.cameraRig.snapTo(this.player.position);
        return true;
      },
      getNpcFeet: (name: string) => this.npcSystem.readFootState(name),
      sampleNpcWalk: (name: string, durationSeconds = 4) => {
        const samples = [];
        const delta = 1 / 60;
        const steps = Math.round(THREE.MathUtils.clamp(durationSeconds, 0.25, 8) / delta);
        for (let index = 0; index < steps; index += 1) {
          this.npcSystem.update(delta, {
            obscuration: this.currentSnapshot.obscuration,
            phase: this.currentSnapshot.phase,
            isTotality: this.currentSnapshot.isTotality,
          });
          this.scene.updateMatrixWorld(true);
          const state = this.npcSystem.readFootState(name);
          if (state) samples.push(state);
        }
        return samples;
      },
      setGlasses: (state: GlassesState) => this.glasses.forceState(state),
      lookAtSun: () => {
        const direction = this.sunDirectionFromSnapshot(this.currentSnapshot);
        const yaw = Math.atan2(-direction.x, -direction.z);
        const pitch = Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1));
        this.cameraRig.setOrientation(yaw, pitch, true);
      },
      lookAway: () => this.cameraRig.setOrientation(this.world.initialYaw, 0, true),
      getState: () => window.__THREE_GAME_DIAGNOSTICS__,
    };
  }

  private getElement(selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing game element: ${selector}`);
    return element;
  }
}
