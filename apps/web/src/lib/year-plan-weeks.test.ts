import { describe, expect, it } from 'vitest';
import { calendarWeeks, weekNumber } from './year-plan-weeks.js';

describe('calendarWeeks', () => {
  it('includes partial first and last weeks and spans a new year', () => {
    expect(calendarWeeks('2026-12-30', '2027-01-05')).toEqual([
      { startDate: '2026-12-28', endDate: '2027-01-01' },
      { startDate: '2027-01-04', endDate: '2027-01-08' }
    ]);
  });

  it('keeps Monday through Friday boundaries across daylight saving changes', () => {
    expect(calendarWeeks('2026-03-06', '2026-03-10')).toEqual([
      { startDate: '2026-03-02', endDate: '2026-03-06' },
      { startDate: '2026-03-09', endDate: '2026-03-13' }
    ]);
  });

  it('rejects invalid and reversed dates', () => {
    expect(calendarWeeks('2026-02-30', '2026-03-10')).toEqual([]);
    expect(calendarWeeks('2026-03-10', '2026-03-01')).toEqual([]);
  });
});

describe('weekNumber', () => {
  it('starts again in the week containing each term start', () => {
    expect(weekNumber('2027-01-04', '2026-08-19', ['2027-01-06'])).toBe(1);
    expect(weekNumber('2027-01-11', '2026-08-19', ['2027-01-06'])).toBe(2);
    expect(weekNumber('2026-08-10', '2026-08-19', [])).toBeNull();
    expect(weekNumber('2026-08-17', '2026-08-19', [])).toBe(1);
  });
});
