import { expect, test } from 'vitest';
import { createAllowance, createMeter } from '../server/limits.ts';

test('an allowance is per key and renews after its window', () => {
  const allowance = createAllowance(2, 1000);
  expect([allowance.use('a', 0), allowance.use('a', 1), allowance.use('a', 2)]).toEqual([true, true, false]);
  expect(allowance.isSpent('a', 3)).toBe(true);
  expect(allowance.isSpent('b', 3)).toBe(false);
  expect(allowance.use('a', 1001)).toBe(true);
});

test('the meter lets normal traffic through and stops a flood', () => {
  let now = 0;
  const normal = createMeter(120, () => now);
  const passed = Array.from({ length: 500 }, () => ((now += 20), normal())).filter(Boolean).length;
  expect(passed).toBe(500);
  const flooded = createMeter(120, () => now);
  expect(Array.from({ length: 1000 }, () => flooded()).filter(Boolean)).toHaveLength(120);
});
