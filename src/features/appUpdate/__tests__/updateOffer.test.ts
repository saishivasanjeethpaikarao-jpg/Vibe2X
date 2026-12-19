import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UPDATE_MANIFEST_URL,
  isUsableManifestUrl,
  resolveManifestUrl,
  shouldOfferBuild,
  shouldOfferVersion,
} from '../versionManifest';

describe('the address the app checks on its own', () => {
  it('uses a usable typed address and the built-in address otherwise', () => {
    expect(resolveManifestUrl('https://updates.myhost.dev/vibe2x.json')).toBe('https://updates.myhost.dev/vibe2x.json');
    expect(resolveManifestUrl('   ')).toBe(DEFAULT_UPDATE_MANIFEST_URL);
    expect(resolveManifestUrl(undefined)).toBe(DEFAULT_UPDATE_MANIFEST_URL);
  });

  it('never lets a leftover placeholder or a non-https value win', () => {
    for (const stored of [
      'https://example.com/vibe2x-version.json',
      'http://updates.myhost.dev/vibe2x.json',
      'not a url',
      'https://placeholder.invalid/x.json',
    ]) {
      expect(isUsableManifestUrl(stored), stored).toBe(false);
      expect(resolveManifestUrl(stored), stored).toBe(DEFAULT_UPDATE_MANIFEST_URL);
    }
  });

  it('ships with a real https address baked in, so a fresh install checks by itself', () => {
    expect(DEFAULT_UPDATE_MANIFEST_URL.startsWith('https://')).toBe(true);
    expect(resolveManifestUrl(undefined)).toBe(DEFAULT_UPDATE_MANIFEST_URL);
  });
});

describe('a skipped build', () => {
  it('stays skipped only for that build, because the version name never changes', () => {
    expect(shouldOfferBuild(24, '')).toBe(true);
    expect(shouldOfferBuild(24, undefined)).toBe(true);
    expect(shouldOfferBuild(24, '24')).toBe(false);
    expect(shouldOfferBuild(24, '22')).toBe(true);
    expect(shouldOfferBuild(25, '24')).toBe(true);
  });
});

describe('a skipped version', () => {
  it('stays skipped until a newer build appears', () => {
    expect(shouldOfferVersion('0.1.1', '')).toBe(true);
    expect(shouldOfferVersion('0.1.1', undefined)).toBe(true);
    expect(shouldOfferVersion('0.1.1', '0.1.1')).toBe(false);
    expect(shouldOfferVersion('0.1.1', '0.1.2')).toBe(false);
    expect(shouldOfferVersion('0.1.3', '0.1.1')).toBe(true);
  });
});
