import { expect, test } from 'vitest';
import { fitMap } from '../src/controller/dash.ts';
import { toButtonControls } from '../src/controller/buttons.ts';

test('buttons steer and drive at full strength', () => {
  expect(toButtonControls(new Set())).toEqual({ steer: 0, throttle: 0, brake: 0 });
  expect(toButtonControls(new Set(['left', 'gas']))).toEqual({ steer: -1, throttle: 1, brake: 0 });
  expect(toButtonControls(new Set(['left', 'right']))).toEqual({ steer: 0, throttle: 0, brake: 0 });
});

test('brake wins over gas', () => {
  expect(toButtonControls(new Set(['gas', 'brake']))).toEqual({ steer: 0, throttle: 0, brake: 1 });
});

test('the map fits the track inside its box without stretching it', () => {
  const place = fitMap([-100, -50, 300, -50, 300, 150, -100, 150], 220, 220, 10);
  expect(place(-100, -50)).toEqual([10, 60]);
  expect(place(300, 150)).toEqual([210, 160]);
});
