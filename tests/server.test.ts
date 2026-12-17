import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createGameServer, visitorAddress, type GameServer } from '../server/app.ts';
import type {
  ClientToServer, InputPacket, RaceView, ServerToClient, TrackPacket,
} from '../shared/protocol.ts';

type Client = Socket<ServerToClient, ClientToServer>;

let server: GameServer;
let clients: Client[] = [];

const packet: InputPacket = {
  seq: 1, t: 5, steer: 0.5, throttle: 1, brake: 0, calibrated: true, tilt: null, rtt: null,
};

const race: RaceView = { stage: 'racing', count: 0, speed: 120, position: 2, lap: 1, cars: [1, 2, 3, 4] };

beforeEach(async () => {
  server = createGameServer();
  await new Promise<void>((done) => server.http.listen(0, '127.0.0.1', done));
});

afterEach(async () => {
  clients.forEach((c) => c.disconnect());
  clients = [];
  await server.close();
});

async function connect(): Promise<Client> {
  const { port } = server.http.address() as AddressInfo;
  const client: Client = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], forceNew: true });
  clients.push(client);
  await new Promise<void>((done) => client.once('connect', done));
  return client;
}

async function openRoom() {
  const host = await connect();
  const room = await host.emitWithAck('host:open', null);
  if (!room.ok) throw new Error(room.reason);
  return { host, room };
}

const next = <T>(client: Client, event: keyof ServerToClient): Promise<T> =>
  new Promise((done) => client.once(event, ((v: T) => done(v)) as never));

test('pairs a phone and relays its input only to its own laptop', async () => {
  const a = await openRoom();
  const b = await openRoom();
  const phone = await connect();
  const leaked: unknown[] = [];
  b.host.on('input', (p) => leaked.push(p));

  const peer = next(a.host, 'peer');
  const reply = await phone.emitWithAck('controller:join', { code: a.room.code, clientId: 'phone-aaaa' });
  expect(reply).toEqual({ ok: true, hostConnected: true });
  expect(await peer).toEqual({ connected: true });

  const received = next<InputPacket>(a.host, 'input');
  phone.emit('input', { ...packet, steer: 9 });
  expect(await received).toEqual({ ...packet, steer: 1 });

  const state = next(phone, 'state');
  a.host.emit('state', { echoT: 5, heldMs: 3, race });
  expect(await state).toEqual({ echoT: 5, heldMs: 3, race });

  const map: TrackPacket = { outline: [0, 0, 5, 5], colours: ['#ff0000'], laps: 3 };
  const track = next(phone, 'track');
  a.host.emit('track', map);
  expect(await track).toEqual(map);

  const command = next(a.host, 'command');
  (phone as unknown as Socket).emit('command', 'self-destruct');
  phone.emit('command', 'restart');
  expect(await command).toBe('restart');
  expect(leaked).toHaveLength(0);
});

test('tells each side when the other one drops', async () => {
  const { host, room } = await openRoom();
  const phone = await connect();
  await phone.emitWithAck('controller:join', { code: room.code, clientId: 'phone-aaaa' });
  const gone = next(host, 'peer');
  phone.disconnect();
  expect(await gone).toEqual({ connected: false });

  const again = await connect();
  await again.emitWithAck('controller:join', { code: room.code, clientId: 'phone-aaaa' });
  const hostGone = next(again, 'peer');
  host.disconnect();
  expect(await hostGone).toEqual({ connected: false });

  const hostBack = next(again, 'peer');
  const reopened = await (await connect()).emitWithAck('host:open', { code: room.code, token: room.token });
  expect(reopened).toMatchObject({ ok: true, code: room.code, controllerConnected: true });
  expect(await hostBack).toEqual({ connected: true });
});

test('asking for a new code closes the old room', async () => {
  const { host, room } = await openRoom();
  const phone = await connect();
  await phone.emitWithAck('controller:join', { code: room.code, clientId: 'phone-aaaa' });
  const closed = next(phone, 'room:closed');
  const fresh = await host.emitWithAck('host:open', null);
  await closed;
  expect(fresh.ok && fresh.code).not.toBe(room.code);
});

test('survives malformed messages and limits guessing', async () => {
  const phone = await connect();
  const raw = phone as unknown as Socket;
  raw.emit('input', null);
  raw.emit('controller:join');
  raw.emit('host:open', 'nonsense');
  expect(await raw.emitWithAck('controller:join', { code: 'abc' })).toEqual({ ok: false, reason: 'bad-code' });

  const replies = [];
  for (let i = 0; i < 25; i += 1) {
    replies.push(await phone.emitWithAck('controller:join', { code: '0000', clientId: 'phone-aaaa' }));
  }
  expect(replies.at(-1)).toEqual({ ok: false, reason: 'too-many-tries' });
  // A new connection from the same address does not reset the limit.
  const again = await (await connect()).emitWithAck('controller:join', { code: '0000', clientId: 'phone-aaaa' });
  expect(again).toEqual({ ok: false, reason: 'too-many-tries' });
});

test('answers the health check', async () => {
  const { port } = server.http.address() as AddressInfo;
  expect((await fetch(`http://127.0.0.1:${port}/healthz`)).status).toBe(200);
});

test('the visitor address header is only believed from a trusted proxy', () => {
  expect(visitorAddress('203.0.113.9', '1.2.3.4', false)).toBe('203.0.113.9');
  expect(visitorAddress('::1', '1.2.3.4', false)).toBe('1.2.3.4');
  expect(visitorAddress('10.0.0.5', '1.2.3.4', true)).toBe('1.2.3.4');
  expect(visitorAddress('10.0.0.5', undefined, true)).toBe('10.0.0.5');
});
