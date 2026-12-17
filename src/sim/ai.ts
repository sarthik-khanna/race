import { forwardOf, wrapAngle, type CarControls, type CarState } from './car.ts';
import { pointAt, racingLineAt, ROAD_HALF_WIDTH, trackDelta, wrap, type Track } from './track.ts';

/** Computer drivers. They use the same physics and the same controls as the player. */

export interface Driver {
  /** Share of the theoretical cornering speed this driver dares to use. */
  skill: number;
  /** Personal sideways preference in metres, so the field does not drive in one queue. */
  bias: number;
  /** How closely they follow the racing line. */
  lineLove: number;
}

export interface AiMemory {
  /** Sideways position the driver is aiming for right now. */
  lane: number;
  /** Seconds spent barely moving. */
  stuckFor: number;
}

export interface AiDecision {
  controls: CarControls;
  memory: AiMemory;
}

const REFERENCE_GRIP = 25;
const PROFILE_BRAKING = 17;
const MAX_PROFILE_SPEED = 80;
const LANE_LIMIT = ROAD_HALF_WIDTH - 1.4;
const CAR_GAP = 3.1;
const LANE_CHANGE_SPEED = 6.5;
const STUCK_SPEED = 2.5;
export const STUCK_REVERSE_AFTER = 1.2;
export const STUCK_RESCUE_AFTER = 4;

/** Highest speed at every track point that still makes the corners ahead. */
export function speedProfile(track: Track): number[] {
  const n = track.points.length;
  const place = (i: number) => pointAt(track, i * track.spacing, track.racingLine[(i + n) % n]);
  const speeds = track.points.map((_, i) => {
    const a = place(i - 4);
    const b = place(i);
    const c = place(i + 4);
    const turn = wrapAngle(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z));
    const distance = (Math.hypot(b.x - a.x, b.z - a.z) + Math.hypot(c.x - b.x, c.z - b.z)) / 2;
    return Math.min(MAX_PROFILE_SPEED, Math.sqrt(REFERENCE_GRIP / Math.max(Math.abs(turn) / distance, 1e-4)));
  });
  // Two laps backwards, so braking for turn 1 also reaches back across the start line.
  for (let k = 2 * n - 1; k >= 0; k -= 1) {
    const i = k % n;
    const after = speeds[(i + 1) % n]!;
    speeds[i] = Math.min(speeds[i]!, Math.sqrt(after * after + 2 * PROFILE_BRAKING * track.spacing));
  }
  return speeds;
}

interface Neighbour {
  ahead: number;
  lateral: number;
  speed: number;
}

/** Picks a free side to pass on, or null when both are taken. */
function passingLane(blocker: Neighbour, others: readonly Neighbour[], from: number): number | null {
  const options = [blocker.lateral - CAR_GAP, blocker.lateral + CAR_GAP].filter(
    (lane) =>
      Math.abs(lane) <= LANE_LIMIT &&
      !others.some((o) => o !== blocker && o.ahead > -6 && o.ahead < blocker.ahead + 8 && Math.abs(o.lateral - lane) < CAR_GAP - 0.5),
  );
  if (options.length === 0) return null;
  return options.reduce((a, b) => (Math.abs(a - from) <= Math.abs(b - from) ? a : b));
}

function chooseLane(
  car: CarState,
  wanted: number,
  neighbours: readonly Neighbour[],
): { lane: number; speedCap: number } {
  let lane = wanted;
  let speedCap = Infinity;
  const blocker = neighbours
    .filter((o) => o.ahead > 0 && o.ahead < 10 + car.speed * 0.45)
    .filter((o) => Math.min(Math.abs(o.lateral - car.lateral), Math.abs(o.lateral - wanted)) < CAR_GAP - 0.4)
    .filter((o) => o.speed < car.speed + 2)
    .sort((a, b) => a.ahead - b.ahead)[0];
  if (blocker) {
    const pass = passingLane(blocker, neighbours, car.lateral);
    if (pass !== null) lane = pass;
    const clear = Math.abs(blocker.lateral - car.lateral) > CAR_GAP - 0.7;
    // Still behind them: keep a gap that shrinks as it gets safe to go around.
    if (!clear) speedCap = blocker.speed + Math.max(-4, (blocker.ahead - 6.5) * 0.9);
  }
  // Never turn into somebody who is already alongside.
  for (const o of neighbours) {
    if (Math.abs(o.ahead) > 5.5) continue;
    if (o.lateral >= car.lateral) lane = Math.min(lane, o.lateral - CAR_GAP);
    else lane = Math.max(lane, o.lateral + CAR_GAP);
  }
  return { lane: Math.min(LANE_LIMIT, Math.max(-LANE_LIMIT, lane)), speedCap };
}

export function drive(
  car: CarState,
  others: readonly CarState[],
  driver: Driver,
  memory: AiMemory,
  pace: number,
  track: Track,
  profile: readonly number[],
  dt: number,
): AiDecision {
  const neighbours = others
    .map((o) => ({ ahead: trackDelta(car.s, o.s, track.length), lateral: o.lateral, speed: o.speed }))
    .filter((o) => Math.abs(o.ahead) < 45);

  const lookAhead = 7 + Math.max(0, car.speed) * 0.34;
  const line = racingLineAt(track, car.s + lookAhead) * driver.lineLove + driver.bias;
  const { lane: goal, speedCap } = chooseLane(car, line, neighbours);
  const maxShift = LANE_CHANGE_SPEED * dt;
  const lane = memory.lane + Math.min(maxShift, Math.max(-maxShift, goal - memory.lane));

  const target = pointAt(track, car.s + lookAhead, lane);
  const error = wrapAngle(Math.atan2(target.x - car.x, target.z - car.z) - car.heading);
  const stuckFor = Math.abs(car.speed) < STUCK_SPEED ? memory.stuckFor + dt : 0;
  if (stuckFor > STUCK_REVERSE_AFTER) {
    // Nose against something: back out with the wheel turned the other way.
    return { controls: { steer: Math.sign(error), throttle: 0, brake: 1 }, memory: { lane, stuckFor } };
  }

  // Off the fast line the corners are tighter, so leave a margin.
  const offLine = Math.min(1, Math.abs(car.lateral - racingLineAt(track, car.s)) / 8);
  const index = Math.floor(wrap(car.s + car.speed * 0.12, track.length) / track.spacing) % profile.length;
  const limit = Math.min(profile[index]! * driver.skill * pace * (1 - offLine * 0.1), speedCap);
  const gap = limit - car.speed;
  const yawNeeded = (2 * Math.max(car.speed, 6) * Math.sin(error)) / lookAhead;
  const yawAvailable = Math.min(Math.max(car.speed, 1) / 7.5, REFERENCE_GRIP / Math.max(car.speed, 1));
  return {
    controls: {
      steer: Math.min(1, Math.max(-1, -yawNeeded / yawAvailable)),
      throttle: gap > 0 ? Math.min(1, 0.25 + gap * 0.5) : 0,
      brake: gap < -1 ? Math.min(1, -gap * 0.14) : 0,
    },
    memory: { lane, stuckFor },
  };
}

/** Puts a hopelessly stuck car back on the road, pointing the right way. */
export function rescue(car: CarState, track: Track): CarState {
  const lateral = Math.min(4, Math.max(-4, car.lateral));
  const p = pointAt(track, car.s, lateral);
  const heading = Math.atan2(p.tx, p.tz);
  const f = forwardOf(heading);
  return { ...car, x: p.x, z: p.z, lateral, heading, vx: f.x * 6, vz: f.z * 6, speed: 6, yawRate: 0, slip: 0, offRoad: false };
}
