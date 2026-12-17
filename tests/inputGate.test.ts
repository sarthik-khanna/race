import { expect, test } from 'vitest';
import { createInputGate } from '../shared/inputGate.ts';
import type { InputPacket } from '../shared/protocol.ts';

const packet = (seq: number): InputPacket => ({
  seq, t: 0, steer: 0, throttle: 0, brake: 0, calibrated: false, tilt: null, rtt: null,
});

test('accepts only packets newer than the last one', () => {
  const gate = createInputGate();
  expect([1, 2, 5, 4, 5, 6].map((s) => gate.accept(packet(s), 0))).toEqual([true, true, true, false, false, true]);
});

test('accepts a restarted counter after reset', () => {
  const gate = createInputGate();
  gate.accept(packet(900), 0);
  gate.reset();
  expect(gate.accept(packet(1), 0)).toBe(true);
});

test('measures packets per second over the last second only', () => {
  const gate = createInputGate();
  for (let i = 0; i < 100; i += 1) gate.accept(packet(i), i * 20);
  expect(gate.packetsPerSecond(1980)).toBe(50);
  expect(gate.packetsPerSecond(5000)).toBe(0);
});
