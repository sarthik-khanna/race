import { gravityFromAngles, type TiltTracker } from './tilt.ts';

const SENSOR_WAIT_MS = 1500;

export type MotionResult = 'ok' | 'denied' | 'insecure' | 'unavailable';

export interface RawAngles {
  alpha: number;
  beta: number;
  gamma: number;
}

/** iOS only: Safari hides motion data until the player agrees. */
type PermissionApi = { requestPermission?: () => Promise<'granted' | 'denied'> };

export function screenAngle(): number {
  const legacy = (window as { orientation?: number }).orientation;
  const angle = screen.orientation?.angle ?? legacy ?? 0;
  return ((angle % 360) + 360) % 360;
}

async function askPermission(): Promise<boolean> {
  const { requestPermission } = DeviceOrientationEvent as unknown as PermissionApi;
  if (!requestPermission) return true;
  try {
    return (await requestPermission.call(DeviceOrientationEvent)) === 'granted';
  } catch {
    return false;
  }
}

/** `onLate` runs when a sensor starts reporting after `enable` already gave up on it. */
export function createMotion(tracker: TiltTracker, onLate: () => void) {
  let raw: RawAngles | null = null;
  let onFirstReading: (() => void) | null = null;

  function lateReading(): void {
    onFirstReading = null;
    onLate();
  }

  function onOrientation({ alpha, beta, gamma }: DeviceOrientationEvent): void {
    if (beta === null || gamma === null) return;
    raw = { alpha: alpha ?? 0, beta, gamma };
    tracker.update(gravityFromAngles(beta, gamma), screenAngle(), performance.now());
    onFirstReading?.();
  }

  function waitForReading(): Promise<MotionResult> {
    if (raw) return Promise.resolve('ok');
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        onFirstReading = lateReading;
        resolve('unavailable');
      }, SENSOR_WAIT_MS);
      onFirstReading = () => {
        clearTimeout(timer);
        onFirstReading = null;
        resolve('ok');
      };
    });
  }

  return {
    raw: () => raw,
    /** Must be called directly from a tap: iOS ignores the request otherwise. */
    async enable(): Promise<MotionResult> {
      if (!window.isSecureContext) return 'insecure';
      if (typeof DeviceOrientationEvent === 'undefined') return 'unavailable';
      if (!(await askPermission())) return 'denied';
      window.addEventListener('deviceorientation', onOrientation);
      return waitForReading();
    },
  };
}
