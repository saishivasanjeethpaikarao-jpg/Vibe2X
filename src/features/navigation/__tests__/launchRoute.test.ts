import { describe, expect, it } from 'vitest';
import { launchRouteFromUrl } from '../launchRoute';

describe('launch route', () => {
  it('lands on Home for an ordinary launch', () => {
    expect(launchRouteFromUrl(null)).toBe('home');
    expect(launchRouteFromUrl(undefined)).toBe('home');
    expect(launchRouteFromUrl('')).toBe('home');
  });

  it('opens the player only when the media card asked for it', () => {
    expect(launchRouteFromUrl('vibe2x://now-playing')).toBe('player');
    expect(launchRouteFromUrl('vibe2x://nowplaying')).toBe('player');
  });

  it('lands on Home for every other launch, including an imported playlist link', () => {
    expect(launchRouteFromUrl('vibe2x://import')).toBe('home');
    expect(launchRouteFromUrl('https://example.test/now-playing')).toBe('home');
    expect(launchRouteFromUrl('not a url')).toBe('home');
  });
});
