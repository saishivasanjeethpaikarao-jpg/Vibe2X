import { isPrivateIPv4 } from './invite';
import { RoomLink } from './types';

/**
 * Which network this phone is actually reaching the room over.
 *
 * The obvious answer, the platform's "active network", is wrong in exactly the
 * case a room creates: a phone joined to a host's hotspot has no internet on
 * that Wi-Fi, so Android keeps mobile data as the active network and reports
 * CELLULAR while the audio is going over the local link. The audio URL is a
 * private address, so the honest test is whether this phone has an address on
 * the host's own subnet.
 */
export function sameSubnet(a: string, b: string): boolean {
  const left = a.split('.');
  const right = b.split('.');
  if (left.length !== 4 || right.length !== 4) return false;
  return left[0] === right[0] && left[1] === right[1] && left[2] === right[2];
}

export function describeLink(input: {
  hostAddress?: string | null;
  myAddress?: string | null;
  networkType?: string | null;
}): RoomLink {
  const host = input.hostAddress?.trim();
  const mine = input.myAddress?.trim();

  if (
    host && mine &&
    isPrivateIPv4(host) && isPrivateIPv4(mine) &&
    mine !== '0.0.0.0' &&
    sameSubnet(host, mine)
  ) {
    return 'wifi';
  }

  const type = input.networkType?.toUpperCase();
  if (type === 'WIFI') return 'wifi';
  if (type === 'CELLULAR') return 'cellular';
  if (type === 'NONE') return 'none';
  return 'unknown';
}
