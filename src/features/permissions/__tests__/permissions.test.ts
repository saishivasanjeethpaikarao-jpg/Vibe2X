import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
const check = vi.fn(async () => false);
const request = vi.fn(async () => 'denied');
const mediaGet = vi.fn(async () => ({ granted: false, status: 'undetermined', canAskAgain: true }));
const mediaRequest = vi.fn(async () => ({ granted: false, status: 'denied', canAskAgain: true }));

vi.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 34 },
  Linking: { openSettings: vi.fn(async () => undefined) },
  PermissionsAndroid: {
    check: (...args: unknown[]) => check(...(args as [])),
    request: (...args: unknown[]) => request(...(args as [])),
    RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
  },
}));

vi.mock('expo-media-library', () => ({
  getPermissionsAsync: (...args: unknown[]) => mediaGet(...(args as [])),
  requestPermissionsAsync: (...args: unknown[]) => mediaRequest(...(args as [])),
}));

vi.mock('../../../core/storage', () => ({
  readJson: async (key: string, fallback: unknown) => (store.has(key) ? store.get(key) : fallback),
  writeJson: async (key: string, value: unknown) => {
    store.set(key, value);
    return true;
  },
}));

import {
  needsAttention,
  notificationReport,
  permissionStatusLabel,
  readPermissionReports,
  requestPermission,
} from '../permissions';

beforeEach(() => {
  store.clear();
  check.mockReset();
  check.mockResolvedValue(false);
  request.mockReset();
  request.mockResolvedValue('denied');
  mediaGet.mockReset();
  mediaGet.mockResolvedValue({ granted: false, status: 'undetermined', canAskAgain: true });
  mediaRequest.mockReset();
  mediaRequest.mockResolvedValue({ granted: false, status: 'denied', canAskAgain: true });
});

describe('notification permission', () => {
  it('reports not-asked on a fresh install, before anything prompted', async () => {
    const report = await notificationReport();
    expect(report.status).toBe('not-asked');
    expect(report.canAsk).toBe(true);
    expect(report.settingsOnly).toBe(false);
  });

  it('reports granted when Android already allows it', async () => {
    check.mockResolvedValue(true);
    expect((await notificationReport()).status).toBe('granted');
  });

  it('stops offering to ask once Android refuses to prompt again', async () => {
    request.mockResolvedValue('never_ask_again');
    expect(await requestPermission('notifications')).toBe('denied');
    const report = await notificationReport();
    expect(report.status).toBe('denied');
    expect(report.canAsk).toBe(false);
    expect(report.settingsOnly).toBe(true);
    expect(permissionStatusLabel(report)).toMatch(/settings/i);
  });
});

describe('audio files permission', () => {
  it('carries the canAskAgain flag through so a refusal is not silently retried', async () => {
    mediaGet.mockResolvedValue({ granted: false, status: 'denied', canAskAgain: false });
    const [audio] = (await readPermissionReports()).filter((report) => report.id === 'audioFiles');
    expect(audio.canAsk).toBe(false);
    expect(audio.settingsOnly).toBe(true);
  });

  it('marks granted as granted', async () => {
    mediaGet.mockResolvedValue({ granted: true, status: 'granted', canAskAgain: false });
    const [audio] = (await readPermissionReports()).filter((report) => report.id === 'audioFiles');
    expect(audio.status).toBe('granted');
  });
});

describe('needsAttention', () => {
  it('keeps only what can still be fixed, and drops what is granted or not needed', async () => {
    check.mockResolvedValue(true);
    mediaGet.mockResolvedValue({ granted: false, status: 'undetermined', canAskAgain: true });
    const reports = await readPermissionReports();
    expect(needsAttention(reports).map((report) => report.id)).toEqual(['audioFiles']);
  });
});
