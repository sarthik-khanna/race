/** Small in-memory limits. One server process, so nothing needs to be shared. */

/** Allows `max` uses per key within a window that starts at the first use. */
export function createAllowance(max: number, windowMs: number) {
  const entries = new Map<string, { count: number; until: number }>();
  const current = (key: string, now: number) => {
    const entry = entries.get(key);
    return entry && entry.until > now ? entry : { count: 0, until: now + windowMs };
  };
  return {
    isSpent: (key: string, now = Date.now()): boolean => current(key, now).count >= max,
    /** Counts one use. Returns false when the allowance was already spent. */
    use(key: string, now = Date.now()): boolean {
      const entry = current(key, now);
      if (entry.count >= max) return false;
      entries.set(key, { ...entry, count: entry.count + 1 });
      return true;
    },
    sweep(now = Date.now()): void {
      for (const [key, entry] of entries) if (entry.until <= now) entries.delete(key);
    },
  };
}

/** Token bucket: true while the caller stays under `perSecond` on average. */
export function createMeter(perSecond: number, clock: () => number = Date.now): () => boolean {
  let tokens = perSecond;
  let last = clock();
  return () => {
    const now = clock();
    tokens = Math.min(perSecond, tokens + ((now - last) / 1000) * perSecond);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}
