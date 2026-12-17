import { describe, expect, test } from 'vitest';
import { drive, speedProfile } from '../src/sim/ai.ts';
import { createRace, ENTRANTS, LAPS, PLAYER, STEP, type Race } from '../src/sim/race.ts';
import { createTrack } from '../src/sim/track.ts';

const track = createTrack();
const profile = speedProfile(track);
const idle = { steer: 0, throttle: 0, brake: 0 };

/** Drives the player's car with the AI at a given skill until the race ends. */
function simulate(skill: number, onStep?: (race: Race) => void): Race {
  const race = createRace(track);
  let memory = { lane: 0, stuckFor: 0 };
  race.start();
  for (let i = 0; i < 60 * 300 && race.phase() !== 'finished'; i += 1) {
    const states = race.cars().map((c) => c.state);
    const decision = drive(states[PLAYER]!, states.slice(1), { skill, bias: 0, lineLove: 1 }, memory, 1, track, profile, STEP);
    memory = decision.memory;
    race.advance(STEP, decision.controls, () => onStep?.(race));
  }
  return race;
}

const run = (race: Race, seconds: number): void => {
  for (let t = 0; t < seconds; t += STEP) race.advance(STEP, idle);
};

test('counts 1, 2, 3, GO! and holds every car until then', () => {
  const race = createRace(track);
  race.start();
  const seen: unknown[] = [];
  for (let i = 0; i < 60 * 4.5; i += 1) {
    race.advance(STEP, { ...idle, throttle: 1 });
    const count = race.count();
    if (count !== seen.at(-1)) seen.push(count);
    if (typeof count === 'number') expect(race.cars().every((c) => c.state.speed === 0)).toBe(true);
  }
  expect(seen).toEqual([1, 2, 3, 'GO!', null]);
});

test('the player starts last', () => {
  expect(createRace(track).positionOf(PLAYER)).toBe(ENTRANTS.length);
});

describe('a full race', () => {
  let changes = 0;
  let order = '';
  let longestStuck = 0;
  const race = simulate(0.82, (r) => {
    const now = r.standings().map((s) => s.index).join('');
    if (order !== '' && now !== order) changes += 1;
    order = now;
    longestStuck = Math.max(longestStuck, ...r.cars().map((c) => c.memory.stuckFor));
  });

  test('finishes after three laps in a sensible time', () => {
    expect(race.phase()).toBe('finished');
    expect(race.cars()[PLAYER]!.state.progress).toBeGreaterThanOrEqual(LAPS * track.length);
    expect(race.time()).toBeGreaterThan(80);
    expect(race.time()).toBeLessThan(200);
  });

  test('AI cars overtake and never pile up', () => {
    expect(changes).toBeGreaterThan(6);
    expect(longestStuck).toBeLessThan(2);
    const gaps = race.cars().map((c) => LAPS * track.length - c.state.progress);
    expect(Math.max(...gaps)).toBeLessThan(600);
  });

  test('standings list everyone once, in time order', () => {
    const table = race.standings();
    expect(new Set(table.map((s) => s.index)).size).toBe(ENTRANTS.length);
    table.slice(1).forEach((s, i) => expect(s.time).toBeGreaterThanOrEqual(table[i]!.time));
  });
});

test('a fast player wins and a slow one does not', () => {
  expect(simulate(0.97).positionOf(PLAYER)).toBe(1);
  expect(simulate(0.7).positionOf(PLAYER)).toBeGreaterThan(3);
});

test('AI gets past a player who never moves off the grid', () => {
  const race = createRace(track);
  race.start();
  run(race, 60);
  expect(race.cars().slice(1).every((c) => c.state.progress > track.length)).toBe(true);
});

test('AI gets around a car parked across the racing line', () => {
  const race = createRace(track);
  race.start();
  run(race, 3);
  for (let t = 0; t < 6; t += STEP) race.advance(STEP, { steer: 0, throttle: 1, brake: 0 });
  run(race, 70);
  expect(race.cars().slice(1).every((c) => c.state.progress > track.length * 1.2)).toBe(true);
});

test('resuming after a pause gives a fresh countdown and freezes the clock', () => {
  const race = createRace(track);
  race.start();
  run(race, 10);
  const before = race.time();
  race.holdForResume();
  expect(race.count()).toBe(1);
  run(race, 2.5);
  expect(race.time()).toBe(before);
  run(race, 2);
  expect(race.time()).toBeGreaterThan(before);
});

test('a crash right before a pause is not repeated during the resume countdown', () => {
  const race = createRace(track);
  race.start();
  for (let t = 0; t < 30 && race.cars()[PLAYER]!.state.impact < 3; t += STEP) {
    race.advance(STEP, { steer: 1, throttle: 1, brake: 0 });
  }
  expect(race.cars()[PLAYER]!.state.impact).toBeGreaterThanOrEqual(3);
  race.holdForResume();
  let repeats = 0;
  for (let t = 0; t < 2.5; t += STEP) {
    race.advance(STEP, idle, () => {
      if (race.cars()[PLAYER]!.state.impact > 0) repeats += 1;
    });
  }
  expect(repeats).toBe(0);
});

test('every car gets a real time once it has crossed the line', () => {
  const race = simulate(0.97);
  expect(race.standings().some((s) => s.estimated)).toBe(true);
  run(race, 60);
  expect(race.standings().every((s) => !s.estimated)).toBe(true);
});
