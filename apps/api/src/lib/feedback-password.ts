import { createHash, timingSafeEqual } from 'node:crypto';

export function matchesFeedbackInboxPassword(candidate: unknown, configured?: string): boolean {
  if (typeof candidate !== 'string' || candidate.length === 0) return false;
  if (typeof configured !== 'string' || configured.length === 0) return false;

  const provided = createHash('sha256').update(candidate).digest();
  const expected = createHash('sha256').update(configured).digest();
  return timingSafeEqual(provided, expected);
}
