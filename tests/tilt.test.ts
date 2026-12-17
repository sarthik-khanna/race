import { describe, expect, test } from 'vitest';
import {
  createTiltTracker, gravityFromAngles, measure, shapeAxis, toControls, type Vec3,
} from '../src/controller/tilt.ts';

const RAD = Math.PI / 180;

/**
 * World "up" seen from the phone for a landscape hold: `lean` is degrees from upright
 * (90 = flat on a table), `wheel` is clockwise steering-wheel rotation.
 */
function hold(lean: number, wheel: number, screenAngle: 90 | 270): Vec3 {
  const right = -Math.sin(wheel * RAD) * Math.cos(lean * RAD);
  const top = Math.cos(wheel * RAD) * Math.cos(lean * RAD);
  const z = Math.sin(lean * RAD);
  return screenAngle === 90 ? { x: top, y: -right, z } : { x: -top, y: right, z };
}

describe('gravityFromAngles', () => {
  test.each([
    ['flat on a table', 0, 0, { x: 0, y: 0, z: 1 }],
    ['upright portrait', 90, 0, { x: 0, y: 1, z: 0 }],
    ['right edge down', 0, 90, { x: -1, y: 0, z: 0 }],
    ['left edge down', 0, -90, { x: 1, y: 0, z: 0 }],
  ])('%s', (_name, beta, gamma, expected) => {
    const g = gravityFromAngles(beta, gamma);
    expect(g.x).toBeCloseTo(expected.x);
    expect(g.y).toBeCloseTo(expected.y);
    expect(g.z).toBeCloseTo(expected.z);
  });

  test('stays continuous where the raw angles jump (landscape, upright)', () => {
    // Two descriptions of almost the same pose, just before and after the sensor flips.
    const before = gravityFromAngles(0, -89.9);
    const after = gravityFromAngles(180, 89.9);
    expect(before.x).toBeCloseTo(after.x, 2);
    expect(before.y).toBeCloseTo(after.y, 2);
    expect(before.z).toBeCloseTo(after.z, 2);
  });
});

describe.each([90, 270] as const)('landscape with screen angle %i', (angle) => {
  test('tilting the top edge away raises pitch', () => {
    expect(measure(hold(40, 0, angle), angle).pitch).toBeCloseTo(40);
    expect(measure(hold(60, 0, angle), angle).pitch).toBeCloseTo(60);
    expect(measure(hold(-10, 0, angle), angle).pitch).toBeCloseTo(-10);
  });

  test('turning clockwise is positive roll', () => {
    expect(measure(hold(40, 25, angle), angle).roll).toBeGreaterThan(15);
    expect(measure(hold(40, -25, angle), angle).roll).toBeLessThan(-15);
  });

  test('steering does not change the gas', () => {
    expect(measure(hold(40, 45, angle), angle).pitch).toBeCloseTo(40);
  });
});

describe('toControls', () => {
  const neutral = { pitch: 40, roll: 0 };

  test('is at rest in the neutral pose and inside the dead zone', () => {
    const rest = { steer: 0, throttle: 0, brake: 0 };
    expect(toControls(neutral, neutral)).toEqual(rest);
    expect(toControls({ pitch: 42, roll: 2 }, neutral)).toEqual(rest);
  });

  test('forward is gas and back is brake, in proportion, never both', () => {
    const soft = toControls({ pitch: 50, roll: 0 }, neutral);
    const hard = toControls({ pitch: 75, roll: 0 }, neutral);
    expect(soft.throttle).toBeGreaterThan(0.1);
    expect(soft.throttle).toBeLessThan(0.6);
    expect(soft.brake).toBe(0);
    expect(hard.throttle).toBe(1);
    expect(toControls({ pitch: 10, roll: 0 }, neutral)).toMatchObject({ throttle: 0, brake: 1 });
  });

  test('a neutral roll offset is cancelled', () => {
    expect(toControls({ pitch: 40, roll: 8 }, { pitch: 40, roll: 8 }).steer).toBe(0);
  });
});

test('shapeAxis starts smoothly at the edge of the dead zone', () => {
  expect(shapeAxis(3, 3, 30)).toBe(0);
  expect(shapeAxis(3.1, 3, 30)).toBeLessThan(0.02);
  expect(shapeAxis(-30, 3, 30)).toBe(-1);
  expect(shapeAxis(90, 3, 30)).toBe(1);
});

describe('tilt tracker', () => {
  const settle = (t: ReturnType<typeof createTiltTracker>, g: Vec3, angle: number, from: number) => {
    for (let i = 0; i < 60; i += 1) t.update(g, angle, from + i * 16);
  };

  test('smooths jitter but follows a real movement', () => {
    const tracker = createTiltTracker();
    tracker.update(hold(40, 0, 90), 90, 0);
    tracker.update(hold(70, 0, 90), 90, 16);
    expect(tracker.pose()!.pitch).toBeLessThan(55);
    settle(tracker, hold(70, 0, 90), 90, 32);
    expect(tracker.pose()!.pitch).toBeCloseTo(70, 0);
  });

  test('calibrate makes the current pose neutral', () => {
    const tracker = createTiltTracker();
    expect(tracker.calibrate()).toBe(false);
    settle(tracker, hold(55, 5, 90), 90, 0);
    expect(tracker.calibrate()).toBe(true);
    expect(tracker.controls()).toEqual({ steer: 0, throttle: 0, brake: 0 });
  });

  test('turning the phone to the other landscape side keeps the calibration', () => {
    const tracker = createTiltTracker();
    settle(tracker, hold(50, 0, 90), 90, 0);
    tracker.calibrate();
    settle(tracker, hold(50, 0, 270), 270, 2000);
    const { steer, throttle, brake } = tracker.controls();
    expect([steer, throttle, brake]).toEqual([0, 0, 0]);
  });

  test('corrects a browser that reports landscape the wrong way round', () => {
    const tracker = createTiltTracker();
    settle(tracker, hold(40, 0, 90), 270, 0);
    tracker.calibrate();
    settle(tracker, hold(40, 30, 90), 270, 2000);
    expect(tracker.controls().steer).toBeGreaterThan(0.3);
  });
});
