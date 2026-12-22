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

const { LibraryService } = await import('../LibraryService');

describe('the path that already works is the default', () => {
  it('keeps the app\'s own player and card behind their switches', () => {
    // They are proven on a network stream and not yet on a downloaded song, so
    // a fresh install plays through expo-audio and its card until he chooses.
    const settings = LibraryService.getSettings();
    expect(settings.nativePlayback).toBe(false);
    expect(settings.nativeMediaCard).toBe(false);
  });
});
