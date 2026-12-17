import { io, type Socket } from 'socket.io-client';
import type { ClientToServer, ServerToClient } from '../shared/protocol.ts';

export type GameSocket = Socket<ServerToClient, ClientToServer>;

export const REPLY_TIMEOUT_MS = 5000;

export function connect(): GameSocket {
  return io({
    // WebSocket first: polling would queue inputs instead of skipping stale ones.
    transports: ['websocket', 'polling'],
    tryAllTransports: true,
    reconnectionDelay: 400,
    reconnectionDelayMax: 2500,
  });
}
