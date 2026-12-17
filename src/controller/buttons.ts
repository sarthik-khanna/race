import type { Controls } from './tilt.ts';

export type PadButton = 'left' | 'right' | 'gas' | 'brake';

/** Brake wins when gas and brake are held together. */
export function toButtonControls(held: ReadonlySet<PadButton>): Controls {
  const brake = held.has('brake');
  return {
    steer: Number(held.has('right')) - Number(held.has('left')),
    throttle: held.has('gas') && !brake ? 1 : 0,
    brake: brake ? 1 : 0,
  };
}

/** Tracks held on-screen buttons. Several can be held at once. */
export function createButtons(root: ParentNode) {
  const byPointer = new Map<number, PadButton>();
  const held = (): Set<PadButton> => new Set(byPointer.values());

  root.querySelectorAll<HTMLElement>('[data-pad]').forEach((el) => {
    const name = el.dataset.pad as PadButton;
    const release = (event: PointerEvent): void => {
      byPointer.delete(event.pointerId);
      el.classList.toggle('held', held().has(name));
    };
    el.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      byPointer.set(event.pointerId, name);
      el.classList.add('held');
      el.setPointerCapture(event.pointerId);
    });
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
    el.addEventListener('contextmenu', (event) => event.preventDefault());
  });

  return { controls: (): Controls => toButtonControls(held()) };
}
