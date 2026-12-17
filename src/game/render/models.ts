import { BufferGeometry, Group, Mesh, MeshLambertMaterial, SRGBColorSpace, TextureLoader, NearestFilter, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Kenney's CC0 trucks share one palette texture: 16 columns by 4 rows of colour. */
const PALETTE_COLUMNS = 16;
const CAR_SCALE = 1.5;

interface Paint {
  file: string;
  /** Moves this palette column to another one to get a new body colour. */
  repaint?: { from: number; to: number; row: number };
}

/** Same order as ENTRANTS in the simulation. */
const CARS: readonly Paint[] = [
  { file: 'vehicle-truck-red' },
  { file: 'vehicle-truck-yellow' },
  { file: 'vehicle-truck-green' },
  { file: 'vehicle-truck-purple' },
  { file: 'vehicle-truck-yellow', repaint: { from: 7, to: 13, row: 2 } },
  { file: 'vehicle-truck-purple', repaint: { from: 1, to: 3, row: 1 } },
];

export interface StaticModel {
  geometry: BufferGeometry;
  material: MeshLambertMaterial;
}

export interface CarModel {
  root: Group;
  body: Object3D;
  frontWheels: readonly Object3D[];
  wheels: readonly Object3D[];
}

export interface Models {
  cars: readonly CarModel[];
  forest: StaticModel;
  tents: StaticModel;
}

function repaint(geometry: BufferGeometry, { from, to, row }: NonNullable<Paint['repaint']>): BufferGeometry {
  const copy = geometry.clone();
  const uv = copy.getAttribute('uv');
  for (let i = 0; i < uv.count; i += 1) {
    const column = Math.floor(uv.getX(i) * PALETTE_COLUMNS);
    if (column === from && Math.floor(uv.getY(i) * 4) === row) uv.setX(i, uv.getX(i) + (to - from) / PALETTE_COLUMNS);
  }
  return copy;
}

/** Drops the model's own floor: ours has hills. */
function withoutFloor(source: BufferGeometry): BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  const position = geometry.getAttribute('position');
  const keep: number[] = [];
  for (let i = 0; i < position.count; i += 3) {
    const top = Math.max(position.getY(i), position.getY(i + 1), position.getY(i + 2));
    if (top > 0.06) keep.push(i, i + 1, i + 2);
  }
  geometry.setIndex(keep);
  return geometry;
}

function firstMesh(root: Object3D): Mesh {
  let found: Mesh | null = null;
  root.traverse((child) => {
    if (!found && (child as Mesh).isMesh) found = child as Mesh;
  });
  if (!found) throw new Error('Model without a mesh');
  return found;
}

function buildCar(source: Object3D, paint: Paint, material: MeshLambertMaterial): CarModel {
  const root = new Group();
  const copy = source.clone(true);
  copy.scale.setScalar(CAR_SCALE);
  root.add(copy);
  copy.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    mesh.material = material;
    mesh.castShadow = true;
    if (mesh.name === 'body' && paint.repaint) mesh.geometry = repaint(mesh.geometry, paint.repaint);
  });
  const find = (name: string): Object3D => {
    const part = copy.getObjectByName(name);
    if (!part) throw new Error(`${paint.file} has no part called ${name}`);
    // Steering has to turn before rolling.
    part.rotation.order = 'YXZ';
    return part;
  };
  const frontWheels = [find('wheel-front-left'), find('wheel-front-right')];
  return { root, body: find('body'), frontWheels, wheels: [...frontWheels, find('wheel-back-left'), find('wheel-back-right')] };
}

export async function loadModels(): Promise<Models> {
  const loader = new GLTFLoader().setPath('/models/');
  const files = [...new Set(CARS.map((c) => c.file))];
  const [texture, forest, tents, ...trucks] = await Promise.all([
    new TextureLoader().loadAsync('/models/Textures/colormap.png'),
    loader.loadAsync('decoration-forest.glb'),
    loader.loadAsync('decoration-tents.glb'),
    ...files.map((file) => loader.loadAsync(`${file}.glb`)),
  ]);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  // Mipmaps would bleed neighbouring palette colours into each other.
  texture.generateMipmaps = false;
  texture.minFilter = NearestFilter;
  const material = new MeshLambertMaterial({ map: texture });
  return {
    cars: CARS.map((paint) => buildCar(trucks[files.indexOf(paint.file)]!.scene, paint, material)),
    forest: { geometry: withoutFloor(firstMesh(forest.scene).geometry), material },
    tents: { geometry: firstMesh(tents.scene).geometry, material },
  };
}
