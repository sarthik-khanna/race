import type { RaceView, TrackPacket } from '../../shared/protocol.ts';
import { pick } from '../dom.ts';
import type { Controls } from './tilt.ts';

const MAP_PADDING = 16;
const ROAD_WIDTH = 9;
const DOT_RADIUS = 5;
const MY_RADIUS = 8.5;
/** The laptop sends 15 positions per second. Easing between them keeps the dots smooth. */
const DOT_EASING = 0.22;
/** A bigger jump than this is a restart, not driving. */
const JUMP = 60;
const GO_COUNT = 4;
const STEER_DEGREES = 90;

/** Maps track metres to pixels: same scale both ways, centred in the box. */
export function fitMap(
  outline: readonly number[],
  width: number,
  height: number,
  padding: number,
): (x: number, z: number) => [number, number] {
  const xs = outline.filter((_, i) => i % 2 === 0);
  const zs = outline.filter((_, i) => i % 2 === 1);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = Math.min((width - 2 * padding) / (maxX - minX), (height - 2 * padding) / (maxZ - minZ));
  const left = (width - (maxX - minX) * scale) / 2;
  const top = (height - (maxZ - minZ) * scale) / 2;
  return (x, z) => [left + (x - minX) * scale, top + (z - minZ) * scale];
}

/** The race dashboard on the phone: live map, speed, place, lap and pedal meter. */
export function createDash(root: HTMLElement) {
  const canvas = pick<HTMLCanvasElement>(root, '#map');
  const context = canvas.getContext('2d')!;
  const gas = pick(root, '#m-gas');
  const brake = pick(root, '#m-brake');
  const steer = pick(root, '#m-steer');
  const count = pick(root, '#d-count');
  let track: TrackPacket | null = null;
  let race: RaceView | null = null;
  let dots: number[] = [];
  let road: HTMLCanvasElement | null = null;
  let place: ReturnType<typeof fitMap> | null = null;

  /** The road never changes, so it is drawn once and copied every frame. */
  function drawRoad(width: number, height: number, ratio: number): void {
    if (!track) return;
    place = fitMap(track.outline, width, height, MAP_PADDING);
    road = document.createElement('canvas');
    road.width = canvas.width;
    road.height = canvas.height;
    const pen = road.getContext('2d')!;
    pen.scale(ratio, ratio);
    const path = new Path2D();
    for (let i = 0; i < track.outline.length; i += 2) path.lineTo(...place(track.outline[i]!, track.outline[i + 1]!));
    path.closePath();
    pen.lineJoin = 'round';
    pen.strokeStyle = '#ffffff';
    pen.lineWidth = ROAD_WIDTH;
    pen.stroke(path);
    pen.strokeStyle = '#4b7c86';
    pen.lineWidth = ROAD_WIDTH - 3;
    pen.stroke(path);

    const [x0, y0] = place(track.outline[0]!, track.outline[1]!);
    const [x1, y1] = place(track.outline[2]!, track.outline[3]!);
    const d = Math.hypot(x1 - x0, y1 - y0) || 1;
    const across = [(-(y1 - y0) / d) * ROAD_WIDTH, ((x1 - x0) / d) * ROAD_WIDTH] as const;
    pen.strokeStyle = '#ffd23f';
    pen.lineWidth = 3;
    pen.beginPath();
    pen.moveTo(x0 - across[0], y0 - across[1]);
    pen.lineTo(x0 + across[0], y0 + across[1]);
    pen.stroke();
  }

  function fitCanvas(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const { clientWidth: w, clientHeight: h } = canvas;
    if (w === 0 || h === 0) return;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    drawRoad(w, h, ratio);
  }
  new ResizeObserver(fitCanvas).observe(canvas);

  function drawMap(): void {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!road || !place || !track || !race) return;
    context.drawImage(road, 0, 0);
    const ratio = canvas.width / canvas.clientWidth;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const target = race.cars;
    dots = target.map((v, i) => {
      const from = dots[i];
      return from === undefined || Math.abs(v - from) > JUMP ? v : from + (v - from) * DOT_EASING;
    });
    // Car 0 is the player and goes on top.
    for (let i = dots.length / 2 - 1; i >= 0; i -= 1) {
      const [x, y] = place(dots[i * 2]!, dots[i * 2 + 1]!);
      context.beginPath();
      context.arc(x, y, i === 0 ? MY_RADIUS : DOT_RADIUS, 0, Math.PI * 2);
      context.fillStyle = track.colours[i] ?? '#ffffff';
      context.fill();
      context.lineWidth = i === 0 ? 3 : 1.5;
      context.strokeStyle = i === 0 ? '#ffffff' : '#12343b';
      context.stroke();
    }
  }

  return {
    setTrack(next: TrackPacket): void {
      track = next;
      fitCanvas();
    },
    setRace(next: RaceView): void {
      race = next;
      pick(root, '#d-speed').textContent = String(next.speed);
      pick(root, '#d-place').textContent = String(next.position);
      pick(root, '#d-field').textContent = `/${next.cars.length / 2}`;
      pick(root, '#d-lap').textContent = String(next.lap);
      pick(root, '#d-laps').textContent = `/${track?.laps ?? 3}`;
      const label = next.stage === 'paused' ? 'Paused' : next.stage === 'finished' ? 'Finish' : '';
      count.textContent = next.count === GO_COUNT ? 'GO!' : next.count > 0 ? String(next.count) : label;
      count.classList.toggle('small', label !== '' && next.count === 0);
      root.classList.toggle('in-race', next.stage !== 'setup');
    },
    isRaceOver: () => race?.stage === 'finished',
    draw(controls: Controls): void {
      gas.style.transform = `scaleX(${controls.throttle})`;
      brake.style.transform = `scaleX(${controls.brake})`;
      steer.style.transform = `rotate(${controls.steer * STEER_DEGREES}deg)`;
      drawMap();
    },
  };
}
