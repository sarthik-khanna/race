import type { RaceView, TrackPacket } from '../../shared/protocol.ts';
import { switchRole } from '../device.ts';
import { pick, showView } from '../dom.ts';
import type { CarControls } from '../sim/car.ts';
import { createRace, ENTRANTS, LAPS, PLAYER } from '../sim/race.ts';
import { createTrack, type Track } from '../sim/track.ts';
import '../styles/game.css';
import { createAudio } from './audio.ts';
import { createFlow } from './flow.ts';
import { createHost, type HostStatus } from './host.ts';
import { createHud } from './hud.ts';
import { createKeyboard } from './keyboard.ts';
import { createLobby } from './lobby.ts';
import { loadModels } from './render/models.ts';
import { createView, type View } from './render/view.ts';
import { GAME_TEMPLATE } from './template.ts';

const STATUS_TEXT: Record<HostStatus, string> = {
  connecting: 'Connecting to the server',
  online: '',
  offline: 'Lost the server. Reconnecting',
  replaced: 'This game was opened in another tab. Refresh to play here.',
  'server-full': 'The server is busy. Try again in a few minutes.',
};

const RELEASED: CarControls = { steer: 0, throttle: 0, brake: 0 };
const MAX_FRAME_SECONDS = 0.1;
const MAP_STEP = 3;
const GO_COUNT = 4;

const round = (v: number): number => Math.round(v * 10) / 10;

function describeTrack(track: Track): TrackPacket {
  return {
    outline: track.points.filter((_, i) => i % MAP_STEP === 0).flatMap((p) => [round(p.x), round(p.z)]),
    colours: ENTRANTS.map((e) => e.colour),
    laps: LAPS,
  };
}

export function mountGame(root: HTMLElement): void {
  root.className = 'game';
  root.innerHTML = GAME_TEMPLATE;

  const track = createTrack();
  const race = createRace(track);
  const flow = createFlow(race);
  const hud = createHud(root, race, track);
  const lobby = createLobby(root);
  lobby.showStatus(STATUS_TEXT.connecting);

  const soundButton = pick<HTMLButtonElement>(root, '#sound');
  let soundBlocked = true;
  const audio = createAudio((blocked) => {
    soundBlocked = blocked;
    labelSound();
  });
  function labelSound(): void {
    soundButton.textContent = soundBlocked ? 'Click for sound' : audio?.isMuted() ? 'Sound is off' : 'Sound is on';
  }
  soundButton.addEventListener('click', () => {
    if (!soundBlocked) audio.toggleMute();
    labelSound();
    soundButton.blur();
  });

  function readRace(): RaceView {
    const count = race.count();
    return {
      stage: flow.stage(),
      count: count === 'GO!' ? GO_COUNT : (count ?? 0),
      speed: Math.round(Math.abs(race.cars()[PLAYER]!.state.speed) * 3.6),
      position: race.positionOf(PLAYER),
      lap: race.lapOf(PLAYER),
      cars: race.cars().flatMap((c) => [round(c.state.x), round(c.state.z)]),
    };
  }

  const host = createHost(
    {
      onStatus: (status) => lobby.showStatus(STATUS_TEXT[status]),
      onRoom: (code) => lobby.showCode(code),
      onPhone: (connected) => {
        if (connected) flow.usePhone();
      },
      onCommand: () => flow.restart(),
    },
    describeTrack(track),
    readRace,
  );

  const keyboard = createKeyboard((code) => {
    if (code === 'KeyP' || code === 'Escape') flow.togglePause();
    if (code === 'KeyR') flow.restart();
  });

  const playButton = pick<HTMLButtonElement>(root, '#play-keyboard');
  const leaveButton = pick<HTMLButtonElement>(root, '#leave-keyboard');
  playButton.addEventListener('click', () => {
    flow.useKeyboard();
    playButton.blur();
  });
  leaveButton.addEventListener('click', () => {
    flow.usePhone();
    leaveButton.blur();
  });
  pick(root, '#race-again').addEventListener('click', () => flow.restart());
  pick(root, '#new-code').addEventListener('click', () => void host.newRoom());
  pick(root, '#to-phone').addEventListener('click', () => switchRole('controller'));

  let view: View | null = null;
  let lastCount: number | 'GO!' | null = null;
  let wasFinished = false;
  let shown = '';

  function announce(): void {
    const count = flow.paused() ? null : race.count();
    if (count !== lastCount && count !== null) audio.count(count);
    lastCount = count;
    const finished = race.phase() === 'finished';
    if (finished && !wasFinished) {
      audio.finish();
      hud.showResults();
    } else if (!finished && wasFinished) {
      hud.hideResults();
    }
    wasFinished = finished;
  }

  function showScreen(): void {
    const next = race.phase() !== 'waiting' ? 'race' : host.phoneConnected() ? 'setup' : 'pair';
    if (next === shown) return;
    shown = next;
    showView(root, next);
    root.classList.toggle('racing', next === 'race');
  }

  function frame(dt: number): void {
    const input = host.input();
    const phone = { connected: host.phoneConnected(), input, silentFor: host.silentFor() };
    const moving = flow.update(phone);
    const keys = keyboard.read(dt);
    const controls: CarControls = flow.isKeyboard() ? keys : (input ?? RELEASED);
    if (moving) {
      race.advance(dt, controls, () => {
        const { impact } = race.cars()[PLAYER]!.state;
        if (impact <= 0) return;
        audio.crash(impact);
        view?.jolt(Math.min(1, impact / 16));
      });
    }
    announce();
    showScreen();
    leaveButton.hidden = !flow.isKeyboard();

    const [me, ...others] = race.cars().map((c) => c.state);
    const audible = moving && race.phase() !== 'waiting';
    audio.update(audible ? me! : null, controls, others);
    if (shown === 'race') hud.update(flow.paused(), dt);
    if (wasFinished) hud.refreshResults(dt);
    if (shown === 'setup') lobby.showInput(input, host.linkStats());
    view?.draw(race, shown === 'race' ? 'chase' : 'orbit', moving ? dt : 0);
  }

  let last = performance.now();
  function loop(now: number): void {
    const dt = Math.min(MAX_FRAME_SECONDS, Math.max(0, (now - last) / 1000));
    last = now;
    // Booked first, so one failing frame cannot freeze the game for good.
    requestAnimationFrame(loop);
    frame(dt);
  }
  requestAnimationFrame(loop);

  loadModels()
    .then((models) => createView(pick<HTMLCanvasElement>(root, '#scene'), track, models))
    .then((created) => {
      view = created;
      playButton.disabled = false;
      root.dataset.ready = 'true';
      if (new URLSearchParams(location.search).has('stats')) {
        Object.assign(window, { gameStats: created.stats, race });
      }
    })
    .catch((error: unknown) => {
      console.error(error);
      lobby.showStatus('The 3D view could not start. Refresh the page, or check that this browser supports WebGL.');
    });
}
