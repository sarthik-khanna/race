/** Message types shared by the server, the laptop (host) and the phone (controller). */

export const ROOM_CODE_PATTERN = /^\d{4}$/;
export const INPUT_HZ = 50;
export const STATE_HZ = 15;

export interface TiltReading {
  /** Raw sensor angles in degrees, as reported by the browser. */
  alpha: number;
  beta: number;
  gamma: number;
  /** Derived angles in degrees. Pitch grows as the top edge moves away from the player. */
  pitch: number;
  roll: number;
  /** Screen rotation the axes were mapped with: 0, 90, 180 or 270. */
  screenAngle: number;
}

export interface InputPacket {
  seq: number;
  /** Phone clock when sent. Only ever compared with the same phone's clock. */
  t: number;
  /** -1 full left, 1 full right. */
  steer: number;
  throttle: number;
  brake: number;
  calibrated: boolean;
  tilt: TiltReading | null;
  /** Last round trip measured by the phone, in ms. */
  rtt: number | null;
}

/** Laptop to phone, about 15 times per second. */
export interface StatePacket {
  /** `t` of the newest input seen by the laptop, and how long ago it arrived. */
  echoT: number | null;
  heldMs: number;
  race: RaceView;
}

export type RaceStage = 'setup' | 'countdown' | 'racing' | 'paused' | 'finished';

/** What the phone shows about the race. Car 0 is the player. */
export interface RaceView {
  stage: RaceStage;
  /** 1, 2, 3 while counting, 4 for GO, 0 otherwise. */
  count: number;
  /** km/h */
  speed: number;
  position: number;
  lap: number;
  /** Flat x, z pairs. */
  cars: number[];
}

/** Sent once per pairing, so the phone can draw the map. */
export interface TrackPacket {
  /** Flat x, z pairs along the centre of the road. */
  outline: number[];
  colours: string[];
  laps: number;
}

export type ControllerCommand = 'restart';

export interface HostResume {
  code: string;
  token: string;
}

export type HostReply =
  | { ok: true; code: string; token: string; controllerConnected: boolean }
  | { ok: false; reason: 'server-full' };

export type JoinFailure = 'not-found' | 'busy' | 'bad-code' | 'too-many-tries';
export type JoinReply = { ok: true; hostConnected: boolean } | { ok: false; reason: JoinFailure };

export interface ClientToServer {
  'host:open': (resume: HostResume | null, reply: (r: HostReply) => void) => void;
  'controller:join': (
    request: { code: string; clientId: string },
    reply: (r: JoinReply) => void,
  ) => void;
  input: (packet: InputPacket) => void;
  state: (packet: StatePacket) => void;
  track: (packet: TrackPacket) => void;
  command: (command: ControllerCommand) => void;
}

export interface ServerToClient {
  /** The other device in the room connected or dropped. */
  peer: (status: { connected: boolean }) => void;
  'room:closed': () => void;
  /** The same player opened this screen somewhere else. */
  replaced: () => void;
  input: (packet: InputPacket) => void;
  state: (packet: StatePacket) => void;
  track: (packet: TrackPacket) => void;
  command: (command: ControllerCommand) => void;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

function parseTilt(v: unknown): TiltReading | null {
  if (!isRecord(v)) return null;
  const { alpha, beta, gamma, pitch, roll, screenAngle } = v;
  if (![alpha, beta, gamma, pitch, roll, screenAngle].every(isNumber)) return null;
  return { alpha, beta, gamma, pitch, roll, screenAngle } as TiltReading;
}

/** Returns a clean packet, or null when the data cannot be trusted. */
export function parseInput(v: unknown): InputPacket | null {
  if (!isRecord(v)) return null;
  const { seq, t, steer, throttle, brake, calibrated, tilt, rtt } = v;
  if (!Number.isSafeInteger(seq) || !isNumber(t)) return null;
  if (!isNumber(steer) || !isNumber(throttle) || !isNumber(brake)) return null;
  return {
    seq: seq as number,
    t,
    steer: clamp(steer, -1, 1),
    throttle: clamp(throttle, 0, 1),
    brake: clamp(brake, 0, 1),
    calibrated: calibrated === true,
    tilt: parseTilt(tilt),
    rtt: isNumber(rtt) ? rtt : null,
  };
}

export function parseState(v: unknown): StatePacket | null {
  if (!isRecord(v) || !isNumber(v.heldMs)) return null;
  const race = parseRace(v.race);
  return race && { echoT: isNumber(v.echoT) ? v.echoT : null, heldMs: v.heldMs, race };
}

const STAGES: readonly unknown[] = ['setup', 'countdown', 'racing', 'paused', 'finished'] satisfies RaceStage[];
const MAX_CARS = 12;
const MAX_OUTLINE = 2000;

const isNumberList = (v: unknown, max: number): v is number[] =>
  Array.isArray(v) && v.length <= max && v.length % 2 === 0 && v.every(isNumber);

function parseRace(v: unknown): RaceView | null {
  if (!isRecord(v) || !STAGES.includes(v.stage)) return null;
  const { stage, count, speed, position, lap, cars } = v;
  if (!isNumber(count) || !isNumber(speed) || !isNumber(position) || !isNumber(lap)) return null;
  if (!isNumberList(cars, MAX_CARS * 2)) return null;
  return { stage: stage as RaceStage, count, speed, position, lap, cars };
}

export function parseTrack(v: unknown): TrackPacket | null {
  if (!isRecord(v) || !isNumber(v.laps) || !isNumberList(v.outline, MAX_OUTLINE)) return null;
  const { colours } = v;
  if (!Array.isArray(colours) || colours.length > MAX_CARS) return null;
  if (!colours.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) return null;
  return { outline: v.outline, colours, laps: v.laps };
}

export const isCommand = (v: unknown): v is ControllerCommand => v === 'restart';

export function parseResume(v: unknown): HostResume | null {
  if (!isRecord(v) || typeof v.code !== 'string' || typeof v.token !== 'string') return null;
  if (!ROOM_CODE_PATTERN.test(v.code) || !/^[0-9a-f]{32}$/.test(v.token)) return null;
  return { code: v.code, token: v.token };
}
