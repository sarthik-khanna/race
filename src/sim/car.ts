import { BARRIER_OFFSET, KERB_WIDTH, locate, ROAD_HALF_WIDTH, trackDelta, type Track } from './track.ts';

/** Arcade car physics in metres and seconds. Every function returns new state. */

export interface CarControls {
  /** -1 left, 1 right. */
  steer: number;
  throttle: number;
  brake: number;
}

export interface CarSpec {
  topSpeed: number;
  acceleration: number;
  /** Sideways acceleration the tyres can hold, in m/s². */
  grip: number;
}

export interface CarState {
  x: number;
  z: number;
  /** Radians around the vertical axis. 0 faces +z, and turning left increases it. */
  heading: number;
  vx: number;
  vz: number;
  yawRate: number;
  /** Position along the lap, sideways offset, and total distance raced. */
  s: number;
  lateral: number;
  progress: number;
  /** Speed along the nose, negative in reverse. */
  speed: number;
  /** Sideways sliding speed, for smoke and tyre noise. */
  slip: number;
  offRoad: boolean;
  /** Strength of a crash during this step, in m/s. Zero most of the time. */
  impact: number;
}

export const CAR_RADIUS = 1.2;
/** Each car is two circles, this far in front of and behind its centre. */
const CIRCLE_OFFSET = 0.95;
const BRAKE_DECELERATION = 30;
const REVERSE_ACCELERATION = 9;
const REVERSE_TOP_SPEED = 11;
const ROLLING_DRAG = 3;
const AIR_DRAG = 0.04;
const OFF_ROAD_TOP_SPEED = 0.5;
const OFF_ROAD_DRAG = 16;
const MIN_TURN_RADIUS = 7.5;
const YAW_RESPONSE = 9;
const TYRE_BITE = 8;
const DRIFT_BITE = 2.6;
const DRIFT_MIN_SPEED = 16;
const WALL_LIMIT = BARRIER_OFFSET - 1.3;
const WALL_BOUNCE = 0.35;
const CAR_BOUNCE = 0.35;

export const forwardOf = (heading: number) => ({ x: Math.sin(heading), z: Math.cos(heading) });

export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

function driveForce(speed: number, c: CarControls, spec: CarSpec, offRoad: boolean): number {
  const top = offRoad ? spec.topSpeed * OFF_ROAD_TOP_SPEED : spec.topSpeed;
  const drag = Math.sign(speed) * (ROLLING_DRAG + AIR_DRAG * Math.abs(speed));
  const offRoadDrag = offRoad && speed > top ? OFF_ROAD_DRAG : 0;
  if (c.brake > 0 && speed > 0.5) return -c.brake * BRAKE_DECELERATION - drag;
  if (c.brake > 0) {
    return -c.brake * REVERSE_ACCELERATION * Math.max(0, 1 + speed / REVERSE_TOP_SPEED);
  }
  if (c.throttle > 0) {
    const pull = c.throttle * spec.acceleration * Math.max(0, 1 - (speed / top) ** 2);
    // Easing off the gas should slow the car gently, not cancel the gas itself.
    return (speed < 0 ? BRAKE_DECELERATION * c.throttle : pull) - drag * (1 - c.throttle) - offRoadDrag;
  }
  return -drag - offRoadDrag;
}

export function stepCar(car: CarState, controls: CarControls, spec: CarSpec, track: Track, dt: number): CarState {
  const f = forwardOf(car.heading);
  const along = car.vx * f.x + car.vz * f.z;
  const sideways = car.vx * -f.z + car.vz * f.x;

  const force = driveForce(along, controls, spec, car.offRoad);
  const next = along + force * dt;
  // Without pedals the car must come to rest instead of jittering around zero.
  const coasting = controls.throttle === 0 && controls.brake === 0;
  const speed = coasting && Math.sign(next) !== Math.sign(along) ? 0 : next;

  const fast = Math.max(Math.abs(speed), 0.01);
  const maxYaw = Math.min(fast / MIN_TURN_RADIUS, spec.grip / fast);
  const yawTarget = -controls.steer * maxYaw * Math.sign(speed);
  const yawRate = car.yawRate + (yawTarget - car.yawRate) * (1 - Math.exp(-YAW_RESPONSE * dt));
  const heading = wrapAngle(car.heading + yawRate * dt);

  const drifting = controls.brake > 0.4 && Math.abs(controls.steer) > 0.45 && speed > DRIFT_MIN_SPEED;
  const slide = sideways * Math.exp(-(drifting ? DRIFT_BITE : TYRE_BITE) * dt);
  const vx = f.x * speed - f.z * slide;
  const vz = f.z * speed + f.x * slide;

  return placeOnTrack(
    { ...car, x: car.x + vx * dt, z: car.z + vz * dt, vx, vz, heading, yawRate, speed, slip: Math.abs(slide), impact: 0 },
    track,
    dt,
  );
}

/** Updates lap distance and keeps the car inside the barriers. */
function placeOnTrack(car: CarState, track: Track, dt: number): CarState {
  const { s, lateral } = locate(track, car.x, car.z, car.s);
  const moved = {
    ...car,
    s,
    lateral,
    progress: car.progress + trackDelta(car.s, s, track.length),
    offRoad: Math.abs(lateral) > ROAD_HALF_WIDTH + KERB_WIDTH,
  };
  if (Math.abs(lateral) <= WALL_LIMIT) return moved;

  const side = Math.sign(lateral);
  const p = track.points[Math.round(s / track.spacing) % track.points.length]!;
  const nx = -p.tz * side;
  const nz = p.tx * side;
  const excess = Math.abs(lateral) - WALL_LIMIT;
  const hit = Math.max(0, car.vx * nx + car.vz * nz);
  const scrape = 1 - Math.min(0.3, hit * 0.018);
  const vx = (car.vx - nx * hit * (1 + WALL_BOUNCE)) * scrape;
  const vz = (car.vz - nz * hit * (1 + WALL_BOUNCE)) * scrape;
  // Turn the nose along the wall so the player is never stuck facing it at speed.
  const alongWall = Math.atan2(p.tx, p.tz);
  const turn = wrapAngle(alongWall - car.heading);
  const help = Math.abs(turn) < Math.PI / 2 ? turn * Math.min(1, 5 * dt + hit * 0.02) : 0;
  return {
    ...moved,
    x: car.x - nx * excess,
    z: car.z - nz * excess,
    lateral: side * WALL_LIMIT,
    vx,
    vz,
    heading: wrapAngle(car.heading + help),
    impact: hit,
  };
}

/** Pushes two overlapping cars apart. Returns null when they do not touch. */
export function collide(a: CarState, b: CarState): [CarState, CarState] | null {
  const reach = 2 * (CAR_RADIUS + CIRCLE_OFFSET);
  if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > reach * reach) return null;
  const fa = forwardOf(a.heading);
  const fb = forwardOf(b.heading);
  let deepest = 0;
  let nx = 0;
  let nz = 0;
  for (const i of [-CIRCLE_OFFSET, CIRCLE_OFFSET]) {
    for (const j of [-CIRCLE_OFFSET, CIRCLE_OFFSET]) {
      const dx = b.x + fb.x * j - a.x - fa.x * i;
      const dz = b.z + fb.z * j - a.z - fa.z * i;
      const d = Math.hypot(dx, dz);
      const overlap = 2 * CAR_RADIUS - d;
      if (overlap <= deepest || d === 0) continue;
      deepest = overlap;
      nx = dx / d;
      nz = dz / d;
    }
  }
  if (deepest === 0) return null;
  const closing = Math.max(0, (a.vx - b.vx) * nx + (a.vz - b.vz) * nz);
  const push = (closing * (1 + CAR_BOUNCE)) / 2;
  const half = deepest / 2;
  const moved = (c: CarState, sign: number): CarState => ({
    ...c,
    x: c.x + nx * half * sign,
    z: c.z + nz * half * sign,
    vx: c.vx + nx * push * sign,
    vz: c.vz + nz * push * sign,
    impact: Math.max(c.impact, closing),
  });
  return [moved(a, -1), moved(b, 1)];
}
