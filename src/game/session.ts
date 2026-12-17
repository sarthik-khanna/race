import { parseResume, type HostResume } from '../../shared/protocol.ts';
import { tabStore } from '../storage.ts';

const KEY = 'tilt-gp:room';

/** Remembers the room so refreshing the laptop keeps the same code. */
export function loadRoom(): HostResume | null {
  try {
    return parseResume(JSON.parse(tabStore.get(KEY) ?? 'null'));
  } catch {
    return null;
  }
}

export function saveRoom(room: HostResume): void {
  tabStore.set(KEY, JSON.stringify(room));
}
