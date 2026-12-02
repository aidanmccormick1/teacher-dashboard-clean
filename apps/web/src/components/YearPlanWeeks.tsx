import { useEffect, useMemo, useState } from 'react';
import type {
  CourseDetailResponse,
  GetScheduleResponse,
  MeetingInstancesResponse,
  SchoolCalendarResponse,
  SectionLessonPlanResponse
} from '@teacheros/contracts';
import { useApiClient } from '../lib/api.js';
import { projectMeetingsForSection } from '../lib/year-plan-projection.js';
import { calendarWeeks, weekNumber } from '../lib/year-plan-weeks.js';
import { lessonsForMeetings } from '../lib/year-plan-week-lessons.js';
import './YearPlanWeeks.css';

type Course = CourseDetailResponse['course'];
type Section = GetScheduleResponse['sections'][number];

function shortDate(value: string, weekday = false) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    timeZone: 'UTC',
    ...(weekday ? { weekday: 'short' as const } : {}),
    month: 'short',
    day: 'numeric'
  });
}

export function YearPlanWeeks({
  course,
  section,
  schoolYear,
  onOpenSchool,
  onOpenLesson
}: {
  course: Course;
  section: Section | null;
  schoolYear: SchoolCalendarResponse['schoolYear'];
  onOpenSchool: () => void;
  onOpenLesson: (id: string) => void;
}) {
  const api = useApiClient();
  const [data, setData] = useState<{
    meetings: MeetingInstancesResponse;
    plans: SectionLessonPlanResponse['plans'];
  } | null>(null);
  const [error, setError] = useState(false);
  const [meetingAttempt, setMeetingAttempt] = useState(0);
  const [weekSettings, setWeekSettings] = useState<{
    firstWeekDate: string;
    termStartDates: string[];
  } | null>(null);
  const [firstWeekDate, setFirstWeekDate] = useState('');
  const [termStartDates, setTermStartDates] = useState<string[]>([]);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [settingsAttempt, setSettingsAttempt] = useState(0);
  const sectionId = section?.sectionId;
  const yearId = schoolYear?.id;
  const yearStart = schoolYear?.startDate;
  useEffect(() => {
    if (!yearId || !yearStart) return;
    let active = true;
    setWeekSettings(null);
    setSettingsError(null);
    void api
      .getPreferences()
      .then((preferences) => {
        if (!active) return;
        const saved =
          preferences.yearPlanWeeks?.schoolYearId === yearId ? preferences.yearPlanWeeks : null;
        const settings = {
          firstWeekDate: saved?.firstWeekDate ?? yearStart,
          termStartDates: saved?.termStartDates ?? []
        };
        setWeekSettings(settings);
        setFirstWeekDate(settings.firstWeekDate);
        setTermStartDates(settings.termStartDates);
      })
      .catch(() => {
        if (active) setSettingsError('Could not load week settings.');
      });
    return () => {
      active = false;
    };
  }, [api, yearId, yearStart, settingsAttempt]);
  useEffect(() => {
    if (!sectionId) {
      setData(null);
      setError(false);
      return;
    }
    let active = true;
    setData(null);
    setError(false);
    void Promise.all([api.getMeetingInstances(), api.getSectionLessonPlans(sectionId)])
      .then(([meetings, result]) => {
        if (active) setData({ meetings, plans: result.plans });
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [api, sectionId, meetingAttempt]);

  const weeks = useMemo(
    () => (schoolYear ? calendarWeeks(schoolYear.startDate, schoolYear.endDate) : []),
    [schoolYear]
  );
  const meetings = useMemo(
    () => projectMeetingsForSection(data?.meetings ?? null, sectionId ?? null),
    [data, sectionId]
  );
  const lessonsByMeeting = useMemo(
    () => lessonsForMeetings(course.units, data?.plans ?? [], meetings.length),
    [course.units, data, meetings.length]
  );

  if (!schoolYear)
    return (
      <div className="notice">
        <p>Add school-year dates to see calendar weeks.</p>
        <button type="button" onClick={onOpenSchool}>
          Open school calendar
        </button>
      </div>
    );
  const termWeeks = termStartDates.map((date) => calendarWeeks(date, date)[0]?.startDate);
  const firstWeek = calendarWeeks(firstWeekDate, firstWeekDate)[0]?.startDate;
  const validSettings = Boolean(
    firstWeek &&
    firstWeekDate >= schoolYear.startDate &&
    firstWeekDate <= schoolYear.endDate &&
    termStartDates.every(
      (date, index) =>
        date >= schoolYear.startDate &&
        date <= schoolYear.endDate &&
        termWeeks[index] &&
        firstWeek !== undefined &&
        termWeeks[index]! > firstWeek
    ) &&
    new Set(termWeeks).size === termWeeks.length
  );
  return (
    <section className="year-plan-weeks" aria-label="Calendar weeks">
      <details className="year-plan-week-settings">
        <summary>Week numbering settings</summary>
        {settingsError && !weekSettings ? (
          <div role="alert">
            <p>{settingsError}</p>
            <button type="button" onClick={() => setSettingsAttempt((value) => value + 1)}>
              Retry
            </button>
          </div>
        ) : null}
        {!weekSettings && !settingsError ? <p role="status">Loading week settings…</p> : null}
        {weekSettings ? (
          <form
            onChange={() => setSettingsSaved(false)}
            onSubmit={async (event) => {
              event.preventDefault();
              if (!validSettings || savingSettings) return;
              setSavingSettings(true);
              setSettingsSaved(false);
              setSettingsError(null);
              try {
                const next = {
                  schoolYearId: schoolYear.id,
                  firstWeekDate,
                  termStartDates: [...termStartDates].sort()
                };
                await api.updatePreferences({ yearPlanWeeks: next });
                setWeekSettings(next);
                setTermStartDates(next.termStartDates);
                setSettingsSaved(true);
              } catch {
                setSettingsError('Could not save week settings. Try again.');
              } finally {
                setSavingSettings(false);
              }
            }}
          >
            <p>
              Choose a date in week 1. Each term start restarts numbering in the week containing
              that date.
            </p>
            <label>
              First week date{' '}
              <input
                className="input"
                type="date"
                min={schoolYear.startDate}
                max={schoolYear.endDate}
                required
                disabled={savingSettings}
                value={firstWeekDate}
                onChange={(event) => setFirstWeekDate(event.target.value)}
              />
            </label>
            {termStartDates.map((date, index) => (
              <div className="year-plan-term" key={index}>
                <label>
                  Term {index + 2} start{' '}
                  <input
                    className="input"
                    type="date"
                    min={schoolYear.startDate}
                    max={schoolYear.endDate}
                    required
                    disabled={savingSettings}
                    value={date}
                    onChange={(event) =>
                      setTermStartDates((current) =>
                        current.map((value, i) => (i === index ? event.target.value : value))
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  className="secondary"
                  disabled={savingSettings}
                  aria-label={`Remove term ${index + 2} start`}
                  onClick={() => {
                    setSettingsSaved(false);
                    setTermStartDates((current) => current.filter((_, i) => i !== index));
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
            <div className="year-plan-week-settings-actions">
              <button
                type="button"
                className="secondary"
                disabled={savingSettings || termStartDates.length >= 20}
                onClick={() => {
                  setSettingsSaved(false);
                  setTermStartDates((current) => [...current, '']);
                }}
              >
                Add term start
              </button>
              <button type="submit" disabled={!validSettings || savingSettings}>
                {savingSettings ? 'Saving…' : 'Save week settings'}
              </button>
            </div>
            {!validSettings ? (
              <p>
                Choose dates within the school year. Term starts must be in different weeks after
                week 1.
              </p>
            ) : null}
            {settingsError ? <p role="alert">{settingsError}</p> : null}
            {settingsSaved ? <p role="status">Week settings saved.</p> : null}
          </form>
        ) : null}
      </details>
      {!section ? (
        <p>Select a class group to see its scheduled meetings and lessons alongside the weeks.</p>
      ) : null}
      {section && !data && !error ? <p role="status">Loading class meetings…</p> : null}
      {error ? (
        <div className="notice warning" role="alert">
          <p>Could not load class meetings. The week dates are still shown.</p>
          <button type="button" onClick={() => setMeetingAttempt((value) => value + 1)}>
            Retry
          </button>
        </div>
      ) : null}
      {section && data && !meetings.length ? (
        <p>No scheduled meetings were found for this class group.</p>
      ) : null}
      <ol className="year-plan-week-list">
        {weeks.map((week, index) => {
          const nextMonday = weeks[index + 1]?.startDate;
          const items = meetings
            .map((meeting, meetingIndex) => ({ meeting, meetingIndex }))
            .filter(
              ({ meeting }) =>
                meeting.date >= week.startDate &&
                meeting.date >= schoolYear.startDate &&
                meeting.date <= schoolYear.endDate &&
                (!nextMonday || meeting.date < nextMonday)
            );
          return (
            <li key={week.startDate} className="year-plan-week">
              <h2>
                {weekSettings
                  ? (() => {
                      const number = weekNumber(
                        week.startDate,
                        weekSettings.firstWeekDate,
                        weekSettings.termStartDates
                      );
                      return number === null ? 'Before week 1' : `Week ${number}`;
                    })()
                  : 'Week dates'}{' '}
                <span>
                  {shortDate(week.startDate, true)} – {shortDate(week.endDate, true)}
                </span>
              </h2>
              {items.length ? (
                <ul>
                  {items.map(({ meeting, meetingIndex }) => (
                    <li key={`${meeting.date}-${meetingIndex}`}>
                      <strong>{shortDate(meeting.date, true)}</strong>
                      {lessonsByMeeting.get(meetingIndex)?.length ? (
                        lessonsByMeeting.get(meetingIndex)!.map((lesson) => (
                          <button
                            key={lesson.id}
                            type="button"
                            onClick={() => onOpenLesson(lesson.id)}
                          >
                            {lesson.title}
                          </button>
                        ))
                      ) : (
                        <span>No lesson planned</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : section && data ? (
                <p>No class meetings</p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
