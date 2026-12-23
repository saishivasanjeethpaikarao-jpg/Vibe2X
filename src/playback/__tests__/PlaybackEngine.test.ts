import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform } from 'react-native';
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

import * as audio from 'expo-audio';
import { PlaybackEngine } from '../PlaybackEngine';

const track = (id: string): Track => ({
  id, sourceId: id, provider: 'youtube', title: id, artist: { id, name: id },
  albumImageUrl: '', duration: 180,
});
const stream = { url: 'https://example.test/audio', expiresAt: Date.now() + 60_000, resolvedBy: 'test' };

describe('PlaybackEngine transition confirmation', () => {
  beforeEach(() => {
    Platform.OS = 'web';
    native.listeners.clear();
    vi.clearAllMocks();
  });

  it('does not finish a load before the native player confirms playing', async () => {
    const engine = new PlaybackEngine();
    let finished = false;
    const milestones: string[] = [];
    const loading = engine.load(track('A'), stream, { onMilestone: (stage) => milestones.push(stage) }).then(() => { finished = true; });
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    expect(finished).toBe(false);
    expect(milestones).toEqual(['nativeLoadStart']);
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: false, isBuffering: true, currentTime: 0, duration: 180 }));
    expect(milestones).toEqual(['nativeLoadStart', 'nativeReady']);
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 180 }));
    await loading;
    expect(finished).toBe(true);
    expect(milestones).toEqual(['nativeLoadStart', 'nativeReady', 'firstPlaying']);
    await engine.release();
  });

  it('rejects a superseded native activation instead of promoting an old track', async () => {
    const engine = new PlaybackEngine();
    const old = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    const newer = engine.load(track('B'), stream);
    await expect(old).rejects.toThrow();
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(2));
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 180 }));
    await newer;
    expect(engine.trackId).toBe('B');
    await engine.release();
  });

  it('attaches the media session on a later playback, not only on the first one', async () => {
    Platform.OS = 'android';
    const engine = new PlaybackEngine();
    // The first attach fails, the way a session that is not ready yet fails.
    native.player.setActiveForLockScreen.mockImplementationOnce(() => { throw new Error('no media service'); });
    const first = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 180 }));
    await first;
    expect(native.player.setActiveForLockScreen).toHaveBeenCalledTimes(1);

    // A later status update must try again rather than believe it is attached.
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 1, duration: 180 }));
    await vi.waitFor(() => expect(native.player.setActiveForLockScreen).toHaveBeenCalledTimes(2));
    expect(native.player.setActiveForLockScreen).toHaveBeenLastCalledWith(
      true, expect.objectContaining({ title: 'A' }),
      expect.objectContaining({ showSeekBackward: false, showSeekForward: false })
    );
    await engine.release();
  });

  it('removes the card when playback stops and puts it back on the next play', async () => {
    Platform.OS = 'android';
    const engine = new PlaybackEngine();
    const first = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 180 }));
    await first;
    expect(native.player.setActiveForLockScreen).toHaveBeenCalledTimes(1);

    engine.stop();
    expect(native.player.clearLockScreenControls).toHaveBeenCalled();

    const again = engine.load(track('B'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(2));
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 180 }));
    await again;
    expect(native.player.setActiveForLockScreen).toHaveBeenCalledTimes(2);
    expect(native.player.setActiveForLockScreen).toHaveBeenLastCalledWith(
      true, expect.objectContaining({ title: 'B' }), expect.anything()
    );
    await engine.release();
  });

  it('keeps system media metadata on the confirmed song until native playback changes', async () => {
    Platform.OS = 'android';
    const engine = new PlaybackEngine();
    const first = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 180 }));
    await first;
    expect(native.player.setActiveForLockScreen).toHaveBeenLastCalledWith(
      true, expect.objectContaining({ title: 'A' }),
      expect.objectContaining({ showSeekBackward: false, showSeekForward: false })
    );

    const second = engine.load(track('B'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(2));
    expect(native.player.setActiveForLockScreen).toHaveBeenCalledTimes(1);
    expect(engine.trackId).toBe('A');
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 180 }));
    await second;
    expect(engine.trackId).toBe('B');
    expect(native.player.setActiveForLockScreen).toHaveBeenCalledTimes(1);
    expect(native.player.updateLockScreenMetadata).toHaveBeenCalledWith(expect.objectContaining({ title: 'B' }));
    await engine.release();
  });

  it('routes Android system navigation events to the shared playback controller', async () => {
    Platform.OS = 'android';
    const engine = new PlaybackEngine();
    const next = vi.fn();
    const previous = vi.fn();
    engine.on('onNext', next);
    engine.on('onPrevious', previous);
    const loading = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 180 }));
    await loading;
    native.listeners.forEach((listener) => listener({ action: 'next' }));
    native.listeners.forEach((listener) => listener({ action: 'previous' }));
    expect(next).toHaveBeenCalledTimes(1);
    expect(previous).toHaveBeenCalledTimes(1);
    await engine.release();
  });
});

describe('PlaybackEngine completion guard', () => {
  const emit = (status: Record<string, unknown>) => native.listeners.forEach((listener) => listener(status));

  beforeEach(() => {
    Platform.OS = 'web';
    native.listeners.clear();
    vi.clearAllMocks();
  });

  it('ignores a stale completion right after a load and still fires the real end', async () => {
    const engine = new PlaybackEngine();
    const complete = vi.fn();
    engine.on('onComplete', complete);

    const loading = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));

    // The replaced source's last status: finished, and this load has not played.
    emit({ isLoaded: true, playing: false, currentTime: 0, duration: 0, didJustFinish: true });
    expect(complete).not.toHaveBeenCalled();

    // The new source plays through to its end. The ignored completion must not
    // have latched, or this end would be swallowed and the queue would go quiet.
    emit({ isLoaded: true, playing: true, currentTime: 0, duration: 180 });
    await loading;
    emit({ isLoaded: true, playing: true, currentTime: 179, duration: 180, didJustFinish: true });
    expect(complete).toHaveBeenCalledTimes(1);

    await engine.release();
  });

  it('ignores a finish that arrives away from the end and fires at the real end', async () => {
    const engine = new PlaybackEngine();
    const complete = vi.fn();
    engine.on('onComplete', complete);

    const loading = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    emit({ isLoaded: true, playing: true, currentTime: 0, duration: 180 });
    await loading;

    // This source has played, so the flag is not stale by arrival time -- but a
    // finish five seconds in is not the end of a three-minute track.
    emit({ isLoaded: true, playing: true, currentTime: 5, duration: 180, didJustFinish: true });
    expect(complete).not.toHaveBeenCalled();

    emit({ isLoaded: true, playing: true, currentTime: 180, duration: 180, didJustFinish: true });
    expect(complete).toHaveBeenCalledTimes(1);

    await engine.release();
  });

  it('accepts a completion once the track has played to its end', async () => {
    const engine = new PlaybackEngine();
    const complete = vi.fn();
    engine.on('onComplete', complete);

    const loading = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    emit({ isLoaded: true, playing: true, currentTime: 0, duration: 180 });
    await loading;

    emit({ isLoaded: true, playing: true, currentTime: 177, duration: 180, didJustFinish: true });
    expect(complete).toHaveBeenCalledTimes(1);

    await engine.release();
  });

  it('advances only once when the same completion repeats', async () => {
    const engine = new PlaybackEngine();
    const complete = vi.fn();
    engine.on('onComplete', complete);

    const loading = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    emit({ isLoaded: true, playing: true, currentTime: 0, duration: 180 });
    await loading;

    const finished = { isLoaded: true, playing: true, currentTime: 180, duration: 180, didJustFinish: true };
    emit(finished);
    emit(finished);
    emit(finished);
    expect(complete).toHaveBeenCalledTimes(1);

    await engine.release();
  });
});

describe('audio session configuration', () => {
  beforeEach(() => {
    Platform.OS = 'web';
    native.listeners.clear();
    vi.clearAllMocks();
  });

  it('retries a session that failed to activate instead of latching as configured', async () => {
    const engine = new PlaybackEngine();
    const activate = vi.mocked(audio.setIsAudioActiveAsync);
    activate.mockRejectedValueOnce(new Error('session busy'));

    await engine.configure();
    expect(activate).toHaveBeenCalledTimes(1);

    // The failed attempt must not be remembered as success: the next load has
    // to try again, or playback stays silent for the life of the process.
    await engine.configure();
    expect(activate).toHaveBeenCalledTimes(2);

    // Once it succeeds, further calls are free.
    await engine.configure();
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it('says so when play is pressed with nothing loaded', () => {
    const engine = new PlaybackEngine();
    const onError = vi.fn();
    engine.on('onError', onError);

    engine.play();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(String(onError.mock.calls[0][0]?.detail ?? '')).toMatch(/nothing loaded/i);
  });
});

describe('media card publishing', () => {
  beforeEach(() => {
    Platform.OS = 'android';
    native.listeners.clear();
    vi.clearAllMocks();
  });

  it('publishes the card once per pause, not twice', async () => {
    const engine = new PlaybackEngine();
    const loading = engine.load(track('A'), stream);
    await vi.waitFor(() => expect(native.player.play).toHaveBeenCalledTimes(1));
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 180 }));
    await loading;

    // Attach happens once, on the first real playback.
    expect(native.player.setActiveForLockScreen).toHaveBeenCalledTimes(1);
    native.player.updateLockScreenMetadata.mockClear();

    engine.pause();
    // The native status update arrives after the press.
    native.listeners.forEach((listener) => listener({ isLoaded: true, playing: false, currentTime: 5, duration: 180 }));

    // One post per press. Two is what made the card flicker.
    expect(native.player.updateLockScreenMetadata).toHaveBeenCalledTimes(1);
    await engine.release();
  });
});

describe('the card exists from the moment a song is loaded', () => {
  it('attaches the session for a song that loads paused', async () => {
    Platform.OS = 'android';
    native.player.setActiveForLockScreen.mockClear();
    const engine = new PlaybackEngine();

    // Nothing plays: this is the state his screenshot was in, and it used to
    // leave Android with no session at all.
    await engine.load(track('A'), stream, { autoPlay: false });

    expect(native.player.setActiveForLockScreen).toHaveBeenCalledTimes(1);
  });

  it('tears the session down again when playback stops', async () => {
    Platform.OS = 'android';
    const engine = new PlaybackEngine();
    await engine.load(track('A'), stream, { autoPlay: false });
    native.player.clearLockScreenControls.mockClear();

    engine.stop();

    expect(native.player.clearLockScreenControls).toHaveBeenCalled();
  });
});
