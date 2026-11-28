import { describe, expect, it } from 'vitest';
import { announcement } from '../../src/model/announce';

describe('announcements', () => {
  it('[11.10] the mode and the point are in one sentence, and a missing point is said', () => {
    expect(announcement('interactive', null)).toBe('Headless is off. No point where A and B differ.');
    expect(announcement('headless', { index: 1, reason: 'differ' })).toBe('Headless is on. The divergence point is request 2: A and B differ here.');
    expect(announcement('headless', { index: 0, reason: 'unanswered' })).toContain('does not run here');
    expect(announcement('headless', { index: 0, reason: 'unanswered' })).not.toMatch(/stops|denied|blocked/);
  });
});
