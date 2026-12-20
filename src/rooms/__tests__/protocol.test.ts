import { describe, expect, it } from 'vitest';

import { MAX_MESSAGE_CHARS, parseGuestMessage, parseHostMessage, parseRoomState, serialize } from '../protocol';
import { RoomState } from '../types';

const state: RoomState = {
  code: 'K7M4',
  name: 'Living room',
  hostName: 'Sai',
  revision: 3,
  members: [
    { id: 'c1', name: 'Sai', role: 'host', joinedAtMs: 0, link: 'wifi', phase: 'playing' },
    { id: 'c2', name: 'Guest', role: 'guest', joinedAtMs: 10, link: 'wifi', phase: 'ready' },
  ],
  queue: [
    { id: 'youtube:a', title: 'A', artist: 'X', album: '', art: '', durationSec: 200, provider: 'youtube', sourceId: 'a' },
  ],
  index: 0,
  anchor: { positionSec: 12.5, hostTimeMs: 5000, playing: true },
  track: {
    id: 'youtube:a',
    title: 'A',
    artist: 'X',
    album: '',
    art: '',
    durationSec: 200,
    provider: 'youtube',
    sourceId: 'a',
    path: '/t/abc',
    hash: 'deadbeef',
    contentType: 'audio/mp4',
  },
};

describe('guest messages', () => {
  it('accepts a hello with a token and a name', () => {
    const parsed = parseGuestMessage(serialize({ t: 'hello', v: 1, token: 'abc', name: 'Guest', link: 'wifi' }));
    expect(parsed).toEqual({ t: 'hello', v: 1, token: 'abc', name: 'Guest', link: 'wifi' });
  });

  it('accepts a probe with both numbers', () => {
    const parsed = parseGuestMessage(serialize({ t: 'probe', id: 7, t0: 1234.5 }));
    expect(parsed).toEqual({ t: 'probe', id: 7, t0: 1234.5 });
  });

  it('rejects a probe with a missing or non-finite timestamp', () => {
    expect(parseGuestMessage('{"t":"probe","id":1}')).toBeNull();
    expect(parseGuestMessage('{"t":"probe","id":1,"t0":"soon"}')).toBeNull();
  });

  it('rejects a status whose measured offset is not a number', () => {
    expect(parseGuestMessage(JSON.stringify({ t: 'status', rev: 1, status: { measuredOffsetMs: null } }))).toBeNull();
    const ok = parseGuestMessage(
      JSON.stringify({
        t: 'status',
        rev: 1,
        status: { measuredOffsetMs: -18, clockUncertaintyMs: 4, trimMs: 0, stalls: 0, audioError: null, positionSec: 40, playing: true, buffering: false, link: 'wifi' },
      })
    );
    expect(ok?.t).toBe('status');
  });

  it('rejects anything that is not JSON, or is too big', () => {
    expect(parseGuestMessage('not json')).toBeNull();
    expect(parseGuestMessage('[]')).toBeNull();
    expect(parseGuestMessage('x'.repeat(MAX_MESSAGE_CHARS + 1))).toBeNull();
  });

  it('rejects an unknown message type', () => {
    expect(parseGuestMessage('{"t":"hack","payload":1}')).toBeNull();
  });

  it('caps a long name instead of accepting it', () => {
    const parsed = parseGuestMessage(JSON.stringify({ t: 'hello', v: 1, token: 'a', name: 'n'.repeat(200) }));
    expect(parsed).toBeNull();
  });
});

describe('host messages', () => {
  it('round-trips a state', () => {
    const parsed = parseHostMessage(serialize({ t: 'state', state }));
    expect(parsed?.t).toBe('state');
    if (parsed?.t === 'state') {
      expect(parsed.state.code).toBe('K7M4');
      expect(parsed.state.track?.path).toBe('/t/abc');
      expect(parsed.state.anchor.positionSec).toBe(12.5);
    }
  });

  it('round-trips a probe reply', () => {
    const parsed = parseHostMessage(serialize({ t: 'probeReply', id: 1, t0: 10, t1: 5000, t2: 5001 }));
    expect(parsed).toEqual({ t: 'probeReply', id: 1, t0: 10, t1: 5000, t2: 5001 });
  });

  it('rejects a state that is missing its anchor', () => {
    expect(parseHostMessage(JSON.stringify({ t: 'state', state: { ...state, anchor: null } }))).toBeNull();
  });

  it('rejects a track path that is not on the room server', () => {
    const bad = { ...state, track: { ...state.track!, path: 'http://evil.example/x' } };
    const parsed = parseRoomState(bad);
    expect(parsed?.track).toBeNull();
  });

  it('clamps an oversized queue instead of trusting it', () => {
    const many = Array.from({ length: 500 }, (_, index) => ({
      ...state.queue[0],
      id: `youtube:${index}`,
      sourceId: String(index),
    }));
    const parsed = parseRoomState({ ...state, queue: many, index: 400 });
    expect(parsed?.queue.length).toBe(200);
    expect(parsed?.index).toBe(199);
  });

  it('drops members it cannot read rather than failing the whole state', () => {
    const parsed = parseRoomState({ ...state, members: [state.members[0], { id: 'x' }, null] });
    expect(parsed?.members).toHaveLength(1);
  });

  it('reports a rejection as a rejection', () => {
    expect(parseHostMessage('{"t":"rejected","reason":"Wrong token"}')).toEqual({
      t: 'rejected',
      reason: 'Wrong token',
    });
  });
});
