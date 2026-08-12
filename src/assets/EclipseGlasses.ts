import * as THREE from 'three';

export type EclipseGlassesPoseName = 'table' | 'carry' | 'wear';

export interface EclipseGlassesPose {
  position: readonly [number, number, number];
  rotation: readonly [number, number, number];
  scale: number;
}

export const ECLIPSE_GLASSES_POSES: Readonly<Record<EclipseGlassesPoseName, EclipseGlassesPose>> =
  Object.freeze({
    table: {
      position: [0, 0.012, 0] as const,
      rotation: [-Math.PI / 2, 0, -0.08] as const,
      scale: 1,
    },
    carry: {
      position: [0.22, -0.18, -0.58] as const,
      rotation: [-0.16, -0.3, -0.16] as const,
      scale: 1.08,
    },
    wear: {
      position: [0, -0.006, -0.118] as const,
      rotation: [0, 0, 0] as const,
      scale: 1,
    },
  });

export interface EclipseGlassesOptions {
  pose?: EclipseGlassesPoseName;
  cardboardColor?: THREE.ColorRepresentation;
  filmColor?: THREE.ColorRepresentation;
  lensOpacity?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  renderOrder?: number;
  decalResolution?: number;
}

export interface EclipseGlassesAsset {
  root: THREE.Group;
  frame: THREE.Group;
  bridge: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLens: THREE.Mesh;
  rightLens: THREE.Mesh;
  lensMaterial: THREE.MeshPhysicalMaterial;
  lensMaskMeshes: readonly THREE.Mesh[];
  gripSocket: THREE.Object3D;
  faceSocket: THREE.Object3D;
  setPose(name: EclipseGlassesPoseName, blend?: number): void;
  setFold(amount: number): void;
  setLensOpacity(opacity: number): void;
  dispose(): void;
}

interface PartRecord {
  id: string;
  node: THREE.Object3D;
  basePosition: THREE.Vector3;
  pickTargets: THREE.Object3D[];
}

interface PaperTextureSet {
  albedo: THREE.CanvasTexture;
  roughness: THREE.DataTexture;
  normal: THREE.DataTexture;
  ao: THREE.DataTexture;
}

const CARD_DEPTH = 0.0009;
const LENS_WIDTH = 0.038;
const LENS_HEIGHT = 0.029;
const LENS_Y = 0.0025;
const LENS_X = 0.027;
const HINGE_X = 0.0685;

const OPEN_FOLD_ANGLES = { left: -1.18, right: 1.18 } as const;
const CLOSED_FOLD_ANGLES = { left: -3.02, right: 3.02 } as const;
const POSE_FOLD: Readonly<Record<EclipseGlassesPoseName, number>> = Object.freeze({
  table: 0.86,
  carry: 0.74,
  wear: 0,
});

const DEFAULTS = {
  pose: 'table' as EclipseGlassesPoseName,
  cardboardColor: '#ffffff' as THREE.ColorRepresentation,
  filmColor: '#010307' as THREE.ColorRepresentation,
  lensOpacity: 0.92,
  castShadow: true,
  receiveShadow: true,
  renderOrder: 4,
  decalResolution: 1024,
};

export function createEclipseGlasses(options: EclipseGlassesOptions = {}): EclipseGlassesAsset {
  const settings = {
    pose: options.pose ?? DEFAULTS.pose,
    cardboardColor: options.cardboardColor ?? DEFAULTS.cardboardColor,
    filmColor: options.filmColor ?? DEFAULTS.filmColor,
    lensOpacity: THREE.MathUtils.clamp(options.lensOpacity ?? DEFAULTS.lensOpacity, 0, 1),
    castShadow: options.castShadow ?? DEFAULTS.castShadow,
    receiveShadow: options.receiveShadow ?? DEFAULTS.receiveShadow,
    renderOrder: options.renderOrder ?? DEFAULTS.renderOrder,
    decalResolution: THREE.MathUtils.clamp(
      Math.round(options.decalResolution ?? DEFAULTS.decalResolution),
      256,
      2048,
    ),
  };

  const root = namedGroup('EclipseGlassesRoot', 'root');
  const frame = namedGroup('EclipseFrame', 'front-frame');
  const bridge = namedGroup('EclipseBridge', 'bridge');
  const leftArmPivot = namedGroup('EclipseLeftArmHinge', 'left-temple');
  const rightArmPivot = namedGroup('EclipseRightArmHinge', 'right-temple');
  root.add(frame, leftArmPivot, rightArmPivot);
  frame.add(bridge);

  const paperTextures = createPaperTextureSet(settings.decalResolution, 0x6d2b79f5);
  const edgeTextures = createPaperTextureSet(Math.min(settings.decalResolution, 1024), 0xa3f1c8d7, true);
  const filmRoughness = createScalarTexture(256, 34, 12, 0x819ac2e1, 'EclipseFilmRoughness');
  const printedMaterial = new THREE.MeshPhysicalMaterial({
    name: 'EclipsePrintedCardboardMaterial',
    color: settings.cardboardColor,
    map: paperTextures.albedo,
    roughness: 0.58,
    roughnessMap: paperTextures.roughness,
    normalMap: paperTextures.normal,
    normalScale: new THREE.Vector2(0.14, 0.14),
    aoMap: paperTextures.ao,
    aoMapIntensity: 0.28,
    metalness: 0,
    clearcoat: 0.18,
    clearcoatRoughness: 0.5,
    side: THREE.DoubleSide,
  });
  const edgeMaterial = new THREE.MeshPhysicalMaterial({
    name: 'EclipseKraftEdgeMaterial',
    color: '#bfae80',
    map: edgeTextures.albedo,
    roughness: 0.74,
    roughnessMap: edgeTextures.roughness,
    normalMap: edgeTextures.normal,
    normalScale: new THREE.Vector2(0.2, 0.2),
    aoMap: edgeTextures.ao,
    aoMapIntensity: 0.3,
    metalness: 0,
    clearcoat: 0.04,
    clearcoatRoughness: 0.7,
    side: THREE.DoubleSide,
  });
  const cavityMaterial = new THREE.MeshStandardMaterial({
    name: 'EclipseApertureCavityMaterial',
    color: '#000105',
    roughness: 0.86,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const lensMaterial = new THREE.MeshPhysicalMaterial({
    name: 'EclipseSolarFilmVisualMaterial',
    color: settings.filmColor,
    roughness: 0.14,
    roughnessMap: filmRoughness,
    metalness: 0,
    clearcoat: 0.32,
    clearcoatRoughness: 0.18,
    transmission: 0,
    transparent: true,
    opacity: settings.lensOpacity,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  lensMaterial.userData = {
    isEclipseFilterMaterial: true,
    visualOnly: true,
    certifiedProtection: false,
    compositorHook: 'eclipse-filter',
  };

  const frameGeometry = createFrameGeometry();
  ensureUv1(frameGeometry);
  const frameMesh = new THREE.Mesh(frameGeometry, [printedMaterial, edgeMaterial]);
  configureMesh(frameMesh, 'EclipseCardboardFront', 'front-frame', settings, 0);
  frame.add(frameMesh);

  const leftRim = createApertureRim(-LENS_X, printedMaterial, edgeMaterial, settings, 'left');
  const rightRim = createApertureRim(LENS_X, printedMaterial, edgeMaterial, settings, 'right');
  frame.add(leftRim, rightRim);

  const cavityGeometry = createRoundedRingGeometry(LENS_WIDTH + 0.0024, LENS_HEIGHT + 0.0024, LENS_WIDTH, LENS_HEIGHT, 0.0032, 0.0026, 0.00026);
  ensureUv1(cavityGeometry);
  const leftCavity = new THREE.Mesh(cavityGeometry, cavityMaterial);
  configureMesh(leftCavity, 'EclipseApertureCavityLeft', 'left-eye-rim', settings, -1);
  leftCavity.position.set(-LENS_X, LENS_Y, -0.00058);
  const rightCavity = new THREE.Mesh(cavityGeometry, cavityMaterial);
  configureMesh(rightCavity, 'EclipseApertureCavityRight', 'right-eye-rim', settings, -1);
  rightCavity.position.set(LENS_X, LENS_Y, -0.00058);
  frame.add(leftCavity, rightCavity);

  const lensGeometry = createRoundedRectShapeGeometry(LENS_WIDTH, LENS_HEIGHT, 0.0026);
  const leftLens = new THREE.Mesh(lensGeometry, lensMaterial);
  configureMesh(leftLens, 'EclipseLensLeft', 'left-lens-film', settings, 1);
  leftLens.position.set(-LENS_X, LENS_Y, -0.00042);
  const rightLens = new THREE.Mesh(lensGeometry, lensMaterial);
  configureMesh(rightLens, 'EclipseLensRight', 'right-lens-film', settings, 1);
  rightLens.position.set(LENS_X, LENS_Y, -0.00042);
  leftLens.userData = lensUserData('eclipse-filter-left');
  rightLens.userData = lensUserData('eclipse-filter-right');
  frame.add(leftLens, rightLens);

  const maskMaterial = new THREE.MeshBasicMaterial({
    name: 'EclipseLensMaskMaterial',
    color: '#ffffff',
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    colorWrite: true,
    toneMapped: false,
  });
  const leftLensMask = new THREE.Mesh(lensGeometry, maskMaterial);
  configureMesh(leftLensMask, 'EclipseLensMaskLeft', 'left-lens-film', settings, 90);
  leftLensMask.position.copy(leftLens.position);
  leftLensMask.visible = false;
  leftLensMask.userData = { ...lensUserData('eclipse-filter-left'), isMaskPassMesh: true };
  const rightLensMask = new THREE.Mesh(lensGeometry, maskMaterial);
  configureMesh(rightLensMask, 'EclipseLensMaskRight', 'right-lens-film', settings, 90);
  rightLensMask.position.copy(rightLens.position);
  rightLensMask.visible = false;
  rightLensMask.userData = { ...lensUserData('eclipse-filter-right'), isMaskPassMesh: true };
  frame.add(leftLensMask, rightLensMask);

  const lensHighlightTexture = createLensHighlightTexture(512);
  const lensHighlightMaterial = new THREE.MeshBasicMaterial({
    name: 'EclipseLensHighlightMaterial',
    map: lensHighlightTexture,
    transparent: true,
    opacity: settings.lensOpacity * 0.26,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const leftHighlight = new THREE.Mesh(lensGeometry, lensHighlightMaterial);
  configureMesh(leftHighlight, 'EclipseLensHighlightLeft', 'left-lens-film', settings, 2);
  leftHighlight.position.set(-LENS_X, LENS_Y, -0.00034);
  leftHighlight.userData.explodeWithParent = 'left-lens-film';
  const rightHighlight = new THREE.Mesh(lensGeometry, lensHighlightMaterial);
  configureMesh(rightHighlight, 'EclipseLensHighlightRight', 'right-lens-film', settings, 2);
  rightHighlight.position.set(LENS_X, LENS_Y, -0.00034);
  rightHighlight.userData.explodeWithParent = 'right-lens-film';
  frame.add(leftHighlight, rightHighlight);

  const bridgeGeometry = createBridgeGeometry();
  ensureUv1(bridgeGeometry);
  const bridgeMesh = new THREE.Mesh(bridgeGeometry, [printedMaterial, edgeMaterial]);
  configureMesh(bridgeMesh, 'EclipseCardboardBridge', 'bridge', settings, 2);
  bridgeMesh.position.z = 0.00056;
  bridge.add(bridgeMesh);

  const leftHingePad = createHingePad(-1, printedMaterial, edgeMaterial, settings);
  const rightHingePad = createHingePad(1, printedMaterial, edgeMaterial, settings);
  frame.add(leftHingePad, rightHingePad);

  leftArmPivot.position.set(-HINGE_X, 0.003, -0.0002);
  rightArmPivot.position.set(HINGE_X, 0.003, -0.0002);
  leftArmPivot.rotation.z = 0.015;
  rightArmPivot.rotation.z = -0.015;

  const leftTempleGeometry = createTempleGeometry(-1);
  const rightTempleGeometry = createTempleGeometry(1);
  ensureUv1(leftTempleGeometry);
  ensureUv1(rightTempleGeometry);
  const leftTemple = new THREE.Mesh(leftTempleGeometry, [printedMaterial, edgeMaterial]);
  configureMesh(leftTemple, 'EclipseLeftCardboardArm', 'left-temple', settings, 0);
  const rightTemple = new THREE.Mesh(rightTempleGeometry, [printedMaterial, edgeMaterial]);
  configureMesh(rightTemple, 'EclipseRightCardboardArm', 'right-temple', settings, 0);
  leftArmPivot.add(leftTemple);
  rightArmPivot.add(rightTemple);

  const decals = createPrintedDecals(settings.decalResolution, settings);
  frame.add(decals.astronaut, decals.rocket, decals.title, decals.safety);
  leftArmPivot.add(decals.leftTempleCopy);
  rightArmPivot.add(decals.rightTempleCopy);

  const frontStars = createFrontStarField(settings);
  const leftTempleStars = createTempleStarField(-1, settings);
  const rightTempleStars = createTempleStarField(1, settings);
  frame.add(frontStars);
  leftArmPivot.add(leftTempleStars);
  rightArmPivot.add(rightTempleStars);

  const foldScores = createFoldScoreDashes(settings);
  frame.add(foldScores);

  const gripSocket = namedSocket('EclipseGripSocket', [0.052, -0.018, -0.004]);
  const faceSocket = namedSocket('EclipseFaceSocket', [0, 0, 0.027]);
  const tableSocket = namedSocket('EclipseTableSocket', [0, 0, -0.0007]);
  root.add(gripSocket, faceSocket, tableSocket);

  const parts: PartRecord[] = [
    part('front-frame', frame, [frameMesh]),
    part('bridge', bridge, [bridgeMesh]),
    part('left-temple', leftArmPivot, [leftTemple, decals.leftTempleCopy, leftTempleStars]),
    part('right-temple', rightArmPivot, [rightTemple, decals.rightTempleCopy, rightTempleStars]),
    part('left-eye-rim', leftRim, [leftRim, leftCavity]),
    part('right-eye-rim', rightRim, [rightRim, rightCavity]),
    part('left-lens-film', leftLens, [leftLens]),
    part('right-lens-film', rightLens, [rightLens]),
    part('left-hinge-pad', leftHingePad, [leftHingePad]),
    part('right-hinge-pad', rightHingePad, [rightHingePad]),
  ];

  const basePartPositions = new Map<THREE.Object3D, THREE.Vector3>();
  for (const record of parts) basePartPositions.set(record.node, record.node.position.clone());
  const setExplode = (amount: number): void => {
    const factor = 1 + THREE.MathUtils.clamp(amount, 0, 1) * 7;
    for (const record of parts) {
      const base = basePartPositions.get(record.node);
      if (!base || record.id === 'front-frame') continue;
      record.node.position.copy(base).multiplyScalar(factor);
    }
    root.userData.sculptRuntime.explodeAmount = THREE.MathUtils.clamp(amount, 0, 1);
  };

  let foldAmount = 0;
  const setFold = (amount: number): void => {
    foldAmount = THREE.MathUtils.clamp(amount, 0, 1);
    leftArmPivot.rotation.y = THREE.MathUtils.lerp(OPEN_FOLD_ANGLES.left, CLOSED_FOLD_ANGLES.left, foldAmount);
    rightArmPivot.rotation.y = THREE.MathUtils.lerp(OPEN_FOLD_ANGLES.right, CLOSED_FOLD_ANGLES.right, foldAmount);
    if (root.userData.sculptRuntime) root.userData.sculptRuntime.foldAmount = foldAmount;
  };

  const setLensOpacity = (opacity: number): void => {
    const value = THREE.MathUtils.clamp(opacity, 0, 1);
    lensMaterial.opacity = value;
    lensMaterial.transparent = value < 1;
    lensMaterial.depthWrite = value >= 0.72;
    lensMaterial.needsUpdate = true;
    lensHighlightMaterial.opacity = value * 0.26;
    if (root.userData.sculptRuntime) root.userData.sculptRuntime.lensOpacity = value;
  };

  const setPose = (name: EclipseGlassesPoseName, blend = 1): void => {
    const amount = THREE.MathUtils.clamp(blend, 0, 1);
    applyEclipseGlassesPose(root, name, amount);
    setFold(THREE.MathUtils.lerp(foldAmount, POSE_FOLD[name], amount));
    if (root.userData.sculptRuntime) root.userData.sculptRuntime.currentPose = name;
  };

  root.userData.sculptRuntime = {
    schemaVersion: '2.1-procedural-proxy',
    assetId: 'eclipse-glasses-proxy',
    units: 'meters',
    coordinateFrame: { front: '+Z', up: '+Y', wearerRight: '+X', templeExtension: '-Z' },
    sourceEvidence: {
      kind: 'written-brief-proxy',
      proxyReference: 'artifacts/glasses/proxy-reference.svg',
      originalUserReferenceAvailable: false,
      fidelityClaimAllowed: false,
    },
    safety: {
      visualPropOnly: true,
      certifiedProtection: false,
      opticalDensityModelled: false,
    },
    nodes: { root, frame, bridge, leftArmPivot, rightArmPivot },
    meshes: {
      frame: frameMesh,
      bridge: bridgeMesh,
      leftLens,
      rightLens,
      leftTemple,
      rightTemple,
      leftHingePad,
      rightHingePad,
      astronautDecal: decals.astronaut,
      rocketDecal: decals.rocket,
      titleDecal: decals.title,
      safetyDecal: decals.safety,
    },
    sockets: { grip: gripSocket, face: faceSocket, table: tableSocket },
    colliders: [
      { id: 'front-trigger', partId: 'front-frame', type: 'box', size: [0.145, 0.052, 0.0018], isTrigger: true },
      { id: 'left-temple-collider', partId: 'left-temple', type: 'box', size: [0.078, 0.022, 0.0018], isTrigger: false },
      { id: 'right-temple-collider', partId: 'right-temple', type: 'box', size: [0.078, 0.022, 0.0018], isTrigger: false },
    ],
    destructionGroups: {
      frontCard: ['front-frame', 'bridge', 'left-eye-rim', 'right-eye-rim'],
      leftHinge: ['left-hinge-pad', 'left-temple'],
      rightHinge: ['right-hinge-pad', 'right-temple'],
      filterFilms: ['left-lens-film', 'right-lens-film'],
    },
    parts,
    pickTargets: parts.flatMap((record) => record.pickTargets),
    lensMasks: {
      left: leftLensMask,
      right: rightLensMask,
      visuals: [leftLens, rightLens],
      enableForMaskPass(enabled: boolean): void {
        leftLensMask.visible = enabled;
        rightLensMask.visible = enabled;
      },
    },
    poses: ECLIPSE_GLASSES_POSES,
    currentPose: settings.pose,
    foldAmount,
    lensOpacity: settings.lensOpacity,
    explodeAmount: 0,
    setExplode,
    setFold,
    setLensOpacity,
    setPose,
  };

  setFold(POSE_FOLD[settings.pose]);
  applyEclipseGlassesPose(root, settings.pose, 1);
  setLensOpacity(settings.lensOpacity);

  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = settings.castShadow && !object.userData.isMaskPassMesh;
    object.receiveShadow = settings.receiveShadow && !object.userData.isMaskPassMesh;
  });

  let disposed = false;
  return {
    root,
    frame,
    bridge,
    leftArmPivot,
    rightArmPivot,
    leftLens,
    rightLens,
    lensMaterial,
    lensMaskMeshes: [leftLensMask, rightLensMask] as const,
    gripSocket,
    faceSocket,
    setPose,
    setFold,
    setLensOpacity,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      disposeEclipseGlasses(root);
    },
  };
}

export function applyEclipseGlassesPose(
  root: THREE.Object3D,
  pose: EclipseGlassesPoseName,
  blend = 1,
): void {
  const target = ECLIPSE_GLASSES_POSES[pose];
  const amount = THREE.MathUtils.clamp(blend, 0, 1);
  const targetPosition = new THREE.Vector3(...target.position);
  const targetScale = new THREE.Vector3(target.scale, target.scale, target.scale);
  const targetQuaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(...target.rotation, 'XYZ'));
  root.position.lerp(targetPosition, amount);
  root.quaternion.slerp(targetQuaternion, amount);
  root.scale.lerp(targetScale, amount);
  root.userData.eclipseGlassesPose = pose;
}

export function disposeEclipseGlasses(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const meshMaterials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const material of meshMaterials) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material as unknown as Record<string, unknown>)) {
      if (value && typeof value === 'object' && (value as { isTexture?: boolean }).isTexture) {
        textures.add(value as THREE.Texture);
      }
    }
  }
  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
  for (const geometry of geometries) geometry.dispose();
  root.removeFromParent();
  root.clear();
}

function createFrameGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.064, 0.026);
  shape.lineTo(0.064, 0.026);
  shape.quadraticCurveTo(0.0725, 0.026, 0.0725, 0.0175);
  shape.lineTo(0.0725, -0.0155);
  shape.quadraticCurveTo(0.0725, -0.0195, 0.068, -0.0205);
  shape.lineTo(0.047, -0.025);
  shape.quadraticCurveTo(0.040, -0.0265, 0.034, -0.024);
  shape.lineTo(0.023, -0.0205);
  shape.lineTo(0.0145, -0.009);
  shape.lineTo(-0.0145, -0.009);
  shape.lineTo(-0.023, -0.0205);
  shape.lineTo(-0.034, -0.024);
  shape.quadraticCurveTo(-0.040, -0.0265, -0.047, -0.025);
  shape.lineTo(-0.068, -0.0205);
  shape.quadraticCurveTo(-0.0725, -0.0195, -0.0725, -0.0155);
  shape.lineTo(-0.0725, 0.0175);
  shape.quadraticCurveTo(-0.0725, 0.026, -0.064, 0.026);
  shape.closePath();
  shape.holes.push(createRoundedRectPath(-LENS_X, LENS_Y, LENS_WIDTH, LENS_HEIGHT, 0.0026));
  shape.holes.push(createRoundedRectPath(LENS_X, LENS_Y, LENS_WIDTH, LENS_HEIGHT, 0.0026));
  const geometry = extrude(shape, CARD_DEPTH, 0.00022, 0.00018, 3);
  geometry.name = 'EclipseCardboardFrontGeometry';
  return geometry;
}

function createApertureRim(
  x: number,
  printedMaterial: THREE.Material,
  edgeMaterial: THREE.Material,
  settings: Required<EclipseGlassesOptions>,
  side: 'left' | 'right',
): THREE.Mesh {
  const geometry = createRoundedRingGeometry(
    LENS_WIDTH + 0.0042,
    LENS_HEIGHT + 0.0042,
    LENS_WIDTH,
    LENS_HEIGHT,
    0.0035,
    0.0026,
    0.00115,
  );
  ensureUv1(geometry);
  const mesh = new THREE.Mesh(geometry, [printedMaterial, edgeMaterial]);
  const capital = side === 'left' ? 'Left' : 'Right';
  configureMesh(mesh, `EclipseEyeRim${capital}`, `${side}-eye-rim`, settings, 1);
  mesh.position.set(x, LENS_Y, 0.0005);
  return mesh;
}

function createBridgeGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.0075, 0.0115);
  shape.quadraticCurveTo(0, 0.0165, 0.0075, 0.0115);
  shape.lineTo(0.0075, -0.0045);
  shape.quadraticCurveTo(0, -0.0005, -0.0075, -0.0045);
  shape.closePath();
  const geometry = extrude(shape, 0.00105, 0.00018, 0.00016, 3);
  geometry.name = 'EclipseBridgeGeometry';
  return geometry;
}

function createTempleGeometry(sign: -1 | 1): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const sx = (value: number): number => value * sign;
  shape.moveTo(0, 0.0115);
  shape.lineTo(sx(0.061), 0.0095);
  shape.quadraticCurveTo(sx(0.075), 0.0085, sx(0.078), 0.003);
  shape.quadraticCurveTo(sx(0.0785), -0.0035, sx(0.072), -0.0075);
  shape.lineTo(sx(0.058), -0.0095);
  shape.lineTo(0, -0.0115);
  shape.closePath();
  const geometry = extrude(shape, CARD_DEPTH, 0.0002, 0.00017, 3);
  geometry.name = sign < 0 ? 'EclipseLeftTempleGeometry' : 'EclipseRightTempleGeometry';
  return geometry;
}

function createHingePad(
  sign: -1 | 1,
  printedMaterial: THREE.Material,
  edgeMaterial: THREE.Material,
  settings: Required<EclipseGlassesOptions>,
): THREE.Mesh {
  const shape = createRoundedRectShape(0.0052, 0.028, 0.0015);
  const geometry = extrude(shape, 0.0012, 0.00016, 0.00012, 2);
  ensureUv1(geometry);
  const mesh = new THREE.Mesh(geometry, [printedMaterial, edgeMaterial]);
  const side = sign < 0 ? 'Left' : 'Right';
  configureMesh(mesh, `Eclipse${side}HingePad`, `${side.toLowerCase()}-hinge-pad`, settings, 2);
  mesh.position.set(sign * HINGE_X, 0.003, 0.00038);
  return mesh;
}

function createRoundedRingGeometry(
  outerWidth: number,
  outerHeight: number,
  innerWidth: number,
  innerHeight: number,
  outerRadius: number,
  innerRadius: number,
  depth: number,
): THREE.ExtrudeGeometry {
  const shape = createRoundedRectShape(outerWidth, outerHeight, outerRadius);
  shape.holes.push(createRoundedRectPath(0, 0, innerWidth, innerHeight, innerRadius));
  const geometry = extrude(shape, depth, Math.min(depth * 0.2, 0.00018), Math.min(depth * 0.16, 0.00014), 3);
  geometry.name = 'EclipseRoundedApertureRingGeometry';
  return geometry;
}

function createRoundedRectShapeGeometry(width: number, height: number, radius: number): THREE.ShapeGeometry {
  const shape = createRoundedRectShape(width, height, radius);
  const geometry = new THREE.ShapeGeometry(shape, 16);
  geometry.name = 'EclipseRoundedFilmGeometry';
  return geometry;
}

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  traceRoundedRect(shape, 0, 0, width, height, radius, true);
  return shape;
}

function createRoundedRectPath(
  centerX: number,
  centerY: number,
  width: number,
  height: number,
  radius: number,
): THREE.Path {
  const path = new THREE.Path();
  traceRoundedRect(path, centerX, centerY, width, height, radius, false);
  return path;
}

function traceRoundedRect(
  path: THREE.Path,
  centerX: number,
  centerY: number,
  width: number,
  height: number,
  radius: number,
  clockwise: boolean,
): void {
  const x0 = centerX - width / 2;
  const x1 = centerX + width / 2;
  const y0 = centerY - height / 2;
  const y1 = centerY + height / 2;
  const r = Math.min(radius, width / 2, height / 2);
  if (clockwise) {
    path.moveTo(x0 + r, y1);
    path.lineTo(x1 - r, y1);
    path.quadraticCurveTo(x1, y1, x1, y1 - r);
    path.lineTo(x1, y0 + r);
    path.quadraticCurveTo(x1, y0, x1 - r, y0);
    path.lineTo(x0 + r, y0);
    path.quadraticCurveTo(x0, y0, x0, y0 + r);
    path.lineTo(x0, y1 - r);
    path.quadraticCurveTo(x0, y1, x0 + r, y1);
  } else {
    path.moveTo(x0 + r, y0);
    path.lineTo(x1 - r, y0);
    path.quadraticCurveTo(x1, y0, x1, y0 + r);
    path.lineTo(x1, y1 - r);
    path.quadraticCurveTo(x1, y1, x1 - r, y1);
    path.lineTo(x0 + r, y1);
    path.quadraticCurveTo(x0, y1, x0, y1 - r);
    path.lineTo(x0, y0 + r);
    path.quadraticCurveTo(x0, y0, x0 + r, y0);
  }
  path.closePath();
}

function extrude(
  shape: THREE.Shape,
  depth: number,
  bevelSize: number,
  bevelThickness: number,
  bevelSegments: number,
): THREE.ExtrudeGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    curveSegments: 16,
    bevelEnabled: true,
    bevelSize,
    bevelThickness,
    bevelSegments,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.computeVertexNormals();
  return geometry;
}

function createPrintedDecals(
  resolution: number,
  settings: Required<EclipseGlassesOptions>,
): {
  astronaut: THREE.Mesh;
  rocket: THREE.Mesh;
  title: THREE.Mesh;
  safety: THREE.Mesh;
  leftTempleCopy: THREE.Mesh;
  rightTempleCopy: THREE.Mesh;
} {
  const astronautTexture = createAstronautTexture(Math.min(resolution, 768));
  const rocketTexture = createRocketTexture(Math.min(resolution, 768));
  const titleTexture = createTextTexture(
    Math.min(resolution, 1024),
    192,
    ['TOTAL ECLIPSE VIEWER'],
    42,
    '#eef6ff',
  );
  const safetyTexture = createTextTexture(
    Math.min(resolution, 1024),
    128,
    ['DIRECT SOLAR VIEWING', 'VISUAL PROP • NOT SAFETY EQUIPMENT'],
    23,
    '#d8e6f7',
  );
  const leftCopyTexture = createTextTexture(512, 128, ['SOLAR VIEWER'], 34, '#d8e6f7');
  const rightCopyTexture = createTextTexture(512, 128, ['ECLIPSE DAY'], 34, '#d8e6f7');

  const astronaut = createDecalMesh('EclipseAstronautPrintedDecal', 'astronaut-decal-mesh', 0.014, 0.019, astronautTexture, settings);
  astronaut.position.set(-0.058, 0.0035, 0.00128);
  const rocket = createDecalMesh('EclipseRocketPrintedDecal', 'rocket-decal-mesh', 0.014, 0.0195, rocketTexture, settings);
  rocket.position.set(0.058, 0.004, 0.00128);
  rocket.rotation.z = -0.12;
  const title = createDecalMesh('EclipseTitlePrintedDecal', 'safety-copy-decal-mesh', 0.078, 0.007, titleTexture, settings);
  title.position.set(0, 0.021, 0.00125);
  const safety = createDecalMesh('EclipseSafetyCopyPrintedDecal', 'safety-copy-decal-mesh', 0.068, 0.0065, safetyTexture, settings);
  safety.position.set(0, 0.0174, 0.00126);
  const leftTempleCopy = createDecalMesh('EclipseLeftTempleCopyDecal', 'left-temple', 0.033, 0.006, leftCopyTexture, settings);
  leftTempleCopy.position.set(-0.044, 0.0015, 0.00072);
  leftTempleCopy.userData.explodeWithParent = 'left-temple';
  const rightTempleCopy = createDecalMesh('EclipseRightTempleCopyDecal', 'right-temple', 0.033, 0.006, rightCopyTexture, settings);
  rightTempleCopy.position.set(0.044, 0.0015, 0.00072);
  rightTempleCopy.userData.explodeWithParent = 'right-temple';
  return { astronaut, rocket, title, safety, leftTempleCopy, rightTempleCopy };
}

function createDecalMesh(
  name: string,
  partId: string,
  width: number,
  height: number,
  texture: THREE.CanvasTexture,
  settings: Required<EclipseGlassesOptions>,
): THREE.Mesh {
  const material = new THREE.MeshPhysicalMaterial({
    name: `${name}Material`,
    map: texture,
    color: '#ffffff',
    transparent: true,
    alphaTest: 0.025,
    depthWrite: false,
    roughness: 0.48,
    metalness: 0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.52,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height, 1, 1), material);
  configureMesh(mesh, name, partId, settings, 4);
  mesh.userData.explodeWithParent = 'front-frame';
  return mesh;
}

function createFrontStarField(settings: Required<EclipseGlassesOptions>): THREE.InstancedMesh {
  const geometry = createSparkGeometry();
  const material = new THREE.MeshBasicMaterial({
    name: 'EclipsePrintedStarsMaterial',
    color: '#ffffff',
    vertexColors: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const count = 44;
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  configureMesh(mesh, 'EclipsePrintedStarFieldFront', 'front-frame', settings, 3);
  mesh.userData.explodeWithParent = 'front-frame';
  const random = seededRandom(0xece12026);
  const colors = ['#f4c96a', '#b9d9ff', '#87b9ef', '#fff1a7'];
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  let placed = 0;
  let attempts = 0;
  while (placed < count && attempts < 1200) {
    attempts += 1;
    const x = THREE.MathUtils.lerp(-0.065, 0.065, random());
    const y = THREE.MathUtils.lerp(-0.0215, 0.0235, random());
    if (insideLens(x, y) || insideNoseCut(x, y) || Math.abs(x) < 0.045 && y > 0.017) continue;
    const size = THREE.MathUtils.lerp(0.00042, 0.00118, random());
    position.set(x, y, 0.00122);
    quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), random() * Math.PI);
    scale.setScalar(size);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(placed, matrix);
    mesh.setColorAt(placed, new THREE.Color(colors[Math.floor(random() * colors.length)]));
    placed += 1;
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

function createTempleStarField(sign: -1 | 1, settings: Required<EclipseGlassesOptions>): THREE.InstancedMesh {
  const geometry = createSparkGeometry();
  const material = new THREE.MeshBasicMaterial({
    name: sign < 0 ? 'EclipseLeftTempleStarsMaterial' : 'EclipseRightTempleStarsMaterial',
    color: '#b9d9ff',
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const count = 10;
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  configureMesh(mesh, sign < 0 ? 'EclipsePrintedStarFieldLeftTemple' : 'EclipsePrintedStarFieldRightTemple', sign < 0 ? 'left-temple' : 'right-temple', settings, 3);
  mesh.userData.explodeWithParent = sign < 0 ? 'left-temple' : 'right-temple';
  const random = seededRandom(sign < 0 ? 0x45d1026a : 0x93e72026);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  for (let index = 0; index < count; index += 1) {
    const x = sign * THREE.MathUtils.lerp(0.012, 0.07, random());
    const y = THREE.MathUtils.lerp(-0.007, 0.008, random());
    const size = THREE.MathUtils.lerp(0.00028, 0.00072, random());
    quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), random() * Math.PI);
    matrix.compose(new THREE.Vector3(x, y, 0.00071), quaternion, new THREE.Vector3(size, size, size));
    mesh.setMatrixAt(index, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function createFoldScoreDashes(settings: Required<EclipseGlassesOptions>): THREE.InstancedMesh {
  const geometry = new THREE.BoxGeometry(0.00055, 0.00145, 0.00008);
  const material = new THREE.MeshBasicMaterial({ name: 'EclipseFoldScoreInkMaterial', color: '#85a3c4', toneMapped: false });
  const mesh = new THREE.InstancedMesh(geometry, material, 18);
  configureMesh(mesh, 'EclipseFoldScoreDashes', 'front-frame', settings, 4);
  mesh.userData.explodeWithParent = 'front-frame';
  const matrix = new THREE.Matrix4();
  let index = 0;
  for (const sign of [-1, 1] as const) {
    for (let dash = 0; dash < 9; dash += 1) {
      const y = -0.014 + dash * 0.0035;
      matrix.makeTranslation(sign * 0.0662, y, 0.00123);
      mesh.setMatrixAt(index, matrix);
      index += 1;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function createSparkGeometry(): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  const points = 16;
  for (let index = 0; index < points; index += 1) {
    const angle = (index / points) * Math.PI * 2;
    const radius = index % 4 === 0 ? 1 : index % 2 === 0 ? 0.38 : 0.18;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.name = 'EclipsePrintedSparkGeometry';
  return geometry;
}

function createPaperTextureSet(size: number, seed: number, kraft = false): PaperTextureSet {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = getContext(canvas);
  const gradient = context.createLinearGradient(0, 0, size, size);
  if (kraft) {
    gradient.addColorStop(0, '#8c7b55');
    gradient.addColorStop(0.45, '#bfae80');
    gradient.addColorStop(1, '#d6c89b');
  } else {
    gradient.addColorStop(0, '#285a91');
    gradient.addColorStop(0.5, '#123c72');
    gradient.addColorStop(1, '#071e45');
  }
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const random = seededRandom(seed);
  context.globalAlpha = kraft ? 0.12 : 0.1;
  for (let index = 0; index < 90; index += 1) {
    const x = random() * size;
    const y = random() * size;
    const radius = THREE.MathUtils.lerp(size * 0.015, size * 0.1, random());
    const wash = context.createRadialGradient(x, y, 0, x, y, radius);
    wash.addColorStop(0, kraft ? 'rgba(85,63,35,0.24)' : 'rgba(44,92,143,0.22)');
    wash.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = wash;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  context.globalAlpha = 1;
  const albedo = new THREE.CanvasTexture(canvas);
  albedo.name = kraft ? 'EclipseKraftAlbedo' : 'EclipseNavyPrintAlbedo';
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = 8;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  const dataSize = Math.min(size, 512);
  return {
    albedo,
    roughness: createScalarTexture(dataSize, kraft ? 180 : 142, kraft ? 30 : 34, seed ^ 0x21cf19e5, kraft ? 'EclipseKraftRoughness' : 'EclipseCardboardRoughness'),
    normal: createPaperNormalTexture(dataSize, seed ^ 0x93f03a17, kraft),
    ao: createScalarTexture(dataSize, 244, 10, seed ^ 0x4d87b23a, kraft ? 'EclipseKraftAO' : 'EclipseCardboardAO'),
  };
}

function createScalarTexture(size: number, base: number, variation: number, seed: number, name: string): THREE.DataTexture {
  const random = seededRandom(seed);
  const pixels = new Uint8Array(size * size * 4);
  for (let pixel = 0; pixel < size * size; pixel += 1) {
    const band = Math.sin((pixel % size) * 0.17) * variation * 0.22;
    const noise = (random() - 0.5) * variation;
    const value = Math.round(THREE.MathUtils.clamp(base + band + noise, 0, 255));
    const offset = pixel * 4;
    pixels[offset] = value;
    pixels[offset + 1] = value;
    pixels[offset + 2] = value;
    pixels[offset + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = name;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function createPaperNormalTexture(size: number, seed: number, kraft: boolean): THREE.DataTexture {
  const random = seededRandom(seed);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const fibre = Math.sin(x * (kraft ? 0.31 : 0.2) + Math.sin(y * 0.07)) * 0.42;
      height[y * size + x] = fibre + (random() - 0.5) * 0.58;
    }
  }
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const left = height[y * size + Math.max(0, x - 1)];
      const right = height[y * size + Math.min(size - 1, x + 1)];
      const down = height[Math.max(0, y - 1) * size + x];
      const up = height[Math.min(size - 1, y + 1) * size + x];
      const strength = kraft ? 0.18 : 0.13;
      const nx = (left - right) * strength;
      const ny = (down - up) * strength;
      const normal = new THREE.Vector3(nx, ny, 1).normalize();
      const offset = (y * size + x) * 4;
      pixels[offset] = Math.round((normal.x * 0.5 + 0.5) * 255);
      pixels[offset + 1] = Math.round((normal.y * 0.5 + 0.5) * 255);
      pixels[offset + 2] = Math.round((normal.z * 0.5 + 0.5) * 255);
      pixels[offset + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = kraft ? 'EclipseKraftNormal' : 'EclipseCardboardNormal';
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function createAstronautTexture(size: number): THREE.CanvasTexture {
  const canvas = transparentCanvas(size, size);
  const context = getContext(canvas);
  context.scale(size / 256, size / 256);
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.lineWidth = 8;
  context.strokeStyle = '#88b4df';
  context.fillStyle = '#eef6ff';
  context.beginPath();
  context.arc(128, 68, 47, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.fillStyle = '#1b5b8f';
  context.beginPath();
  context.roundRect(91, 55, 74, 43, 18);
  context.fill();
  context.strokeStyle = '#83c8ef';
  context.lineWidth = 5;
  context.stroke();
  context.fillStyle = '#eef6ff';
  context.strokeStyle = '#88b4df';
  context.lineWidth = 8;
  context.beginPath();
  context.roundRect(78, 112, 100, 96, 22);
  context.fill();
  context.stroke();
  context.beginPath();
  context.moveTo(83, 134);
  context.lineTo(45, 174);
  context.moveTo(173, 134);
  context.lineTo(211, 168);
  context.moveTo(105, 204);
  context.lineTo(94, 246);
  context.moveTo(151, 204);
  context.lineTo(162, 246);
  context.strokeStyle = '#eef6ff';
  context.lineWidth = 18;
  context.stroke();
  context.fillStyle = '#e25447';
  context.strokeStyle = '#8f2d2a';
  context.lineWidth = 5;
  context.beginPath();
  context.roundRect(98, 141, 60, 39, 7);
  context.fill();
  context.stroke();
  context.fillStyle = '#ffd96b';
  context.beginPath();
  context.arc(113, 160, 6, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#68bee8';
  context.beginPath();
  context.arc(142, 160, 6, 0, Math.PI * 2);
  context.fill();
  return canvasTexture(canvas, 'EclipseAstronautDecalTexture');
}

function createRocketTexture(size: number): THREE.CanvasTexture {
  const canvas = transparentCanvas(size, size);
  const context = getContext(canvas);
  context.scale(size / 256, size / 256);
  context.lineJoin = 'round';
  context.fillStyle = '#f1f5f7';
  context.strokeStyle = '#83acd1';
  context.lineWidth = 8;
  context.beginPath();
  context.moveTo(128, 20);
  context.bezierCurveTo(190, 68, 184, 143, 128, 196);
  context.bezierCurveTo(72, 143, 66, 68, 128, 20);
  context.closePath();
  context.fill();
  context.stroke();
  context.fillStyle = '#55b9df';
  context.strokeStyle = '#174d76';
  context.lineWidth = 7;
  context.beginPath();
  context.arc(128, 104, 26, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.fillStyle = '#e45d45';
  context.strokeStyle = '#872d29';
  context.beginPath();
  context.moveTo(82, 135);
  context.lineTo(39, 181);
  context.lineTo(92, 171);
  context.closePath();
  context.moveTo(174, 135);
  context.lineTo(217, 181);
  context.lineTo(164, 171);
  context.closePath();
  context.fill();
  context.stroke();
  context.fillStyle = '#f7c14d';
  context.strokeStyle = '#d85a39';
  context.beginPath();
  context.moveTo(103, 187);
  context.lineTo(128, 247);
  context.lineTo(153, 187);
  context.closePath();
  context.fill();
  context.stroke();
  return canvasTexture(canvas, 'EclipseRocketDecalTexture');
}

function createTextTexture(
  width: number,
  height: number,
  lines: string[],
  fontSize: number,
  color: string,
): THREE.CanvasTexture {
  const canvas = transparentCanvas(width, height);
  const context = getContext(canvas);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = color;
  const lineHeight = fontSize * 1.08;
  const startY = height / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) => {
    context.font = `700 ${fontSize}px Arial, Helvetica, sans-serif`;
    context.fillText(line, width / 2, startY + index * lineHeight, width * 0.94);
  });
  return canvasTexture(canvas, `EclipseTextDecalTexture-${lines.join('-')}`);
}

function createLensHighlightTexture(size: number): THREE.CanvasTexture {
  const canvas = transparentCanvas(size, size);
  const context = getContext(canvas);
  context.translate(size / 2, size / 2);
  context.rotate(-0.56);
  const gradient = context.createLinearGradient(-size * 0.08, 0, size * 0.08, 0);
  gradient.addColorStop(0, 'rgba(80,170,216,0)');
  gradient.addColorStop(0.5, 'rgba(105,197,233,0.34)');
  gradient.addColorStop(1, 'rgba(80,170,216,0)');
  context.fillStyle = gradient;
  context.fillRect(-size * 0.09, -size, size * 0.18, size * 2);
  return canvasTexture(canvas, 'EclipseLensDiagonalHighlightTexture');
}

function transparentCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function canvasTexture(canvas: HTMLCanvasElement, name: string): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = name;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function getContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create an eclipse-glasses texture context.');
  return context;
}

function ensureUv1(geometry: THREE.BufferGeometry): void {
  const uv = geometry.getAttribute('uv');
  if (uv && !geometry.getAttribute('uv1')) geometry.setAttribute('uv1', uv.clone());
}

function configureMesh(
  mesh: THREE.Mesh | THREE.InstancedMesh,
  name: string,
  partId: string,
  settings: Required<EclipseGlassesOptions>,
  renderOffset: number,
): void {
  mesh.name = name;
  mesh.castShadow = settings.castShadow;
  mesh.receiveShadow = settings.receiveShadow;
  mesh.renderOrder = settings.renderOrder + renderOffset;
  mesh.userData.partId = partId;
  mesh.userData.pickable = true;
  mesh.userData.assetId = 'eclipse-glasses-proxy';
}

function namedGroup(name: string, partId: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.userData.partId = partId;
  group.userData.pickable = true;
  group.userData.assetId = 'eclipse-glasses-proxy';
  return group;
}

function namedSocket(name: string, position: readonly [number, number, number]): THREE.Object3D {
  const socket = new THREE.Object3D();
  socket.name = name;
  socket.position.set(...position);
  socket.userData.isSocket = true;
  socket.userData.assetId = 'eclipse-glasses-proxy';
  return socket;
}

function part(id: string, node: THREE.Object3D, pickTargets: THREE.Object3D[]): PartRecord {
  return { id, node, basePosition: node.position.clone(), pickTargets };
}

function lensUserData(maskId: string): Record<string, unknown> {
  return {
    partId: maskId.endsWith('left') ? 'left-lens-film' : 'right-lens-film',
    assetId: 'eclipse-glasses-proxy',
    pickable: true,
    isEclipseFilter: true,
    maskId,
    filterMode: 'compositor-mask-and-dark-visual-film',
    visualTransmittance: 0.08,
    opticalDensity: 'not-modelled',
    certifiedProtection: false,
  };
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

function insideLens(x: number, y: number): boolean {
  const insideY = Math.abs(y - LENS_Y) < LENS_HEIGHT / 2 + 0.003;
  return insideY && (Math.abs(x - LENS_X) < LENS_WIDTH / 2 + 0.003 || Math.abs(x + LENS_X) < LENS_WIDTH / 2 + 0.003);
}

function insideNoseCut(x: number, y: number): boolean {
  return Math.abs(x) < 0.018 && y < -0.008;
}
