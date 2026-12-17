import {
  BufferGeometry, Color, ConeGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, SphereGeometry, type Material,
} from 'three';
import { BARRIER_OFFSET, pointAt, ROAD_HALF_WIDTH, type Track } from '../../sim/track.ts';
import { createFaceBuilder, createRandom, type Point3 } from './geometry.ts';
import type { Models } from './models.ts';

const GROUND_SIZE = 900;
const GROUND_CELLS = 90;
const GROUND_COLOURS = ['#62b976', '#6bc07d', '#5aae70'];
const TREE_TILE = 13;
const TREE_CLEARANCE = BARRIER_OFFSET + 12;
const TREE_LIMIT = 210;
const TREE_CHUNK = 110;

/** Track height spread smoothly over the land, so hills meet the road without gaps. */
function createHeightMap(track: Track): (x: number, z: number) => { height: number; distance: number } {
  const step = 4;
  const samples = track.points.filter((_, i) => i % step === 0);
  return (x, z) => {
    let weight = 0;
    let sum = 0;
    let nearest = Infinity;
    for (const p of samples) {
      const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
      nearest = Math.min(nearest, d2);
      const w = 1 / (d2 + 60) ** 2;
      weight += w;
      sum += p.y * w;
    }
    const distance = Math.sqrt(nearest);
    const sunk = distance < 26 ? -2.2 : -2.2 * Math.max(0, 1 - (distance - 26) / 30);
    const hills = Math.max(0, distance - 60) * 0.05 * (1 + Math.sin(x * 0.021) * Math.cos(z * 0.017));
    return { height: sum / weight + sunk + hills, distance };
  };
}

type HeightMap = ReturnType<typeof createHeightMap>;

function createGround(heightAt: HeightMap, random: () => number): Mesh {
  const b = createFaceBuilder();
  const size = GROUND_SIZE / GROUND_CELLS;
  const corner = (ix: number, iz: number): Point3 => {
    const x = ix * size - GROUND_SIZE / 2;
    const z = iz * size - GROUND_SIZE / 2 + 30;
    return [x, heightAt(x, z).height, z];
  };
  const grid = Array.from({ length: GROUND_CELLS + 1 }, (_, iz) =>
    Array.from({ length: GROUND_CELLS + 1 }, (_unused, ix) => corner(ix, iz)),
  );
  const shade = () => GROUND_COLOURS[Math.floor(random() * GROUND_COLOURS.length)]!;
  for (let iz = 0; iz < GROUND_CELLS; iz += 1) {
    for (let ix = 0; ix < GROUND_CELLS; ix += 1) {
      const a = grid[iz]![ix]!;
      const c = grid[iz]![ix + 1]!;
      const d = grid[iz + 1]![ix + 1]!;
      const e = grid[iz + 1]![ix]!;
      b.triangle(a, e, d, shade());
      b.triangle(a, d, c, shade());
    }
  }
  const mesh = new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Instances grouped by area, so trees behind the camera cost nothing. */
function createForest(models: Models, heightAt: HeightMap, random: () => number): Group {
  const group = new Group();
  const spots: Array<{ x: number; y: number; z: number; order: number }> = [];
  for (let x = -300; x <= 300; x += TREE_TILE) {
    for (let z = -240; z <= 300; z += TREE_TILE) {
      const px = x + (random() - 0.5) * 4;
      const pz = z + (random() - 0.5) * 4;
      const { distance, height } = heightAt(px, pz);
      const wanted = distance < 45 ? 0.75 : 0.28;
      if (distance < TREE_CLEARANCE + 3 || distance > 95 || random() > wanted) continue;
      spots.push({ x: px, y: height, z: pz, order: random() });
    }
  }
  // Thin out at random, so every part of the lap keeps some forest.
  const kept = spots.sort((a, b) => a.order - b.order).slice(0, TREE_LIMIT);
  const chunks = new Map<string, typeof kept>();
  for (const p of kept) {
    const key = `${Math.floor(p.x / TREE_CHUNK)},${Math.floor(p.z / TREE_CHUNK)}`;
    chunks.set(key, [...(chunks.get(key) ?? []), p]);
  }
  const dummy = new Object3D();
  for (const trees of chunks.values()) {
    const mesh = new InstancedMesh(models.forest.geometry, models.forest.material, trees.length);
    trees.forEach(({ x, y, z }, i) => {
      dummy.position.set(x, y - 0.4, z);
      dummy.rotation.y = Math.floor(random() * 4) * (Math.PI / 2);
      dummy.scale.setScalar(1.15 + random() * 0.5);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Three inflatable arches: one over the start line, two around the lap. */
function createArches(track: Track): Group {
  const group = new Group();
  const palettes = [['#ff5a3c', '#ffffff'], ['#ffd23f', '#12343b'], ['#4f86d9', '#ffffff']];
  palettes.forEach((colours, k) => {
    const s = k * (track.length / 3) + 1.5;
    const p = pointAt(track, s);
    const b = createFaceBuilder();
    const radius = ROAD_HALF_WIDTH + 5.4;
    const tube = 1.15;
    const segments = 14;
    const sides = 7;
    const vertex = (i: number, j: number): Point3 => {
      const a = (i / segments) * Math.PI;
      const c = (j / sides) * Math.PI * 2;
      const r = radius + Math.cos(c) * tube;
      return [Math.cos(a) * r, Math.sin(a) * r * 0.78 - 0.8, Math.sin(c) * tube];
    };
    for (let i = 0; i < segments; i += 1) {
      const hex = colours[Math.floor(i / 2) % 2]!;
      for (let j = 0; j < sides; j += 1) b.quad(vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1), hex);
    }
    const mesh = new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true, side: 2 }));
    mesh.position.set(p.x, p.y, p.z);
    mesh.rotation.y = Math.atan2(p.tx, p.tz);
    mesh.castShadow = true;
    group.add(mesh);
  });
  return group;
}

/** Stepped stands with a crowd of coloured blocks, facing the start straight. */
function createStands(track: Track, random: () => number): Group {
  const group = new Group();
  const shirts = ['#ff5a3c', '#ffd23f', '#ffffff', '#4f86d9', '#f277e8', '#12343b'];
  for (const s of [12, 44, 76]) {
    const b = createFaceBuilder();
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, hex: string) => {
      b.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], hex);
      b.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], hex);
      b.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], hex);
      b.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], hex);
      b.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], hex);
    };
    for (let row = 0; row < 6; row += 1) {
      const y = 0.8 + row * 0.95;
      const z = -row * 1.35;
      box(-13, 13, -3, y, z - 1.35, z, row % 2 ? '#cfdde2' : '#e6eef0');
      for (let seat = -12; seat <= 12; seat += 1.1) {
        if (random() < 0.25) continue;
        const h = 0.75 + random() * 0.35;
        box(seat - 0.3, seat + 0.3, y, y + h, z - 1, z - 0.45, shirts[Math.floor(random() * shirts.length)]!);
        box(seat - 0.2, seat + 0.2, y + h, y + h + 0.38, z - 0.93, z - 0.53, random() < 0.5 ? '#e0a77f' : '#8a5a3c');
      }
    }
    box(-13.5, 13.5, 9.4, 9.8, -9, 1.2, '#ff5a3c');
    for (const x of [-13, 0, 13]) box(x - 0.2, x + 0.2, -3, 9.4, -8.6, -8.2, '#12343b');
    const mesh = new Mesh(b.build(), new MeshLambertMaterial({ vertexColors: true }));
    const p = pointAt(track, s, -(BARRIER_OFFSET + 4.5));
    mesh.position.set(p.x, p.y, p.z);
    mesh.rotation.y = Math.atan2(-p.tz, p.tx);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function createPaddock(models: Models, track: Track, heightAt: HeightMap): Group {
  const group = new Group();
  for (const s of [-30, -52, 24, 50]) {
    const p = pointAt(track, s, BARRIER_OFFSET + 13);
    const mesh = new Mesh(models.tents.geometry, models.tents.material);
    mesh.position.set(p.x, Math.max(heightAt(p.x, p.z).height + 0.3, p.y - 1.6), p.z);
    mesh.rotation.y = Math.atan2(p.tx, p.tz) + Math.PI / 2;
    mesh.scale.setScalar(1.5);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Pale ridges on the horizon. They ignore fog so their colour stays exact. */
function createMountains(random: () => number): Group {
  const group = new Group();
  const layers = [
    { radius: 560, height: 120, colour: '#8fcbd6', count: 26 },
    { radius: 480, height: 70, colour: '#6fb7b4', count: 30 },
  ];
  for (const { radius, height, colour, count } of layers) {
    const cones = new InstancedMesh(new ConeGeometry(1, 1, 5), new MeshBasicMaterial({ color: colour, fog: false }), count);
    const dummy = new Object3D();
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2 + random() * 0.15;
      const h = height * (0.6 + random() * 0.7);
      dummy.position.set(Math.cos(a) * radius, h / 2 - 12, Math.sin(a) * radius);
      dummy.scale.set(h * 1.1, h, h * 1.1);
      dummy.rotation.y = random() * 3;
      dummy.updateMatrix();
      cones.setMatrixAt(i, dummy.matrix);
    }
    group.add(cones);
  }
  return group;
}

function createSky(): Mesh {
  const geometry = new SphereGeometry(850, 24, 12);
  const top = new Color('#3fa9d8');
  const middle = new Color('#9edbe4');
  const low = new Color('#ffe9bd');
  const position = geometry.getAttribute('position');
  const colours: number[] = [];
  for (let i = 0; i < position.count; i += 1) {
    const h = position.getY(i) / 850;
    const c = h < 0.16 ? low.clone().lerp(middle, Math.max(0, h) / 0.16) : middle.clone().lerp(top, Math.min(1, (h - 0.16) / 0.5));
    colours.push(c.r, c.g, c.b);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, side: 1, fog: false, depthWrite: false }));
}

function createBalloonGeometry(colours: readonly [string, string]): BufferGeometry {
  const b = createFaceBuilder();
  const slices = 10;
  const rings: Array<[number, number]> = [[0.6, -7], [4.2, -3], [5.6, 1], [4.6, 4.4], [2.2, 6.4], [0.01, 7]];
  const v = (ring: number, i: number): Point3 => {
    const [r, y] = rings[ring]!;
    const a = (i / slices) * Math.PI * 2;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  for (let ring = 0; ring < rings.length - 1; ring += 1) {
    for (let i = 0; i < slices; i += 1) b.quad(v(ring, i), v(ring + 1, i), v(ring + 1, i + 1), v(ring, i + 1), colours[i % 2]!);
  }
  for (let i = 0; i < 4; i += 1) {
    const a0 = (i / 4) * Math.PI * 2;
    const a1 = ((i + 1) / 4) * Math.PI * 2;
    const p = (a: number, y: number): Point3 => [Math.cos(a), y, Math.sin(a)];
    b.quad(p(a0, -10.5), p(a0, -9), p(a1, -9), p(a1, -10.5), '#8a5a3c');
  }
  return b.build();
}

export interface Scenery {
  group: Group;
  /** Follows the camera so the player can never reach the horizon. */
  backdrop: Group;
  update(seconds: number): void;
}

export function createScenery(track: Track, models: Models): Scenery {
  const random = createRandom(7);
  const heightAt = createHeightMap(track);
  const group = new Group();
  group.add(createGround(heightAt, random), createForest(models, heightAt, random));
  group.add(createArches(track), createStands(track, random), createPaddock(models, track, heightAt));

  const plain: Material = new MeshLambertMaterial({ vertexColors: true });
  const balloons = ([['#ff5a3c', '#ffffff'], ['#ffd23f', '#4f86d9'], ['#f277e8', '#ffffff']] as const).map((colours, i) => {
    const mesh = new Mesh(createBalloonGeometry(colours), plain);
    mesh.position.set([120, -60, 70][i]!, 62 + i * 14, [-60, 10, 130][i]!);
    mesh.scale.setScalar(1.4);
    group.add(mesh);
    return mesh;
  });

  const backdrop = new Group();
  backdrop.add(createSky(), createMountains(random));
  const clouds = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshLambertMaterial({ color: '#ffffff', emissive: '#9fb8c4', flatShading: true, fog: false }), 60);
  const dummy = new Object3D();
  for (let i = 0; i < 60; i += 1) {
    const cloud = Math.floor(i / 4);
    const a = cloud * 2.4;
    const r = 420 + (cloud % 3) * 60;
    dummy.position.set(Math.cos(a) * r + (i % 4) * 19 - 28, 165 + (cloud % 5) * 26 + random() * 4, Math.sin(a) * r);
    const big = i % 4 === 1 || i % 4 === 2 ? 1.5 : 0.9;
    dummy.scale.set(17 * big, 9 * big, 13 * big);
    dummy.updateMatrix();
    clouds.setMatrixAt(i, dummy.matrix);
  }
  backdrop.add(clouds);

  return {
    group,
    backdrop,
    update(seconds) {
      balloons.forEach((m, i) => {
        m.position.y = 62 + i * 14 + Math.sin(seconds * 0.4 + i * 2) * 3;
        m.rotation.y = seconds * 0.05;
      });
    },
  };
}
