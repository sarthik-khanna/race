import QRCode from 'qrcode';
import type { InputPacket } from '../../shared/protocol.ts';
import { pick } from '../dom.ts';

const WHEEL_DEGREES = 100;
const QR_SIZE = 320;

const degrees = (v: number | undefined): string => (v === undefined ? '–' : `${v.toFixed(0)}°`);
const percent = (v: number | undefined): string => (v === undefined ? '–' : `${Math.round(v * 100)}%`);

/** A phone cannot reach "localhost", and phones only share tilt data over HTTPS. */
function addressWarning(): string {
  if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
    return 'A phone cannot open “localhost”. Open the HTTPS tunnel address on this laptop instead.';
  }
  return location.protocol === 'https:' ? '' : 'Phones only share tilt data over HTTPS. Use the https:// address.';
}

function hintFor(input: InputPacket | null): string {
  if (!input) return 'Tap Enable Controls on your phone';
  return 'Hold it like a wheel, then tap Calibrate';
}

/** Pairing and setup panels shown before the race. */
export function createLobby(root: HTMLElement) {
  const text = (id: string, value: string): void => {
    pick(root, `#${id}`).textContent = value;
  };
  const warning = pick(root, '#address-warning');
  warning.textContent = addressWarning();
  warning.hidden = warning.textContent === '';
  const wheel = pick<SVGElement>(root, '#wheel');
  const gas = pick(root, '#gas');
  const brake = pick(root, '#brake');

  return {
    showStatus: (value: string) => text('status', value),
    showCode(code: string): void {
      text('code', code);
      const link = `${location.origin}${location.pathname}?room=${code}`;
      QRCode.toCanvas(pick<HTMLCanvasElement>(root, '#qr'), link, {
        width: QR_SIZE,
        margin: 2,
        color: { dark: '#12343b', light: '#ffffff' },
      }).catch(() => text('status', 'Could not draw the QR code. Type the number on your phone.'));
    },
    showInput(input: InputPacket | null, link: { rate: number; dropped: number }): void {
      const tilt = input?.tilt ?? undefined;
      wheel.style.transform = `rotate(${(input?.steer ?? 0) * WHEEL_DEGREES}deg)`;
      gas.style.transform = `scaleY(${input?.throttle ?? 0})`;
      brake.style.transform = `scaleY(${input?.brake ?? 0})`;
      text('hint', hintFor(input));
      text('v-steer', percent(input?.steer));
      text('v-gas', percent(input?.throttle));
      text('v-brake', percent(input?.brake));
      text('v-pitch', degrees(tilt?.pitch));
      text('v-roll', degrees(tilt?.roll));
      text('v-screen', degrees(tilt?.screenAngle));
      text('v-rate', String(link.rate));
      text('v-dropped', String(link.dropped));
      text('v-rtt', input?.rtt == null ? '–' : `${Math.round(input.rtt)} ms`);
    },
  };
}
