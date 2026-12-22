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

describe('the app plays through its own player and its own card by default', () => {
  it('is on when nothing has been chosen', () => {
    const settings = LibraryService.getSettings();
    expect(settings.nativePlayback).toBe(true);
    expect(settings.nativeMediaCard).toBe(true);
  });
});
