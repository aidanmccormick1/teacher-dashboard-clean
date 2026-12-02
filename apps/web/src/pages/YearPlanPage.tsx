import { FeedbackErrorAction } from '../components/FeedbackErrorAction.js';
import { useFeedbackContext } from '../lib/feedbackDiagnostics.js';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { CSSProperties } from 'react';
import type {
  CourseDetailResponse,
  GetScheduleResponse,
  SchoolCalendarResponse
} from '@teacheros/contracts';

import { CurriculumTimeline } from '../components/CurriculumTimeline.js';
import { YearPlanWeeks } from '../components/YearPlanWeeks.js';
import { ApiError, useApiClient } from '../lib/api.js';
import {
  resolveYearPlanContext,
  yearPlanContextStorageKey,
  yearPlanSearch,
  type YearPlanContext
} from '../lib/year-plan-context.js';

type Course = CourseDetailResponse['course'];

function readRememberedContext(): YearPlanContext | null {
  try {
    const raw = window.localStorage.getItem(yearPlanContextStorageKey);
    return raw ? (JSON.parse(raw) as YearPlanContext) : null;
  } catch {
    return null;
  }
}

export function YearPlanPage() {
  const api = useApiClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [courses, setCourses] = useState<Course[]>([]);
  const [schedule, setSchedule] = useState<GetScheduleResponse | null>(null);
  const [calendar, setCalendar] = useState<SchoolCalendarResponse | null>(null);
  const [calendarStatus, setCalendarStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [calendarAttempt, setCalendarAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const remembered = useMemo(readRememberedContext, []);

  useEffect(() => {
    let cancelled = false;
    const loadPlan = async () => {
      try {
        const [courseList, scheduleResult] = await Promise.all([
          api.listCourses(),
          api.getSchedule()
        ]);
        const details = await Promise.all(
          courseList.courses.map((course) => api.getCourseDetail(course.id))
        );
        if (!cancelled) {
          setCourses(details.map((detail) => detail.course));
          setSchedule(scheduleResult);
        }
      } catch (err) {
        if (!cancelled)
          setError(err instanceof ApiError ? err.message : 'Could not load Year Plan.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadPlan();
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    setCalendarStatus('loading');
    void api
      .getSchoolCalendar()
      .then((result) => {
        if (!cancelled) {
          setCalendar(result);
          setCalendarStatus('ready');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCalendar(null);
          setCalendarStatus('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, calendarAttempt]);

  const context = useMemo(
    () =>
      resolveYearPlanContext(
        params,
        courses,
        (schedule?.sections ?? []).map((section) => ({
          id: section.sectionId,
          courseId: section.courseId
        })),
        remembered
      ),
    [courses, params, remembered, schedule?.sections]
  );
  const selectedCourse = courses.find((course) => course.id === context.courseId) ?? null;
  const courseSections =
    schedule?.sections.filter((section) => section.courseId === selectedCourse?.id) ?? [];
  const selectedSection =
    courseSections.find((section) => section.sectionId === context.sectionId) ?? null;

  useEffect(() => {
    if (loading) return;
    const nextParams = new URLSearchParams(yearPlanSearch(context));
    const selectedLesson = params.get('lesson');
    if (selectedLesson) nextParams.set('lesson', selectedLesson);
    const next = nextParams.toString();
    if (params.toString() !== next) setParams(next, { replace: true });
    if (context.courseId)
      window.localStorage.setItem(yearPlanContextStorageKey, JSON.stringify(context));
  }, [context, loading, params, setParams]);

  const updateContext = (patch: Partial<YearPlanContext>) => {
    const next = { ...context, ...patch };
    if (patch.courseId && patch.courseId !== context.courseId) next.sectionId = null;
    setParams(yearPlanSearch(next));
  };
  const updateCourse = (detail: CourseDetailResponse) => {
    setCourses((previous) =>
      previous.map((course) => (course.id === detail.course.id ? detail.course : course))
    );
  };
  const selectedLessonId = params.get('lesson');
  useFeedbackContext({
    courseId: context.courseId,
    sectionId: context.sectionId,
    lessonId: selectedLessonId,
    view: context.view
  });
  const yearPlanReturnTo = (lessonId: string | null) => {
    const search = new URLSearchParams(yearPlanSearch(context));
    if (lessonId) search.set('lesson', lessonId);
    return `/year-plan?${search.toString()}`;
  };

  if (loading) return <p className="muted">Loading Year Plan…</p>;
  if (error)
    return (
      <div className="notice warning" role="alert">
        <p>{error}</p>
        <FeedbackErrorAction />
      </div>
    );
  if (!selectedCourse)
    return (
      <main className="year-plan-selection-state">
        <p className="eyebrow">Year Plan</p>
        <h1>Choose a course to begin planning</h1>
        {courses.length ? (
          <div className="year-plan-choice-list">
            {courses.map((course, index) => (
              <button
                key={course.id}
                type="button"
                style={{ '--year-plan-choice-index': index } as CSSProperties}
                onClick={() => updateContext({ courseId: course.id })}
              >
                {course.name}
              </button>
            ))}
          </div>
        ) : (
          <Link className="button-link" to="/courses">
            Create a course
          </Link>
        )}
      </main>
    );
  return (
    <main className="year-plan-page year-plan-canvas-page">
      <header className="year-plan-page-header">
        <div className="year-plan-title">
          <h1>Year Plan</h1>
          <span>{selectedCourse.name} curriculum</span>
        </div>
        <div className="year-plan-header-controls">
          <label>
            <span className="visually-hidden">Course</span>
            <select
              className="input"
              value={selectedCourse.id}
              onChange={(event) => updateContext({ courseId: event.target.value })}
            >
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.name}
                </option>
              ))}
            </select>
          </label>
          {courseSections.length > 1 ? (
            <label>
              <span className="visually-hidden">View a specific class group</span>
              <select
                className="input"
                value={selectedSection?.sectionId ?? ''}
                onChange={(event) => updateContext({ sectionId: event.target.value || null })}
              >
                <option value="">View a specific class group…</option>
                {courseSections.map((section) => (
                  <option key={section.sectionId} value={section.sectionId}>
                    {section.sectionName}
                  </option>
                ))}
              </select>
            </label>
          ) : courseSections.length === 1 && selectedSection ? (
            <span className="year-plan-section-context">{selectedSection.sectionName}</span>
          ) : null}
          <div className="year-plan-view-toggle small-tabs" aria-label="Year plan view">
            <button
              className={context.view === 'outline' ? 'active' : ''}
              type="button"
              onClick={() => updateContext({ view: 'outline' })}
            >
              Outline
            </button>
            <button
              className={context.view === 'timeline' ? 'active' : ''}
              type="button"
              onClick={() => updateContext({ view: 'timeline' })}
            >
              Timeline
            </button>
            <button
              className={context.view === 'weeks' ? 'active' : ''}
              type="button"
              onClick={() => updateContext({ view: 'weeks' })}
            >
              Weeks
            </button>
          </div>
        </div>
      </header>
      {!courseSections.length ? (
        <p className="year-plan-schedule-status">
          No Class Group schedule is attached. You can plan the shared curriculum by meeting
          sequence until a schedule is added.
        </p>
      ) : null}
      {context.view === 'weeks' && calendarStatus === 'loading' ? (
        <p role="status">Loading school calendar…</p>
      ) : context.view === 'weeks' && calendarStatus === 'error' ? (
        <div className="notice warning" role="alert">
          <p>Could not load the school calendar.</p>
          <button type="button" onClick={() => setCalendarAttempt((value) => value + 1)}>
            Retry
          </button>
        </div>
      ) : context.view === 'weeks' ? (
        <YearPlanWeeks
          key={`${selectedCourse.id}_${selectedSection?.sectionId ?? 'shared'}`}
          course={selectedCourse}
          section={selectedSection}
          schoolYear={calendar?.schoolYear ?? null}
          onOpenSchool={() => navigate('/school')}
          onOpenLesson={(lessonId) =>
            navigate(
              `/lessons/${lessonId}?returnTo=${encodeURIComponent(yearPlanReturnTo(lessonId))}`
            )
          }
        />
      ) : (
        <CurriculumTimeline
          key={`${selectedCourse.id}_${selectedSection?.sectionId ?? 'shared'}_${context.view}`}
          course={selectedCourse}
          selectedSection={selectedSection}
          courseSections={courseSections}
          holidays={(schedule?.holidays ?? []).map((holiday) => holiday.date)}
          schoolYearSettings={
            calendar?.schoolYear
              ? {
                  startDate: calendar.schoolYear.startDate,
                  endDate: calendar.schoolYear.endDate,
                  meetingDays: [],
                  bellScheduleType: 'weekly'
                }
              : null
          }
          currentLessonId={null}
          onCourseChange={updateCourse}
          onOpenSchool={() => navigate('/school')}
          displayMode={context.view}
          allowAutoGeneration
          onOpenLesson={(lessonId) =>
            navigate(
              `/lessons/${lessonId}?returnTo=${encodeURIComponent(yearPlanReturnTo(lessonId))}`
            )
          }
          initialLessonId={selectedLessonId}
          onLessonSelectionChange={(lessonId) => {
            const next = new URLSearchParams(params);
            if (lessonId) next.set('lesson', lessonId);
            else next.delete('lesson');
            setParams(next, { replace: true });
          }}
        />
      )}
    </main>
  );
}
