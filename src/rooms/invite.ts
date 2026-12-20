import { normalizeRoomCode } from './roomCode';

/**
 * The invitation is a deep link, not a picture of one.
 *
 * It carries everything a guest needs and nothing it does not: the host's
 * address on this network, the port, the room code, the token and the room's
 * name. No cloud resolves it, and no discovery is required to use it.
 */
export type RoomInvite = {
  code: string;
  host: string;
  port: number;
  token: string;
  name: string;
};

export const INVITE_SCHEME = 'vibe2x://room';

export function buildInvite(invite: RoomInvite): string {
  const params = [
    `v=1`,
    `h=${encodeURIComponent(invite.host)}`,
    `p=${invite.port}`,
    `c=${encodeURIComponent(invite.code)}`,
    `k=${encodeURIComponent(invite.token)}`,
    `n=${encodeURIComponent(invite.name)}`,
  ];
  return `${INVITE_SCHEME}?${params.join('&')}`;
}

export function parseInvite(url: string | null | undefined): RoomInvite | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!/^vibe2x:\/\/room\b/i.test(trimmed)) return null;

  const queryIndex = trimmed.indexOf('?');
  if (queryIndex < 0) return null;
  const params = new Map<string, string>();
  for (const part of trimmed.slice(queryIndex + 1).split('&')) {
    const equals = part.indexOf('=');
    if (equals <= 0) continue;
    params.set(part.slice(0, equals), decodeURIComponent(part.slice(equals + 1)));
  }

  const host = params.get('h')?.trim();
  const code = normalizeRoomCode(params.get('c') ?? '');
  const port = Number(params.get('p'));
  const token = params.get('k')?.trim();

  if (!host || !code || !token) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  // Only an address on a local network is a room address.
  if (!isPrivateIPv4(host)) return null;

  return {
    code,
    host,
    port,
    token,
    name: (params.get('n') ?? 'Room').slice(0, 40),
  };
}

export function isPrivateIPv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const numbers = parts.map((part) => Number(part));
  if (numbers.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  const [a, b] = numbers;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

/** The address to put in an invite: the phone's own LAN or hotspot address. */
export function chooseHostAddress(addresses: readonly string[]): string | null {
  const usable = addresses.filter(isPrivateIPv4);
  if (!usable.length) return null;
  // Android's hotspot gateway is the most likely to be reachable by guests.
  const hotspot = usable.find((address) => address.startsWith('192.168.43.'));
  return hotspot ?? usable[0];
}
