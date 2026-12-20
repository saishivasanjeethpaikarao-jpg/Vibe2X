import { describe, expect, it } from 'vitest';

import { buildReportText, formatMs, netOffset, verdictForClock, verdictForNet } from '../readout';

describe('readout verdicts', () => {
  it('calls 15 ms and under good, 40 and under a warning, and the rest bad', () => {
    expect(verdictForNet(0)).toBe('good');
    expect(verdictForNet(-15)).toBe('good');
    expect(verdictForNet(16)).toBe('warn');
    expect(verdictForNet(40)).toBe('warn');
    expect(verdictForNet(41)).toBe('bad');
  });

  it('says unknown instead of guessing when there is no measurement', () => {
    expect(verdictForNet(null)).toBe('unknown');
    expect(verdictForNet(Number.NaN)).toBe('unknown');
    expect(verdictForClock(null)).toBe('unknown');
  });

  it('judges the clock bound more tightly than the playback offset', () => {
    expect(verdictForClock(4)).toBe('good');
    expect(verdictForClock(12)).toBe('warn');
    expect(verdictForClock(30)).toBe('bad');
  });
});

describe('formatting', () => {
  it('rounds to whole milliseconds and signs only when asked', () => {
    expect(formatMs(12.4)).toBe('12 ms');
    expect(formatMs(12.6, { signed: true })).toBe('+13 ms');
    expect(formatMs(-8.2, { signed: true })).toBe('-8 ms');
    expect(formatMs(0, { signed: true })).toBe('0 ms');
  });

  it('shows a dash rather than a fake zero', () => {
    expect(formatMs(null)).toBe('—');
    expect(formatMs(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('netOffset', () => {
  it('subtracts the trim the device applied', () => {
    expect(netOffset({ measuredOffsetMs: 150, trimMs: 150 })).toBe(0);
    expect(netOffset({ measuredOffsetMs: 0, trimMs: 0 })).toBe(0);
    expect(netOffset({ measuredOffsetMs: 20, trimMs: 0 })).toBe(20);
  });

  it('reports nothing when the device has not measured itself yet', () => {
    expect(netOffset(null)).toBeNull();
  });
});

describe('the shareable report', () => {
  const text = buildReportText({
    code: 'K7M4',
    roomName: 'Living room',
    hostName: 'Sai',
    trackTitle: 'A song',
    device: 'Pixel 7',
    appVersion: '0.1.38',
    at: new Date('2026-12-20T16:00:00Z'),
    rows: [
      { name: 'Sai', role: 'host', clockMs: null, playMs: 0, trimMs: 0, netMs: 0, stalls: 0, link: 'wifi', phase: 'playing' },
      { name: 'Guest', role: 'guest', clockMs: 4, playMs: 18, trimMs: 150, netMs: -132, stalls: 2, link: 'wifi', phase: 'playing' },
    ],
  });

  it('carries every measured number', () => {
    expect(text).toContain('K7M4');
    expect(text).toContain('Pixel 7');
    expect(text).toContain('±4 ms');
    expect(text).toContain('+18 ms');
    expect(text).toContain('+150 ms');
    expect(text).toContain('-132 ms');
  });

  it('says what the columns mean, so a screenshot is readable later', () => {
    expect(text).toContain('PLAY is measured position minus the room timeline');
    expect(text).toContain('NET is PLAY minus the speaker trim');
  });

  it('shows a dash for a host, which is the reference and does not measure itself', () => {
    const hostLine = text.split('\n').find((line) => line.startsWith('Sai'));
    expect(hostLine).toContain('—');
  });
});
