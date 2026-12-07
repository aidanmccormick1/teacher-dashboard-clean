import { describe, expect, it } from 'vitest';

import { matchesFeedbackInboxPassword } from './feedback-password.js';

describe('matchesFeedbackInboxPassword', () => {
  it('fails closed when the inbox password is unset or empty', () => {
    expect(matchesFeedbackInboxPassword('Aiden', undefined)).toBe(false);
    expect(matchesFeedbackInboxPassword('anything', '')).toBe(false);
  });

  it('matches only the configured password', () => {
    expect(matchesFeedbackInboxPassword('support-secret', 'support-secret')).toBe(true);
    expect(matchesFeedbackInboxPassword('Aiden', 'support-secret')).toBe(false);
  });

  it('rejects missing and non-string candidates', () => {
    expect(matchesFeedbackInboxPassword(undefined, 'support-secret')).toBe(false);
    expect(matchesFeedbackInboxPassword(['support-secret'], 'support-secret')).toBe(false);
  });
});
