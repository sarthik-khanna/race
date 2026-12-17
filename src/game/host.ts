import { createInputGate } from '../../shared/inputGate.ts';
import {
  STATE_HZ,
  type ControllerCommand,
  type InputPacket,
  type RaceView,
  type TrackPacket,
} from '../../shared/protocol.ts';
import { connect, REPLY_TIMEOUT_MS } from '../net.ts';
import { loadRoom, saveRoom } from './session.ts';

/** Without fresh input for this long the controls count as released. */
const INPUT_TIMEOUT_MS = 700;
const RETRY_MS = 2000;

export type HostStatus = 'connecting' | 'online' | 'offline' | 'replaced' | 'server-full';

export interface HostEvents {
  onStatus(status: HostStatus): void;
  onRoom(code: string): void;
  onPhone(connected: boolean): void;
  onCommand(command: ControllerCommand): void;
}

/** The laptop's side of the link: owns the room and holds the newest phone input. */
export function createHost(events: HostEvents, track: TrackPacket, readRace: () => RaceView) {
  const socket = connect();
  const gate = createInputGate();
  let latest: InputPacket | null = null;
  let receivedAt = 0;
  let phoneConnected = false;
  let wasReplaced = false;

  function setPhone(connected: boolean): void {
    phoneConnected = connected;
    latest = null;
    gate.reset();
    receivedAt = performance.now();
    if (connected) socket.emit('track', track);
    events.onPhone(connected);
  }

  async function open(resume = loadRoom()): Promise<void> {
    const reply = await socket
      .timeout(REPLY_TIMEOUT_MS)
      .emitWithAck('host:open', resume)
      .catch(() => null);
    if (!reply) {
      // No answer in time. A dropped link reopens the room on reconnect, otherwise ask again.
      if (socket.connected) setTimeout(() => void open(resume), RETRY_MS);
      return;
    }
    if (!reply.ok) {
      events.onStatus(reply.reason);
      return;
    }
    saveRoom({ code: reply.code, token: reply.token });
    events.onStatus('online');
    events.onRoom(reply.code);
    setPhone(reply.controllerConnected);
  }

  socket.on('connect', () => void open());
  socket.on('disconnect', () => {
    if (wasReplaced) return;
    setPhone(false);
    events.onStatus('offline');
  });
  socket.on('replaced', () => {
    wasReplaced = true;
    setPhone(false);
    events.onStatus('replaced');
  });
  socket.on('peer', ({ connected }) => setPhone(connected));
  socket.on('command', (command) => events.onCommand(command));
  socket.on('input', (packet) => {
    const now = performance.now();
    if (!phoneConnected || !gate.accept(packet, now)) return;
    latest = packet;
    receivedAt = now;
  });

  setInterval(() => {
    if (!phoneConnected) return;
    socket.volatile.emit('state', {
      echoT: latest?.t ?? null,
      heldMs: latest ? performance.now() - receivedAt : 0,
      race: readRace(),
    });
  }, 1000 / STATE_HZ);

  return {
    /** Newest input, or null when the phone is silent. */
    input(): InputPacket | null {
      return latest && performance.now() - receivedAt < INPUT_TIMEOUT_MS ? latest : null;
    },
    phoneConnected: () => phoneConnected,
    /** Milliseconds since the last input from a connected phone. */
    silentFor: () => performance.now() - receivedAt,
    linkStats: () => ({ rate: gate.packetsPerSecond(performance.now()), dropped: gate.dropped() }),
    newRoom: () => open(null),
  };
}
