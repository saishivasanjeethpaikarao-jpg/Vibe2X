import { describe, expect, it } from 'vitest';
import { languageNoticeText } from '../languageNotice';

describe('languageNoticeText', () => {
  it('says what failed and what to do on the first failure', () => {
    const text = languageNoticeText({ language: 'Telugu', kind: 'failed', attempts: 1 });
    expect(text).toContain('Telugu could not be loaded');
    expect(text).toContain('try again');
  });

  it('admits a retry that failed instead of repeating the first message', () => {
    const first = languageNoticeText({ language: 'Telugu', kind: 'failed', attempts: 1 });
    const second = languageNoticeText({ language: 'Telugu', kind: 'failed', attempts: 2 });
    expect(second).not.toBe(first);
    expect(second).toContain('Still failing');
  });

  it('names an empty result as empty, not as a failure', () => {
    const text = languageNoticeText({ language: 'Tamil', kind: 'empty', attempts: 1 });
    expect(text).toContain('Nothing came back for Tamil');
    expect(text).not.toContain('failing');
  });
});
