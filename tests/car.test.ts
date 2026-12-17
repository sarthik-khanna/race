import { describe, expect, test } from 'vitest';
import { collide, stepCar, type CarControls, type CarState } from '../src/sim/car.ts';
import { ENTRANTS, STEP } from '../src/sim/race.ts';
import { BARRIER_OFFSET, createTrack, pointAt } from '../src/sim/track.ts';

const track = createTrack();
const spec = ENTRANTS[0]!.spec;
const idle: CarControls = { steer: 0, throttle: 0, brake: 0 };

function parked(s = 60, lateral = 0): CarState {
  const p = pointAt(track, s, lateral);
  return {
    x: p.x, z: p.z, heading: Math.atan2(p.tx, p.tz), vx: 0, vz: 0, yawRate: 0,
    s, lateral, progress: s, speed: 0, slip: 0, offRoad: false, impact: 0,
  };
}

function run(car: CarState, controls: Partial<CarControls>, seconds: number): CarState {
  let state = car;
  for (let t = 0; t < seconds; t += STEP) state = stepCar(state, { ...idle, ...controls }, spec, track, STEP);
  return state;
}

describe('pedals', () => {
  test('gas is proportional and never exceeds top speed', () => {
    expect(run(parked(), { throttle: 1 }, 1).speed).toBeGreaterThan(run(parked(), { throttle: 0.4 }, 1).speed + 3);
    expect(run(parked(), { throttle: 1 }, 4).speed).toBeLessThanOrEqual(spec.topSpeed);
  });

  test('brake stops the car, then reverses it', () => {
    const fast = run(parked(), { throttle: 1 }, 2);
    expect(run(fast, { brake: 1 }, 0.5).speed).toBeLessThan(fast.speed - 10);
    expect(run(fast, { brake: 1 }, 4).speed).toBeLessThan(-3);
  });

  test('gas gets out of reverse', () => {
    expect(run(run(parked(), { brake: 1 }, 2), { throttle: 1 }, 1.5).speed).toBeGreaterThan(5);
  });

  test('a car without input rolls to a complete stop', () => {
    expect(run(run(parked(), { throttle: 1 }, 0.5), {}, 6).speed).toBe(0);
  });
});

test('steering right moves the car to the right, and it does not turn on the spot', () => {
  const rolling = run(parked(), { throttle: 1 }, 0.6);
  expect(run(rolling, { steer: 1, throttle: 0.5 }, 0.5).lateral).toBeGreaterThan(0.5);
  expect(run(rolling, { steer: -1, throttle: 0.5 }, 0.5).lateral).toBeLessThan(-0.5);
  expect(run(parked(), { steer: 1 }, 1).heading).toBeCloseTo(parked().heading);
});

test('the barrier holds at full speed and the car can drive away again', () => {
  let car = run(parked(), { throttle: 1 }, 2);
  let hardest = 0;
  for (let t = 0; t < 4; t += STEP) {
    car = stepCar(car, { steer: 1, throttle: 1, brake: 0 }, spec, track, STEP);
    hardest = Math.max(hardest, car.impact);
    expect(Math.abs(car.lateral)).toBeLessThan(BARRIER_OFFSET);
  }
  expect(hardest).toBeGreaterThan(2);
  const turnedAway = run(car, { steer: -0.5, throttle: 1 }, 0.5);
  expect(run(turnedAway, { throttle: 1 }, 0.8).speed).toBeGreaterThan(15);
});

test('a rear-end hit separates the cars and passes speed forward', () => {
  const back = { ...parked(60), vx: 20, speed: 20 };
  const front = parked(63);
  const [a, b] = collide(back, front)!;
  expect(b.vx).toBeGreaterThan(5);
  expect(a.vx).toBeLessThan(20);
  expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(Math.hypot(back.x - front.x, back.z - front.z));
  expect(collide(parked(60), parked(80))).toBeNull();
});
