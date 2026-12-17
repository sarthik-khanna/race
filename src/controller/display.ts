type LockableOrientation = ScreenOrientation & { lock?: (type: 'landscape') => Promise<void> };

let wakeLock: WakeLockSentinel | null = null;
let wantsWakeLock = false;

const WAKE_LOCK_CHECK_MS = 5000;

async function acquireWakeLock(): Promise<void> {
  if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    // Low battery mode refuses this. The controller still works, the screen may just dim.
    wakeLock = null;
  }
}

/** Keeps the screen on. The browser drops the lock when the page is hidden, so it is retaken. */
export function keepAwake(): void {
  if (wantsWakeLock) return;
  wantsWakeLock = true;
  document.addEventListener('visibilitychange', () => void acquireWakeLock());
  // iOS can refuse while its motion popup is open, and tilting does not count as using the phone.
  document.addEventListener('pointerup', () => void acquireWakeLock());
  setInterval(() => void acquireWakeLock(), WAKE_LOCK_CHECK_MS);
  void acquireWakeLock();
}

/** Fullscreen and landscape lock are extras: iPhones support neither, so failure is fine. */
export async function goFullscreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    await (screen.orientation as LockableOrientation | undefined)?.lock?.('landscape');
  } catch {
    // The rotate overlay covers phones that cannot be locked to landscape.
  }
}
