import type { InputPacket, RaceStage } from '../../shared/protocol.ts';
import type { Race } from '../sim/race.ts';

/** Decides when the race starts, pauses and resumes. No DOM, so it can be tested. */

/** Short Wi-Fi stalls only release the controls. Longer ones pause the race. */
const SILENCE_LIMIT_MS = 2500;

export type PauseReason = 'phone-gone' | 'phone-silent' | 'calibrate' | 'manual';

export interface PhoneLink {
  connected: boolean;
  input: InputPacket | null;
  silentFor: number;
}

/** Tilt players calibrate first. Phones without a sensor can start right away. */
function blockedBy(phone: PhoneLink): PauseReason | null {
  if (!phone.connected) return 'phone-gone';
  if (phone.input) return phone.input.calibrated || !phone.input.tilt ? null : 'calibrate';
  return phone.silentFor > SILENCE_LIMIT_MS ? 'phone-silent' : null;
}

export function createFlow(race: Race) {
  let keyboard = false;
  let manualPause = false;
  let paused: PauseReason | null = null;

  return {
    useKeyboard(): void {
      keyboard = true;
      manualPause = false;
      race.start();
    },
    /** Leaves keyboard mode, for example when a phone joins. */
    usePhone(): void {
      if (keyboard) race.reset();
      keyboard = false;
      manualPause = false;
    },
    isKeyboard: () => keyboard,
    togglePause(): void {
      const phase = race.phase();
      if (phase === 'racing' || phase === 'countdown') manualPause = !manualPause;
    },
    restart(): void {
      if (race.phase() === 'waiting') return;
      manualPause = false;
      race.start();
    },
    /** Call once per frame before advancing the race. Returns true when the race may move. */
    update(phone: PhoneLink): boolean {
      const phase = race.phase();
      const blocked = keyboard ? null : blockedBy(phone);
      if (phase === 'waiting') {
        paused = null;
        if (!keyboard && !blocked && phone.input) race.start();
        return true;
      }
      if (phase === 'finished') {
        paused = null;
        return true;
      }
      const reason = blocked ?? (manualPause ? 'manual' : null);
      if (paused && !reason) race.holdForResume();
      paused = reason;
      return paused === null;
    },
    paused: () => paused,
    stage(): RaceStage {
      const phase = race.phase();
      if (paused) return 'paused';
      return phase === 'waiting' ? 'setup' : phase;
    },
  };
}

export type Flow = ReturnType<typeof createFlow>;
