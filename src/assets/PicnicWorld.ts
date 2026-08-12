import * as THREE from 'three';
import { WorldMaterials, createWorldMaterials } from './WorldMaterials';

export type WorldCircularBlocker = {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly id: string;
  readonly enabled?: boolean;
};

export type WorldBoxBlocker = {
  readonly center: THREE.Vector3;
  readonly halfExtents: THREE.Vector3;
  readonly rotationY: number;
  readonly id: string;
};

export type PicnicWorldBounds = {
  readonly halfWidth: number;
  readonly halfDepth: number;
  readonly centerX: number;
  readonly centerZ: number;
};

export type WorldSpawnTransform = {
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly scale: THREE.Vector3;
};

export type PicnicWorldOptions = {
  /** Supply a library when several scene systems should share exactly the same palette. */
  materials?: WorldMaterials;
  /** Applies to the complete authored environment, including spawn transforms and blockers. */
  origin?: THREE.Vector3;
};

type SwayItem = {
  readonly object: THREE.Object3D;
  readonly baseX: number;
  readonly baseZ: number;
  readonly phase: number;
  readonly strength: number;
};

const TABLE_CENTER = new THREE.Vector3(2.2, 0, -1.3);
const DEFAULT_PLAYER_SPAWN = new THREE.Vector3(0.8, 0, 4.55);
const GLASSES_LOCAL_POSITION = new THREE.Vector3(0.62, 0.965, 0.57);

/**
 * Authored low-poly Parque de Bens picnic overlook.
 *
 * This module deliberately owns no sky, sun, Moon, lighting, or eclipse state; those remain
 * composable systems. It only builds physical world art, interaction anchors, and collision data.
 */
export class PicnicWorld {
  readonly root = new THREE.Group();
  readonly group = this.root;
  readonly materials: WorldMaterials;
  readonly blockers: WorldCircularBlocker[] = [];
  readonly boxBlockers: WorldBoxBlocker[] = [];
  readonly glassesAnchor = new THREE.Group();
  readonly tabletopGlassesAnchor = this.glassesAnchor;
  readonly glassesSpawn: WorldSpawnTransform;
  readonly playerSpawn: THREE.Vector3;
  readonly initialYaw: number;
  readonly bounds: PicnicWorldBounds;

  private readonly ownsMaterials: boolean;
  private readonly swaying: SwayItem[] = [];
  private readonly seaGlints: THREE.Object3D[] = [];
  private readonly gulls: THREE.Group[] = [];
  private disposed = false;

  constructor(options: PicnicWorldOptions = {}) {
    const origin = options.origin ?? new THREE.Vector3();
    this.materials = options.materials ?? createWorldMaterials();
    this.ownsMaterials = options.materials === undefined;
    this.bounds = {
      halfWidth: 32,
      halfDepth: 24,
      centerX: origin.x,
      centerZ: origin.z,
    };
    this.root.name = 'ParqueDeBensPicnicWorld';
    this.root.userData.kind = 'picnic-world';
    this.root.userData.location = 'Parque de Bens, A Coruña, Spain';

    this.createTerrain();
    this.createAtlantic();
    this.createParkPath();
    this.createPicnicTable();
    this.createPicnicClusters();
    this.createTreeLine();
    this.createOverlook();
    this.createCoastAndCity();
    this.createGroundDetails();

    this.root.position.copy(origin);
    this.playerSpawn = DEFAULT_PLAYER_SPAWN.clone().add(origin);
    const lookTarget = TABLE_CENTER.clone().add(new THREE.Vector3(0.45, 0, 0.25)).add(origin);
    const direction = lookTarget.sub(this.playerSpawn);
    this.initialYaw = Math.atan2(-direction.x, -direction.z);

    this.root.updateMatrixWorld(true);
    this.glassesSpawn = this.getGlassesSpawnTransform();
    this.offsetBlockers(origin);
    this.root.userData.collisionBlockers = this.blockers;
    this.root.userData.boxBlockers = this.boxBlockers;
    this.root.userData.playerSpawn = this.playerSpawn;
    this.root.userData.glassesAnchor = this.glassesAnchor;
  }

  getGlassesSpawnTransform(target?: WorldSpawnTransform): WorldSpawnTransform {
    this.glassesAnchor.updateWorldMatrix(true, false);
    const result = target ?? {
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      scale: new THREE.Vector3(),
    };
    this.glassesAnchor.getWorldPosition(result.position);
    this.glassesAnchor.getWorldQuaternion(result.quaternion);
    this.glassesAnchor.getWorldScale(result.scale);
    return result;
  }

  /** Adds quiet wind and sea motion without coupling the world to eclipse timing. */
  update(elapsedSeconds: number): void {
    if (this.disposed) return;
    for (const item of this.swaying) {
      item.object.rotation.x = item.baseX + Math.sin(elapsedSeconds * 0.72 + item.phase) * item.strength * 0.35;
      item.object.rotation.z = item.baseZ + Math.sin(elapsedSeconds * 0.93 + item.phase) * item.strength;
    }
    for (let index = 0; index < this.seaGlints.length; index += 1) {
      const glint = this.seaGlints[index];
      glint.position.x = Math.sin(elapsedSeconds * 0.11 + index * 1.7) * (6 + index * 1.8);
      glint.scale.x = 0.82 + Math.sin(elapsedSeconds * 0.38 + index) * 0.18;
    }
    for (let index = 0; index < this.gulls.length; index += 1) {
      const gull = this.gulls[index];
      const angle = elapsedSeconds * (0.055 + index * 0.006) + index * 2.1;
      gull.position.set(-15 + Math.cos(angle) * (10 + index * 3), 7.5 + index + Math.sin(angle * 2) * 0.35, -31 + Math.sin(angle) * 5);
      gull.rotation.y = -angle;
      const flap = Math.sin(elapsedSeconds * 2.2 + index) * 0.12;
      gull.children[0]?.rotation.set(0, 0, 0.26 + flap);
      gull.children[1]?.rotation.set(0, Math.PI, -0.26 - flap);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.root.removeFromParent();
    const geometries = new Set<THREE.BufferGeometry>();
    this.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
    });
    for (const geometry of geometries) geometry.dispose();
    if (this.ownsMaterials) this.materials.dispose();
    this.swaying.length = 0;
    this.seaGlints.length = 0;
    this.gulls.length = 0;
  }

  private createTerrain(): void {
    const layer = new THREE.Group();
    layer.name = 'PlayLayer_RollingPark';
    layer.userData.layer = 'play';

    const geometry = new THREE.PlaneGeometry(66, 50, 26, 20);
    geometry.rotateX(-Math.PI / 2);
    const positions = geometry.getAttribute('position');
    const colors: number[] = [];
    const shade = new THREE.Color();
    for (let index = 0; index < positions.count; index += 1) {
      const x = positions.getX(index);
      const z = positions.getZ(index);
      const y = terrainHeight(x, z);
      positions.setY(index, y);
      const noise = hash2d(x * 0.37, z * 0.41);
      shade.set(noise > 0.66 ? '#718e5b' : noise < 0.23 ? '#526e49' : '#638153');
      shade.offsetHSL(0, 0, y * 0.025);
      colors.push(shade.r, shade.g, shade.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    const ground = new THREE.Mesh(geometry, this.materials.grass);
    ground.name = 'RollingGrassTerrain';
    ground.receiveShadow = true;
    ground.userData.collision = 'walkable-ground';
    layer.add(ground);

    const coastalEarth = new THREE.Mesh(
      new THREE.BoxGeometry(65, 1.9, 5.5, 12, 2, 2),
      this.materials.earth,
    );
    coastalEarth.name = 'CoastalEarthCut';
    coastalEarth.position.set(0, -1.05, -18.8);
    coastalEarth.rotation.x = -0.05;
    coastalEarth.receiveShadow = true;
    layer.add(coastalEarth);
    this.root.add(layer);
  }

  private createAtlantic(): void {
    const layer = new THREE.Group();
    layer.name = 'FarLayer_Atlantic';
    layer.userData.layer = 'far';

    const sea = new THREE.Mesh(new THREE.PlaneGeometry(150, 100, 8, 8), this.materials.ocean);
    sea.name = 'AtlanticOcean';
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -1.64, -67);
    sea.receiveShadow = false;
    sea.renderOrder = -2;
    layer.add(sea);

    const glintGeometry = new THREE.PlaneGeometry(10, 0.045);
    for (let index = 0; index < 7; index += 1) {
      const glint = new THREE.Mesh(glintGeometry, this.materials.oceanLight);
      glint.name = `AtlanticGlint_${index}`;
      glint.rotation.x = -Math.PI / 2;
      glint.position.set(0, -1.61 + index * 0.001, -28 - index * 6.1);
      glint.scale.set(0.8 + index * 0.22, 1, 1);
      layer.add(glint);
      this.seaGlints.push(glint);
    }
    this.root.add(layer);
  }

  private createParkPath(): void {
    const layer = new THREE.Group();
    layer.name = 'PlayLayer_ParkPath';
    layer.userData.layer = 'play';
    const curve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-34, 0, 13),
        new THREE.Vector3(-22, 0, 11.4),
        new THREE.Vector3(-10, 0, 8.5),
        new THREE.Vector3(1, 0, 7.6),
        new THREE.Vector3(13, 0, 5.4),
        new THREE.Vector3(25, 0, 0.8),
        new THREE.Vector3(34, 0, -3.4),
      ],
      false,
      'catmullrom',
      0.22,
    );
    const path = new THREE.Mesh(createRibbonGeometry(curve, 2.35, 46), this.materials.path);
    path.name = 'GraniteWalkingPath';
    path.receiveShadow = true;
    layer.add(path);

    for (const side of [-1, 1]) {
      const edgeCurve = new THREE.CatmullRomCurve3(
        curve.getPoints(32).map((point, index, points) => {
          const before = points[Math.max(0, index - 1)];
          const after = points[Math.min(points.length - 1, index + 1)];
          const tangent = after.clone().sub(before).normalize();
          return point.clone().add(new THREE.Vector3(-tangent.z, 0, tangent.x).multiplyScalar(side * 1.25)).setY(0.045);
        }),
      );
      const edge = new THREE.Mesh(
        new THREE.TubeGeometry(edgeCurve, 48, 0.055, 5, false),
        this.materials.pathEdge,
      );
      edge.name = `PathCurb_${side < 0 ? 'South' : 'North'}`;
      edge.receiveShadow = true;
      layer.add(edge);
    }
    this.root.add(layer);
  }

  private createPicnicTable(): void {
    const table = new THREE.Group();
    table.name = 'HeroProp_PicnicTable';
    table.position.copy(TABLE_CENTER);
    table.userData.layer = 'play';
    table.userData.interactionAnchor = 'eclipse-glasses';

    const plankGeometry = new THREE.BoxGeometry(4.25, 0.14, 0.31, 4, 1, 1);
    for (let index = 0; index < 6; index += 1) {
      const plank = new THREE.Mesh(plankGeometry, this.materials.wood);
      plank.name = `TabletopPlank_${index + 1}`;
      plank.position.set(0, 0.84 + (index % 2) * 0.006, (index - 2.5) * 0.315);
      plank.castShadow = true;
      plank.receiveShadow = true;
      table.add(plank);
    }

    const benchGeometry = new THREE.BoxGeometry(4.15, 0.15, 0.47, 4, 1, 1);
    for (const side of [-1, 1]) {
      const bench = new THREE.Mesh(benchGeometry, this.materials.wood);
      bench.name = `Bench_${side < 0 ? 'OceanSide' : 'ParkSide'}`;
      bench.position.set(0, 0.47, side * 1.08);
      bench.castShadow = true;
      bench.receiveShadow = true;
      table.add(bench);
    }

    for (const x of [-1.48, 1.48]) {
      addBeam(table, new THREE.Vector3(x, 0.05, -0.8), new THREE.Vector3(x, 0.79, -0.36), 0.16, this.materials.woodDark, `Leg_${x}_A`);
      addBeam(table, new THREE.Vector3(x, 0.05, 0.8), new THREE.Vector3(x, 0.79, 0.36), 0.16, this.materials.woodDark, `Leg_${x}_B`);
      addBeam(table, new THREE.Vector3(x, 0.42, -1.14), new THREE.Vector3(x, 0.42, 1.14), 0.1, this.materials.woodDark, `BenchBrace_${x}`);
    }
    addBeam(table, new THREE.Vector3(-1.64, 0.26, 0), new THREE.Vector3(1.64, 0.26, 0), 0.12, this.materials.woodDark, 'LongitudinalBrace');

    const boltGeometry = new THREE.CylinderGeometry(0.045, 0.045, 0.018, 8);
    for (const x of [-1.45, 1.45]) {
      for (const z of [-1.08, -0.62, 0.62, 1.08]) {
        const bolt = new THREE.Mesh(boltGeometry, this.materials.metalDark);
        bolt.name = 'TableBolt';
        bolt.position.set(x, z === -0.62 || z === 0.62 ? 0.925 : 0.56, z);
        bolt.castShadow = true;
        table.add(bolt);
      }
    }

    this.glassesAnchor.name = 'TabletopEclipseGlassesAnchor';
    this.glassesAnchor.position.copy(GLASSES_LOCAL_POSITION);
    this.glassesAnchor.rotation.set(0.025, -0.22, -0.035);
    this.glassesAnchor.userData.kind = 'glasses-spawn';
    this.glassesAnchor.userData.recommendedInteractionDistance = 2.05;
    table.add(this.glassesAnchor);

    this.createTableFood(table);
    this.root.add(table);
    this.blockers.push({ x: TABLE_CENTER.x, z: TABLE_CENTER.z, radius: 2.28, id: 'picnic-table' });
    this.boxBlockers.push({
      center: TABLE_CENTER.clone().setY(0.5),
      halfExtents: new THREE.Vector3(2.28, 0.58, 1.32),
      rotationY: 0,
      id: 'picnic-table-box',
    });
  }

  private createTableFood(table: THREE.Group): void {
    const food = new THREE.Group();
    food.name = 'TabletopPicnicFood';

    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.035, 20), this.materials.ceramic);
    plate.name = 'EnamelPlate';
    plate.position.set(-0.82, 0.945, -0.26);
    food.add(plate);
    const sandwichBread = new THREE.BoxGeometry(0.44, 0.09, 0.35);
    for (const [y, material] of [[1.005, this.materials.bread], [1.065, this.materials.cheese], [1.12, this.materials.bread]] as const) {
      const layer = new THREE.Mesh(sandwichBread, material);
      layer.name = 'SandwichLayer';
      layer.position.set(-0.82, y, -0.26);
      layer.rotation.y = 0.16;
      layer.castShadow = true;
      food.add(layer);
    }

    const bottleProfile = [
      new THREE.Vector2(0.11, 0),
      new THREE.Vector2(0.13, 0.08),
      new THREE.Vector2(0.13, 0.48),
      new THREE.Vector2(0.075, 0.58),
      new THREE.Vector2(0.06, 0.7),
    ];
    const bottle = new THREE.Mesh(new THREE.LatheGeometry(bottleProfile, 12), this.materials.glass);
    bottle.name = 'WaterBottle';
    bottle.position.set(-0.15, 0.94, -0.48);
    bottle.scale.setScalar(0.48);
    bottle.castShadow = true;
    food.add(bottle);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.07, 10), this.materials.fabricBlue);
    cap.name = 'BottleCap';
    cap.position.set(-0.15, 1.295, -0.48);
    cap.scale.setScalar(0.64);
    food.add(cap);

    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.22, 12), this.materials.ceramic);
    cup.name = 'PicnicCup';
    cup.position.set(1.24, 1.055, 0.25);
    cup.castShadow = true;
    food.add(cup);
    table.add(food);
  }

  private createPicnicClusters(): void {
    const near = new THREE.Group();
    near.name = 'NearLayer_PicnicClusters';
    near.userData.layer = 'near';

    near.add(this.createBlanket(new THREE.Vector3(-6.1, 0.03, 1.1), -0.09, this.materials.blanketCoral, 'FamilyBlanket'));
    near.add(this.createBlanket(new THREE.Vector3(7.2, 0.03, 3.15), 0.18, this.materials.blanketCream, 'FriendsBlanket'));
    near.add(this.createBasket(new THREE.Vector3(-6.7, 0.16, 0.65), -0.35));
    near.add(this.createCooler(new THREE.Vector3(6.55, 0, 0.15), 0.12));
    near.add(this.createFoldingChair(new THREE.Vector3(-1.95, 0, -3.65), 0.32, this.materials.fabricBlue, 'BlueFoldingChair'));
    near.add(this.createFoldingChair(new THREE.Vector3(5.75, 0, -3.8), -0.35, this.materials.fabricRed, 'RedFoldingChair'));

    const blanketFood = new THREE.Group();
    blanketFood.name = 'BlanketFoodProps';
    for (let index = 0; index < 5; index += 1) {
      const apple = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.14 + (index % 2) * 0.015, 1),
        index % 3 === 0 ? this.materials.fruitGreen : this.materials.fruitRed,
      );
      apple.name = 'PicnicApple';
      apple.position.set(-5.25 + index * 0.25, 0.23, 1.15 + Math.sin(index * 2.1) * 0.2);
      apple.castShadow = true;
      blanketFood.add(apple);
    }
    const bread = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.58, 3, 7), this.materials.bread);
    bread.name = 'BreadLoaf';
    bread.rotation.z = Math.PI / 2;
    bread.position.set(-5.65, 0.27, 1.9);
    bread.castShadow = true;
    blanketFood.add(bread);
    near.add(blanketFood);

    this.root.add(near);
    this.blockers.push({ x: 6.55, z: 0.15, radius: 0.72, id: 'cooler' });
    this.blockers.push({ x: -6.7, z: 0.65, radius: 0.52, id: 'picnic-basket' });
  }

  private createBlanket(position: THREE.Vector3, rotationY: number, material: THREE.Material, name: string): THREE.Group {
    const blanket = new THREE.Group();
    blanket.name = name;
    blanket.position.copy(position);
    blanket.rotation.y = rotationY;
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.045, 2.65, 9, 1, 7), material);
    cloth.name = `${name}_Cloth`;
    cloth.receiveShadow = true;
    blanket.add(cloth);
    const tasselGeometry = new THREE.BoxGeometry(0.022, 0.018, 0.22);
    for (let index = 0; index < 10; index += 1) {
      for (const side of [-1, 1]) {
        const tassel = new THREE.Mesh(tasselGeometry, material);
        tassel.name = 'BlanketTassel';
        tassel.position.set(-1.58 + index * 0.35, -0.01, side * 1.41);
        tassel.rotation.y = (index % 2 ? 0.08 : -0.08) * side;
        blanket.add(tassel);
      }
    }
    return blanket;
  }

  private createBasket(position: THREE.Vector3, rotationY: number): THREE.Group {
    const basket = new THREE.Group();
    basket.name = 'WovenPicnicBasket';
    basket.position.copy(position);
    basket.rotation.y = rotationY;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.5, 0.58, 3, 2, 2), this.materials.wicker);
    body.name = 'BasketBody';
    body.position.y = 0.25;
    body.castShadow = true;
    body.receiveShadow = true;
    basket.add(body);
    for (let index = 0; index < 4; index += 1) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.035, 0.61), this.materials.woodDark);
      band.name = 'BasketWeaveBand';
      band.position.y = 0.1 + index * 0.12;
      basket.add(band);
    }
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.36, 0.47, 0),
      new THREE.Vector3(-0.3, 0.88, 0),
      new THREE.Vector3(0, 1.02, 0),
      new THREE.Vector3(0.3, 0.88, 0),
      new THREE.Vector3(0.36, 0.47, 0),
    ]);
    const handle = new THREE.Mesh(new THREE.TubeGeometry(handleCurve, 20, 0.035, 6, false), this.materials.woodDark);
    handle.name = 'BasketHandle';
    handle.castShadow = true;
    basket.add(handle);
    return basket;
  }

  private createCooler(position: THREE.Vector3, rotationY: number): THREE.Group {
    const cooler = new THREE.Group();
    cooler.name = 'TealPicnicCooler';
    cooler.position.copy(position);
    cooler.rotation.y = rotationY;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.75, 0.78, 2, 2, 2), this.materials.cooler);
    body.name = 'CoolerBody';
    body.position.y = 0.39;
    body.castShadow = true;
    body.receiveShadow = true;
    cooler.add(body);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.16, 0.86, 2, 1, 2), this.materials.coolerLid);
    lid.name = 'CoolerLid';
    lid.position.y = 0.84;
    lid.castShadow = true;
    cooler.add(lid);
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.5, 0.58, 0),
      new THREE.Vector3(-0.5, 1.03, 0),
      new THREE.Vector3(0.5, 1.03, 0),
      new THREE.Vector3(0.5, 0.58, 0),
    ]);
    const handle = new THREE.Mesh(new THREE.TubeGeometry(handleCurve, 16, 0.035, 6, false), this.materials.metalDark);
    handle.name = 'CoolerHandle';
    cooler.add(handle);
    return cooler;
  }

  private createFoldingChair(
    position: THREE.Vector3,
    rotationY: number,
    fabric: THREE.Material,
    name: string,
  ): THREE.Group {
    const chair = new THREE.Group();
    chair.name = name;
    chair.position.copy(position);
    chair.rotation.y = rotationY;
    addBeam(chair, new THREE.Vector3(-0.38, 0.02, -0.33), new THREE.Vector3(-0.32, 0.9, 0.25), 0.045, this.materials.metal, 'ChairFrameLeftA');
    addBeam(chair, new THREE.Vector3(0.38, 0.02, -0.33), new THREE.Vector3(0.32, 0.9, 0.25), 0.045, this.materials.metal, 'ChairFrameRightA');
    addBeam(chair, new THREE.Vector3(-0.38, 0.02, 0.34), new THREE.Vector3(-0.32, 0.88, -0.24), 0.045, this.materials.metal, 'ChairFrameLeftB');
    addBeam(chair, new THREE.Vector3(0.38, 0.02, 0.34), new THREE.Vector3(0.32, 0.88, -0.24), 0.045, this.materials.metal, 'ChairFrameRightB');
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.77, 0.045, 0.7), fabric);
    seat.name = 'ChairFabricSeat';
    seat.position.set(0, 0.53, 0);
    seat.rotation.x = 0.09;
    seat.castShadow = true;
    chair.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.75, 0.045), fabric);
    back.name = 'ChairFabricBack';
    back.position.set(0, 1.0, 0.28);
    back.rotation.x = -0.2;
    back.castShadow = true;
    chair.add(back);
    return chair;
  }

  private createTreeLine(): void {
    const layer = new THREE.Group();
    layer.name = 'MidLayer_WindShapedTrees';
    layer.userData.layer = 'mid';
    const crownGeometry = new THREE.IcosahedronGeometry(1, 1);
    const treePositions: Array<[number, number, number, number]> = [
      [-18, 7, 1.15, 0.25],
      [-14, -7, 1.05, -0.2],
      [-10.5, 12, 0.88, 0.2],
      [-23, -4, 1.2, -0.08],
      [17, 9, 1.06, 0.18],
      [21.5, 3, 1.18, -0.1],
      [25, -7, 0.92, 0.2],
      [12, -10.5, 0.86, -0.16],
      [-27, 9, 0.9, 0.12],
    ];
    treePositions.forEach(([x, z, scale, lean], index) => {
      const tree = this.createWindTree(crownGeometry, new THREE.Vector3(x, terrainHeight(x, z), z), scale, lean, index);
      layer.add(tree);
      this.blockers.push({ x, z, radius: 0.58 * scale, id: `tree-${index + 1}` });
    });
    this.root.add(layer);
  }

  private createWindTree(
    crownGeometry: THREE.BufferGeometry,
    position: THREE.Vector3,
    scale: number,
    lean: number,
    index: number,
  ): THREE.Group {
    const tree = new THREE.Group();
    tree.name = `AtlanticWindTree_${index + 1}`;
    tree.position.copy(position);
    tree.scale.setScalar(scale);
    const trunkBase = new THREE.Vector3(0, 0, 0);
    const trunkMid = new THREE.Vector3(lean * 1.8, 2.25, 0.08);
    const trunkTop = new THREE.Vector3(lean * 3.4, 4.4, -0.08);
    addTaperedBranch(tree, trunkBase, trunkMid, 0.32, 0.22, this.materials.trunk, 'BentTrunkLower');
    addTaperedBranch(tree, trunkMid, trunkTop, 0.23, 0.13, this.materials.trunk, 'BentTrunkUpper');
    addTaperedBranch(tree, trunkMid.clone().add(new THREE.Vector3(0, 0.55, 0)), trunkTop.clone().add(new THREE.Vector3(1.15, -0.15, 0.42)), 0.15, 0.07, this.materials.trunk, 'WindBranch');

    const crown = new THREE.Group();
    crown.name = 'TreeCrown';
    crown.position.copy(trunkTop).add(new THREE.Vector3(0.55, 0.1, 0));
    const clumps: Array<[number, number, number, number, number]> = [
      [-0.45, 0.1, 0, 1.05, 0.82],
      [0.55, 0.34, 0.1, 1.28, 0.88],
      [1.55, 0.18, -0.14, 1.2, 0.75],
      [2.35, -0.05, 0.22, 0.9, 0.62],
      [0.9, -0.4, 0.38, 1.05, 0.65],
    ];
    clumps.forEach(([x, y, z, width, height], clumpIndex) => {
      const mesh = new THREE.Mesh(
        crownGeometry,
        clumpIndex % 3 === 0 ? this.materials.leafDark : clumpIndex % 2 === 0 ? this.materials.leafLight : this.materials.leaf,
      );
      mesh.name = 'FacetedLeafMass';
      mesh.position.set(x, y, z);
      mesh.scale.set(width, height, 0.72 + clumpIndex * 0.035);
      mesh.rotation.set(clumpIndex * 0.17, clumpIndex * 0.51, clumpIndex * 0.11);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      crown.add(mesh);
    });
    tree.add(crown);
    this.swaying.push({ object: crown, baseX: 0, baseZ: 0, phase: index * 0.73, strength: 0.018 });
    return tree;
  }

  private createOverlook(): void {
    const layer = new THREE.Group();
    layer.name = 'MidLayer_AtlanticOverlookRail';
    layer.userData.layer = 'mid';
    const railZ = -15.2;
    const postGeometry = new THREE.BoxGeometry(0.14, 1.18, 0.14);
    const posts = new THREE.InstancedMesh(postGeometry, this.materials.railPaint, 25);
    posts.name = 'OverlookRailPosts';
    // Keep the thin instanced rail posts out of the depth pass. Their repeated
    // silhouette is already grounded by the horizontal rails, while some WebGL
    // drivers reject Three's instanced depth shader for this mesh.
    posts.castShadow = false;
    posts.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let index = 0; index < 25; index += 1) {
      const x = -24 + index * 2;
      dummy.position.set(x, 0.6 + terrainHeight(x, railZ), railZ);
      dummy.updateMatrix();
      posts.setMatrixAt(index, dummy.matrix);
      this.blockers.push({ x, z: railZ, radius: 1.02, id: `overlook-rail-${index + 1}` });
    }
    posts.instanceMatrix.needsUpdate = true;
    layer.add(posts);

    for (const y of [0.45, 1.02]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(49, 0.12, 0.13), this.materials.railPaint);
      rail.name = `OverlookHorizontalRail_${y}`;
      rail.position.set(0, y - 0.12, railZ);
      rail.castShadow = true;
      rail.receiveShadow = true;
      layer.add(rail);
    }
    this.boxBlockers.push({
      center: new THREE.Vector3(0, 0.62, railZ),
      halfExtents: new THREE.Vector3(24.5, 0.62, 0.16),
      rotationY: 0,
      id: 'overlook-rail-box',
    });

    const signPost = new THREE.Group();
    signPost.name = 'ParqueDeBensViewpointSign';
    signPost.position.set(-9.5, 0, -13.9);
    addBeam(signPost, new THREE.Vector3(-0.65, 0, 0), new THREE.Vector3(-0.65, 1.05, 0), 0.08, this.materials.metalDark, 'SignPostLeft');
    addBeam(signPost, new THREE.Vector3(0.65, 0, 0), new THREE.Vector3(0.65, 1.05, 0), 0.08, this.materials.metalDark, 'SignPostRight');
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.64, 0.08), this.materials.fabricBlue);
    panel.name = 'ViewpointSignPanel';
    panel.position.y = 1.08;
    panel.rotation.x = -0.18;
    panel.castShadow = true;
    signPost.add(panel);
    layer.add(signPost);

    this.root.add(layer);
  }

  private createCoastAndCity(): void {
    const far = new THREE.Group();
    far.name = 'FarLayer_ACorunaCoast';
    far.userData.layer = 'far';
    const cliffGeometry = new THREE.IcosahedronGeometry(1, 1);
    for (let index = 0; index < 16; index += 1) {
      const cliff = new THREE.Mesh(cliffGeometry, index % 3 === 0 ? this.materials.stone : this.materials.cliff);
      cliff.name = 'DistantCoastalRock';
      cliff.position.set(-48 + index * 2.9, -0.8 + Math.sin(index) * 0.25, -46 - Math.sin(index * 0.7) * 4);
      cliff.scale.set(2.3 + (index % 4) * 0.55, 1.2 + (index % 3) * 0.5, 4.1);
      cliff.rotation.set(index * 0.08, index * 0.35, 0);
      far.add(cliff);
    }

    const buildingGeometry = new THREE.BoxGeometry(1, 1, 1);
    const buildings = new THREE.InstancedMesh(buildingGeometry, this.materials.city, 38);
    buildings.name = 'DistantACorunaBuildings';
    const dummy = new THREE.Object3D();
    for (let index = 0; index < 38; index += 1) {
      const row = index % 3;
      const x = -50 + index * 1.12;
      const height = 0.75 + (index * 7 % 9) * 0.19;
      dummy.position.set(x, 0.2 + height * 0.5 + row * 0.13, -48 - row * 1.7);
      dummy.scale.set(0.7 + (index % 4) * 0.14, height, 0.8 + row * 0.18);
      dummy.rotation.y = Math.sin(index * 1.7) * 0.08;
      dummy.updateMatrix();
      buildings.setMatrixAt(index, dummy.matrix);
    }
    buildings.instanceMatrix.needsUpdate = true;
    far.add(buildings);

    const lighthouse = new THREE.Group();
    lighthouse.name = 'DistantTowerOfHerculesSilhouette';
    lighthouse.position.set(-30, 0.1, -47.4);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.82, 4.6, 7), this.materials.stoneLight);
    tower.name = 'TowerOfHercules';
    tower.position.y = 2.3;
    lighthouse.add(tower);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.62, 0.34, 8), this.materials.roof);
    cap.name = 'LighthouseCap';
    cap.position.y = 4.72;
    lighthouse.add(cap);
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.45, 8), this.materials.glass);
    lantern.name = 'LighthouseLantern';
    lantern.position.y = 5.08;
    lighthouse.add(lantern);
    far.add(lighthouse);

    for (let index = 0; index < 3; index += 1) {
      const gull = this.createGull();
      gull.name = `AtlanticGull_${index + 1}`;
      gull.scale.setScalar(0.75 + index * 0.18);
      far.add(gull);
      this.gulls.push(gull);
    }
    this.root.add(far);
  }

  private createGull(): THREE.Group {
    const gull = new THREE.Group();
    const wingGeometry = new THREE.ConeGeometry(0.13, 1.05, 3, 1, true);
    wingGeometry.rotateZ(-Math.PI / 2);
    wingGeometry.translate(0.48, 0, 0);
    const left = new THREE.Mesh(wingGeometry, this.materials.paper);
    left.name = 'GullWingLeft';
    left.rotation.z = 0.26;
    gull.add(left);
    const right = new THREE.Mesh(wingGeometry, this.materials.paper);
    right.name = 'GullWingRight';
    right.rotation.y = Math.PI;
    right.rotation.z = -0.26;
    gull.add(right);
    return gull;
  }

  private createGroundDetails(): void {
    const near = new THREE.Group();
    near.name = 'NearLayer_GrassAndRocks';
    near.userData.layer = 'near';
    const random = mulberry32(8262026);
    const tuftGeometry = new THREE.ConeGeometry(0.095, 0.46, 3);
    tuftGeometry.translate(0, 0.23, 0);
    const tufts = new THREE.InstancedMesh(tuftGeometry, this.materials.grassHighlight, 135);
    tufts.name = 'MeadowGrassTufts';
    tufts.castShadow = false;
    tufts.receiveShadow = true;
    const dummy = new THREE.Object3D();
    let placed = 0;
    while (placed < 135) {
      const x = random() * 60 - 30;
      const z = random() * 38 - 13;
      if (Math.abs(x - TABLE_CENTER.x) < 5.5 && Math.abs(z - TABLE_CENTER.z) < 5.2) continue;
      if (Math.abs(z - 7.5) < 2.5) continue;
      dummy.position.set(x, terrainHeight(x, z), z);
      dummy.rotation.set(0, random() * Math.PI, (random() - 0.5) * 0.2);
      const scale = 0.65 + random() * 0.7;
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      tufts.setMatrixAt(placed, dummy.matrix);
      placed += 1;
    }
    tufts.instanceMatrix.needsUpdate = true;
    near.add(tufts);

    const rockGeometry = new THREE.DodecahedronGeometry(1, 0);
    const rockPositions: Array<[number, number, number, number]> = [
      [-16, -11.7, 1.25, 0.4],
      [-19, -10.8, 0.8, -0.2],
      [16.8, -12, 1.05, 0.1],
      [20, -10.8, 0.72, 0.6],
      [-27, 2.3, 0.9, -0.35],
      [27, 4.8, 0.74, 0.2],
    ];
    rockPositions.forEach(([x, z, scale, rotation], index) => {
      const rock = new THREE.Mesh(rockGeometry, index % 2 ? this.materials.stoneLight : this.materials.stone);
      rock.name = `ParkRock_${index + 1}`;
      rock.position.set(x, terrainHeight(x, z) + scale * 0.35, z);
      rock.scale.set(scale, scale * 0.58, scale * 0.8);
      rock.rotation.set(index * 0.21, rotation, index * 0.13);
      rock.castShadow = true;
      rock.receiveShadow = true;
      near.add(rock);
      this.blockers.push({ x, z, radius: scale * 0.62, id: `park-rock-${index + 1}` });
    });
    this.root.add(near);
  }

  private offsetBlockers(origin: THREE.Vector3): void {
    if (origin.x === 0 && origin.z === 0 && origin.y === 0) return;
    for (let index = 0; index < this.blockers.length; index += 1) {
      const blocker = this.blockers[index];
      this.blockers[index] = { ...blocker, x: blocker.x + origin.x, z: blocker.z + origin.z };
    }
    for (const blocker of this.boxBlockers) blocker.center.add(origin);
  }
}

export type PicnicWorldResult = PicnicWorld;

export function createPicnicWorld(options: PicnicWorldOptions = {}): PicnicWorld {
  return new PicnicWorld(options);
}

function terrainHeight(x: number, z: number): number {
  const central = THREE.MathUtils.smoothstep(Math.max(Math.abs(x) - 11, Math.abs(z) - 8), 0, 17);
  const roll = (Math.sin(x * 0.19) * 0.22 + Math.cos(z * 0.23 + x * 0.07) * 0.18) * central;
  const coastalDrop = z < -12 ? -Math.min(1.25, (Math.abs(z + 12) / 7) ** 1.35) : 0;
  return roll + coastalDrop;
}

/** Shares the authored ground profile with systems that place world-space actors. */
export function samplePicnicTerrainHeight(x: number, z: number): number {
  return terrainHeight(x, z);
}

function hash2d(x: number, z: number): number {
  const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

function createRibbonGeometry(curve: THREE.Curve<THREE.Vector3>, width: number, segments: number): THREE.BufferGeometry {
  const vertices: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const warm = new THREE.Color('#aaa69b');
  const cool = new THREE.Color('#949994');
  const points = curve.getPoints(segments);
  for (let index = 0; index <= segments; index += 1) {
    const point = points[index];
    const before = points[Math.max(0, index - 1)];
    const after = points[Math.min(segments, index + 1)];
    const tangent = after.clone().sub(before).normalize();
    const side = new THREE.Vector3(-tangent.z, 0, tangent.x).multiplyScalar(width * 0.5);
    const y = terrainHeight(point.x, point.z) + 0.035;
    vertices.push(point.x + side.x, y, point.z + side.z, point.x - side.x, y, point.z - side.z);
    const color = index % 4 === 0 ? cool : warm;
    colors.push(color.r, color.g, color.b, color.r * 0.96, color.g * 0.96, color.b * 0.96);
    if (index < segments) {
      const next = index * 2 + 2;
      indices.push(index * 2, next, index * 2 + 1, index * 2 + 1, next, next + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function addBeam(
  parent: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
  width: number,
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  const delta = end.clone().sub(start);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, delta.length(), width), material);
  mesh.name = name;
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addTaperedBranch(
  parent: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
  bottomRadius: number,
  topRadius: number,
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  const delta = end.clone().sub(start);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(topRadius, bottomRadius, delta.length(), 7), material);
  mesh.name = name;
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
