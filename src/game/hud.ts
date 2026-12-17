import { forwardOf } from '../sim/car.ts';
import { ENTRANTS, LAPS, PLAYER, type Race } from '../sim/race.ts';
import { pointAt, type Track } from '../sim/track.ts';
import { pick } from '../dom.ts';
import type { PauseReason } from './flow.ts';

const WRONG_WAY_SECONDS = 1.2;
const RESULTS_REFRESH_SECONDS = 0.5;

const PAUSE_TEXT: Record<PauseReason, [title: string, text: string]> = {
  'phone-gone': ['Phone disconnected', 'The race is paused. Open the page on your phone again and it continues.'],
  'phone-silent': ['Waiting for your phone', 'Keep the controller page open and the screen on.'],
  calibrate: ['Phone is back', 'Hold it like a wheel and tap Calibrate to continue.'],
  manual: ['Paused', 'Press P to continue.'],
};

export function formatTime(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  const minutes = Math.floor(tenths / 600);
  return `${minutes}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
}

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th'];

/** Draws race numbers over the 3D view. Only touches the page when a value changes. */
export function createHud(root: HTMLElement, race: Race, track: Track) {
  const shown = new Map<string, string>();
  function text(id: string, value: string): void {
    if (shown.get(id) === value) return;
    shown.set(id, value);
    pick(root, `#${id}`).textContent = value;
  }
  text('field', `/${ENTRANTS.length}`);
  text('laps', `/${LAPS}`);
  const count = pick(root, '#count');
  const wrongWay = pick(root, '#wrong-way');
  const pause = pick(root, '#pause');
  const results = pick(root, '#results');
  let backwardsFor = 0;
  let sinceResults = 0;
  let resultsFinal = false;

  function showResults(): void {
    const table = race.standings();
    resultsFinal = table.every((s) => !s.estimated);
    sinceResults = 0;
    const mine = table.find((s) => s.index === PLAYER)!;
    text('results-title', mine.position === 1 ? 'You won!' : `You finished ${ORDINALS[mine.position - 1]}`);
    const rows = table.map(({ index, position, time, estimated }) => {
      const row = document.createElement('tr');
      row.classList.toggle('me', index === PLAYER);
      const { name, colour } = ENTRANTS[index]!;
      const cells = [String(position), name, `${estimated ? '~' : ''}${formatTime(time)}`].map((value) => {
        const cell = document.createElement('td');
        cell.textContent = value;
        return cell;
      });
      cells[1]!.style.setProperty('--car', colour);
      row.append(...cells);
      return row;
    });
    pick(root, '#results-rows').replaceChildren(...rows);
    results.hidden = false;
  }

  return {
    update(paused: PauseReason | null, dt: number): void {
      const me = race.cars()[PLAYER]!.state;
      text('position', String(race.positionOf(PLAYER)));
      text('lap', String(race.lapOf(PLAYER)));
      text('time', formatTime(race.cars()[PLAYER]!.finishTime ?? race.time()));
      text('speed', String(Math.round(Math.abs(me.speed) * 3.6)));

      const value = String((!paused && race.count()) || '');
      if (count.textContent !== value) {
        count.textContent = value;
        // Restart the pop animation for every number.
        count.classList.remove('pop');
        void count.offsetWidth;
        count.classList.toggle('pop', value !== '');
      }

      const f = forwardOf(me.heading);
      const p = pointAt(track, me.s);
      const backwards = f.x * p.tx + f.z * p.tz < -0.3 && me.speed > 3;
      backwardsFor = backwards ? backwardsFor + dt : 0;
      wrongWay.hidden = backwardsFor < WRONG_WAY_SECONDS;

      pause.hidden = paused === null;
      if (paused) {
        text('pause-title', PAUSE_TEXT[paused][0]);
        text('pause-text', PAUSE_TEXT[paused][1]);
      }
    },
    showResults,
    /** Replaces projected times with real ones as the other cars come in. */
    refreshResults(dt: number): void {
      sinceResults += dt;
      if (!resultsFinal && sinceResults >= RESULTS_REFRESH_SECONDS) showResults();
    },
    hideResults(): void {
      results.hidden = true;
    },
  };
}
