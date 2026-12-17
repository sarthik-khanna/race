import { randomBytes, randomInt } from 'node:crypto';
import type { HostResume, JoinFailure } from '../shared/protocol.ts';

/** How long a room waits for its laptop to come back. */
export const HOST_GRACE_MS = 2 * 60_000;
const MIN_CODE = 1000;
const MAX_CODE = 9999;
const MAX_ROOMS = 5000;

export interface Room {
  readonly code: string;
  readonly token: string;
  readonly hostSocket: string | null;
  readonly controllerSocket: string | null;
  readonly controllerId: string | null;
  readonly hostLostAt: number | null;
}

export interface Departure {
  room: Room;
  role: 'host' | 'controller';
  peerSocket: string | null;
}

type JoinResult =
  | { ok: true; room: Room; replacedSocket: string | null }
  | { ok: false; reason: JoinFailure };

/** Tracks which laptop and phone belong together. Knows nothing about networking. */
export function createRoomRegistry() {
  const rooms = new Map<string, Room>();
  const codeBySocket = new Map<string, string>();

  const save = (room: Room): Room => {
    rooms.set(room.code, room);
    return room;
  };

  function freeCode(): string | null {
    if (rooms.size >= MAX_ROOMS) return null;
    let code = String(randomInt(MIN_CODE, MAX_CODE + 1));
    while (rooms.has(code)) code = String(randomInt(MIN_CODE, MAX_CODE + 1));
    return code;
  }

  function openHost(
    socketId: string,
    resume: HostResume | null,
  ): { room: Room; replacedSocket: string | null } | null {
    const existing = resume ? rooms.get(resume.code) : undefined;
    if (resume && existing?.token === resume.token) {
      const replacedSocket = existing.hostSocket === socketId ? null : existing.hostSocket;
      if (replacedSocket) codeBySocket.delete(replacedSocket);
      codeBySocket.set(socketId, existing.code);
      return { room: save({ ...existing, hostSocket: socketId, hostLostAt: null }), replacedSocket };
    }

    // The server may have restarted and forgotten the room: keep the code the player already has.
    const restorable = resume !== null && !existing && rooms.size < MAX_ROOMS;
    const code = restorable ? resume.code : freeCode();
    if (!code) return null;
    codeBySocket.set(socketId, code);
    const room = save({
      code,
      token: restorable ? resume.token : randomBytes(16).toString('hex'),
      hostSocket: socketId,
      controllerSocket: null,
      controllerId: null,
      hostLostAt: null,
    });
    return { room, replacedSocket: null };
  }

  function join(socketId: string, code: string, clientId: string): JoinResult {
    const room = rooms.get(code);
    if (!room) return { ok: false, reason: 'not-found' };
    if (room.controllerSocket && room.controllerId !== clientId) return { ok: false, reason: 'busy' };
    const replacedSocket = room.controllerSocket === socketId ? null : room.controllerSocket;
    if (replacedSocket) codeBySocket.delete(replacedSocket);
    codeBySocket.set(socketId, code);
    return {
      ok: true,
      room: save({ ...room, controllerSocket: socketId, controllerId: clientId }),
      replacedSocket,
    };
  }

  /** Returns null for sockets that hold no seat, including ones already replaced. */
  function leave(socketId: string, now = Date.now()): Departure | null {
    const room = roomOf(socketId);
    codeBySocket.delete(socketId);
    if (!room) return null;
    if (room.hostSocket === socketId) {
      const updated = save({ ...room, hostSocket: null, hostLostAt: now });
      return { room: updated, role: 'host', peerSocket: room.controllerSocket };
    }
    const updated = save({ ...room, controllerSocket: null, controllerId: null });
    return { room: updated, role: 'controller', peerSocket: room.hostSocket };
  }

  function close(code: string): void {
    const room = rooms.get(code);
    if (!room) return;
    rooms.delete(code);
    if (room.hostSocket) codeBySocket.delete(room.hostSocket);
    if (room.controllerSocket) codeBySocket.delete(room.controllerSocket);
  }

  /** Closes rooms whose laptop never came back and returns them. */
  function expire(now = Date.now()): Room[] {
    const expired = [...rooms.values()].filter(
      (r) => r.hostLostAt !== null && now - r.hostLostAt >= HOST_GRACE_MS,
    );
    expired.forEach((r) => close(r.code));
    return expired;
  }

  function roomOf(socketId: string): Room | undefined {
    const code = codeBySocket.get(socketId);
    return code === undefined ? undefined : rooms.get(code);
  }

  return { openHost, join, leave, close, expire, roomOf, get: (code: string) => rooms.get(code) };
}
