import { describe, expect, it } from 'vitest';
import { nativeStatusToEngineStatus } from '../nativePlayer';

describe('the native player status the engine reads', () => {
  it('is the same shape expo-audio reports, so nothing downstream changes', () => {
    const status = nativeStatusToEngineStatus({
      playing: true,
      loaded: true,
      buffering: false,
      ended: false,
      positionMs: 93_400,
      durationMs: 210_000,
    });
    expect(status).toEqual({
      isLoaded: true,
      playing: true,
      isBuffering: false,
      didJustFinish: false,
      currentTime: 93.4,
      duration: 210,
    });
  });

  it('reports the end of a track the way the queue already understands it', () => {
    const status = nativeStatusToEngineStatus({ playing: false, loaded: true, ended: true, positionMs: 210_000, durationMs: 210_000 });
    expect(status.didJustFinish).toBe(true);
    expect(status.playing).toBe(false);
  });

  it('never invents numbers when the module reports nothing', () => {
    const status = nativeStatusToEngineStatus(null);
    expect(status.currentTime).toBe(0);
    expect(status.duration).toBe(0);
    expect(status.isLoaded).toBe(false);
    expect(status.didJustFinish).toBe(false);
  });
});
