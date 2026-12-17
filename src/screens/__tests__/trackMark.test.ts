import { describe, expect, it } from 'vitest';
import { trackMarkPath } from '../../components/brand/trackMark';

describe('Vibe2X track marks', () => {
  it('is stable for the same track and distinguishes different ids', () => {
    const song = 'youtube:3';
    expect(trackMarkPath(song)).toEqual(trackMarkPath(song));
    expect(trackMarkPath(song)).not.toEqual(trackMarkPath('local:3'));
    expect(trackMarkPath(song)).not.toEqual(trackMarkPath('youtube:4'));
  });
  it('keeps all points inside the 24dp grid', () => {
    for (const seed of ['', 'தமிழ்', '🌔', 'youtube:abc123']) {
      const nums = trackMarkPath(seed).match(/\d+/g)?.map(Number) ?? [];
      expect(nums).toHaveLength(35);
      expect(Math.min(...nums)).toBeGreaterThanOrEqual(1);
      expect(Math.max(...nums)).toBeLessThanOrEqual(23);
    }
  });
});
