import { positionCurriculumUnits, reflowLessonRanges } from '@teacheros/contracts';
import type { CourseDetailResponse, SectionLessonPlanResponse } from '@teacheros/contracts';

export function lessonsForMeetings(
  units: CourseDetailResponse['course']['units'],
  sectionPlans: SectionLessonPlanResponse['plans'],
  meetingCount: number
) {
  const result = new Map<number, Array<{ id: string; title: string }>>();
  const plans = new Map(sectionPlans.map((plan) => [plan.lessonId, plan]));
  for (const position of positionCurriculumUnits(units)) {
    const lessons = [...position.unit.lessons].sort((a, b) => a.orderIndex - b.orderIndex);
    const ranges = reflowLessonRanges(position.start, position.span, lessons.length);
    lessons.forEach((lesson, index) => {
      const plan = plans.get(lesson.id);
      const start =
        plan?.plannedStartMeeting ?? lesson.plannedStartMeeting ?? ranges[index]?.start ?? 0;
      const count =
        plan?.plannedMeetingCount ?? lesson.plannedMeetingCount ?? ranges[index]?.span ?? 1;
      for (let meeting = start; meeting < start + count && meeting < meetingCount; meeting++) {
        result.set(meeting, [
          ...(result.get(meeting) ?? []),
          { id: lesson.id, title: lesson.title }
        ]);
      }
    });
  }
  return result;
}
