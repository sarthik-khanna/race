import { beforeEach, expect, test } from 'vitest';
import type { InputPacket } from '../shared/protocol.ts';
import { createFlow, type Flow, type PhoneLink } from '../src/game/flow.ts';
import { createRace, STEP, type Race } from '../src/sim/race.ts';
import { createTrack } from '../src/sim/track.ts';

const track = createTrack();
const tilt = { alpha: 0, beta: 0, gamma: 0, pitch: 0, roll: 0, screenAngle: 90 };
const input = (calibrated: boolean, hasTilt = true): InputPacket => ({
  seq: 1, t: 0, steer: 0, throttle: 0, brake: 0, calibrated, tilt: hasTilt ? tilt : null, rtt: null,
});
const ready: PhoneLink = { connected: true, input: input(true), silentFor: 0 };
const gone: PhoneLink = { connected: false, input: null, silentFor: 0 };

let race: Race;
let flow: Flow;
const run = (phone: PhoneLink, seconds: number): void => {
  for (let t = 0; t < seconds; t += STEP) {
    if (flow.update(phone)) race.advance(STEP, { steer: 0, throttle: 0, brake: 0 });
  }
};

beforeEach(() => {
  race = createRace(track);
  flow = createFlow(race);
});

test('waits for calibration, then counts down and races', () => {
  run({ connected: true, input: null, silentFor: 100 }, 1);
  run({ connected: true, input: input(false), silentFor: 0 }, 1);
  expect(flow.stage()).toBe('setup');
  run(ready, 1);
  expect(flow.stage()).toBe('countdown');
  run(ready, 3);
  expect(flow.stage()).toBe('racing');
});

test('a phone without a tilt sensor starts without calibrating', () => {
  run({ connected: true, input: input(false, false), silentFor: 0 }, 1);
  expect(flow.stage()).toBe('countdown');
});

test('a lost phone pauses the race and coming back resumes it with a countdown', () => {
  run(ready, 6);
  const time = race.time();
  run(gone, 5);
  expect(flow.paused()).toBe('phone-gone');
  expect(race.time()).toBe(time);
  run({ connected: true, input: input(false), silentFor: 0 }, 1);
  expect(flow.paused()).toBe('calibrate');
  run(ready, 0.5);
  expect(flow.stage()).toBe('racing');
  expect(race.count()).toBe(1);
  run(ready, 4);
  expect(race.time()).toBeGreaterThan(time);
});

test('short network gaps do not pause, long silence does', () => {
  run(ready, 6);
  run({ connected: true, input: null, silentFor: 2000 }, 0.1);
  expect(flow.paused()).toBeNull();
  run({ connected: true, input: null, silentFor: 2600 }, 0.1);
  expect(flow.paused()).toBe('phone-silent');
});

test('keyboard races ignore the phone and can be paused by hand', () => {
  flow.useKeyboard();
  run(gone, 5);
  expect(flow.stage()).toBe('racing');
  flow.togglePause();
  run(gone, 0.1);
  expect(flow.paused()).toBe('manual');
  flow.restart();
  run(gone, 0.1);
  expect(flow.stage()).toBe('countdown');
  flow.usePhone();
  expect(race.phase()).toBe('waiting');
});
