import { describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  saved: JSON.stringify({ nativePlayback: true, nativeMediaCard: true, settingsSchemaVersion: 2 }),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (k: string) => (k === 'note:v1:settings' ? storage.saved : null)),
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

describe('a phone that has already been through the reset', () => {
  it('keeps the switches exactly as he left them', async () => {
    await LibraryService.load();
    const settings = LibraryService.getSettings();
    expect(settings.nativePlayback).toBe(true);
    expect(settings.nativeMediaCard).toBe(true);
  });
});
