import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Track } from '../../core/types';

const native = vi.hoisted(() => {
  const listeners = new Set<(status: unknown) => void>();
  const player = {
    volume: 1,
    replace: vi.fn(), play: vi.fn(), pause: vi.fn(), seekTo: vi.fn(async () => undefined),
    addListener: vi.fn((_name: string, listener: (status: unknown) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    }),
    setActiveForLockScreen: vi.fn(), updateLockScreenMetadata: vi.fn(), clearLockScreenControls: vi.fn(), remove: vi.fn(),
  };
  return { listeners, player };
});

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  getInfoAsync: vi.fn(async () => ({ exists: true, size: 1024 })),
  makeDirectoryAsync: vi.fn(async () => undefined),
  downloadAsync: vi.fn(async () => ({ status: 200, uri: 'file:///cache/vibe2x-art/x.jpg' })),
}));
vi.mock('expo-audio', () => ({
  createAudioPlayer: () => native.player,
  setAudioModeAsync: vi.fn(async () => undefined),
  setIsAudioActiveAsync: vi.fn(async () => undefined),
}));

import { PlaybackEngine } from '../PlaybackEngine';
import { registerNativePlayer } from '../nativePlayer';

const track = (id: string): Track => ({
  id, sourceId: id, provider: 'youtube', title: id, artist: { id, name: id },
  albumImageUrl: '', duration: 180,
});
const stream = { url: 'https://example.test/audio', expiresAt: Date.now() + 60_000, resolvedBy: 'test' };

const load = vi.fn((_url: string, _headers: Record<string, string>, _start: number, _play: boolean, _trackId: string) => true);
const setNext = vi.fn(() => true);

beforeEach(() => {
  load.mockClear();
  setNext.mockClear();
  registerNativePlayer({
    load,
    setNext,
    clearNext: () => true,
    play: () => true,
    pause: () => true,
    seek: () => true,
    stop: () => true,
    setVolume: () => true,
    status: () => null,
    onStatus: () => () => undefined,
  });
});

describe('the advance that does not need JavaScript', () => {
  it('follows the player to the next song without the engine loading anything', async () => {
    const engine = new PlaybackEngine();
    engine.setNativePlayback(true);
    const advanced: string[] = [];
    engine.on('onNativeAdvance', (id) => advanced.push(id));

    // autoPlay off so the load does not wait for a status the fake never sends;
    // the advance under test does not depend on it.
    await engine.load(track('A'), stream, { autoPlay: false });
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][4]).toBe('A');

    // The player reports the next song by itself. Nothing in this test drives a
    // JavaScript tick, no completion handler runs, and the engine must not load
    // anything: the audio is already playing.
    engine.handleNativeStatus({ trackId: 'B', playing: true, loaded: true, positionMs: 1200, durationMs: 180000 });

    expect(advanced).toEqual(['B']);
    expect(load).toHaveBeenCalledTimes(1);
    expect(engine.getStatus().isPlaying).toBe(true);
  });

  it('does not call it an advance when the same song reports again', async () => {
    const engine = new PlaybackEngine();
    engine.setNativePlayback(true);
    const advanced: string[] = [];
    engine.on('onNativeAdvance', (id) => advanced.push(id));

    await engine.load(track('A'), stream, { autoPlay: false });
    engine.handleNativeStatus({ trackId: 'A', playing: true, positionMs: 5000, durationMs: 180000 });
    expect(advanced).toEqual([]);
  });
});

describe('a native load that would otherwise be silent', () => {
  it('does not mistake the first status of the song it just loaded for an advance', async () => {
    const engine = new PlaybackEngine();
    engine.setNativePlayback(true);
    const advanced: string[] = [];
    engine.on('onNativeAdvance', (id) => advanced.push(id));

    // autoPlay on is the real path: the load waits for the player to confirm,
    // so the song id is only recorded after the first status arrives. That
    // status carries the same id, and it must not read as a jump.
    const loading = engine.load(track('A'), stream, { autoPlay: true });
    // Let the load reach the point where it waits for the player; a real
    // status event cannot arrive before that, because the module posts it.
    await new Promise((resolve) => setTimeout(resolve, 0));
    engine.handleNativeStatus({ trackId: 'A', playing: true, loaded: true, positionMs: 400, durationMs: 180000 });
    await loading;

    expect(advanced).toEqual([]);
    expect(engine.getStatus().isPlaying).toBe(true);
  });

  it('surfaces the player error instead of staying silent about it', async () => {
    const engine = new PlaybackEngine();
    engine.setNativePlayback(true);
    const errors: string[] = [];
    // The reason lives in the error's detail: the screen shows friendly copy,
    // the settings card shows the detail, and that is what he can screenshot.
    engine.on('onError', (error: any) => errors.push(String(error.detail ?? error.message)));

    await engine.load(track('A'), stream, { autoPlay: false });
    engine.handleNativeStatus({
      trackId: 'A',
      playing: false,
      loaded: false,
      error: 'ERROR_CODE_IO_BAD_HTTP_STATUS',
      errorMessage: 'Response code: 403',
    });

    expect(errors).toEqual(['ERROR_CODE_IO_BAD_HTTP_STATUS: Response code: 403']);
  });
});

describe('only one path may advance the queue', () => {
  const ended = { trackId: 'A', playing: false, loaded: false, ended: true, positionMs: 180000, durationMs: 180000 };

  it('stays out of the way when the player is holding the next song', async () => {
    const engine = new PlaybackEngine();
    engine.setNativePlayback(true);
    const completed: string[] = [];
    engine.on('onComplete', () => completed.push('complete'));

    await engine.load(track('A'), stream, { autoPlay: false });
    engine.handleNativeStatus({ trackId: 'A', playing: true, loaded: true, positionMs: 1000, durationMs: 180000 });
    engine.setNativeNextArmed(true);
    engine.handleNativeStatus(ended);

    // The player starts the next song itself. If this path advanced too, the
    // same song would be loaded twice and the queue reset mid-transition.
    expect(completed).toEqual([]);
  });

  it('advances itself when the player is holding nothing', async () => {
    const engine = new PlaybackEngine();
    engine.setNativePlayback(true);
    const completed: string[] = [];
    engine.on('onComplete', () => completed.push('complete'));

    await engine.load(track('A'), stream, { autoPlay: false });
    engine.handleNativeStatus({ trackId: 'A', playing: true, loaded: true, positionMs: 1000, durationMs: 180000 });
    engine.setNativeNextArmed(false);
    engine.handleNativeStatus(ended);

    expect(completed).toEqual(['complete']);
  });

  it('hands the advance back to itself once the player has used the next song', async () => {
    const engine = new PlaybackEngine();
    engine.setNativePlayback(true);
    engine.setNativeNextArmed(true);
    expect(engine.isNativeNextArmed()).toBe(true);

    engine.handleNativeStatus({ trackId: 'B', playing: true, loaded: true, positionMs: 200, durationMs: 180000 });
    expect(engine.isNativeNextArmed()).toBe(false);
  });
});
