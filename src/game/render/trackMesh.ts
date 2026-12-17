import { Group, Mesh, MeshLambertMaterial } from 'three';
import { BARRIER_OFFSET, KERB_WIDTH, pointAt, ROAD_HALF_WIDTH, type Track } from '../../sim/track.ts';
import { createFaceBuilder, type Point3 } from './geometry.ts';

const CHUNK_POINTS = 46;
const ROAD_A = '#5b6070';
const ROAD_B = '#555a69';
const LINE = '#f4f1e8';
const CORAL = '#ff5a3c';
const SUN = '#ffd23f';
const INK = '#12343b';
const VERGE = '#e9cf93';
const BANK = '#6fc07f';
const BARRIER_SIDE = '#d9e4e8';

const KERB_CURVE = 0.009;
const CHEVRON_CURVE = 0.016;
const BARRIER_HEIGHT = 1.05;
const BARRIER_DEPTH = 0.7;
const BANK_WIDTH = 9;
const BANK_DROP = 2.6;
const LINE_WIDTH = 0.28;

type Builder = ReturnType<typeof createFaceBuilder>;

/** The road, kerbs, barriers and verges, split into chunks so off-screen parts are skipped. */
export function createTrackMesh(track: Track): Group {
  const group = new Group();
  const material = new MeshLambertMaterial({ vertexColors: true });
  const n = track.points.length;
  const at = (i: number, lateral: number, lift: number): Point3 => {
    const p = track.points[i % n]!;
    return [p.x - p.tz * lateral, p.y + lift, p.z + p.tx * lateral];
  };

  const strip = (b: Builder, i: number, l0: number, h0: number, l1: number, h1: number, hex: string) =>
    b.quad(at(i, l0, h0), at(i, l1, h1), at(i + 1, l1, h1), at(i + 1, l0, h0), hex);

  function barrier(b: Builder, i: number, side: 1 | -1): void {
    const { curvature } = track.points[i % n]!;
    const isOuter = Math.sign(curvature) === -side;
    const chevrons = isOuter && Math.abs(curvature) > CHEVRON_CURVE;
    const panel = Math.floor(i / 2) % 2 === 0;
    const face = chevrons ? (panel ? SUN : INK) : panel ? LINE : CORAL;
    const inner = BARRIER_OFFSET * side;
    const outer = (BARRIER_OFFSET + BARRIER_DEPTH) * side;
    const [left, right] = side === 1 ? [inner, outer] : [outer, inner];
    const leftColour = side === 1 ? face : BARRIER_SIDE;
    const rightColour = side === 1 ? BARRIER_SIDE : face;
    strip(b, i, left, 0, left, BARRIER_HEIGHT, leftColour);
    strip(b, i, left, BARRIER_HEIGHT, right, BARRIER_HEIGHT, BARRIER_SIDE);
    strip(b, i, right, BARRIER_HEIGHT, right, 0, rightColour);
  }

  function section(b: Builder, i: number): void {
    const { curvature } = track.points[i % n]!;
    const edge = ROAD_HALF_WIDTH;
    strip(b, i, -edge, 0, edge, 0, Math.floor(i / 4) % 2 === 0 ? ROAD_A : ROAD_B);
    strip(b, i, -edge + 0.2, 0.02, -edge + 0.2 + LINE_WIDTH, 0.02, LINE);
    strip(b, i, edge - 0.2 - LINE_WIDTH, 0.02, edge - 0.2, 0.02, LINE);
    if (i % 6 < 2) strip(b, i, -LINE_WIDTH / 2, 0.02, LINE_WIDTH / 2, 0.02, LINE);

    const kerbed = Math.abs(curvature) > KERB_CURVE;
    const kerb = kerbed ? (i % 2 === 0 ? CORAL : LINE) : VERGE;
    const rim = edge + KERB_WIDTH;
    strip(b, i, -rim, 0, -edge, 0, kerb);
    strip(b, i, edge, 0, rim, 0, kerb);
    strip(b, i, -BARRIER_OFFSET, 0, -rim, 0, VERGE);
    strip(b, i, rim, 0, BARRIER_OFFSET, 0, VERGE);
    barrier(b, i, 1);
    barrier(b, i, -1);
    const wall = BARRIER_OFFSET + BARRIER_DEPTH;
    strip(b, i, -wall - BANK_WIDTH, -BANK_DROP, -wall, 0.3, BANK);
    strip(b, i, wall, 0.3, wall + BANK_WIDTH, -BANK_DROP, BANK);
  }

  for (let from = 0; from < n; from += CHUNK_POINTS) {
    const builder = createFaceBuilder();
    for (let i = from; i < Math.min(from + CHUNK_POINTS, n); i += 1) section(builder, i);
    const mesh = new Mesh(builder.build(), material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  group.add(createStartLine(track, material));
  return group;
}

/** Chequered line and grid boxes. */
function createStartLine(track: Track, material: MeshLambertMaterial): Mesh {
  const b = createFaceBuilder();
  const patch = (s0: number, s1: number, l0: number, l1: number, hex: string) => {
    const corner = (s: number, l: number): Point3 => {
      const p = pointAt(track, s, l);
      return [p.x, p.y + 0.035, p.z];
    };
    b.quad(corner(s0, l0), corner(s0, l1), corner(s1, l1), corner(s1, l0), hex);
  };
  const columns = 14;
  const width = (ROAD_HALF_WIDTH * 2) / columns;
  for (let row = 0; row < 3; row += 1) {
    for (let c = 0; c < columns; c += 1) {
      const l = -ROAD_HALF_WIDTH + c * width;
      patch(row, row + 1, l, l + width, (row + c) % 2 === 0 ? LINE : INK);
    }
  }
  for (let slot = 0; slot < 6; slot += 1) {
    const front = -(9 + slot * 6.5) + 2.8;
    const middle = slot % 2 === 0 ? -3.2 : 3.2;
    patch(front, front + 0.25, middle - 1.7, middle + 1.7, LINE);
    patch(front - 1.8, front, middle - 1.7, middle - 1.45, LINE);
    patch(front - 1.8, front, middle + 1.45, middle + 1.7, LINE);
  }
  const mesh = new Mesh(b.build(), material);
  mesh.receiveShadow = true;
  return mesh;
}
