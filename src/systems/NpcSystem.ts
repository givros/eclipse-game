import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { samplePicnicTerrainHeight } from '../assets/PicnicWorld';

export type NpcBehavior = 'chat' | 'watch' | 'point' | 'photograph' | 'excited' | 'wander';
export type NpcAnimationName = 'idle' | 'walk' | 'run' | 'jump';

export type NpcActorRuntimeState = Readonly<{
  name: string;
  action: NpcAnimationName | null;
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

export type NpcFootRuntimeState = Readonly<{
  groundY: number;
  rootX: number;
  rootZ: number;
  yaw: number;
  groundSpeed: number;
  actionTime: number;
  clipDuration: number;
  left: Readonly<{ x: number; y: number; z: number }> | null;
  right: Readonly<{ x: number; y: number; z: number }> | null;
  leftSole: readonly Readonly<{ x: number; y: number; z: number }>[];
  rightSole: readonly Readonly<{ x: number; y: number; z: number }>[];
}>;

type NpcSoleVertex = {
  readonly mesh: THREE.SkinnedMesh;
  readonly vertexIndex: number;
  readonly worldPosition: THREE.Vector3;
};

/** Minimal eclipse contract; callers can pass their richer simulation state structurally. */
export type EclipseNpcState = {
  /** Solar-disc coverage in the inclusive range 0..1. */
  obscuration?: number;
  /** Alias accepted for eclipse engines that call the value coverage. */
  coverage?: number;
  phase?: string;
  isTotality?: boolean;
  isTotal?: boolean;
  totality?: boolean;
  sunWorldPosition?: THREE.Vector3;
  sunDirection?: THREE.Vector3;
  playerPosition?: THREE.Vector3;
};

export type NpcSpawn = {
  readonly name: string;
  readonly position: THREE.Vector3;
  readonly rotationY: number;
  readonly height: number;
  readonly behavior: NpcBehavior;
  readonly skin: THREE.ColorRepresentation;
  readonly shirt: THREE.ColorRepresentation;
  readonly pants: THREE.ColorRepresentation;
  /** Open, one-way walking route. Three or more points are recommended. */
  readonly path?: readonly THREE.Vector3[];
  /** Legacy destination; converted into a one-way route that stops on arrival. */
  readonly routeEnd?: THREE.Vector3;
  /** Ground speed in metres per second. */
  readonly walkSpeed?: number;
};

export type NpcSystemOptions = {
  parent?: THREE.Object3D;
  modelUrl?: string;
  /** Set to null for an uncompressed GLB. CharacterBase.glb currently requires this decoder. */
  dracoDecoderPath?: string | null;
  animationUrls?: Partial<Record<NpcAnimationName, string>>;
  spawns?: readonly NpcSpawn[];
  sunTarget?: THREE.Vector3;
  showFallbackWhileLoading?: boolean;
};

type NpcActor = {
  readonly spawn: NpcSpawn;
  readonly root: THREE.Group;
  readonly visual: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer | null;
  readonly bones: Map<string, THREE.Object3D>;
  readonly restQuaternions: Map<string, THREE.Quaternion>;
  readonly cameraProp: THREE.Group | null;
  readonly actions: Map<NpcAnimationName, THREE.AnimationAction>;
  readonly path: THREE.CatmullRomCurve3 | null;
  readonly pathLength: number;
  readonly pathPointCount: number;
  readonly leftToe: THREE.Object3D | null;
  readonly rightToe: THREE.Object3D | null;
  readonly leftToeWorld: THREE.Vector3;
  readonly rightToeWorld: THREE.Vector3;
  readonly leftSole: readonly NpcSoleVertex[];
  readonly rightSole: readonly NpcSoleVertex[];
  readonly walkPhase: number;
  currentAction: NpcAnimationName | null;
  travel: number;
  groundY: number;
  locomotionSpeed: number;
};

const publicAssetUrl = (path: string): string => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;
const DEFAULT_MODEL_URL = publicAssetUrl('assets/npc/CharacterBase.glb');
const DEFAULT_ANIMATION_URLS: Record<NpcAnimationName, string> = {
  idle: publicAssetUrl('assets/npc/anim/idle.fbx'),
  walk: publicAssetUrl('assets/npc/anim/walk.fbx'),
  run: publicAssetUrl('assets/npc/anim/run.fbx'),
  jump: publicAssetUrl('assets/npc/anim/jump.fbx'),
};
const DEFAULT_SUN_TARGET = new THREE.Vector3(-24, 17, -54);
const WATCH_BONES = ['spine3', 'spine4', 'spine5', 'shoulder.R', 'upper_arm.R', 'forearm.R', 'upper_arm.L', 'forearm.L'];
const WALK_SPEED_METERS_PER_SECOND = 0.68;
const WALK_UNTIL_OBSCURATION = 0.72;
// Calibrated from planted sole vertices after the validated Walk FBX is retargeted
// onto the runtime GLB. At timeScale 1, it covers about 0.96 * actor height m/s.
const WALK_NATIVE_SPEED_PER_METER_HEIGHT = 0.96;
const WALK_ACCELERATION = 1.8;
const WALK_DECELERATION = 0.9;
const WALK_STOP_SPEED = 0.025;
const NPC_GROUND_CLEARANCE = 0.004;
const MAX_GROUNDING_DROP = 0.055;

const DEFAULT_SPAWNS: readonly NpcSpawn[] = [
  {
    name: 'Elena',
    position: npcGroundPoint(-4.6, -2.25),
    rotationY: -0.18,
    height: 1.68,
    behavior: 'point',
    skin: '#b97556',
    shirt: '#d49c45',
    pants: '#394d5a',
    walkSpeed: 0.96,
    path: [
      npcGroundPoint(-4.6, -2.25),
      npcGroundPoint(-5.7, -3.7),
      npcGroundPoint(-6.3, -5.9),
      npcGroundPoint(-5.0, -8.5),
      npcGroundPoint(-2.8, -10.7),
      npcGroundPoint(-0.8, -12.4),
    ],
  },
  {
    name: 'Mateo',
    position: npcGroundPoint(-2.8, -4.1),
    rotationY: 1.85,
    height: 1.76,
    behavior: 'chat',
    skin: '#8b513e',
    shirt: '#456f71',
    pants: '#6d4938',
    walkSpeed: 1.0,
    path: [
      npcGroundPoint(-2.8, -4.1),
      npcGroundPoint(-4.0, -5.2),
      npcGroundPoint(-4.4, -7.2),
      npcGroundPoint(-3.3, -9.3),
      npcGroundPoint(-2.2, -11.2),
      npcGroundPoint(-2.2, -12.2),
    ],
  },
  {
    name: 'Inés',
    position: npcGroundPoint(6.7, -6.4),
    rotationY: -0.5,
    height: 1.62,
    behavior: 'watch',
    skin: '#d09a75',
    shirt: '#a94f4a',
    pants: '#36495e',
    walkSpeed: 0.92,
    path: [
      npcGroundPoint(6.7, -6.4),
      npcGroundPoint(8.2, -7.2),
      npcGroundPoint(9.4, -8.6),
      npcGroundPoint(8.9, -10.3),
      npcGroundPoint(7.0, -11.6),
      npcGroundPoint(4.8, -12.4),
    ],
  },
  {
    name: 'Noa',
    position: npcGroundPoint(6.2, -1.2),
    rotationY: -2.35,
    height: 1.47,
    behavior: 'excited',
    skin: '#c9835f',
    shirt: '#6c8d50',
    pants: '#604438',
    walkSpeed: 0.98,
    path: [
      npcGroundPoint(6.2, -1.2),
      npcGroundPoint(7.6, -1.9),
      npcGroundPoint(9.1, -0.8),
      npcGroundPoint(10.2, 1.2),
      npcGroundPoint(10.3, 3.9),
      npcGroundPoint(9.5, 5.8),
      npcGroundPoint(6.8, 6.7),
    ],
  },
  {
    name: 'Xoán',
    position: npcGroundPoint(-3.7, 0.4),
    rotationY: -Math.PI / 2,
    height: 1.73,
    behavior: 'wander',
    skin: '#aa6c51',
    shirt: '#d8d0b9',
    pants: '#42616b',
    walkSpeed: 1.02,
    path: [
      npcGroundPoint(-3.7, 0.4),
      npcGroundPoint(-3.2, 3.0),
      npcGroundPoint(-4.0, 5.8),
      npcGroundPoint(-7.0, 7.8),
      npcGroundPoint(-12.0, 8.8),
      npcGroundPoint(-18.0, 10.2),
      npcGroundPoint(-29.0, 12.3),
    ],
  },
  {
    name: 'Lucía',
    position: npcGroundPoint(0.15, -8.8),
    rotationY: -0.15,
    height: 1.66,
    behavior: 'photograph',
    skin: '#6e4337',
    shirt: '#59658b',
    pants: '#32363b',
    walkSpeed: 0.9,
    path: [
      npcGroundPoint(0.15, -8.8),
      npcGroundPoint(-1.2, -9.6),
      npcGroundPoint(-2.8, -10.2),
      npcGroundPoint(-4.7, -11.2),
      npcGroundPoint(-6.8, -12.5),
    ],
  },
];

/**
 * Loads one rigged GLB, clones its skeleton safely for a small crowd, and layers optional FBX
 * animation plus eclipse reactions on top. A low-poly crowd is present even if loading fails.
 */
export class NpcSystem {
  readonly root = new THREE.Group();
  readonly group = this.root;
  readonly ready: Promise<void>;
  readonly spawns: readonly NpcSpawn[];

  loaded = false;
  animationsReady = false;
  usingFallback = true;
  loadError: unknown = null;

  private readonly options: Required<Pick<NpcSystemOptions, 'modelUrl' | 'showFallbackWhileLoading' | 'dracoDecoderPath'>> & NpcSystemOptions;
  private readonly actors: NpcActor[] = [];
  private readonly clips = new Map<NpcAnimationName, THREE.AnimationClip>();
  private readonly defaultSunTarget: THREE.Vector3;
  private readonly routePosition = new THREE.Vector3();
  private readonly routeTangent = new THREE.Vector3();
  private sourceScene: THREE.Object3D | null = null;
  private elapsed = 0;
  private lastState: EclipseNpcState = {};
  private disposed = false;

  constructor(parent: THREE.Object3D, options?: NpcSystemOptions);
  constructor(options: NpcSystemOptions & { parent: THREE.Object3D });
  constructor(parentOrOptions: THREE.Object3D | (NpcSystemOptions & { parent: THREE.Object3D }), options: NpcSystemOptions = {}) {
    const parent = isObject3D(parentOrOptions) ? parentOrOptions : parentOrOptions.parent;
    const resolved = isObject3D(parentOrOptions) ? options : parentOrOptions;
    this.options = {
      ...resolved,
      modelUrl: resolved.modelUrl ?? DEFAULT_MODEL_URL,
      dracoDecoderPath: resolved.dracoDecoderPath === undefined
        ? publicAssetUrl('assets/draco/')
        : resolved.dracoDecoderPath,
      showFallbackWhileLoading: resolved.showFallbackWhileLoading ?? true,
    };
    this.spawns = resolved.spawns ?? DEFAULT_SPAWNS;
    this.defaultSunTarget = resolved.sunTarget?.clone() ?? DEFAULT_SUN_TARGET.clone();
    this.root.name = 'EclipsePicnicNpcSystem';
    this.root.userData.kind = 'npc-system';
    parent.add(this.root);

    if (this.options.showFallbackWhileLoading) this.installFallbackActors();
    this.ready = this.loadCharacters();
  }

  get npcCount(): number {
    return this.actors.length;
  }

  get animationClipCount(): number {
    return this.clips.size;
  }

  get activeActionCount(): number {
    return this.actors.reduce((count, actor) => count + (actor.currentAction ? 1 : 0), 0);
  }

  get walkingActorCount(): number {
    return this.actors.reduce((count, actor) => count + (actor.currentAction === 'walk' ? 1 : 0), 0);
  }

  readActorStates(): readonly NpcActorRuntimeState[] {
    return this.actors.map((actor) => {
      const nativeWalkSpeed = getNativeWalkSpeed(actor);
      const walkTimeScale = actor.actions.get('walk')?.getEffectiveTimeScale() ?? 0;
      return {
        name: actor.spawn.name,
        action: actor.currentAction,
        x: actor.root.position.x,
        y: actor.root.position.y,
        z: actor.root.position.z,
        yaw: actor.root.rotation.y,
        pathProgress: actor.travel,
        pathPointCount: actor.pathPointCount,
        pathClosed: actor.path?.closed ?? false,
        arrived: actor.travel >= 1,
        groundSpeed: actor.locomotionSpeed,
        desiredWalkSpeed: actor.spawn.walkSpeed ?? WALK_SPEED_METERS_PER_SECOND,
        walkTimeScale,
        nativeWalkSpeed,
        strideSyncError: Math.abs(actor.locomotionSpeed - nativeWalkSpeed * walkTimeScale),
      };
    });
  }

  /** QA-only sampling hook for verifying that planted toes remain anchored in world space. */
  readFootState(name: string): NpcFootRuntimeState | null {
    const actor = this.actors.find((candidate) => candidate.spawn.name === name);
    if (!actor) return null;
    const action = actor.actions.get('walk');
    const left = actor.leftToe?.getWorldPosition(actor.leftToeWorld) ?? null;
    const right = actor.rightToe?.getWorldPosition(actor.rightToeWorld) ?? null;
    return {
      groundY: actor.groundY,
      rootX: actor.root.position.x,
      rootZ: actor.root.position.z,
      yaw: actor.root.rotation.y,
      groundSpeed: actor.locomotionSpeed,
      actionTime: action?.time ?? 0,
      clipDuration: action?.getClip().duration ?? 0,
      left: left ? { x: left.x, y: left.y, z: left.z } : null,
      right: right ? { x: right.x, y: right.y, z: right.z } : null,
      leftSole: readSoleVertices(actor.leftSole),
      rightSole: readSoleVertices(actor.rightSole),
    };
  }

  setEclipseState(state: EclipseNpcState): void {
    this.lastState = state;
  }

  update(deltaSeconds: number, elapsedSeconds: number, state?: EclipseNpcState): void;
  update(deltaSeconds: number, state?: EclipseNpcState): void;
  update(
    deltaSeconds: number,
    elapsedOrState: number | EclipseNpcState = this.elapsed + deltaSeconds,
    maybeState?: EclipseNpcState,
  ): void {
    if (this.disposed) return;
    const delta = THREE.MathUtils.clamp(Number.isFinite(deltaSeconds) ? deltaSeconds : 0, 0, 0.1);
    const elapsed = typeof elapsedOrState === 'number' ? elapsedOrState : this.elapsed + delta;
    const state = (typeof elapsedOrState === 'number' ? maybeState : elapsedOrState) ?? this.lastState;
    this.elapsed = elapsed;
    this.lastState = state;

    const obscuration = THREE.MathUtils.clamp(state.obscuration ?? state.coverage ?? 0, 0, 1);
    const phase = (state.phase ?? '').toLowerCase();
    const totality = state.isTotality
      ?? state.isTotal
      ?? state.totality
      ?? (phase.includes('totality') && !phase.includes('post'));
    const sunTarget = this.resolveSunTarget(state);

    for (let index = 0; index < this.actors.length; index += 1) {
      const actor = this.actors[index];
      // Remove the previous frame's procedural reaction before the mixer writes
      // its absolute animated pose. This prevents offsets on untracked bones from
      // compounding frame after frame.
      const isWalking = this.updateLocomotion(actor, delta, obscuration, totality);
      this.restoreReactionBones(actor);
      actor.mixer?.update(delta);
      if (actor.currentAction !== 'jump') this.groundActorToTerrain(actor);
      this.updateFacing(actor, delta, obscuration, totality, sunTarget, isWalking);
      if (!isWalking) this.updateReactionPose(actor, index, obscuration, totality);
      if (actor.cameraProp) actor.cameraProp.visible = obscuration > 0.08 || totality;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const actor of this.actors) actor.mixer?.stopAllAction();
    this.actors.length = 0;
    disposeObjectGraph(this.root);
    this.root.clear();
    this.root.removeFromParent();
    if (this.sourceScene) {
      disposeObjectGraph(this.sourceScene);
      this.sourceScene = null;
    }
    this.clips.clear();
  }

  private async loadCharacters(): Promise<void> {
    const loader = new GLTFLoader();
    const decoderPath = this.options.dracoDecoderPath;
    const draco = decoderPath ? new DRACOLoader() : null;
    if (draco && decoderPath) {
      draco.setDecoderPath(decoderPath);
      draco.setDecoderConfig({ type: 'wasm' });
      loader.setDRACOLoader(draco);
    }
    try {
      const gltf = await loader.loadAsync(this.options.modelUrl);
      if (this.disposed) {
        disposeObjectGraph(gltf.scene);
        return;
      }
      this.sourceScene = gltf.scene;
      this.replaceWithLoadedActors(gltf.scene);
      this.loaded = true;
      this.usingFallback = false;
      await this.loadAnimationClips();
    } catch (error) {
      this.loadError = error;
      this.loaded = false;
      this.usingFallback = true;
      if (this.actors.length === 0 && !this.disposed) this.installFallbackActors();
    } finally {
      draco?.dispose();
    }
  }

  private async loadAnimationClips(): Promise<void> {
    const urls = { ...DEFAULT_ANIMATION_URLS, ...this.options.animationUrls };
    const entries = Object.entries(urls) as Array<[NpcAnimationName, string]>;
    const settled = await Promise.allSettled(
      entries.map(async ([name, url]) => {
        const source = await new FBXLoader().loadAsync(url);
        const sourceClip = source.animations[0];
        if (!sourceClip) {
          disposeObjectGraph(source);
          throw new Error(`NPC animation ${name} contains no clips.`);
        }
        const clip = sourceClip.clone();
        clip.name = name;
        const verticalRootTrack = name === 'walk' ? createVerticalRootTrack(clip) : null;
        // The GLB wrapper already supplies the correct world transform. FBX root tracks carry
        // Blender-axis conversion and would rotate or translate a cloned character twice. Bone
        // bindings also need their periods restored (FBXLoader sanitizes `.R` / `.L` names), and
        // Blender's root pelvis alone needs the Z-up -> Y-up basis correction. Walk keeps only
        // the rig's rebased vertical motion so the planted foot reaches the ground; X/Z remain
        // owned by the authored world route.
        clip.tracks = clip.tracks.filter((track) => !track.name.startsWith('CharacterRig.'));
        if (verticalRootTrack) clip.tracks.push(verticalRootTrack);
        retargetCharacterClip(clip, this.sourceScene);
        if (name === 'walk') rebaseClipToZero(clip);
        clip.resetDuration().optimize();
        disposeObjectGraph(source);
        return [name, clip] as const;
      }),
    );
    if (this.disposed) return;
    for (const result of settled) {
      if (result.status === 'fulfilled') this.clips.set(result.value[0], result.value[1]);
    }
    for (const actor of this.actors) {
      if (!actor.mixer) continue;
      this.bindActions(actor);
      this.setAction(actor, actor.path && actor.travel < 1 ? 'walk' : 'idle', 0.15);
    }
    this.animationsReady = this.clips.size === entries.length
      && this.actors.every((actor) => !actor.mixer || actor.actions.size === entries.length)
      && this.activeActionCount === this.actors.length;
  }

  private replaceWithLoadedActors(source: THREE.Object3D): void {
    for (const actor of this.actors) actor.mixer?.stopAllAction();
    this.actors.length = 0;
    disposeObjectGraph(this.root);
    this.root.clear();
    for (let index = 0; index < this.spawns.length; index += 1) {
      const spawn = this.spawns[index];
      const visual = cloneSkeleton(source);
      visual.name = `${spawn.name}_CharacterBase`;
      this.prepareLoadedVisual(visual, spawn);
      const actor = this.createActor(spawn, visual, new THREE.AnimationMixer(visual));
      this.actors.push(actor);
      this.root.add(actor.root);
    }
  }

  private installFallbackActors(): void {
    if (this.disposed) return;
    for (const actor of this.actors) actor.mixer?.stopAllAction();
    this.actors.length = 0;
    disposeObjectGraph(this.root);
    this.root.clear();
    for (let index = 0; index < this.spawns.length; index += 1) {
      const spawn = this.spawns[index];
      const visual = createFallbackCharacter(spawn);
      const actor = this.createActor(spawn, visual, null);
      this.actors.push(actor);
      this.root.add(actor.root);
    }
  }

  private prepareLoadedVisual(visual: THREE.Object3D, spawn: NpcSpawn): void {
    // CharacterBase is authored facing Blender -Y, which exports as glTF +Z.
    // The actor convention (and its face-mounted props) uses local -Z as forward,
    // so normalize the imported visual exactly once before measuring it.
    visual.rotation.y = Math.PI;
    const bounds = new THREE.Box3().setFromObject(visual);
    const size = bounds.getSize(new THREE.Vector3());
    const scale = spawn.height / Math.max(0.2, size.y);
    const center = bounds.getCenter(new THREE.Vector3());
    visual.scale.setScalar(scale);
    visual.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    visual.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Animated skinned meshes trigger an invalid auto-generated depth program in
      // Chromium's WebGL backend on some GPUs. The crowd still receives the world's
      // contact shadows; keeping the rig out of the sun depth map avoids that driver
      // failure while the nearby authored props remain full shadow casters.
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const recolored = materials.map((source) => {
        const material = source.clone();
        const pbr = material as THREE.MeshStandardMaterial;
        if (pbr.color) {
          if (object.name.includes('LongSleeveShirt')) pbr.color.set(spawn.shirt);
          else if (object.name.includes('Pants')) pbr.color.set(spawn.pants);
          else pbr.color.set(spawn.skin);
        }
        if ('roughness' in pbr) pbr.roughness = object.name.includes('CharacterBase') ? 0.72 : 0.88;
        material.name = `${spawn.name}_${material.name || object.name}`;
        return material;
      });
      mesh.material = Array.isArray(mesh.material) ? recolored : recolored[0];
    });
  }

  private createActor(spawn: NpcSpawn, visual: THREE.Object3D, mixer: THREE.AnimationMixer | null): NpcActor {
    const root = new THREE.Group();
    root.name = `Npc_${spawn.name}`;
    root.position.copy(spawn.position);
    let groundY = samplePicnicTerrainHeight(root.position.x, root.position.z);
    root.position.y = groundY + NPC_GROUND_CLEARANCE;
    root.rotation.y = spawn.rotationY;
    root.userData.npcName = spawn.name;
    root.userData.behavior = spawn.behavior;
    root.add(visual);

    const accessories = this.createAccessories(spawn);
    root.add(accessories.group);
    const path = createNpcPath(spawn);
    if (path) {
      path.getPointAt(0, this.routePosition);
      path.getTangentAt(0, this.routeTangent);
      this.routePosition.y = samplePicnicTerrainHeight(this.routePosition.x, this.routePosition.z);
      root.position.copy(this.routePosition);
      groundY = this.routePosition.y;
      root.position.y += NPC_GROUND_CLEARANCE;
      root.rotation.y = yawFromDirection(this.routeTangent);
    }
    const bones = new Map<string, THREE.Object3D>();
    const restQuaternions = new Map<string, THREE.Quaternion>();
    for (const name of WATCH_BONES) {
      const bone = findObjectByBindingName(visual, name);
      if (!bone) continue;
      bones.set(name, bone);
      restQuaternions.set(name, bone.quaternion.clone());
    }

    const actor: NpcActor = {
      spawn,
      root,
      visual,
      mixer,
      bones,
      restQuaternions,
      cameraProp: accessories.camera,
      actions: new Map(),
      path,
      pathLength: path ? Math.max(0.001, path.getLength()) : 0,
      pathPointCount: path?.points.length ?? 0,
      leftToe: findObjectByBindingName(visual, 'toe.L'),
      rightToe: findObjectByBindingName(visual, 'toe.R'),
      leftToeWorld: new THREE.Vector3(),
      rightToeWorld: new THREE.Vector3(),
      leftSole: collectSoleVertices(root, visual, 'L'),
      rightSole: collectSoleVertices(root, visual, 'R'),
      walkPhase: deterministicPhase(spawn.name),
      currentAction: null,
      travel: 0,
      groundY,
      locomotionSpeed: 0,
    };
    if (mixer) this.bindActions(actor);
    return actor;
  }

  private createAccessories(spawn: NpcSpawn): { group: THREE.Group; camera: THREE.Group | null } {
    const group = new THREE.Group();
    group.name = `${spawn.name}_Accessories`;

    const camera = spawn.behavior === 'photograph' ? createCameraProp(spawn.name) : null;
    if (camera) {
      camera.position.set(0.16, spawn.height - 0.34, -0.33);
      camera.visible = false;
      group.add(camera);
    }
    return { group, camera };
  }

  private bindActions(actor: NpcActor): void {
    if (!actor.mixer) return;
    for (const [name, clip] of this.clips) {
      if (actor.actions.has(name)) continue;
      const action = actor.mixer.clipAction(clip, actor.visual);
      action.enabled = true;
      action.clampWhenFinished = name === 'jump';
      action.setLoop(THREE.LoopRepeat, Infinity);
      if (name === 'walk') action.setEffectiveTimeScale(getWalkTimeScale(actor));
      actor.actions.set(name, action);
    }
  }

  private setAction(actor: NpcActor, name: NpcAnimationName, fadeSeconds = 0.25): void {
    if (actor.currentAction === name) return;
    const next = actor.actions.get(name);
    if (!next) return;
    const previous = actor.currentAction ? actor.actions.get(actor.currentAction) : undefined;
    previous?.fadeOut(fadeSeconds);
    next.reset();
    if (name === 'walk') {
      next.time = actor.walkPhase * next.getClip().duration;
      next.setEffectiveTimeScale(getWalkTimeScale(actor));
    } else {
      next.setEffectiveTimeScale(1);
    }
    next.fadeIn(fadeSeconds).play();
    actor.currentAction = name;
  }

  private updateLocomotion(actor: NpcActor, delta: number, obscuration: number, totality: boolean): boolean {
    const spawn = actor.spawn;
    const routeRemaining = actor.path ? Math.max(0, (1 - actor.travel) * actor.pathLength) : 0;
    const canWalk = Boolean(
      actor.path
      && actor.travel < 1
      && actor.actions.has('walk')
      && obscuration < WALK_UNTIL_OBSCURATION
      && !totality,
    );
    const cruiseSpeed = spawn.walkSpeed ?? WALK_SPEED_METERS_PER_SECOND;
    const brakingSpeed = Math.sqrt(2 * WALK_DECELERATION * routeRemaining);
    const targetSpeed = canWalk ? Math.min(cruiseSpeed, brakingSpeed) : 0;
    const speedStep = (targetSpeed > actor.locomotionSpeed ? WALK_ACCELERATION : WALK_DECELERATION) * delta;
    actor.locomotionSpeed = moveToward(actor.locomotionSpeed, targetSpeed, speedStep);

    if (actor.path && actor.travel < 1 && actor.locomotionSpeed > WALK_STOP_SPEED) {
      const distance = Math.min(routeRemaining, actor.locomotionSpeed * delta);
      actor.travel = Math.min(1, actor.travel + distance / actor.pathLength);
      actor.path.getPointAt(actor.travel, this.routePosition);
      actor.path.getTangentAt(Math.min(actor.travel, 0.999999), this.routeTangent);
      this.routePosition.y = samplePicnicTerrainHeight(this.routePosition.x, this.routePosition.z);
      actor.root.position.copy(this.routePosition);
      actor.groundY = this.routePosition.y;
      actor.root.position.y += NPC_GROUND_CLEARANCE;
      const targetYaw = yawFromDirection(this.routeTangent);
      actor.root.rotation.y = dampAngle(actor.root.rotation.y, targetYaw, 9.5, delta);
      this.setAction(actor, 'walk');
      actor.actions.get('walk')?.setEffectiveTimeScale(getWalkTimeScale(actor));
      if (actor.travel >= 1) {
        actor.locomotionSpeed = 0;
        actor.actions.get('walk')?.setEffectiveTimeScale(0);
        this.setAction(actor, 'idle', 0.16);
        return false;
      }
      return true;
    }

    actor.locomotionSpeed = 0;
    actor.actions.get('walk')?.setEffectiveTimeScale(0);
    if (spawn.behavior === 'excited' && totality) {
      this.setAction(actor, 'jump', 0.12);
      actor.root.position.y = actor.groundY + NPC_GROUND_CLEARANCE + Math.max(0, Math.sin(this.elapsed * 4.8)) * 0.09;
    } else {
      actor.root.position.y = THREE.MathUtils.lerp(
        actor.root.position.y,
        actor.groundY + NPC_GROUND_CLEARANCE,
        1 - Math.exp(-delta * 9),
      );
      this.setAction(actor, 'idle');
    }
    return false;
  }

  private groundActorToTerrain(actor: NpcActor): void {
    if (actor.leftSole.length === 0 && actor.rightSole.length === 0) return;
    actor.root.updateMatrixWorld(true);
    let minimumClearance = Number.POSITIVE_INFINITY;
    const leftCount = actor.leftSole.length;
    const totalCount = leftCount + actor.rightSole.length;
    for (let index = 0; index < totalCount; index += 1) {
      const vertex = index < leftCount ? actor.leftSole[index] : actor.rightSole[index - leftCount];
      vertex.mesh.getVertexPosition(vertex.vertexIndex, vertex.worldPosition).applyMatrix4(vertex.mesh.matrixWorld);
      minimumClearance = Math.min(
        minimumClearance,
        vertex.worldPosition.y - samplePicnicTerrainHeight(vertex.worldPosition.x, vertex.worldPosition.z),
      );
    }
    if (!Number.isFinite(minimumClearance)) return;
    const correction = THREE.MathUtils.clamp(
      NPC_GROUND_CLEARANCE - minimumClearance,
      -MAX_GROUNDING_DROP,
      0.03,
    );
    actor.root.position.y += correction;
  }

  private updateFacing(
    actor: NpcActor,
    delta: number,
    obscuration: number,
    totality: boolean,
    sunTarget: THREE.Vector3,
    isWalking: boolean,
  ): void {
    if (isWalking) return;
    const attention = THREE.MathUtils.smoothstep(obscuration, 0.035, 0.28);
    let targetYaw = actor.spawn.rotationY;
    if (actor.spawn.behavior === 'chat' && attention < 0.5) {
      targetYaw = yawToward(actor.root.position, DEFAULT_SPAWNS[0].position);
    } else if (actor.spawn.behavior === 'wander' && attention < 0.5) {
      return;
    } else if (attention > 0 || totality) {
      targetYaw = yawToward(actor.root.position, sunTarget);
    }
    actor.root.rotation.y = dampAngle(actor.root.rotation.y, targetYaw, 3.1, delta);
  }

  private updateReactionPose(actor: NpcActor, index: number, obscuration: number, totality: boolean): void {
    const watch = totality ? 1 : THREE.MathUtils.smoothstep(obscuration, 0.04, 0.38);
    const spine = actor.bones.get('spine4') ?? actor.bones.get('spine5');
    if (spine) applyBoneOffset(spine, new THREE.Euler(-0.12 * watch, 0, Math.sin(this.elapsed * 0.35 + index) * 0.018));

    if (actor.spawn.behavior === 'point' && watch > 0.05) {
      const shoulder = actor.bones.get('shoulder.R');
      const upper = actor.bones.get('upper_arm.R');
      const forearm = actor.bones.get('forearm.R');
      if (shoulder) applyBoneOffset(shoulder, new THREE.Euler(0, 0, -0.22 * watch));
      if (upper) applyBoneOffset(upper, new THREE.Euler(-1.05 * watch, -0.15, -0.48 * watch));
      if (forearm) applyBoneOffset(forearm, new THREE.Euler(-0.18, 0, -0.12 * watch));
    }

    if (actor.spawn.behavior === 'photograph' && watch > 0.12) {
      const left = actor.bones.get('upper_arm.L');
      const right = actor.bones.get('upper_arm.R');
      const leftForearm = actor.bones.get('forearm.L');
      const rightForearm = actor.bones.get('forearm.R');
      if (left) applyBoneOffset(left, new THREE.Euler(-0.78 * watch, 0, 0.3));
      if (right) applyBoneOffset(right, new THREE.Euler(-0.78 * watch, 0, -0.3));
      if (leftForearm) applyBoneOffset(leftForearm, new THREE.Euler(-0.45 * watch, 0, 0));
      if (rightForearm) applyBoneOffset(rightForearm, new THREE.Euler(-0.45 * watch, 0, 0));
    }

    if (actor.spawn.behavior === 'excited' && totality) {
      const left = actor.bones.get('upper_arm.L');
      const right = actor.bones.get('upper_arm.R');
      const cheer = 0.95 + Math.sin(this.elapsed * 5.2) * 0.08;
      if (left) applyBoneOffset(left, new THREE.Euler(-cheer, 0, 0.62));
      if (right) applyBoneOffset(right, new THREE.Euler(-cheer, 0, -0.62));
    }
  }

  private restoreReactionBones(actor: NpcActor): void {
    for (const [name, rest] of actor.restQuaternions) actor.bones.get(name)?.quaternion.copy(rest);
  }

  private resolveSunTarget(state: EclipseNpcState): THREE.Vector3 {
    if (state.sunWorldPosition) return state.sunWorldPosition;
    if (state.sunDirection) return state.sunDirection.clone().normalize().multiplyScalar(70);
    return this.defaultSunTarget;
  }
}

export function createNpcSystem(parent: THREE.Object3D, options: NpcSystemOptions = {}): NpcSystem {
  return new NpcSystem(parent, options);
}

function isObject3D(value: THREE.Object3D | NpcSystemOptions): value is THREE.Object3D {
  return Boolean((value as THREE.Object3D).isObject3D);
}

function yawToward(from: THREE.Vector3, to: THREE.Vector3): number {
  const x = to.x - from.x;
  const z = to.z - from.z;
  return Math.atan2(-x, -z);
}

function yawFromDirection(direction: THREE.Vector3): number {
  return Math.atan2(-direction.x, -direction.z);
}

function createNpcPath(spawn: NpcSpawn): THREE.CatmullRomCurve3 | null {
  let points: THREE.Vector3[];
  if (spawn.path && spawn.path.length >= 3) {
    points = spawn.path.map((point) => point.clone().setY(0));
  } else if (spawn.routeEnd) {
    points = [spawn.position.clone().setY(0), spawn.routeEnd.clone().setY(0)];
  } else {
    return null;
  }
  return new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
}

function npcGroundPoint(x: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, samplePicnicTerrainHeight(x, z), z);
}

function getNativeWalkSpeed(actor: NpcActor): number {
  return WALK_NATIVE_SPEED_PER_METER_HEIGHT * actor.spawn.height;
}

function getWalkTimeScale(actor: NpcActor): number {
  return THREE.MathUtils.clamp(actor.locomotionSpeed / getNativeWalkSpeed(actor), 0, 1.2);
}

function moveToward(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(target, current + Math.max(0, maxDelta));
  return Math.max(target, current - Math.max(0, maxDelta));
}

function deterministicPhase(name: string): number {
  let hash = 2166136261;
  for (let index = 0; index < name.length; index += 1) {
    hash ^= name.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 997) / 997;
}

function rebaseClipToZero(clip: THREE.AnimationClip): void {
  let firstKeyTime = Number.POSITIVE_INFINITY;
  for (const track of clip.tracks) {
    if (track.times.length > 0) firstKeyTime = Math.min(firstKeyTime, track.times[0]);
  }
  if (!Number.isFinite(firstKeyTime) || firstKeyTime <= 1e-6) return;
  for (const track of clip.tracks) track.shift(-firstKeyTime);
}

function createVerticalRootTrack(clip: THREE.AnimationClip): THREE.VectorKeyframeTrack | null {
  const source = clip.tracks.find(
    (track) => track.name === 'CharacterRig.position' && track.getValueSize() === 3,
  );
  if (!source || source.values.length < 3) return null;

  const firstY = source.values[1];
  const values = new Float32Array(source.values.length);
  for (let offset = 0; offset < values.length; offset += 3) {
    values[offset] = 0;
    values[offset + 1] = source.values[offset + 1] - firstY;
    values[offset + 2] = 0;
  }
  return new THREE.VectorKeyframeTrack(
    'CharacterRig.position',
    source.times.slice(),
    values,
    source.getInterpolation(),
  );
}

function dampAngle(current: number, target: number, lambda: number, delta: number): number {
  const difference = THREE.MathUtils.euclideanModulo(target - current + Math.PI, Math.PI * 2) - Math.PI;
  return current + difference * (1 - Math.exp(-lambda * delta));
}

function applyBoneOffset(bone: THREE.Object3D, euler: THREE.Euler): void {
  bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(euler));
}

function retargetCharacterClip(clip: THREE.AnimationClip, model: THREE.Object3D | null): void {
  if (!model) return;
  const names = new Map<string, string>();
  model.traverse((object) => names.set(normalizeBindingName(object.name), object.name));
  const basisCorrection = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const quaternion = new THREE.Quaternion();

  for (const track of clip.tracks) {
    const propertySeparator = track.name.lastIndexOf('.');
    if (propertySeparator <= 0) continue;
    const rawNodeName = track.name.slice(0, propertySeparator);
    const propertyName = track.name.slice(propertySeparator + 1);
    const nodeName = names.get(normalizeBindingName(rawNodeName)) ?? rawNodeName;
    track.name = `${nodeName}.${propertyName}`;

    if (nodeName !== 'pelvis') continue;
    if (propertyName === 'position') {
      for (let offset = 0; offset < track.values.length; offset += 3) {
        const y = track.values[offset + 1];
        const z = track.values[offset + 2];
        track.values[offset + 1] = z;
        track.values[offset + 2] = -y;
      }
    } else if (propertyName === 'quaternion') {
      for (let offset = 0; offset < track.values.length; offset += 4) {
        quaternion.fromArray(track.values, offset).premultiply(basisCorrection).normalize();
        quaternion.toArray(track.values, offset);
      }
    }
  }
}

function normalizeBindingName(name: string): string {
  return name.replace(/[^A-Za-z0-9_]/g, '');
}

function findObjectByBindingName(root: THREE.Object3D, requestedName: string): THREE.Object3D | null {
  const exact = root.getObjectByName(requestedName);
  if (exact) return exact;
  const normalized = normalizeBindingName(requestedName);
  let match: THREE.Object3D | null = null;
  root.traverse((object) => {
    if (!match && normalizeBindingName(object.name) === normalized) match = object;
  });
  return match;
}

function collectSoleVertices(root: THREE.Object3D, visual: THREE.Object3D, side: 'L' | 'R'): NpcSoleVertex[] {
  root.updateMatrixWorld(true);
  const candidates: Array<NpcSoleVertex & { restY: number }> = [];
  const footName = normalizeBindingName(`foot.${side}`);
  const toeName = normalizeBindingName(`toe.${side}`);
  const skinIndices = new THREE.Vector4();
  const skinWeights = new THREE.Vector4();
  const position = new THREE.Vector3();

  visual.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.name.includes('CharacterBase')) return;
    const geometry = mesh.geometry;
    const positionAttribute = geometry.getAttribute('position');
    const indexAttribute = geometry.getAttribute('skinIndex');
    const weightAttribute = geometry.getAttribute('skinWeight');
    if (!positionAttribute || !indexAttribute || !weightAttribute) return;

    const footBoneIndices = new Set<number>();
    for (let index = 0; index < mesh.skeleton.bones.length; index += 1) {
      const normalized = normalizeBindingName(mesh.skeleton.bones[index].name);
      if (normalized === footName || normalized === toeName) footBoneIndices.add(index);
    }
    if (footBoneIndices.size === 0) return;

    for (let vertexIndex = 0; vertexIndex < positionAttribute.count; vertexIndex += 1) {
      skinIndices.set(
        indexAttribute.getX(vertexIndex),
        indexAttribute.getY(vertexIndex),
        indexAttribute.getZ(vertexIndex),
        indexAttribute.getW(vertexIndex),
      );
      skinWeights.set(
        weightAttribute.getX(vertexIndex),
        weightAttribute.getY(vertexIndex),
        weightAttribute.getZ(vertexIndex),
        weightAttribute.getW(vertexIndex),
      );
      let footWeight = 0;
      for (let component = 0; component < 4; component += 1) {
        if (footBoneIndices.has(skinIndices.getComponent(component))) footWeight += skinWeights.getComponent(component);
      }
      if (footWeight < 0.35) continue;
      mesh.getVertexPosition(vertexIndex, position).applyMatrix4(mesh.matrixWorld);
      candidates.push({
        mesh,
        vertexIndex,
        worldPosition: new THREE.Vector3(),
        restY: position.y,
      });
    }
  });

  candidates.sort((a, b) => a.restY - b.restY);
  const minimumY = candidates[0]?.restY ?? Number.POSITIVE_INFINITY;
  return candidates
    .filter((candidate) => candidate.restY <= minimumY + 0.035)
    .slice(0, 24)
    .map(({ mesh, vertexIndex, worldPosition }) => ({ mesh, vertexIndex, worldPosition }));
}

function readSoleVertices(vertices: readonly NpcSoleVertex[]): readonly Readonly<{ x: number; y: number; z: number }>[] {
  return vertices.map((vertex) => {
    vertex.mesh.getVertexPosition(vertex.vertexIndex, vertex.worldPosition).applyMatrix4(vertex.mesh.matrixWorld);
    return { x: vertex.worldPosition.x, y: vertex.worldPosition.y, z: vertex.worldPosition.z };
  });
}

function createCameraProp(name: string): THREE.Group {
  const camera = new THREE.Group();
  camera.name = `${name}_Camera`;
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: '#23282b', roughness: 0.58, metalness: 0.2 });
  const glassMaterial = new THREE.MeshStandardMaterial({ color: '#263b45', roughness: 0.16, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.16), bodyMaterial);
  body.name = 'CameraBody';
  body.castShadow = true;
  camera.add(body);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.13, 10), glassMaterial);
  lens.name = 'CameraLens';
  lens.rotation.x = Math.PI / 2;
  lens.position.z = -0.13;
  camera.add(lens);
  return camera;
}

function createFallbackCharacter(spawn: NpcSpawn): THREE.Group {
  const character = new THREE.Group();
  character.name = `${spawn.name}_ProceduralFallback`;
  const skin = new THREE.MeshStandardMaterial({ color: spawn.skin, roughness: 0.78, flatShading: true });
  const shirt = new THREE.MeshStandardMaterial({ color: spawn.shirt, roughness: 0.9, flatShading: true });
  const pants = new THREE.MeshStandardMaterial({ color: spawn.pants, roughness: 0.9, flatShading: true });
  const shoe = new THREE.MeshStandardMaterial({ color: '#292827', roughness: 0.84, flatShading: true });

  const body = new THREE.Group();
  body.name = 'FallbackBody';
  body.scale.setScalar(spawn.height / 1.7);
  character.add(body);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.58, 7), shirt);
  torso.name = 'AuthoredTorso';
  torso.position.y = 1.12;
  torso.castShadow = true;
  body.add(torso);
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.23, 0.27), pants);
  pelvis.name = 'AuthoredPelvis';
  pelvis.position.y = 0.78;
  pelvis.castShadow = true;
  body.add(pelvis);

  for (const side of [-1, 1]) {
    addFallbackLimb(body, new THREE.Vector3(side * 0.15, 0.67, 0), new THREE.Vector3(side * 0.16, 0.08, 0.015), 0.105, pants, 'Leg');
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.11, 0.35), shoe);
    foot.name = 'AuthoredShoe';
    foot.position.set(side * 0.16, 0.075, -0.09);
    foot.castShadow = true;
    body.add(foot);
    addFallbackLimb(body, new THREE.Vector3(side * 0.29, 1.31, 0), new THREE.Vector3(side * 0.48, 0.82, -0.02), 0.085, shirt, 'Sleeve');
    const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.095, 1), skin);
    hand.name = 'AuthoredHand';
    hand.position.set(side * 0.49, 0.75, -0.02);
    hand.castShadow = true;
    body.add(hand);
  }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.13, 7), skin);
  neck.name = 'AuthoredNeck';
  neck.position.y = 1.47;
  body.add(neck);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.205, 2), skin);
  head.name = 'AuthoredHead';
  head.scale.set(0.88, 1.08, 0.92);
  head.position.y = 1.64;
  head.castShadow = true;
  body.add(head);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.11, 5), skin);
  nose.name = 'AuthoredNose';
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 1.64, -0.19);
  body.add(nose);
  return character;
}

function addFallbackLimb(
  parent: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  name: string,
): void {
  const delta = end.clone().sub(start);
  const limb = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.83, radius, delta.length(), 6), material);
  limb.name = `Authored${name}`;
  limb.position.copy(start).add(end).multiplyScalar(0.5);
  limb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  limb.castShadow = true;
  parent.add(limb);
}

function disposeObjectGraph(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (!mesh.material) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of list) materials.add(material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) {
    for (const value of Object.values(material as unknown as Record<string, unknown>)) {
      if (value && typeof value === 'object' && (value as THREE.Texture).isTexture) (value as THREE.Texture).dispose();
    }
    material.dispose();
  }
}
