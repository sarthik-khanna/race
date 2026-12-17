import { tabStore } from './storage.ts';

export type Role = 'game' | 'controller';

const OVERRIDE_KEY = 'tilt-gp:role';

interface DeviceHints {
  userAgent: string;
  maxTouchPoints: number;
}

export function detectRole({ userAgent, maxTouchPoints }: DeviceHints): Role {
  if (/Android|iPhone|iPod|iPad|Mobile/i.test(userAgent)) return 'controller';
  // iPads report themselves as Macs, but no Mac has a touch screen.
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1 ? 'controller' : 'game';
}

export function currentRole(): Role {
  const override = tabStore.get(OVERRIDE_KEY);
  return override === 'game' || override === 'controller' ? override : detectRole(navigator);
}

export function switchRole(role: Role): void {
  tabStore.set(OVERRIDE_KEY, role);
  location.reload();
}
