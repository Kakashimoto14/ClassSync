// Pure Teacher helpers: labels, teaching-load figures and class timing. Imported by lazy Teacher
// chunks only, so none of it joins the main entry.
import { addDays, type CalendarOccurrence } from './calendar-model';
import { floorLabel } from './room-labels';
import { mondayOf } from './week-entries';
import { periodLabel, type WorkspacePeriod } from './workspace-context';

const DRAFT_SUFFIX = /\s*(?:[—–-]+\s*draft|\(\s*draft\s*\))\s*$/i;

/** Period text for a Teacher: the publication stage ("— Draft") is never shown to them. */
export function teacherPeriodLabel(period: WorkspacePeriod) {
  return periodLabel(period).replace(DRAFT_SUFFIX, '').trim();
}

/** `PRRC 304 · Floor 3`: the building is added only when the room name does not already carry it. */
export function roomBadge(room: { name: string; building?: string | null; floor?: string | null }) {
  const name = room.name.trim();
  const building = (room.building ?? '').trim();
  const carried = !building || name.toLowerCase().includes(building.toLowerCase());
  return [name, carried ? '' : building, floorLabel(room.floor)].filter(Boolean).join(' · ');
}

export const minutesBetween = (start: string, end: string) =>
  Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 60_000));

/** `12 hrs`, `7.5 hrs`, `1 hr`, `45 min`. */
export function hoursLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} ${hours === 1 ? 'hr' : 'hrs'}`;
}

export interface SubjectLoad {
  code: string;
  name: string;
  sections: string[];
  minutes: number;
  sessions: number;
}

export interface WeekLoad {
  /** Monday of the week the figures describe. */
  weekStart: string;
  minutes: number;
  sessions: number;
  sections: string[];
  subjects: SubjectLoad[];
  records: CalendarOccurrence[];
}

const sectionOrder = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/**
 * The week the load describes: the week of `date`, otherwise the nearest later week that has
 * classes, otherwise the latest earlier one. A weekend or a break never reads as zero load.
 */
export function representativeWeek(records: readonly CalendarOccurrence[], date: string) {
  const monday = mondayOf(date);
  const starts = [...new Set(records.map((item) => mondayOf(item.date)))].sort();
  return starts.includes(monday)
    ? monday
    : (starts.find((start) => start > monday) ?? starts[starts.length - 1] ?? monday);
}

/** Weekly hours, sessions and the subject/section breakdown. Sections come from every loaded class. */
export function weekLoad(records: readonly CalendarOccurrence[], date: string): WeekLoad {
  const weekStart = representativeWeek(records, date);
  const week = records.filter((item) => item.date >= weekStart && item.date < addDays(weekStart, 7));
  const bySubject = new Map<string, SubjectLoad>();
  for (const item of records) {
    const key = item.subject.code || item.subject.id;
    const row = bySubject.get(key) ?? {
      code: item.subject.code,
      name: item.subject.name,
      sections: [],
      minutes: 0,
      sessions: 0,
    };
    if (!row.sections.includes(item.section.name)) row.sections.push(item.section.name);
    bySubject.set(key, row);
  }
  for (const item of week) {
    const row = bySubject.get(item.subject.code || item.subject.id);
    if (!row) continue;
    row.minutes += minutesBetween(item.starts_at, item.ends_at);
    row.sessions += 1;
  }
  const subjects = [...bySubject.values()]
    .map((row) => ({ ...row, sections: row.sections.sort(sectionOrder) }))
    .sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
  return {
    weekStart,
    minutes: week.reduce((sum, item) => sum + minutesBetween(item.starts_at, item.ends_at), 0),
    sessions: week.length,
    sections: [...new Set(records.map((item) => item.section.name))].sort(sectionOrder),
    subjects,
    records: week,
  };
}

/** `BSIT 3A, 3B`: sections that share a program prefix are joined, others stay whole. */
export function sectionsLabel(sections: readonly string[]) {
  const groups = new Map<string, string[]>();
  for (const name of sections) {
    const match = /^(.*?)\s+(\d+[A-Za-z]*)$/.exec(name.trim());
    const key = match ? match[1] : name;
    groups.set(key, [...(groups.get(key) ?? []), match ? match[2] : '']);
  }
  return [...groups]
    .map(([prefix, rest]) => (rest.every(Boolean) ? `${prefix} ${rest.join(', ')}` : prefix))
    .join(' · ');
}

export interface TeachingDay {
  /** The class in progress, or the next one today. */
  spotlight?: CalendarOccurrence;
  inProgress: boolean;
  /** Later classes today after the spotlight, in order. */
  remaining: CalendarOccurrence[];
  today: CalendarOccurrence[];
  /** First teaching day after today, with all of its classes. */
  upcomingDate?: string;
  upcoming: CalendarOccurrence[];
}

const byStart = (a: CalendarOccurrence, b: CalendarOccurrence) =>
  Date.parse(a.starts_at) - Date.parse(b.starts_at);

export function teachingDay(
  records: readonly CalendarOccurrence[],
  today: string,
  now: number,
): TeachingDay {
  const sorted = [...records].sort(byStart);
  const todays = sorted.filter((item) => item.date === today);
  const live = todays.filter((item) => Date.parse(item.ends_at) > now);
  const spotlight = live[0];
  const upcomingDate = sorted.find((item) => item.date > today)?.date;
  return {
    spotlight,
    inProgress: !!spotlight && Date.parse(spotlight.starts_at) <= now,
    remaining: live.slice(1),
    today: todays,
    upcomingDate,
    upcoming: upcomingDate ? sorted.filter((item) => item.date === upcomingDate) : [],
  };
}

/** `In progress`, `Teaching next · in 25 min`, `Teaching next · in 2 hr 10 min`. */
export function startsInLabel(start: string, end: string, now: number) {
  if (Date.parse(start) <= now) return Date.parse(end) > now ? 'In progress' : 'Finished';
  const minutes = Math.max(1, Math.ceil((Date.parse(start) - now) / 60_000));
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `in ${hours} hr ${minutes % 60} min` : `in ${hours} hr`;
}
