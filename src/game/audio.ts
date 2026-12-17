import type { CarControls, CarState } from '../sim/car.ts';
import { deviceStore } from '../storage.ts';

/** Engine, tyre, crash and countdown sounds, built on Web Audio. */

const GEARS = [0, 13, 25, 38, 51, 70];
const MASTER_VOLUME = 0.7;
const MUTE_KEY = 'tilt-gp:muted';
const CRASH_MIN_IMPACT = 3;
const CRASH_GAP_SECONDS = 0.18;

interface Loop {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

async function loadSound(context: AudioContext, name: string): Promise<AudioBuffer | null> {
  try {
    const response = await fetch(`/audio/${name}.mp3`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await context.decodeAudioData(await response.arrayBuffer());
  } catch (error) {
    // The race is playable without this one sound.
    console.warn(`Sound "${name}" could not be loaded`, error);
    return null;
  }
}

/** Revs climb within a gear and drop at each change. */
function revs(speed: number): number {
  const v = Math.abs(speed);
  const gear = Math.max(0, GEARS.filter((g) => v >= g).length - 1);
  const from = GEARS[gear]!;
  const to = GEARS[gear + 1] ?? from + 20;
  return (gear === 0 ? 0.1 : 0.42) + (gear === 0 ? 0.9 : 0.58) * Math.min(1, (v - from) / (to - from));
}

export function createAudio(onBlocked: (blocked: boolean) => void) {
  const context = new AudioContext();
  const master = context.createGain();
  master.connect(context.destination);
  let muted = deviceStore.get(MUTE_KEY) === '1';
  master.gain.value = muted ? 0 : MASTER_VOLUME;
  let engine: Loop | null = null;
  let rival: Loop | null = null;
  let skid: Loop | null = null;
  let crash: AudioBuffer | null = null;
  let lastCrash = 0;

  function loop(buffer: AudioBuffer | null): Loop | null {
    if (!buffer) return null;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain).connect(master);
    source.start();
    return { source, gain };
  }

  void Promise.all(['engine', 'skid', 'impact'].map((n) => loadSound(context, n))).then(([engineSound, skidSound, impact]) => {
    engine = loop(engineSound ?? null);
    rival = loop(engineSound ?? null);
    skid = loop(skidSound ?? null);
    crash = impact ?? null;
  });

  // Browsers keep sound off until the first click or key press on the page.
  const unlock = (): void => {
    if (context.state === 'suspended' && !document.hidden) void context.resume();
  };
  for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, unlock);
  context.addEventListener('statechange', () => onBlocked(context.state !== 'running'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void context.suspend();
    else void context.resume();
  });
  onBlocked(context.state !== 'running');

  const glide = (param: AudioParam, value: number, seconds = 0.06): void => {
    param.setTargetAtTime(value, context.currentTime, seconds);
  };

  function beep(frequency: number, seconds: number): void {
    const tone = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime;
    tone.type = 'square';
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0.16, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    tone.connect(gain).connect(master);
    tone.start(start);
    tone.stop(start + seconds);
  }

  return {
    /** `player` is null when the cars should be silent (lobby or pause). */
    update(player: CarState | null, controls: CarControls, others: readonly CarState[]): void {
      if (!player) {
        for (const l of [engine, rival, skid]) if (l) glide(l.gain.gain, 0);
        return;
      }
      const r = revs(player.speed);
      if (engine) {
        glide(engine.source.playbackRate, 0.55 + r * 1.25);
        glide(engine.gain.gain, 0.2 + r * 0.1 + controls.throttle * 0.18);
      }
      const nearest = others.reduce<{ d: number; speed: number }>((best, o) => {
        const d = Math.hypot(o.x - player.x, o.z - player.z);
        return d < best.d ? { d, speed: o.speed } : best;
      }, { d: Infinity, speed: 0 });
      if (rival) {
        glide(rival.source.playbackRate, 0.48 + revs(nearest.speed) * 1.1);
        glide(rival.gain.gain, Math.max(0, 1 - nearest.d / 45) * 0.2);
      }
      const squeal = Math.max(
        controls.brake * Math.min(1, Math.max(0, player.speed - 6) / 25) * 0.7,
        Math.min(1, Math.max(0, player.slip - 2.6) / 4),
      );
      if (skid) {
        glide(skid.gain.gain, player.offRoad ? 0 : squeal * 0.3);
        glide(skid.source.playbackRate, 0.85 + squeal * 0.25);
      }
    },
    crash(impact: number): void {
      if (!crash || impact < CRASH_MIN_IMPACT || context.currentTime - lastCrash < CRASH_GAP_SECONDS) return;
      lastCrash = context.currentTime;
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = crash;
      source.playbackRate.value = 0.85 + Math.random() * 0.3;
      gain.gain.value = Math.min(1, impact / 18);
      source.connect(gain).connect(master);
      source.start();
    },
    count(value: number | 'GO!'): void {
      if (value === 'GO!') beep(880, 0.7);
      else beep(440, 0.22);
    },
    finish(): void {
      [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 0.3), i * 130));
    },
    toggleMute(): boolean {
      muted = !muted;
      deviceStore.set(MUTE_KEY, muted ? '1' : '0');
      glide(master.gain, muted ? 0 : MASTER_VOLUME);
      return muted;
    },
    isMuted: () => muted,
  };
}
