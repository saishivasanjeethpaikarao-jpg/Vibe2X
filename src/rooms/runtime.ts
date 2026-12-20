import { GuestRoom } from './guestRoom';
import { HostRoom } from './hostRoom';

/**
 * One host and one guest at a time, for the whole app.
 *
 * Screens subscribe to whichever is active; nothing else holds room state, so
 * there is one clock, one socket and one player per role.
 */
export const hostRoom = new HostRoom();
export const guestRoom = new GuestRoom();

export type ActiveRoomRole = 'none' | 'host' | 'guest';

export function activeRoomRole(): ActiveRoomRole {
  if (hostRoom.state.phase === 'live' || hostRoom.state.phase === 'starting') return 'host';
  if (guestRoom.state.phase !== 'idle') return 'guest';
  return 'none';
}
