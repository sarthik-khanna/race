import { expect, test } from 'vitest';
import { detectRole } from '../src/device.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';

test.each([
  ['iPhone', IPHONE, 5, 'controller'],
  ['Android phone', ANDROID, 5, 'controller'],
  ['iPad pretending to be a Mac', MAC, 5, 'controller'],
  ['Mac', MAC, 0, 'game'],
  ['Windows laptop', WINDOWS, 0, 'game'],
  ['Windows laptop with a touch screen', WINDOWS, 10, 'game'],
] as const)('%s', (_name, userAgent, maxTouchPoints, role) => {
  expect(detectRole({ userAgent, maxTouchPoints })).toBe(role);
});
