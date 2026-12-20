import { describe, expect, it } from 'vitest';

import { buildInvite, chooseHostAddress, isPrivateIPv4, parseInvite } from '../invite';
import { generateRoomCode, generateRoomToken, normalizeRoomCode } from '../roomCode';

describe('room codes', () => {
  it('never contains a character that can be misread', () => {
    for (let index = 0; index < 200; index++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(4);
      expect(code).not.toMatch(/[IO01]/);
      expect(normalizeRoomCode(code)).toBe(code);
    }
  });

  it('accepts what a person types', () => {
    expect(normalizeRoomCode(' k7m4 ')).toBe('K7M4');
    expect(normalizeRoomCode('K7M-4')).toBe('K7M4');
    expect(normalizeRoomCode('k7m4')).toBe('K7M4');
  });

  it('refuses anything that is not a real code', () => {
    expect(normalizeRoomCode('')).toBeNull();
    expect(normalizeRoomCode('K7M')).toBeNull();
    expect(normalizeRoomCode('K7M4X')).toBeNull();
    expect(normalizeRoomCode('K7M0')).toBeNull();
    expect(normalizeRoomCode('K7MI')).toBeNull();
  });

  it('makes a token that is not the code', () => {
    const token = generateRoomToken();
    expect(token).toHaveLength(12);
    expect(token).toBe(token.toLowerCase());
  });
});

describe('invites', () => {
  const invite = {
    code: 'K7M4',
    host: '192.168.43.1',
    hosts: ['192.168.43.1'],
    port: 47777,
    token: 'abcd1234efgh',
    name: "Sai's room",
  };

  it('round-trips everything a guest needs', () => {
    const parsed = parseInvite(buildInvite(invite));
    expect(parsed).toEqual(invite);
  });

  it('carries every address the host advertises', () => {
    const parsed = parseInvite(buildInvite({ ...invite, hosts: ['192.168.43.1', '10.0.0.9'] }));
    expect(parsed?.host).toBe('192.168.43.1');
    expect(parsed?.hosts).toEqual(['192.168.43.1', '10.0.0.9']);
  });

  it('drops an alternate that is not a local address', () => {
    const parsed = parseInvite(buildInvite({ ...invite, hosts: ['192.168.43.1', '8.8.8.8'] }));
    expect(parsed?.hosts).toEqual(['192.168.43.1']);
  });

  it('survives a name with spaces and an apostrophe', () => {
    const parsed = parseInvite(buildInvite({ ...invite, name: "Sai's place & friends" }));
    expect(parsed?.name).toBe("Sai's place & friends");
  });

  it('refuses a link that is not a room invite', () => {
    expect(parseInvite(null)).toBeNull();
    expect(parseInvite('vibe2x://import?x=1')).toBeNull();
    expect(parseInvite('https://example.com/room?h=1.2.3.4')).toBeNull();
    expect(parseInvite('vibe2x://room')).toBeNull();
  });

  it('refuses a public address, because a room is never on the internet', () => {
    // The host list is what the invite actually carries, so the test has to
    // override both fields, not just the first address.
    expect(parseInvite(buildInvite({ ...invite, host: '8.8.8.8', hosts: ['8.8.8.8'] }))).toBeNull();
    expect(parseInvite(buildInvite({ ...invite, host: 'example.com', hosts: ['example.com'] }))).toBeNull();
  });

  it('refuses a bad port or a missing token', () => {
    expect(parseInvite('vibe2x://room?v=1&h=192.168.1.5&p=0&c=K7M4&k=t')).toBeNull();
    expect(parseInvite('vibe2x://room?v=1&h=192.168.1.5&p=47777&c=K7M4')).toBeNull();
    expect(parseInvite('vibe2x://room?v=1&h=192.168.1.5&p=47777&c=K7M4&k=t&n=x')).not.toBeNull();
  });

  it('knows which addresses are local', () => {
    expect(isPrivateIPv4('192.168.1.20')).toBe(true);
    expect(isPrivateIPv4('10.0.0.5')).toBe(true);
    expect(isPrivateIPv4('172.20.1.1')).toBe(true);
    expect(isPrivateIPv4('172.32.1.1')).toBe(false);
    expect(isPrivateIPv4('1.1.1.1')).toBe(false);
    expect(isPrivateIPv4('192.168.1')).toBe(false);
  });

  it('prefers the address a hotspot guest can actually reach', () => {
    expect(chooseHostAddress(['10.0.0.4', '192.168.43.1', '127.0.0.1'])).toBe('192.168.43.1');
    expect(chooseHostAddress(['10.0.0.4', '192.168.1.9'])).toBe('10.0.0.4');
    expect(chooseHostAddress(['127.0.0.1'])).toBeNull();
  });
});
