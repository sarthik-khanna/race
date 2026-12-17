import { createServer, type Server as HttpServer } from 'node:http';
import express, { type Express } from 'express';
import { Server, type Socket } from 'socket.io';
import {
  isCommand,
  parseInput,
  parseResume,
  parseState,
  parseTrack,
  ROOM_CODE_PATTERN,
  type ClientToServer,
  type HostReply,
  type JoinReply,
  type ServerToClient,
} from '../shared/protocol.ts';
import { createAllowance, createMeter } from './limits.ts';
import { createRoomRegistry } from './rooms.ts';

/** Wrong codes allowed per network address before joining is blocked for a while. */
const MAX_FAILED_JOINS = 20;
const FAILED_JOIN_WINDOW_MS = 5 * 60_000;
const MAX_NEW_ROOMS = 40;
const NEW_ROOM_WINDOW_MS = 10 * 60_000;
/** Phones send 50 messages per second and laptops about 15. */
const MAX_MESSAGES_PER_SECOND = 120;
const EXPIRY_CHECK_MS = 15_000;
const MAX_MESSAGE_BYTES = 64 * 1024;
const CLIENT_ID_PATTERN = /^[\w-]{8,64}$/;

type GameSocket = Socket<ClientToServer, ServerToClient>;

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

/**
 * Render and Cloudflare tunnels put the visitor's real address in a header. Anyone could send
 * that header, so it only counts on Render or when it comes from a tunnel on this machine.
 */
export function visitorAddress(address: string, header: unknown, onRender: boolean): string {
  const trusted = onRender || LOOPBACK.includes(address);
  return trusted && typeof header === 'string' ? header : address;
}

const addressOf = ({ handshake }: GameSocket): string =>
  visitorAddress(handshake.address, handshake.headers['cf-connecting-ip'], process.env.RENDER !== undefined);

export interface GameServer {
  app: Express;
  http: HttpServer;
  close(): Promise<void>;
}

export function createGameServer(log: (line: string) => void = () => undefined): GameServer {
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => {
    res.type('text').send('ok');
  });

  const http = createServer(app);
  const io = new Server<ClientToServer, ServerToClient>(http, {
    // Patient on purpose: iPhones freeze the page during popups and Wi-Fi can stall for seconds.
    // The laptop already pauses the race as soon as the input goes quiet.
    pingInterval: 5000,
    pingTimeout: 20_000,
    maxHttpBufferSize: MAX_MESSAGE_BYTES,
  });
  const rooms = createRoomRegistry();
  const failedJoins = createAllowance(MAX_FAILED_JOINS, FAILED_JOIN_WINDOW_MS);
  const newRooms = createAllowance(MAX_NEW_ROOMS, NEW_ROOM_WINDOW_MS);

  const closeRoom = (code: string, controllerSocket: string | null): void => {
    if (controllerSocket) io.to(controllerSocket).emit('room:closed');
    rooms.close(code);
  };

  const dropReplaced = (socketId: string | null): void => {
    if (!socketId) return;
    io.to(socketId).emit('replaced');
    io.in(socketId).disconnectSockets(true);
  };

  function vacate(socket: GameSocket): void {
    const departure = rooms.leave(socket.id);
    if (departure?.peerSocket) io.to(departure.peerSocket).emit('peer', { connected: false });
  }

  function openHost(socket: GameSocket, rawResume: unknown): HostReply {
    const resume = parseResume(rawResume);
    const current = rooms.roomOf(socket.id);
    if (current?.hostSocket === socket.id && current.token !== resume?.token) {
      closeRoom(current.code, current.controllerSocket);
    } else if (current?.controllerSocket === socket.id) {
      vacate(socket);
    }
    const isResuming = resume !== null && rooms.get(resume.code)?.token === resume.token;
    if (!isResuming && !newRooms.use(addressOf(socket))) return { ok: false, reason: 'server-full' };
    const opened = rooms.openHost(socket.id, resume);
    if (!opened) return { ok: false, reason: 'server-full' };
    dropReplaced(opened.replacedSocket);
    const { code, token, controllerSocket } = opened.room;
    if (controllerSocket) io.to(controllerSocket).emit('peer', { connected: true });
    return { ok: true, code, token, controllerConnected: controllerSocket !== null };
  }

  function join(socket: GameSocket, request: unknown): JoinReply {
    const { code, clientId } = (request ?? {}) as Record<string, unknown>;
    if (typeof code !== 'string' || !ROOM_CODE_PATTERN.test(code)) return { ok: false, reason: 'bad-code' };
    if (typeof clientId !== 'string' || !CLIENT_ID_PATTERN.test(clientId)) return { ok: false, reason: 'bad-code' };
    const current = rooms.roomOf(socket.id);
    if (current && !(current.code === code && current.controllerSocket === socket.id)) vacate(socket);
    const joined = rooms.join(socket.id, code, clientId);
    if (!joined.ok) return joined;
    dropReplaced(joined.replacedSocket);
    const { hostSocket } = joined.room;
    if (hostSocket) io.to(hostSocket).emit('peer', { connected: true });
    return { ok: true, hostConnected: hostSocket !== null };
  }

  io.on('connection', (socket) => {
    const address = addressOf(socket);
    const withinRate = createMeter(MAX_MESSAGES_PER_SECOND);

    socket.on('host:open', (resume, reply) => {
      if (typeof reply !== 'function') return;
      reply(openHost(socket, resume));
    });

    socket.on('controller:join', (request, reply) => {
      if (typeof reply !== 'function') return;
      if (failedJoins.isSpent(address)) {
        reply({ ok: false, reason: 'too-many-tries' });
        return;
      }
      const result = join(socket, request);
      if (!result.ok && result.reason === 'not-found') failedJoins.use(address);
      reply(result);
    });

    // Volatile: if the link is congested the packet is skipped, never queued.
    socket.on('input', (raw) => {
      const packet = withinRate() ? parseInput(raw) : null;
      const room = rooms.roomOf(socket.id);
      if (!packet || room?.controllerSocket !== socket.id || !room.hostSocket) return;
      io.to(room.hostSocket).volatile.emit('input', packet);
    });

    socket.on('state', (raw) => {
      const packet = withinRate() ? parseState(raw) : null;
      const room = rooms.roomOf(socket.id);
      if (!packet || room?.hostSocket !== socket.id || !room.controllerSocket) return;
      io.to(room.controllerSocket).volatile.emit('state', packet);
    });

    // The map and commands are sent once, so these must arrive.
    socket.on('track', (raw) => {
      const packet = withinRate() ? parseTrack(raw) : null;
      const room = rooms.roomOf(socket.id);
      if (!packet || room?.hostSocket !== socket.id || !room.controllerSocket) return;
      io.to(room.controllerSocket).emit('track', packet);
    });

    socket.on('command', (command) => {
      const room = rooms.roomOf(socket.id);
      if (!withinRate() || !isCommand(command) || room?.controllerSocket !== socket.id || !room.hostSocket) return;
      io.to(room.hostSocket).emit('command', command);
    });

    socket.on('disconnect', (reason) => {
      const room = rooms.roomOf(socket.id);
      if (room) log(`${new Date().toISOString()} ${room.hostSocket === socket.id ? 'laptop' : 'phone'} left: ${reason}`);
      vacate(socket);
    });
  });

  const expiryTimer = setInterval(() => {
    failedJoins.sweep();
    newRooms.sweep();
    rooms.expire().forEach((room) => {
      if (room.controllerSocket) io.to(room.controllerSocket).emit('room:closed');
    });
  }, EXPIRY_CHECK_MS);

  return {
    app,
    http,
    async close() {
      clearInterval(expiryTimer);
      await io.close();
    },
  };
}
