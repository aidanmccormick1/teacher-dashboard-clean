import { describe, expect, it } from 'vitest';
import type { CourseDetailResponse, SectionLessonPlanResponse } from '@teacheros/contracts';
import { lessonsForMeetings } from './year-plan-week-lessons.js';

const units = [
  {
    orderIndex: 0,
    plannedStartMeeting: 0,
    plannedMeetingCount: 2,
    lessons: [
      {
        id: 'second',
        title: 'Second',
        orderIndex: 1,
        estimatedDurationMinutes: 50,
        plannedStartMeeting: null,
        plannedMeetingCount: null
      },
      {
        id: 'first',
        title: 'First',
        orderIndex: 0,
        estimatedDurationMinutes: 50,
        plannedStartMeeting: null,
        plannedMeetingCount: null
      }
    ]
  }
] as CourseDetailResponse['course']['units'];

describe('lessonsForMeetings', () => {
  it('uses lesson order for fallback timing', () => {
    const result = lessonsForMeetings(units, [], 3);
    expect(result.get(0)).toEqual([{ id: 'first', title: 'First' }]);
    expect(result.get(1)).toEqual([{ id: 'second', title: 'Second' }]);
  });

  it('uses the class group override and does not project beyond available meetings', () => {
    const plans = [
      { lessonId: 'first', plannedStartMeeting: 2, plannedMeetingCount: 3 }
    ] as SectionLessonPlanResponse['plans'];
    const result = lessonsForMeetings(units, plans, 3);
    expect(result.get(0)).toBeUndefined();
    expect(result.get(2)).toEqual([{ id: 'first', title: 'First' }]);
    expect(result.has(3)).toBe(false);
  });
});
