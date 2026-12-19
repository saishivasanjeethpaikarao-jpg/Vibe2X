import { describe, expect, it } from 'vitest';
import { fillNotice } from '../queueDiagnostics';

const base = { at: 1, requested: 15, added: 0, catalogue: 'empty' as const, history: 'ok' as const, library: 'ok' as const, detail: null };

describe('queue fill diagnostics', () => {
  it('says nothing when the fill did its job', () => {
    expect(fillNotice({ ...base, added: 6, catalogue: 'ok' })).toBeNull();
  });
  it('names the source that failed instead of showing a short queue as normal', () => {
    expect(fillNotice({ ...base, catalogue: 'failed' })).toBe('Smart Continue could not read the catalogue just now.');
    expect(fillNotice({ ...base, history: 'failed' })).toBe('Smart Continue could not read your listening history just now.');
    expect(fillNotice({ ...base, catalogue: 'failed', history: 'failed' }))
      .toBe('Smart Continue could not read the catalogue or your listening history just now.');
  });
  it('stays honest when every source answered but had nothing', () => {
    expect(fillNotice({ ...base, library: 'empty' })).toBe('Nothing left to add that fits this song.');
  });
});
