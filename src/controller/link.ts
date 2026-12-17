import {
  INPUT_HZ,
  type InputPacket,
  type JoinFailure,
  type RaceView,
  type StatePacket,
  type TrackPacket,
} from '../../shared/protocol.ts';
import { connect, REPLY_TIMEOUT_MS } from '../net.ts';
import { deviceStore } from '../storage.ts';

const CLIENT_KEY = 'tilt-gp:phone';
const RETRY_MS = 1500;
/** iOS cuts the connection of a page that was away this long without telling it. */
const AWAY_LIMIT_MS = 5000;
/** After a server restart the laptop needs a moment to reopen the room. */
const REJOIN_ATTEMPTS = 8;

export type LinkStatus = 'joining' | 'ready' | 'host-lost' | 'offline';
export type EndReason = JoinFailure | 'closed' | 'replaced';
export type ControllerReading = Omit<InputPacket, 'seq' | 't' | 'rtt'>;

export interface LinkEvents {
  onStatus(status: LinkStatus): void;
  /** Back to the code screen, with the reason. */
  onEnded(reason: EndReason): void;
  onTrack(track: TrackPacket): void;
  onRace(race: RaceView): void;
}

/** Lets the server recognise this phone, also when a new QR scan opens a second tab. */
function clientId(): string {
  const saved = deviceStore.get(CLIENT_KEY);
  if (saved) return saved;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  deviceStore.set(CLIENT_KEY, id);
  return id;
}

/** The phone's side of the link. `read` returns null until there is something to send. */
export function createLink(events: LinkEvents, read: () => ControllerReading | null) {
  const socket = connect();
  const id = clientId();
  let code: string | null = null;
  let hasJoined = false;
  let ready = false;
  let seq = 0;
  let rtt: number | null = null;

  function end(reason: EndReason): void {
    code = null;
    hasJoined = false;
    ready = false;
    events.onEnded(reason);
  }

  function retryLater(wanted: string, attempt: number): void {
    setTimeout(() => {
      if (code === wanted && !ready) void join(attempt + 1);
    }, RETRY_MS);
  }

  async function join(attempt = 1): Promise<void> {
    const wanted = code;
    if (!wanted || !socket.connected) return;
    try {
      const reply = await socket
        .timeout(REPLY_TIMEOUT_MS)
        .emitWithAck('controller:join', { code: wanted, clientId: id });
      if (code !== wanted) return;
      if (reply.ok) {
        hasJoined = true;
        ready = reply.hostConnected;
        events.onStatus(ready ? 'ready' : 'host-lost');
      } else if (hasJoined && reply.reason === 'not-found' && attempt < REJOIN_ATTEMPTS) {
        retryLater(wanted, attempt);
      } else {
        end(reply.reason);
      }
    } catch {
      retryLater(wanted, attempt);
    }
  }

  socket.on('connect', () => void join());
  socket.on('disconnect', () => {
    ready = false;
    if (code) events.onStatus('offline');
  });
  socket.on('peer', ({ connected }) => {
    ready = connected;
    events.onStatus(connected ? 'ready' : 'host-lost');
  });
  socket.on('room:closed', () => end('closed'));
  socket.on('replaced', () => end('replaced'));
  socket.on('track', (track) => events.onTrack(track));
  socket.on('state', ({ echoT, heldMs, race }: StatePacket) => {
    events.onRace(race);
    if (echoT !== null) rtt = Math.max(0, performance.now() - echoT - heldMs);
  });

  let hiddenAt: number | null = null;
  document.addEventListener('visibilitychange', () => {
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = document.hidden ? Date.now() : null;
    if (document.hidden || away < AWAY_LIMIT_MS || !code) return;
    // Reconnect now instead of waiting for the heartbeat to notice.
    socket.disconnect().connect();
  });

  setInterval(() => {
    const input = ready ? read() : null;
    if (!input) return;
    seq += 1;
    socket.volatile.emit('input', { ...input, seq, t: performance.now(), rtt });
  }, 1000 / INPUT_HZ);

  return {
    join(nextCode: string): void {
      code = nextCode;
      hasJoined = false;
      events.onStatus('joining');
      // The server closes the connection of a replaced phone, so it has to be reopened by hand.
      if (socket.connected) void join();
      else socket.connect();
    },
    restart(): void {
      // Offline taps are dropped, or they would restart the race after reconnecting.
      if (ready) socket.emit('command', 'restart');
    },
    rtt: () => rtt,
  };
}
