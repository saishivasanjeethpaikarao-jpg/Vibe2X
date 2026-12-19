import { describe, expect, it } from 'vitest';
import { compareVersions, evaluateUpdate, isHttpsUrl, parseManifest } from '../versionManifest';

const manifest = (over: Record<string, unknown> = {}) => ({
  version: '0.2.0',
  buildNumber: 7,
  notes: ['Artwork colour on Now Playing', 'Faster library load'],
  downloadUrl: 'https://example.test/vibe2x-0.2.0.apk',
  ...over,
});

describe('update manifest', () => {
  it('rejects anything it cannot act on instead of guessing', () => {
    expect(parseManifest(null)).toBeNull();
    expect(parseManifest({ notes: ['no version'] })).toBeNull();
    expect(parseManifest(manifest({ downloadUrl: 'http://insecure.test/app.apk' }))).toBeNull();
    expect(parseManifest(manifest({ downloadUrl: '' }))).toBeNull();
    expect(parseManifest(manifest({ version: '   ' }))).toBeNull();
  });

  it('keeps the notes and build number when the manifest is well formed', () => {
    const parsed = parseManifest(manifest());
    expect(parsed).toMatchObject({ version: '0.2.0', buildNumber: 7 });
    expect(parsed?.notes).toHaveLength(2);
  });

  it('compares dotted versions numerically, not as strings', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1);
    expect(compareVersions('0.2.1', '0.2.0')).toBe(1);
    expect(compareVersions('0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('0.1.9', '0.2.0')).toBe(-1);
  });

  it('only offers an update when the manifest is actually newer', () => {
    const current = { version: '0.1.0', buildNumber: 3 };
    expect(evaluateUpdate(manifest(), current).status).toBe('available');
    expect(evaluateUpdate(manifest({ version: '0.1.0', buildNumber: 3 }), current).status).toBe('current');
    expect(evaluateUpdate(manifest({ version: '0.1.0', buildNumber: 4 }), current).status).toBe('available');
    expect(evaluateUpdate(manifest({ version: '0.0.9' }), current).status).toBe('current');
    expect(evaluateUpdate({ version: '0.3.0' }, current)).toMatchObject({ status: 'invalid' });
  });

  it('never offers a build on a build number this build cannot report', () => {
    const unknown = { version: '0.1.0' };
    expect(evaluateUpdate(manifest({ version: '0.1.0', buildNumber: 99 }), unknown).status).toBe('current');
    expect(evaluateUpdate(manifest({ version: '0.2.0', buildNumber: 99 }), unknown).status).toBe('available');
  });

  it('only treats https as a usable download link', () => {
    expect(isHttpsUrl('https://example.test/a.apk')).toBe(true);
    expect(isHttpsUrl('http://example.test/a.apk')).toBe(false);
    expect(isHttpsUrl('file:///sdcard/a.apk')).toBe(false);
    expect(isHttpsUrl('not a url')).toBe(false);
  });
});
