import * as THREE from 'three';

/** Shared, deliberately small material palette for the Parque de Bens scene. */
export class WorldMaterials {
  // White bases preserve the authored per-vertex palette rather than multiplying it twice.
  readonly grass = standard('world.grass', '#ffffff', 0.96, 0, { vertexColors: true });
  readonly grassShade = standard('world.grassShade', '#435f3e', 1, 0, { flatShading: true });
  readonly grassHighlight = standard('world.grassHighlight', '#8ba565', 0.98, 0, {
    flatShading: true,
  });
  readonly earth = standard('world.earth', '#655345', 1, 0, { flatShading: true });
  readonly path = standard('world.path', '#ffffff', 0.97, 0.01, { vertexColors: true });
  readonly pathEdge = standard('world.pathEdge', '#74766e', 0.94, 0.01, { flatShading: true });

  readonly wood: THREE.MeshStandardMaterial;
  readonly woodDark = standard('world.woodDark', '#513725', 0.87, 0.02, { flatShading: true });
  readonly wicker = standard('world.wicker', '#b27a3f', 0.92, 0, { flatShading: true });
  readonly trunk = standard('world.trunk', '#66503b', 1, 0, { flatShading: true });
  readonly leaf = standard('world.leaf', '#496f4e', 0.98, 0, { flatShading: true });
  readonly leafLight = standard('world.leafLight', '#6e8c57', 0.96, 0, { flatShading: true });
  readonly leafDark = standard('world.leafDark', '#314f43', 1, 0, { flatShading: true });

  readonly stone = standard('world.stone', '#7c817d', 0.95, 0.03, { flatShading: true });
  readonly stoneLight = standard('world.stoneLight', '#a6aaa2', 0.96, 0.02, { flatShading: true });
  readonly cliff = standard('world.cliff', '#565e59', 1, 0, { flatShading: true });
  readonly metal = standard('world.metal', '#465057', 0.48, 0.52);
  readonly metalDark = standard('world.metalDark', '#283037', 0.55, 0.45);
  readonly railPaint = standard('world.railPaint', '#d9d7c8', 0.72, 0.08);

  readonly ocean = standard('world.ocean', '#315d72', 0.36, 0.04, {
    transparent: true,
    opacity: 0.94,
  });
  readonly oceanLight = standard('world.oceanLight', '#6f9dae', 0.28, 0.02, {
    transparent: true,
    opacity: 0.72,
  });
  readonly city = standard('world.city', '#c8c4b4', 0.91, 0.01, { flatShading: true });
  readonly cityShade = standard('world.cityShade', '#858c88', 0.96, 0.02, { flatShading: true });
  readonly roof = standard('world.roof', '#9c6652', 0.9, 0.01, { flatShading: true });

  readonly blanketCoral: THREE.MeshStandardMaterial;
  readonly blanketGold: THREE.MeshStandardMaterial;
  readonly blanketCream: THREE.MeshStandardMaterial;
  readonly fabricBlue = standard('world.fabricBlue', '#416b76', 0.91, 0);
  readonly fabricRed = standard('world.fabricRed', '#a34f42', 0.92, 0);
  readonly cooler = standard('world.cooler', '#467b86', 0.66, 0.04);
  readonly coolerLid = standard('world.coolerLid', '#e2ded0', 0.71, 0.02);

  readonly ceramic = standard('world.ceramic', '#e7dfcc', 0.42, 0.03);
  readonly bread = standard('world.bread', '#c88f51', 0.91, 0, { flatShading: true });
  readonly cheese = standard('world.cheese', '#e3b94e', 0.82, 0, { flatShading: true });
  readonly fruitRed = standard('world.fruitRed', '#a84538', 0.72, 0, { flatShading: true });
  readonly fruitGreen = standard('world.fruitGreen', '#7e9d4e', 0.76, 0, { flatShading: true });
  readonly glass = new THREE.MeshPhysicalMaterial({
    name: 'world.glass',
    color: '#b9dce0',
    roughness: 0.12,
    metalness: 0,
    transmission: 0.22,
    transparent: true,
    opacity: 0.52,
    thickness: 0.05,
    side: THREE.DoubleSide,
  });
  readonly dark = standard('world.dark', '#1d2526', 0.64, 0.12);
  readonly paper = standard('world.paper', '#e5dac0', 0.98, 0);

  private readonly textures: THREE.Texture[] = [];
  private readonly materials: THREE.Material[] = [];
  private disposed = false;

  constructor() {
    const woodGrain = this.makePatternTexture('wood-grain', (x, y) => {
      const line = (x + Math.floor(y / 7) * 9) % 31;
      const shade = line < 2 || (x + y * 3) % 47 === 0 ? 184 : 235;
      return [shade, Math.round(shade * 0.93), Math.round(shade * 0.82)];
    });
    woodGrain.repeat.set(3.5, 1);
    this.wood = standard('world.wood', '#95613d', 0.79, 0.02, { map: woodGrain });

    const coralCheck = this.makeCheckTexture('blanket-coral', '#bd5949', '#e9c993');
    const goldCheck = this.makeCheckTexture('blanket-gold', '#d3a449', '#eee0b7');
    const creamCheck = this.makeCheckTexture('blanket-cream', '#e4dac2', '#6d8e88');
    this.blanketCoral = standard('world.blanketCoral', '#ffffff', 0.95, 0, { map: coralCheck });
    this.blanketGold = standard('world.blanketGold', '#ffffff', 0.95, 0, { map: goldCheck });
    this.blanketCream = standard('world.blanketCream', '#ffffff', 0.96, 0, { map: creamCheck });

    for (const value of Object.values(this)) {
      if (value instanceof THREE.Material) this.materials.push(value);
    }
  }

  /** A subtle variant retains the shared palette while breaking up repeated props. */
  tint(source: THREE.MeshStandardMaterial, color: THREE.ColorRepresentation, name: string): THREE.MeshStandardMaterial {
    const material = source.clone();
    material.name = name;
    material.color.set(color);
    this.materials.push(material);
    return material;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const material of new Set(this.materials)) material.dispose();
    for (const texture of new Set(this.textures)) texture.dispose();
  }

  private makeCheckTexture(name: string, a: string, b: string): THREE.DataTexture {
    const colorA = new THREE.Color(a);
    const colorB = new THREE.Color(b);
    return this.makePatternTexture(name, (x, y) => {
      const stripeX = Math.floor(x / 8) % 2;
      const stripeY = Math.floor(y / 8) % 2;
      const color = stripeX === stripeY ? colorA : colorB;
      const seam = x % 8 === 0 || y % 8 === 0 ? 0.88 : 1;
      return [
        Math.round(color.r * 255 * seam),
        Math.round(color.g * 255 * seam),
        Math.round(color.b * 255 * seam),
      ];
    });
  }

  private makePatternTexture(
    name: string,
    sample: (x: number, y: number) => readonly [number, number, number],
  ): THREE.DataTexture {
    const size = 64;
    const bytes = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const [r, g, b] = sample(x, y);
        const offset = (y * size + x) * 4;
        bytes[offset] = r;
        bytes[offset + 1] = g;
        bytes[offset + 2] = b;
        bytes[offset + 3] = 255;
      }
    }
    const texture = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
    texture.name = name;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    this.textures.push(texture);
    return texture;
  }
}

export type WorldMaterialLibrary = WorldMaterials;

export function createWorldMaterials(): WorldMaterials {
  return new WorldMaterials();
}

function standard(
  name: string,
  color: THREE.ColorRepresentation,
  roughness: number,
  metalness: number,
  options: THREE.MeshStandardMaterialParameters = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name,
    color,
    roughness,
    metalness,
    ...options,
  });
}
