import { describe, expect, it } from 'vitest';
import { TeacherPreferencesUpdateRequestSchema } from './index.js';

describe('year plan week preferences', () => {
  const settings = {
    schoolYearId: '11111111-1111-4111-8111-111111111111',
    firstWeekDate: '2026-08-19',
    termStartDates: ['2026-11-30', '2027-03-01']
  };
  it('accepts week settings while preserving partial preference updates', () => {
    expect(TeacherPreferencesUpdateRequestSchema.parse({ yearPlanWeeks: settings })).toEqual({
      yearPlanWeeks: settings
    });
    expect(TeacherPreferencesUpdateRequestSchema.parse({ setupStep: 'courses' })).toEqual({
      setupStep: 'courses'
    });
  });
  it('rejects invalid dates', () => {
    expect(
      TeacherPreferencesUpdateRequestSchema.safeParse({
        yearPlanWeeks: { ...settings, firstWeekDate: '2026-02-30' }
      }).success
    ).toBe(false);
  });
});
