import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => undefined),
    removeItem: vi.fn(async () => undefined),
  },
}));
vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: vi.fn(async () => ({
    execAsync: vi.fn(async () => undefined),
    runAsync: vi.fn(async () => undefined),
    getAllAsync: vi.fn(async () => []),
  })),
}));

const { mergeStoredSettings, SETTINGS_DEFAULTS_VERSION } = await import('../LibraryService');

/**
 * A settings file is a snapshot of the build that wrote it: every launch's
 * update check writes the whole object back. So a file written by a build
 * whose defaults were off says off, and the old player stays chosen forever
 * unless something moves it over exactly once.
 */
describe('a settings file from before the defaults changed', () => {
  it('moves to the app player and card once, even though it says off', () => {
    const { settings, adoptedNewDefaults } = mergeStoredSettings({
      nativePlayback: false,
      nativeMediaCard: false,
    } as never);

    expect(adoptedNewDefaults).toBe(true);
    expect(settings.nativePlayback).toBe(true);
    expect(settings.nativeMediaCard).toBe(true);
    expect(settings.settingsDefaultsVersion).toBe(SETTINGS_DEFAULTS_VERSION);
  });

  it('keeps everything else he had', () => {
    const { settings } = mergeStoredSettings({
      accentName: 'violet',
      amoledBlack: true,
      volume: 0.4,
      excludedFromTaste: ['track-1'],
    } as never);

    expect(settings.accentName).toBe('violet');
    expect(settings.amoledBlack).toBe(true);
    expect(settings.volume).toBe(0.4);
    expect(settings.excludedFromTaste).toEqual(['track-1']);
  });
});

describe('a settings file that has already been through this version', () => {
  it('leaves an explicit off alone', () => {
    const { settings, adoptedNewDefaults } = mergeStoredSettings({
      nativePlayback: false,
      nativeMediaCard: false,
      settingsDefaultsVersion: SETTINGS_DEFAULTS_VERSION,
    } as never);

    expect(adoptedNewDefaults).toBe(false);
    expect(settings.nativePlayback).toBe(false);
    expect(settings.nativeMediaCard).toBe(false);
  });

  it('leaves an explicit on alone', () => {
    const { settings } = mergeStoredSettings({
      nativePlayback: true,
      nativeMediaCard: true,
      settingsDefaultsVersion: SETTINGS_DEFAULTS_VERSION,
    } as never);

    expect(settings.nativePlayback).toBe(true);
    expect(settings.nativeMediaCard).toBe(true);
  });
});

describe('a file with nothing in it', () => {
  it('starts on the app player and card', () => {
    const { settings } = mergeStoredSettings({} as never);

    expect(settings.nativePlayback).toBe(true);
    expect(settings.nativeMediaCard).toBe(true);
  });
});
