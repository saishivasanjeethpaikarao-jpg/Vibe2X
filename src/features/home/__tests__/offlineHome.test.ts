import { describe, expect, it } from 'vitest';
import { offlineHomeAction, offlineHomeState } from '../offlineHome';

describe('offlineHomeState', () => {
  it('leaves Home alone when the phone is online and offline mode is off', () => {
    expect(offlineHomeState({ offlineMode: false, networkOffline: false, downloadedCount: 3 })).toBe('online');
  });

  it('shows downloads when offline mode is on and there are downloads', () => {
    expect(offlineHomeState({ offlineMode: true, networkOffline: false, downloadedCount: 3 })).toBe('downloads');
  });

  it('shows downloads when the phone is genuinely offline, with no switch involved', () => {
    expect(offlineHomeState({ offlineMode: false, networkOffline: true, downloadedCount: 1 })).toBe('downloads');
  });

  it('says so plainly when offline with nothing downloaded', () => {
    expect(offlineHomeState({ offlineMode: true, networkOffline: false, downloadedCount: 0 })).toBe('empty');
    expect(offlineHomeState({ offlineMode: false, networkOffline: true, downloadedCount: 0 })).toBe('empty');
  });
});

describe('offlineHomeAction', () => {
  it('offers the switch back when offline mode was turned on by hand', () => {
    expect(offlineHomeAction({ offlineMode: true })).toBe('turnOffOfflineMode');
  });

  it('offers a retry when the connection simply dropped', () => {
    expect(offlineHomeAction({ offlineMode: false })).toBe('retry');
  });
});
