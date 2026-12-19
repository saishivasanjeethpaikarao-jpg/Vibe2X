import { describe, expect, it } from 'vitest';
import { parseLrc, parsePlain } from '../lrclib';

describe('LRCLIB parsing', () => {
  it('reads timestamps from an LRC body and drops the empty lines', () => {
    const lines = parseLrc('[00:12.34] First line\n[00:15.00]\n[01:02.5] Second line');
    expect(lines).toEqual([
      { time: 12.34, text: 'First line' },
      { time: 62.5, text: 'Second line' },
    ]);
  });

  it('keeps plain lyrics untimed so nothing pretends to know the current line', () => {
    const lines = parsePlain('One\n\nTwo');
    expect(lines).toEqual([{ text: 'One' }, { text: 'Two' }]);
    expect(lines.every((line) => line.time === undefined)).toBe(true);
  });
});
