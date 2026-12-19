import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UPDATE_MANIFEST_URL,
  resolveManifestUrl,
  shouldOfferVersion,
} from '../versionManifest';

describe('the address the app checks on its own', () => {
  it('uses a typed address when there is one and the built-in address otherwise', () => {
    expect(resolveManifestUrl('https://updates.example.com/vibe2x.json')).toBe('https://updates.example.com/vibe2x.json');
    expect(resolveManifestUrl('   ')).toBe(DEFAULT_UPDATE_MANIFEST_URL);
    expect(resolveManifestUrl(undefined)).toBe(DEFAULT_UPDATE_MANIFEST_URL);
  });

  it('ships with a real https address baked in, so a fresh install checks by itself', () => {
    expect(DEFAULT_UPDATE_MANIFEST_URL.startsWith('https://')).toBe(true);
    expect(resolveManifestUrl(undefined)).toBe(DEFAULT_UPDATE_MANIFEST_URL);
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
