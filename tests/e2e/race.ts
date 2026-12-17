/**
 * Drives a whole race in real Chrome: one window is the laptop, the other an emulated phone
 * whose tilt sensor is simulated. Takes about three minutes.
 * Needs a build and an installed Google Chrome: npm run build && npm run test:e2e
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { chromium, devices, type Page } from 'playwright-core';
import { drive, speedProfile } from '../../src/sim/ai.ts';
import type { CarState } from '../../src/sim/car.ts';
import { createTrack } from '../../src/sim/track.ts';

const PORT = 4499;
const ORIGIN = `http://localhost:${PORT}`;
const root = path.resolve(import.meta.dirname, '../..');
const NEUTRAL_LEAN = 45;
const shots = process.env.SHOTS_DIR;

function startServer() {
  const server = spawn(process.execPath, ['server/index.ts'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise<typeof server>((resolve, reject) => {
    server.stdout.once('data', () => resolve(server));
    server.once('exit', (code) => reject(new Error(`Server stopped early (${code})`)));
  });
}

/** Replaces the sensor: `pose.lean` is degrees from upright, `pose.wheel` is clockwise turn. */
function fakeSensor(): void {
  const w = window as unknown as { pose: { lean: number; wheel: number } };
  w.pose = { lean: 40, wheel: 0 };
  Object.defineProperty(ScreenOrientation.prototype, 'angle', { get: () => 90 });
  Object.defineProperty(DeviceOrientationEvent, 'requestPermission', { value: async () => 'granted' });
  const rad = Math.PI / 180;
  setInterval(() => {
    const { lean, wheel } = w.pose;
    const x = Math.cos(wheel * rad) * Math.cos(lean * rad);
    const y = Math.sin(wheel * rad) * Math.cos(lean * rad);
    const z = Math.sin(lean * rad);
    const beta = Math.asin(y) / rad;
    const gamma = Math.atan2(-x, z) / rad;
    dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma }));
  }, 16);
}

const setPose = (phone: Page, lean: number, wheel: number) =>
  phone.evaluate((pose) => Object.assign(window, { pose }), { lean, wheel });
/** Steers the real car by tilting the fake phone, using the AI driver as the "player". */
function startAutopilot(laptop: Page, phone: Page): { hold: boolean; done: boolean } {
  const track = createTrack();
  const profile = speedProfile(track);
  const status = { hold: false, done: false };
  let memory = { lane: 0, stuckFor: 0 };
  let last = Date.now();
  void (async () => {
    while (!status.done) {
      try {
        const cars: CarState[] = await laptop.evaluate(() => (window as any).race.cars().map((c: any) => c.state));
        const dt = (Date.now() - last) / 1000;
        last = Date.now();
        const driver = { skill: 0.86, bias: 0, lineLove: 1 };
        const { controls, memory: next } = drive(cars[0]!, cars.slice(1), driver, memory, 1, track, profile, dt);
        memory = { ...next, stuckFor: 0 };
        const pedal = controls.throttle > 0 ? 4 + controls.throttle * 22 : controls.brake > 0 ? -5 - controls.brake * 19 : 0;
        const turn = Math.abs(controls.steer) < 0.02 ? 0 : Math.sign(controls.steer) * (3 + Math.abs(controls.steer) * 29);
        if (!status.hold) await setPose(phone, NEUTRAL_LEAN + pedal, turn);
      } catch {
        // The phone page is reloading. Try again on the next round.
      }
      await new Promise((r) => setTimeout(r, 30));
    }
  })();
  return status;
}

const number = async (page: Page, id: string) => parseFloat((await page.textContent(id)) ?? '');
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
};
const step = (name: string) => console.log(`ok  ${name}`);

let server = await startServer();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
try {
  const laptopContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const phoneContext = await browser.newContext({ ...devices['Pixel 7 landscape'] });
  await phoneContext.addInitScript(fakeSensor);
  const errors: string[] = [];
  const laptop = await laptopContext.newPage();
  const phone = await phoneContext.newPage();
  for (const page of [laptop, phone]) page.on('pageerror', (e) => errors.push(e.message));

  await laptop.goto(`${ORIGIN}/?stats`);
  await laptop.waitForSelector('#app[data-ready]', { timeout: 60_000 });
  await laptop.waitForFunction(() => /^\d{4}$/.test(document.querySelector('#code')?.textContent ?? ''));
  const code = (await laptop.textContent('#code'))!;
  await shot(laptop, 'laptop-pair');
  step('laptop shows the 3D scene and a room code');

  await phone.goto(ORIGIN);
  await phone.fill('#code', '0000');
  await phone.getByText('No game has that code').waitFor();
  step('wrong code is explained');

  await phone.goto(`${ORIGIN}/?room=${code}`);
  await phone.click('#enable');
  await phone.locator('.drive').waitFor();
  await laptop.getByText('then tap Calibrate').waitFor();
  assert.equal(await phone.locator('[data-pad=gas]').isVisible(), false);
  await setPose(phone, 65, 24);
  await laptop.waitForTimeout(1200);
  assert.ok((await number(laptop, '#v-gas')) > 30, 'top edge away should be gas');
  assert.ok((await number(laptop, '#v-steer')) > 20, 'clockwise should steer right');
  const rate = await number(laptop, '#v-rate');
  assert.ok(rate >= 30 && rate <= 60, `packet rate was ${rate}`);
  await shot(laptop, 'laptop-setup');
  await shot(phone, 'phone-setup');
  step(`tilt reaches the laptop, ${rate} packets/s, ${await laptop.textContent('#v-rtt')}`);

  await setPose(phone, NEUTRAL_LEAN, 0);
  await phone.waitForTimeout(400);
  await phone.click('#calibrate');
  await laptop.locator('.hud').waitFor();
  await laptop.waitForFunction(() => document.querySelector('#count')?.textContent === '2');
  await shot(phone, 'phone-count');
  await laptop.waitForFunction(() => document.querySelector('#count')?.textContent === 'GO!');
  step('calibrating starts the countdown');

  const stopDriving = startAutopilot(laptop, phone);
  await laptop.waitForFunction(() => (window as any).race.time() > 12);
  await shot(laptop, 'laptop-race');
  await shot(phone, 'phone-race');
  assert.ok(Number(await phone.textContent('#d-speed')) > 40, 'the phone should show the speed');

  await phone.click('#mode');
  await phone.locator('[data-pad=gas]').waitFor();
  await shot(phone, 'phone-buttons');
  await phone.click('#mode');
  step('gyro is the main control, buttons are one tap away');
  const beforeFreeze = await laptop.evaluate(() => (window as any).race.time());
  await phone.evaluate(() => {
    const w = window as any;
    w.drops = 0;
    new MutationObserver(() => {
      if (document.querySelector('#drive-message')!.textContent!.includes('lost')) w.drops += 1;
    }).observe(document.querySelector('#drive-message')!, { childList: true });
    const until = performance.now() + 10_000;
    while (performance.now() < until);
  });
  await laptop.waitForFunction((t) => (window as any).race.time() > t + 4, beforeFreeze);
  assert.equal(await phone.evaluate(() => (window as any).drops), 0);
  step('a phone frozen for 10 seconds stays connected and the race goes on by itself');

  await phone.reload();
  await laptop.locator('#pause', { hasText: 'Tap' }).or(laptop.locator('#pause', { hasText: 'phone' })).first().waitFor();
  const pausedAt = await laptop.evaluate(() => (window as any).race.time());
  await laptop.waitForTimeout(1500);
  assert.equal(await laptop.evaluate(() => (window as any).race.time()), pausedAt);
  await shot(laptop, 'laptop-paused');
  await phone.click('#enable');
  await laptop.locator('#pause', { hasText: 'tap Calibrate' }).waitFor();
  stopDriving.hold = true;
  await setPose(phone, NEUTRAL_LEAN, 0);
  await phone.waitForTimeout(400);
  await phone.click('#calibrate');
  stopDriving.hold = false;
  await laptop.waitForFunction((t) => (window as any).race.time() > t + 2, pausedAt);
  step('losing the phone pauses the race, calibrating resumes it');

  server.removeAllListeners('exit');
  server.kill();
  await phone.locator('#drive-message', { hasText: 'Connection lost' }).waitFor();
  await laptop.locator('#pause').waitFor();
  server = await startServer();
  await laptop.waitForFunction((t) => (window as any).race.time() > t + 6, pausedAt, { timeout: 30_000 });
  step('the race survives a server restart');

  await laptop.locator('#results').waitFor({ timeout: 240_000 });
  stopDriving.done = true;
  await laptop.waitForTimeout(300);
  await shot(laptop, 'laptop-results');
  await shot(phone, 'phone-finish');
  const rows = await laptop.locator('#results-rows tr').allTextContents();
  assert.equal(rows.length, 6);
  const { fps, pixelRatio } = await laptop.evaluate(() => (window as any).gameStats());
  step(`tilt alone finished the race: ${await laptop.textContent('#results-title')} (${fps} fps, resolution ${pixelRatio})`);

  await phone.click('#restart');
  await laptop.locator('#results').waitFor({ state: 'hidden' });
  await laptop.waitForFunction(() => (window as any).race.phase() === 'countdown');
  step('restart on the phone starts a new race');

  const secondTab = await phoneContext.newPage();
  await secondTab.goto(`${ORIGIN}/?room=${code}`);
  await secondTab.locator('#enable').waitFor();
  await phone.getByText('opened in another tab').waitFor();
  step('scanning the QR again takes over from the old tab');

  await secondTab.close();
  await laptop.locator('#pause', { hasText: 'Phone disconnected' }).waitFor({ timeout: 10_000 });
  step('laptop notices the phone leaving');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.removeAllListeners('exit');
  server.kill();
}
