import { expect, test } from 'vitest';
import {
  BARRIER_OFFSET, createTrack, locate, pointAt, racingLineAt, ROAD_HALF_WIDTH, trackDelta,
} from '../src/sim/track.ts';

const track = createTrack();
const n = track.points.length;

test('is a closed loop of sensible length with even spacing', () => {
  expect(track.length).toBeGreaterThan(1100);
  expect(track.length).toBeLessThan(1900);
  track.points.forEach((p, i) => {
    const q = track.points[(i + 1) % n]!;
    expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeCloseTo(track.spacing, 0);
  });
});

test('corners are never tighter than the barriers allow', () => {
  const tightest = Math.max(...track.points.map((p) => Math.abs(p.curvature)));
  expect(1 / tightest).toBeGreaterThan(BARRIER_OFFSET + 8);
});

test('separate parts of the track never touch', () => {
  for (let i = 0; i < n; i += 4) {
    for (let j = i + 4; j < n; j += 4) {
      const along = Math.abs(trackDelta(i * track.spacing, j * track.spacing, track.length));
      if (along < 90) continue;
      const p = track.points[i]!;
      const q = track.points[j]!;
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(BARRIER_OFFSET * 2 + 12);
    }
  }
});

test('locate is the inverse of pointAt, with and without a hint', () => {
  for (let s = 3; s < track.length; s += 37) {
    for (const lateral of [-6, 0, 5]) {
      const p = pointAt(track, s, lateral);
      for (const found of [locate(track, p.x, p.z), locate(track, p.x, p.z, s)]) {
        expect(Math.abs(trackDelta(found.s, s, track.length))).toBeLessThan(1.5);
        expect(found.lateral).toBeCloseTo(lateral, 0);
      }
    }
  }
});

test('positive curvature is a right-hand bend and the racing line cuts towards it', () => {
  const apex = track.points.reduce((a, p, i) => (Math.abs(p.curvature) > Math.abs(track.points[a]!.curvature) ? i : a), 0);
  const s = apex * track.spacing;
  expect(Math.sign(racingLineAt(track, s))).toBe(Math.sign(track.points[apex]!.curvature));
  expect(Math.max(...track.racingLine.map(Math.abs))).toBeLessThan(ROAD_HALF_WIDTH);
});
