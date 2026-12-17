/** The circuit: a closed spline resampled into evenly spaced points. Pure data, no rendering. */

export const ROAD_HALF_WIDTH = 7;
export const KERB_WIDTH = 1.2;
export const BARRIER_OFFSET = 10.5;
const SAMPLE_SPACING = 2.5;
const SPLINE_STEPS = 40;

/** x, z and elevation in metres. Cars drive through them in order. */
const CONTROL_POINTS: ReadonlyArray<readonly [number, number, number]> = [
  [-60, -130, 0], [40, -135, 0], [140, -125, 1], [205, -80, 4], [200, -15, 7],
  [140, 12, 8], [80, -20, 6], [25, -45, 4], [-30, -20, 3], [-20, 40, 4],
  [50, 72, 7], [130, 80, 10], [178, 118, 11], [165, 172, 9], [100, 192, 6],
  [0, 168, 3], [-75, 135, 1], [-116, 72, 2], [-118, 12, 5], [-158, -32, 6],
  [-186, -86, 3], [-138, -126, 1],
];

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  /** Unit direction of travel. */
  tx: number;
  tz: number;
  /** Signed, in 1/m. Positive bends to the right. */
  curvature: number;
}

/** Where something is relative to the track. */
export interface TrackPosition {
  /** Metres from the start line along the centre. */
  s: number;
  /** Metres from the centre, positive to the right. */
  lateral: number;
}

export interface Track {
  points: readonly TrackPoint[];
  spacing: number;
  length: number;
  /** Sideways offset of the fastest line at each point. */
  racingLine: readonly number[];
}

type Vec = { x: number; y: number; z: number };

function spline(a: number, b: number, c: number, d: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
}

function sampleSpline(): Vec[] {
  const n = CONTROL_POINTS.length;
  const at = (i: number) => CONTROL_POINTS[(i + n) % n]!;
  return CONTROL_POINTS.flatMap((_, i) =>
    Array.from({ length: SPLINE_STEPS }, (_unused, k) => {
      const t = k / SPLINE_STEPS;
      const axis = (j: 0 | 1 | 2) => spline(at(i - 1)[j], at(i)[j], at(i + 1)[j], at(i + 2)[j], t);
      return { x: axis(0), z: axis(1), y: axis(2) };
    }),
  );
}

/** Walks the raw spline and drops a point every `spacing` metres. */
function resample(raw: readonly Vec[]): { points: Vec[]; spacing: number; length: number } {
  const lengths = raw.map((p, i) => {
    const q = raw[(i + 1) % raw.length]!;
    return Math.hypot(q.x - p.x, q.z - p.z);
  });
  const length = lengths.reduce((sum, v) => sum + v, 0);
  const count = Math.round(length / SAMPLE_SPACING);
  const spacing = length / count;
  const points: Vec[] = [];
  let segment = 0;
  let passed = 0;
  for (let i = 0; i < count; i += 1) {
    const target = i * spacing;
    while (passed + lengths[segment]! < target) {
      passed += lengths[segment]!;
      segment += 1;
    }
    const p = raw[segment]!;
    const q = raw[(segment + 1) % raw.length]!;
    const f = (target - passed) / lengths[segment]!;
    points.push({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, z: p.z + (q.z - p.z) * f });
  }
  return { points, spacing, length };
}

function curvatureOf(a: { x: number; z: number }, b: { x: number; z: number }, c: { x: number; z: number }): number {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const bcx = c.x - b.x;
  const bcz = c.z - b.z;
  const cross = abx * bcz - abz * bcx;
  const product = Math.hypot(abx, abz) * Math.hypot(bcx, bcz) * Math.hypot(c.x - a.x, c.z - a.z);
  return product === 0 ? 0 : (2 * cross) / product;
}

/**
 * Bends the line as gently as the road allows: wide in, close at the apex, wide out.
 * Gradient descent on squared curvature, coarse steps first so long bends settle too.
 */
function findRacingLine(points: readonly TrackPoint[]): number[] {
  const LIMIT = ROAD_HALF_WIDTH - 2;
  const REACHES = [16, 8, 4];
  const PASSES = 500;
  const STEP = 0.06;
  const n = points.length;
  let offsets = points.map(() => 0);
  for (const reach of REACHES) {
    for (let pass = 0; pass < PASSES; pass += 1) {
      const line = points.map((p, i) => ({ x: p.x - p.tz * offsets[i]!, z: p.z + p.tx * offsets[i]! }));
      const bend = line.map((p, i) => {
        const a = line[(i - reach + n) % n]!;
        const b = line[(i + reach) % n]!;
        return { x: a.x - 2 * p.x + b.x, z: a.z - 2 * p.z + b.z };
      });
      offsets = points.map((p, i) => {
        const a = bend[(i - reach + n) % n]!;
        const b = bend[(i + reach) % n]!;
        const gx = a.x - 2 * bend[i]!.x + b.x;
        const gz = a.z - 2 * bend[i]!.z + b.z;
        const push = -(gx * -p.tz + gz * p.tx) * STEP;
        return Math.min(LIMIT, Math.max(-LIMIT, offsets[i]! + push));
      });
    }
  }
  return offsets;
}

export function createTrack(): Track {
  const { points: raw, spacing, length } = resample(sampleSpline());
  const n = raw.length;
  const at = (i: number) => raw[(i + n) % n]!;
  const points = raw.map((p, i): TrackPoint => {
    const a = at(i - 1);
    const b = at(i + 1);
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    return {
      ...p,
      tx: (b.x - a.x) / d,
      tz: (b.z - a.z) / d,
      curvature: curvatureOf(at(i - 3), p, at(i + 3)),
    };
  });
  return { points, spacing, length, racingLine: findRacingLine(points) };
}

export const wrap = (s: number, length: number): number => ((s % length) + length) % length;

/** Shortest signed distance from `from` to `to` around the loop. */
export function trackDelta(from: number, to: number, length: number): number {
  const d = wrap(to - from, length);
  return d > length / 2 ? d - length : d;
}

/** Interpolated point on the track, `lateral` metres right of the centre. */
export function pointAt(track: Track, s: number, lateral = 0): TrackPoint {
  const f = wrap(s, track.length) / track.spacing;
  const i = Math.floor(f) % track.points.length;
  const a = track.points[i]!;
  const b = track.points[(i + 1) % track.points.length]!;
  const t = f - Math.floor(f);
  const mix = (p: number, q: number) => p + (q - p) * t;
  const tx = mix(a.tx, b.tx);
  const tz = mix(a.tz, b.tz);
  const d = Math.hypot(tx, tz);
  return {
    x: mix(a.x, b.x) - (tz / d) * lateral,
    y: mix(a.y, b.y),
    z: mix(a.z, b.z) + (tx / d) * lateral,
    tx: tx / d,
    tz: tz / d,
    curvature: mix(a.curvature, b.curvature),
  };
}

export function racingLineAt(track: Track, s: number): number {
  const f = wrap(s, track.length) / track.spacing;
  const i = Math.floor(f) % track.racingLine.length;
  const a = track.racingLine[i]!;
  const b = track.racingLine[(i + 1) % track.racingLine.length]!;
  return a + (b - a) * (f - Math.floor(f));
}

/** Finds the closest track position, searching only around the last known one when given. */
export function locate(track: Track, x: number, z: number, nearS?: number): TrackPosition {
  const n = track.points.length;
  const reach = nearS === undefined ? Math.ceil(n / 2) : 12;
  const start = nearS === undefined ? 0 : Math.round(nearS / track.spacing);
  let best = 0;
  let bestDistance = Infinity;
  for (let k = -reach; k <= reach; k += 1) {
    const i = (start + k + n * 2) % n;
    const p = track.points[i]!;
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  const p = track.points[best]!;
  const dx = x - p.x;
  const dz = z - p.z;
  return {
    s: wrap(best * track.spacing + dx * p.tx + dz * p.tz, track.length),
    lateral: dx * -p.tz + dz * p.tx,
  };
}
