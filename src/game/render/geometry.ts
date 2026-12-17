import { BufferGeometry, Color, Float32BufferAttribute } from 'three';

export type Point3 = readonly [number, number, number];

/** Collects flat-coloured faces into one geometry, so many shapes cost one draw call. */
export function createFaceBuilder() {
  const positions: number[] = [];
  const colours: number[] = [];
  const colour = new Color();

  function triangle(a: Point3, b: Point3, c: Point3, hex: string): void {
    positions.push(...a, ...b, ...c);
    colour.set(hex);
    for (let i = 0; i < 3; i += 1) colours.push(colour.r, colour.g, colour.b);
  }

  return {
    triangle,
    /** Corners counter-clockwise as seen from the visible side. */
    quad(a: Point3, b: Point3, c: Point3, d: Point3, hex: string): void {
      triangle(a, b, c, hex);
      triangle(a, c, d, hex);
    },
    build(): BufferGeometry {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
      geometry.computeVertexNormals();
      return geometry;
    },
  };
}

/** Repeatable random numbers, so the scenery looks the same every time. */
export function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
