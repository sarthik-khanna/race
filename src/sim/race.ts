import { drive, rescue, speedProfile, STUCK_RESCUE_AFTER, type AiMemory, type Driver } from './ai.ts';
import { collide, stepCar, wrapAngle, type CarControls, type CarSpec, type CarState } from './car.ts';
import { pointAt, wrap, type Track } from './track.ts';

export const LAPS = 3;
export const PLAYER = 0;
export const STEP = 1 / 60;
const COUNT_SECONDS = 1;
const COUNTS = 3;
const GO_SECONDS = 1.1;
const GRID_START = 9;
const GRID_ROW = 6.5;
const GRID_COLUMN = 3.2;
const COOL_DOWN_PACE = 0.6;
/** Straight-ahead help for tilt steering: strongest with the wheel centred. */
const ASSIST = 1.1;
const ASSIST_MAX_ANGLE = 0.6;

export interface Entrant {
  name: string;
  colour: string;
  spec: CarSpec;
  driver: Driver;
}

/** The player is first. Names and colours match the car models. */
export const ENTRANTS: readonly Entrant[] = [
  { name: 'You', colour: '#e4503f', spec: { topSpeed: 64, acceleration: 17, grip: 27 }, driver: { skill: 0.9, bias: 0, lineLove: 1 } },
  { name: 'Marlo', colour: '#ffb52e', spec: { topSpeed: 62, acceleration: 16, grip: 27 }, driver: { skill: 0.9, bias: 0.3, lineLove: 0.95 } },
  { name: 'Juniper', colour: '#3a9a70', spec: { topSpeed: 61, acceleration: 16.5, grip: 27 }, driver: { skill: 0.88, bias: -0.8, lineLove: 0.85 } },
  { name: 'Okapi', colour: '#8a5fd6', spec: { topSpeed: 63, acceleration: 14.5, grip: 26 }, driver: { skill: 0.86, bias: 1.2, lineLove: 0.8 } },
  { name: 'Brisk', colour: '#4f86d9', spec: { topSpeed: 59, acceleration: 16, grip: 27 }, driver: { skill: 0.835, bias: -1.4, lineLove: 0.7 } },
  { name: 'Dot', colour: '#f277e8', spec: { topSpeed: 58, acceleration: 15, grip: 26 }, driver: { skill: 0.8, bias: 0.8, lineLove: 0.6 } },
];

/** Grid slot of each entrant. Slow cars start in front, so there is overtaking from the first corner. */
const GRID_SLOTS = [5, 4, 2, 3, 1, 0];

export type Phase = 'waiting' | 'countdown' | 'racing' | 'finished';

export interface Standing {
  index: number;
  position: number;
  time: number;
  /** True when the car was still racing and its time is a projection. */
  estimated: boolean;
}

interface RaceCar {
  state: CarState;
  previous: CarState;
  memory: AiMemory;
  finishTime: number | null;
}

function gridCar(track: Track, slot: number): RaceCar {
  const progress = -(GRID_START + slot * GRID_ROW);
  const lateral = slot % 2 === 0 ? -GRID_COLUMN : GRID_COLUMN;
  const p = pointAt(track, progress, lateral);
  const state: CarState = {
    x: p.x, z: p.z, heading: Math.atan2(p.tx, p.tz), vx: 0, vz: 0, yawRate: 0,
    s: wrap(progress, track.length), lateral, progress, speed: 0, slip: 0, offRoad: false, impact: 0,
  };
  return { state, previous: state, memory: { lane: lateral, stuckFor: 0 }, finishTime: null };
}

/** Gently keeps the player pointing along the road when the wheel is near the middle. */
function assist(car: CarState, controls: CarControls, track: Track): CarControls {
  const p = pointAt(track, car.s + Math.max(0, car.speed) * 0.25);
  const off = wrapAngle(Math.atan2(p.tx, p.tz) - car.heading);
  if (Math.abs(off) > ASSIST_MAX_ANGLE || car.speed < 8) return controls;
  const help = -off * ASSIST * (1 - Math.min(1, Math.abs(controls.steer) * 1.5));
  return { ...controls, steer: Math.min(1, Math.max(-1, controls.steer + help)) };
}

export function createRace(track: Track) {
  const profile = speedProfile(track);
  const distance = LAPS * track.length;
  let cars: readonly RaceCar[] = [];
  let phase: Phase = 'waiting';
  let time = 0;
  /** Counts down before the start and again after a pause. */
  let hold = 0;
  let goFor = 0;
  let leftover = 0;

  function reset(): void {
    cars = ENTRANTS.map((_, i) => gridCar(track, GRID_SLOTS[i]!));
    phase = 'waiting';
    time = 0;
    hold = 0;
    goFor = 0;
    leftover = 0;
  }

  function start(): void {
    reset();
    phase = 'countdown';
    hold = COUNTS * COUNT_SECONDS;
  }

  function paceOf(i: number): number {
    if (cars[i]!.finishTime !== null) return COOL_DOWN_PACE;
    if (i === PLAYER) return 1;
    // Keeps the pack within sight: slower when far ahead of the player, quicker when far behind.
    const lead = cars[i]!.state.progress - cars[PLAYER]!.state.progress;
    return Math.min(1.05, Math.max(0.9, 1 - lead / 1800));
  }

  function moveCar(car: RaceCar, i: number, player: CarControls): RaceCar {
    const { spec, driver } = ENTRANTS[i]!;
    const previous = car.state;
    if (i === PLAYER && car.finishTime === null) {
      return { ...car, previous, state: stepCar(car.state, assist(car.state, player, track), spec, track, STEP) };
    }
    const others = cars.filter((c) => c !== car).map((c) => c.state);
    const { controls, memory } = drive(car.state, others, driver, car.memory, paceOf(i), track, profile, STEP);
    if (memory.stuckFor > STUCK_RESCUE_AFTER) {
      const state = rescue(car.state, track);
      return { ...car, previous: state, state, memory: { lane: state.lateral, stuckFor: 0 } };
    }
    return { ...car, previous, memory, state: stepCar(car.state, controls, spec, track, STEP) };
  }

  function resolveCollisions(moved: readonly RaceCar[]): RaceCar[] {
    const states = moved.map((c) => c.state);
    for (let i = 0; i < states.length; i += 1) {
      for (let j = i + 1; j < states.length; j += 1) {
        const pair = collide(states[i]!, states[j]!);
        if (pair) [states[i], states[j]] = pair;
      }
    }
    return moved.map((c, i) => ({ ...c, state: states[i]! }));
  }

  function tick(player: CarControls): void {
    if (hold > 0) {
      hold -= STEP;
      cars = cars.map((c) => {
        // A crash from just before a pause must not be reported again on every held step.
        const state = { ...c.state, impact: 0 };
        return { ...c, state, previous: state };
      });
      if (hold > 0) return;
      goFor = GO_SECONDS;
      if (phase === 'countdown') phase = 'racing';
    }
    goFor = Math.max(0, goFor - STEP);
    time += STEP;
    cars = resolveCollisions(cars.map((c, i) => moveCar(c, i, player))).map((c) =>
      c.finishTime === null && c.state.progress >= distance ? { ...c, finishTime: time } : c,
    );
    if (cars[PLAYER]!.finishTime !== null) phase = 'finished';
  }

  function standings(): Standing[] {
    return cars
      .map((c, index) => {
        const pace = Math.max(15, (c.state.progress + GRID_START) / Math.max(time, 1));
        return {
          index,
          progress: c.state.progress,
          estimated: c.finishTime === null,
          time: c.finishTime ?? time + (distance - c.state.progress) / pace,
        };
      })
      .sort((a, b) => {
        if (a.estimated !== b.estimated) return a.estimated ? 1 : -1;
        return a.estimated ? b.progress - a.progress : a.time - b.time;
      })
      .map(({ index, estimated, time: t }, i, all) => ({
        index,
        estimated,
        position: i + 1,
        // A projection can never beat somebody who is ahead on the road.
        time: estimated ? Math.max(t, (all[i - 1]?.time ?? 0) + 0.1) : t,
      }));
  }

  reset();

  return {
    start,
    reset,
    /** Gives the player three seconds to get ready after a pause. */
    holdForResume(): void {
      if (phase === 'racing') hold = COUNTS * COUNT_SECONDS;
    },
    /** Advances by real time in fixed steps. `onStep` runs after every step. */
    advance(seconds: number, player: CarControls, onStep?: () => void): void {
      if (phase === 'waiting') return;
      leftover = Math.min(leftover + seconds, 0.1);
      while (leftover >= STEP) {
        leftover -= STEP;
        tick(player);
        onStep?.();
      }
    },
    /** How far between the previous and current step the picture should be, 0 to 1. */
    blend: () => leftover / STEP,
    cars: () => cars,
    phase: () => phase,
    time: () => time,
    /** 1, 2 or 3 while counting, 'GO!' right after, otherwise null. */
    count(): number | 'GO!' | null {
      if (hold > 0) return Math.min(COUNTS, COUNTS - Math.ceil(hold / COUNT_SECONDS) + 1);
      return goFor > 0 ? 'GO!' : null;
    },
    lapOf: (i: number): number =>
      Math.min(LAPS, Math.max(1, Math.floor(cars[i]!.state.progress / track.length) + 1)),
    positionOf: (i: number): number => standings().find((s) => s.index === i)!.position,
    standings,
  };
}

export type Race = ReturnType<typeof createRace>;
