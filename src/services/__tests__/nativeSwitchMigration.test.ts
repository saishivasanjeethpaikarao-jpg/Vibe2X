import { describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  saved: JSON.stringify({ nativePlayback: true, nativeMediaCard: true, settingsSchemaVersion: 1 }),
  written: [] as string[],
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (k: string) => (k === 'note:v1:settings' ? storage.saved : null)),
    setItem: vi.fn(async (k: string, v: string) => {
      storage.written.push(`${k}=${v}`);
    }),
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

describe('a phone that saved the experimental player on', () => {
  it('comes back to the player that already works, once', async () => {
    await LibraryService.load();
    const settings = LibraryService.getSettings();
    expect(settings.nativePlayback).toBe(false);
    expect(settings.nativeMediaCard).toBe(false);
    expect(settings.settingsSchemaVersion).toBe(2);
  });

  it('records that the reset happened, so turning a switch back on sticks', async () => {
    await Promise.resolve();
    expect(storage.written.some((entry) => entry.includes('"settingsSchemaVersion":2'))).toBe(true);
  });
});
