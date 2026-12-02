export type CalendarWeek = {
  startDate: string;
  endDate: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

function isoDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Calendar weeks containing any part of the supplied date range, Monday through Friday. */
export function calendarWeeks(startDate: string, endDate: string): CalendarWeek[] {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (!start || !end || start > end) return [];
  const monday = start.getTime() - ((start.getUTCDay() + 6) % 7) * DAY_MS;
  const last = end.getTime() - ((end.getUTCDay() + 6) % 7) * DAY_MS;
  const weeks: CalendarWeek[] = [];
  for (let time = monday; time <= last; time += 7 * DAY_MS) {
    weeks.push({ startDate: isoDate(time), endDate: isoDate(time + 4 * DAY_MS) });
  }
  return weeks;
}

export function weekNumber(
  weekStart: string,
  firstWeekDate: string,
  termStartDates: string[]
): number | null {
  const first = calendarWeeks(firstWeekDate, firstWeekDate)[0]?.startDate;
  if (!first || weekStart < first) return null;
  const starts = termStartDates
    .map((date) => calendarWeeks(date, date)[0]?.startDate)
    .filter((date): date is string => Boolean(date && date > first && date <= weekStart));
  const start = [first, ...starts].sort().at(-1)!;
  const current = parseDate(weekStart);
  const origin = parseDate(start);
  return current && origin
    ? Math.floor((current.getTime() - origin.getTime()) / (7 * DAY_MS)) + 1
    : null;
}
