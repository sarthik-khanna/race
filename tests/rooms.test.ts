import { describe, expect, test } from 'vitest';
import { createRoomRegistry, HOST_GRACE_MS } from '../server/rooms.ts';

describe('room registry', () => {
  test('gives every laptop its own 4-digit code', () => {
    const rooms = createRoomRegistry();
    const codes = Array.from({ length: 200 }, (_, i) => rooms.openHost(`h${i}`, null)?.room.code);
    expect(new Set(codes).size).toBe(200);
    expect(codes.every((c) => /^\d{4}$/.test(c ?? ''))).toBe(true);
  });

  test('rejects an unknown code', () => {
    expect(createRoomRegistry().join('p1', '1234', 'phone')).toEqual({ ok: false, reason: 'not-found' });
  });

  test('refuses a second phone but lets the same phone take over its old connection', () => {
    const rooms = createRoomRegistry();
    const { code } = rooms.openHost('h1', null)!.room;
    rooms.join('p1', code, 'phone-a');
    expect(rooms.join('p2', code, 'phone-b')).toEqual({ ok: false, reason: 'busy' });
    expect(rooms.join('p3', code, 'phone-a')).toMatchObject({ ok: true, replacedSocket: 'p1' });
    // The old socket closing late must not free the seat.
    expect(rooms.leave('p1')).toBeNull();
    expect(rooms.get(code)?.controllerSocket).toBe('p3');
  });

  test('frees the seat when the phone leaves', () => {
    const rooms = createRoomRegistry();
    const { code } = rooms.openHost('h1', null)!.room;
    rooms.join('p1', code, 'phone-a');
    expect(rooms.leave('p1')).toMatchObject({ role: 'controller', peerSocket: 'h1' });
    expect(rooms.join('p2', code, 'phone-b')).toMatchObject({ ok: true });
  });

  test('a laptop that reloads gets its room back with the phone still in it', () => {
    const rooms = createRoomRegistry();
    const { code, token } = rooms.openHost('h1', null)!.room;
    rooms.join('p1', code, 'phone-a');
    rooms.leave('h1');
    expect(rooms.openHost('h2', { code, token })?.room).toMatchObject({ code, controllerSocket: 'p1' });
  });

  test('a wrong token cannot take over a room', () => {
    const rooms = createRoomRegistry();
    const { code } = rooms.openHost('h1', null)!.room;
    const other = rooms.openHost('h2', { code, token: 'f'.repeat(32) })!;
    expect(other.room.code).not.toBe(code);
    expect(rooms.get(code)?.hostSocket).toBe('h1');
  });

  test('restores the same code after a server restart', () => {
    const token = 'a'.repeat(32);
    expect(createRoomRegistry().openHost('h1', { code: '4821', token })?.room.code).toBe('4821');
  });

  test('closes a room only after the laptop has been gone for the grace period', () => {
    const rooms = createRoomRegistry();
    const { code } = rooms.openHost('h1', null)!.room;
    rooms.leave('h1', 1000);
    expect(rooms.expire(1000 + HOST_GRACE_MS - 1)).toHaveLength(0);
    expect(rooms.expire(1000 + HOST_GRACE_MS)).toHaveLength(1);
    expect(rooms.get(code)).toBeUndefined();
  });
});
