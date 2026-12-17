import type { InputPacket } from './protocol.ts';

const RATE_WINDOW_MS = 1000;

export interface InputGate {
  /** True when the packet is newer than everything seen so far. */
  accept(packet: InputPacket, now: number): boolean;
  /** Call when a phone (re)connects, because its counter restarts. */
  reset(): void;
  dropped(): number;
  packetsPerSecond(now: number): number;
}

/** Keeps only the newest input and throws away late or repeated packets. */
export function createInputGate(): InputGate {
  let lastSeq = -Infinity;
  let droppedCount = 0;
  let arrivals: number[] = [];

  return {
    accept(packet, now) {
      if (packet.seq <= lastSeq) {
        droppedCount += 1;
        return false;
      }
      // Gaps are packets the network skipped on purpose instead of queueing.
      if (lastSeq !== -Infinity) droppedCount += packet.seq - lastSeq - 1;
      lastSeq = packet.seq;
      arrivals = [...arrivals.filter((t) => now - t < RATE_WINDOW_MS), now];
      return true;
    },
    reset() {
      lastSeq = -Infinity;
      droppedCount = 0;
      arrivals = [];
    },
    dropped: () => droppedCount,
    packetsPerSecond: (now) => arrivals.filter((t) => now - t < RATE_WINDOW_MS).length,
  };
}
