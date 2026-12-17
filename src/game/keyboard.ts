import type { CarControls } from '../sim/car.ts';

const STEER_SPEED = 5;

/** Arrow keys or WASD. Steering ramps up, because a key has no halfway position. */
export function createKeyboard(onKey: (code: string) => void) {
  const held = new Set<string>();
  let steer = 0;
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code.startsWith('Arrow')) event.preventDefault();
    if (!event.repeat) onKey(event.code);
    held.add(event.code);
  });
  window.addEventListener('keyup', (event) => held.delete(event.code));
  window.addEventListener('blur', () => held.clear());
  const any = (...codes: string[]): boolean => codes.some((c) => held.has(c));

  return {
    read(dt: number): CarControls {
      const target = Number(any('ArrowRight', 'KeyD')) - Number(any('ArrowLeft', 'KeyA'));
      const step = STEER_SPEED * dt;
      steer += Math.min(step, Math.max(-step, target - steer));
      return { steer, throttle: any('ArrowUp', 'KeyW') ? 1 : 0, brake: any('ArrowDown', 'KeyS', 'Space') ? 1 : 0 };
    },
  };
}
