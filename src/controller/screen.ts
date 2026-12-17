import { ROOM_CODE_PATTERN } from '../../shared/protocol.ts';
import { switchRole } from '../device.ts';
import { pick, showView } from '../dom.ts';
import '../styles/controller.css';
import { createButtons } from './buttons.ts';
import { goFullscreen, keepAwake } from './display.ts';
import { createDash } from './dash.ts';
import { createLink, type ControllerReading, type EndReason, type LinkStatus } from './link.ts';
import { createMotion, screenAngle, type MotionResult } from './motion.ts';
import { CONTROLLER_TEMPLATE } from './template.ts';
import { createTiltTracker } from './tilt.ts';

const CALIBRATED_MESSAGE_MS = 1500;
const RESTART_CONFIRM_MS = 2500;
const CALIBRATE_ADVICE = 'Hold it like a steering wheel, then tap Calibrate';
const GYRO_ADVICE = 'Top away: gas. Towards you: brake.';
const BUTTON_ADVICE = 'Gyro is off. Drive with the buttons.';

const STATUS_TEXT: Record<LinkStatus, string> = {
  joining: 'Connecting',
  ready: 'Connected',
  'host-lost': 'Laptop disconnected. Waiting for it',
  offline: 'Connection lost. Reconnecting',
};

const ENDED_TEXT: Record<EndReason, string> = {
  'not-found': 'No game has that code. Check the number on the laptop.',
  busy: 'Another phone is already driving in that game.',
  'bad-code': 'The code is 4 digits.',
  'too-many-tries': 'Too many wrong codes. Wait five minutes, then try again.',
  closed: 'The laptop closed that game. Enter the new code.',
  replaced: 'The controller was opened in another tab.',
};

const MOTION_TEXT: Record<MotionResult, string> = {
  ok: CALIBRATE_ADVICE,
  denied: 'Gyro is blocked. Use the buttons, or reopen this page and tap Allow.',
  insecure: 'Gyro needs the https:// address. Use the buttons for now.',
  unavailable: 'No gyro found. Use the buttons.',
};

export function mountController(root: HTMLElement): void {
  root.className = 'controller';
  root.innerHTML = CONTROLLER_TEMPLATE;

  const tracker = createTiltTracker();
  const motion = createMotion(tracker, () => setSensor(true, CALIBRATE_ADVICE));
  const buttons = createButtons(root);
  const codeInput = pick<HTMLInputElement>(root, '#code');
  const joinMessage = pick(root, '#join-message');
  const driveMessage = pick(root, '#drive-message');
  const enableButton = pick<HTMLButtonElement>(root, '#enable');
  const tiltButton = pick<HTMLButtonElement>(root, '#calibrate');
  const modeButton = pick<HTMLButtonElement>(root, '#mode');
  const portrait = matchMedia('(orientation: portrait)');
  const dash = createDash(root);

  let enabled = false;
  let tiltWorks = false;
  let prefersButtons = false;
  let calibrated = false;
  let status: LinkStatus = 'joining';
  let advice = '';

  // One or the other, never mixed: thumbs resting on the screen must not override the gyro.
  const usesGyro = () => tiltWorks && !prefersButtons;
  const controls = () => (usesGyro() ? tracker.controls() : buttons.controls());

  function showMode(): void {
    root.classList.toggle('gyro', usesGyro());
    tiltButton.hidden = tiltWorks && prefersButtons;
    tiltButton.textContent = tiltWorks ? 'Calibrate' : 'Try gyro again';
    modeButton.hidden = !tiltWorks;
    modeButton.textContent = prefersButtons ? 'Use gyro' : 'Use buttons';
  }

  function setSensor(works: boolean, message: string): void {
    tiltWorks = works;
    advice = message;
    showMode();
    refreshMessage();
  }

  function switchMode(): void {
    prefersButtons = !prefersButtons;
    advice = prefersButtons ? BUTTON_ADVICE : calibrated ? GYRO_ADVICE : CALIBRATE_ADVICE;
    showMode();
    refreshMessage();
  }

  function refreshMessage(): void {
    driveMessage.textContent = status === 'ready' ? advice : STATUS_TEXT[status];
  }

  function readControls(): ControllerReading | null {
    if (!enabled) return null;
    const raw = motion.raw();
    const pose = tracker.pose();
    // Behind the rotate overlay or in the background the car must not keep driving.
    const paused = portrait.matches || document.hidden;
    return {
      ...(paused ? { steer: 0, throttle: 0, brake: 0 } : controls()),
      calibrated,
      tilt: usesGyro() && raw && pose ? { ...raw, ...pose, screenAngle: screenAngle() } : null,
    };
  }

  const link = createLink(
    {
      onStatus(next) {
        status = next;
        joinMessage.textContent = STATUS_TEXT[next];
        refreshMessage();
        if (next === 'ready') showView(root, enabled ? 'drive' : 'enable');
      },
      onEnded(reason) {
        joinMessage.textContent = ENDED_TEXT[reason];
        codeInput.value = '';
        showView(root, 'join');
      },
      onTrack: (track) => dash.setTrack(track),
      onRace: (race) => dash.setRace(race),
    },
    readControls,
  );

  function join(code: string): void {
    if (!ROOM_CODE_PATTERN.test(code)) {
      joinMessage.textContent = ENDED_TEXT['bad-code'];
      return;
    }
    codeInput.blur();
    pick(root, '#joined-code').textContent = code;
    link.join(code);
  }

  async function enableControls(): Promise<void> {
    enableButton.disabled = true;
    // Both requests must start inside the tap, so neither waits for the other.
    const permission = motion.enable();
    void goFullscreen();
    keepAwake();
    const result = await permission;
    setSensor(result === 'ok', MOTION_TEXT[result]);
    enabled = true;
    enableButton.disabled = false;
    showView(root, 'drive');
  }

  function calibrate(): void {
    if (!tracker.calibrate()) return;
    calibrated = true;
    advice = 'Calibrated';
    refreshMessage();
    setTimeout(() => {
      if (usesGyro()) advice = GYRO_ADVICE;
      refreshMessage();
    }, CALIBRATED_MESSAGE_MS);
  }

  pick<HTMLFormElement>(root, 'form').addEventListener('submit', (event) => {
    event.preventDefault();
    join(codeInput.value.trim());
  });
  codeInput.addEventListener('input', () => {
    if (ROOM_CODE_PATTERN.test(codeInput.value)) join(codeInput.value);
  });
  pick(root, '#to-game').addEventListener('click', () => switchRole('game'));
  enableButton.addEventListener('click', () => void enableControls());
  const restartButton = pick<HTMLButtonElement>(root, '#restart');
  let confirmTimer: ReturnType<typeof setTimeout> | undefined;
  function disarmRestart(): void {
    clearTimeout(confirmTimer);
    confirmTimer = undefined;
    restartButton.textContent = 'Restart';
  }
  // It sits next to Calibrate, so one stray tap must not throw away a running race.
  restartButton.addEventListener('click', () => {
    if (dash.isRaceOver() || confirmTimer !== undefined) {
      disarmRestart();
      link.restart();
      return;
    }
    restartButton.textContent = 'Tap again';
    confirmTimer = setTimeout(disarmRestart, RESTART_CONFIRM_MS);
  });
  modeButton.addEventListener('click', switchMode);
  tiltButton.addEventListener('click', () => {
    if (tiltWorks) calibrate();
    else void enableControls();
  });

  function draw(): void {
    if (enabled) {
      dash.draw(controls());
    }
    requestAnimationFrame(draw);
  }
  draw();

  const fromLink = new URLSearchParams(location.search).get('room') ?? '';
  if (ROOM_CODE_PATTERN.test(fromLink)) {
    codeInput.value = fromLink;
    join(fromLink);
  }
}
