import { describe, expect, it } from 'vitest';

import { describeLink, sameSubnet } from '../link';

describe('sameSubnet', () => {
  it('compares the first three octets of an IPv4 address', () => {
    expect(sameSubnet('192.168.43.1', '192.168.43.7')).toBe(true);
    expect(sameSubnet('192.168.43.1', '192.168.44.7')).toBe(false);
    expect(sameSubnet('10.0.0.4', '10.0.0.9')).toBe(true);
    expect(sameSubnet('192.168.43', '192.168.43.7')).toBe(false);
  });
});

describe('describeLink', () => {
  it('calls a hotspot guest Wi-Fi, even though Android says cellular', () => {
    // The bug this exists for: joined to an internet-less hotspot, Android
    // reports the mobile network as active while the audio goes over the LAN.
    expect(
      describeLink({ hostAddress: '192.168.43.1', myAddress: '192.168.43.7', networkType: 'CELLULAR' })
    ).toBe('wifi');
  });

  it('believes the platform when the addresses do not prove anything', () => {
    expect(describeLink({ hostAddress: '192.168.43.1', myAddress: '10.20.30.40', networkType: 'CELLULAR' })).toBe('cellular');
    expect(describeLink({ hostAddress: null, myAddress: null, networkType: 'WIFI' })).toBe('wifi');
  });

  it('ignores a public or unusable local address', () => {
    expect(describeLink({ hostAddress: '192.168.43.1', myAddress: '0.0.0.0', networkType: 'CELLULAR' })).toBe('cellular');
    expect(describeLink({ hostAddress: '192.168.43.1', myAddress: '8.8.8.8', networkType: null })).toBe('unknown');
  });

  it('reports no network as none, and nothing known as unknown', () => {
    expect(describeLink({ networkType: 'NONE' })).toBe('none');
    expect(describeLink({})).toBe('unknown');
  });
});
