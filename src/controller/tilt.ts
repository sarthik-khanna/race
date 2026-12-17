/**
 * Turns phone orientation into steering, gas and brake.
 *
 * Everything works from the direction of gravity instead of raw beta/gamma, because those
 * angles jump by 180 degrees when a phone is held upright in landscape.
 */

const RAD = Math.PI / 180;
const SMOOTHING_MS = 45;
/** Keeps roll stable when the phone is nearly flat and a pure wheel angle would be noise. */
const FLAT_ROLL_DAMPING = 0.5;
/** Gravity this far towards the bottom of the screen means the reported angle is upside down. */
const UPSIDE_DOWN_LIMIT = -0.25;

const STEER_DEAD_ZONE = 3;
const STEER_FULL = 32;
const GAS_DEAD_ZONE = 4;
const GAS_FULL = 26;
const BRAKE_DEAD_ZONE = 5;
const BRAKE_FULL = 24;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Pose {
  /** Degrees. 0 is upright, 90 is flat on a table, so top-away increases it. */
  pitch: number;
  /** Degrees. Clockwise, as the player sees it, is positive. */
  roll: number;
}

export interface Controls {
  steer: number;
  throttle: number;
  brake: number;
}

const DEFAULT_NEUTRAL: Pose = { pitch: 40, roll: 0 };
const AT_REST: Controls = { steer: 0, throttle: 0, brake: 0 };

/** World "up" in device axes, following the W3C Z-X'-Y'' angle definition. */
export function gravityFromAngles(betaDeg: number, gammaDeg: number): Vec3 {
  const beta = betaDeg * RAD;
  const gamma = gammaDeg * RAD;
  return {
    x: -Math.cos(beta) * Math.sin(gamma),
    y: Math.sin(beta),
    z: Math.cos(beta) * Math.cos(gamma),
  };
}

/** Rotates device axes into what the player sees as right and up on the screen. */
function toScreen(g: Vec3, screenAngle: number): Vec3 {
  const a = screenAngle * RAD;
  return {
    x: g.x * Math.cos(a) - g.y * Math.sin(a),
    y: g.x * Math.sin(a) + g.y * Math.cos(a),
    z: g.z,
  };
}

export function measure(g: Vec3, screenAngle: number): Pose {
  const s = toScreen(g, screenAngle);
  const pitch = Math.asin(Math.min(1, Math.max(-1, s.z))) / RAD;
  const roll = Math.atan2(-s.x, Math.hypot(s.y, FLAT_ROLL_DAMPING * s.z)) / RAD;
  // Past flat the screen's top edge points below the horizon.
  return { pitch: s.y < 0 && s.z > 0 ? 180 - pitch : pitch, roll };
}

/** Maps degrees to -1..1 with a dead zone and no jump at its edge. */
export function shapeAxis(degrees: number, deadZone: number, full: number): number {
  const size = Math.min(1, Math.max(0, (Math.abs(degrees) - deadZone) / (full - deadZone)));
  return size === 0 ? 0 : Math.sign(degrees) * size;
}

export function toControls(pose: Pose, neutral: Pose): Controls {
  const forward = pose.pitch - neutral.pitch;
  return {
    steer: shapeAxis(pose.roll - neutral.roll, STEER_DEAD_ZONE, STEER_FULL),
    throttle: forward > 0 ? shapeAxis(forward, GAS_DEAD_ZONE, GAS_FULL) : 0,
    brake: forward < 0 ? shapeAxis(-forward, BRAKE_DEAD_ZONE, BRAKE_FULL) : 0,
  };
}

export function createTiltTracker() {
  let gravity: Vec3 | null = null;
  let screenAngle = 0;
  let correction = 0;
  let lastTime = 0;
  let neutral = DEFAULT_NEUTRAL;

  const pose = (): Pose | null => (gravity ? measure(gravity, screenAngle + correction) : null);

  return {
    update(g: Vec3, angle: number, now: number): void {
      // A screen flip is a jump by design, so smoothing restarts instead of sweeping through it.
      const restart = gravity === null || angle !== screenAngle;
      const blend = restart ? 1 : 1 - Math.exp(-Math.max(0, now - lastTime) / SMOOTHING_MS);
      const from = gravity ?? g;
      gravity = {
        x: from.x + (g.x - from.x) * blend,
        y: from.y + (g.y - from.y) * blend,
        z: from.z + (g.z - from.z) * blend,
      };
      screenAngle = angle;
      lastTime = now;
    },
    /** Returns false when no sensor reading has arrived yet. */
    calibrate(): boolean {
      if (!gravity) return false;
      if (toScreen(gravity, screenAngle + correction).y < UPSIDE_DOWN_LIMIT) {
        correction = (correction + 180) % 360;
      }
      neutral = measure(gravity, screenAngle + correction);
      return true;
    },
    pose,
    controls(): Controls {
      const current = pose();
      return current ? toControls(current, neutral) : AT_REST;
    },
  };
}

export type TiltTracker = ReturnType<typeof createTiltTracker>;
