import { describe, expect, it } from 'vitest';
// The build scripts are plain ESM, so the test runs the real implementation
// rather than a copy of it.
import { versionNameFor, versionProblems, withBuildNumber } from '../../../../scripts/build-version.mjs';

const config = (version: string, versionCode: number, iosBuild?: string) => ({
  expo: { version, android: { versionCode }, ios: iosBuild ? { buildNumber: iosBuild } : undefined },
});

describe('build version naming', () => {
  it('carries the build number in the version name', () => {
    expect(versionNameFor(27)).toBe('0.1.27');
  });

  it('accepts a config where the name and the code agree', () => {
    expect(versionProblems(config('0.1.27', 27, '27'))).toEqual([]);
  });

  it('rejects the old shared name, which is what hid the build number', () => {
    expect(versionProblems(config('0.1.0', 26))).toEqual([expect.stringContaining('does not carry build 26')]);
  });

  it('rejects a build number that is not a positive integer', () => {
    expect(() => versionNameFor(0)).toThrow();
    expect(() => versionNameFor(1.5)).toThrow();
  });

  it('rejects an iOS build number that disagrees with Android', () => {
    expect(versionProblems(config('0.1.27', 27, '26'))).toEqual([expect.stringContaining('disagrees')]);
  });

  it('writes the same number everywhere', () => {
    const next = withBuildNumber(config('0.1.26', 26, '26'), 27);
    expect(next.expo.version).toBe('0.1.27');
    expect(next.expo.android.versionCode).toBe(27);
    expect(next.expo.ios.buildNumber).toBe('27');
  });
});
