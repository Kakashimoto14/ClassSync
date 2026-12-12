/**
 * Deterministic client-side schedule filter engine and tokenized search parser.
 *
 * Shared by Admin Published Timetables and Admin Saved Draft / Generated Schedule views.
 * Runs 100% in memory against already-loaded schedule records: zero backend, Neon, or LLM calls,
 * and zero browser storage writes (NFR-06).
 */

import type {
  Assignment,
  GenerationInput,
} from '../../../../packages/shared-types/src/scheduling';
import { suppliedAcademicProgramCatalog } from '../data/academic-program-catalog';
import { type CalendarOccurrence } from './calendar-model';
import { facultyDisplayName } from './presentation-sample';
import { instituteCode, type InstituteCode } from './program-scope';
import { DAY_NAMES, sectionLabel, sessionType } from './scheduling-labels';
import { formatTime12h } from './time-format';
import { resolveOccurrenceRoomType, roomTypeLabel, weekdayIndex } from './week-entries';

export type FilterFacet =
  | 'room'
  | 'teacher'
  | 'section'
  | 'program'
  | 'subject'
  | 'roomType'
  | 'day'
  | 'time';

export interface TimeFilter {
  /** Start minute after midnight (0..1440), inclusive. `null` means open start (from 12:00 AM). */
  from: number | null;
  /** End minute after midnight (0..1440), exclusive for ranges; equals `from` when `point` is true. */
  to: number | null;
  /** True for a single clock point like `8:00 AM` or `1:30 PM` (matches sessions active at `from`). */
  point?: boolean;
  /** Human-readable 12-hour AM/PM label, e.g. `Morning (7:00 AM–12:00 PM)` or `8:00 AM`. */
  label: string;
}

export interface ScheduleFilterState {
  institute: InstituteCode | '';
  programs: string[];
  sections: string[];
  teachers: string[];
  rooms: string[];
  roomTypes: string[];
  subjects: string[];
  days: number[];
  time: TimeFilter | null;
}

export const EMPTY_SCHEDULE_FILTERS: ScheduleFilterState = {
  institute: '',
  programs: [],
  sections: [],
  teachers: [],
  rooms: [],
  roomTypes: [],
  subjects: [],
  days: [],
  time: null,
};

export interface FilterableSession {
  id: string;
  /** 0 = Monday through 6 = Sunday. */
  day: number;
  /** Minutes after midnight (Asia/Manila local time). */
  start: number;
  /** Minutes after midnight (Asia/Manila local time). */
  end: number;
  roomId: string;
  roomName: string;
  roomBuilding: string;
  roomType: string;
  roomTypeLabel: string;
  teacherId: string;
  teacherName: string;
  sectionId: string;
  sectionName: string;
  programId: string;
  programLabel: string;
  institute: InstituteCode | '';
  subjectId: string;
  subjectCode: string;
  subjectName: string;
}

export interface FacetOption {
  value: string;
  label: string;
  secondary?: string;
  searchText: string;
}

export interface ScheduleFilterCatalog {
  programs: FacetOption[];
  sections: FacetOption[];
  teachers: FacetOption[];
  rooms: FacetOption[];
  roomTypes: FacetOption[];
  subjects: FacetOption[];
  days: Array<{ value: number; label: string; short: string; aliases: string[] }>;
}

export interface FilterToken {
  facet: FilterFacet;
  /** Unique identifier within the facet (entity ID, day number as string, or serialized time key). */
  value: string;
  label: string;
  secondary?: string;
  time?: TimeFilter;
}

export interface SuggestionItem {
  id: string;
  /** One token, or multiple tokens when a multi-word query unambiguously resolves into a combo. */
  tokens: FilterToken[];
  facet: FilterFacet | 'combo';
  label: string;
  secondary?: string;
  matchCount: number;
  alreadyActive: boolean;
}

export interface SuggestionGroup {
  id: FilterFacet | 'combo';
  label: string;
  items: SuggestionItem[];
}

export interface ActiveFilterChip {
  key: string;
  facet: FilterFacet | 'institute';
  value: string;
  label: string;
  displayValue: string;
}

const CATALOG_PROGRAM_META = new Map(
  suppliedAcademicProgramCatalog.map((p) => [
    p.id.toLowerCase(),
    {
      acronym: p.acronym,
      name: p.name,
      institute: instituteCode(p.institute) ?? '',
    },
  ]),
);

const DAY_ALIASES: string[][] = [
  ['monday', 'mon', 'm'],
  ['tuesday', 'tue', 'tues'],
  ['wednesday', 'wed', 'weds'],
  ['thursday', 'thu', 'thur', 'thurs'],
  ['friday', 'fri'],
  ['saturday', 'sat'],
  ['sunday', 'sun'],
];

const ROOM_TYPE_ALIASES: Record<string, string[]> = {
  computer_lab: ['computer lab', 'comp lab', 'comlab', 'lab', 'laboratory', 'it lab'],
  science_lab: ['science lab', 'sci lab', 'lab', 'laboratory', 'chemistry', 'physics', 'biology'],
  athletic_space: ['pe', 'athletic', 'gym', 'court', 'sports', 'pahfit', 'rotc'],
  lecture_classroom: ['lecture', 'lecture room', 'classroom', 'regular'],
};

const TIME_PRESETS: Array<{
  keyword: string;
  aliases: string[];
  from: number;
  to: number;
  label: string;
}> = [
  {
    keyword: 'morning',
    aliases: ['morning', 'am', 'early'],
    from: 420,
    to: 720,
    label: 'Morning (7:00 AM–12:00 PM)',
  },
  {
    keyword: 'afternoon',
    aliases: ['afternoon', 'midday'],
    from: 720,
    to: 1020,
    label: 'Afternoon (12:00 PM–5:00 PM)',
  },
  {
    keyword: 'evening',
    aliases: ['evening', 'night', 'late'],
    from: 1020,
    to: 1260,
    label: 'Evening (5:00 PM–9:00 PM)',
  },
];

const manilaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function minuteOfDayFromIso(iso: string): number {
  const [hour, minute] = manilaClock.format(new Date(iso)).split(':').map(Number);
  return (hour % 24) * 60 + minute;
}

/** Normalize published `CalendarOccurrence` items into the shared filterable shape. */
export function normalizePublishedSessions(
  occurrences: readonly CalendarOccurrence[],
  sectionPrograms?: ReadonlyMap<string, string>,
): FilterableSession[] {
  return occurrences.map((item) => {
    const start = minuteOfDayFromIso(item.starts_at);
    const duration = Math.max(0, Math.round((Date.parse(item.ends_at) - Date.parse(item.starts_at)) / 60000));
    const end = start + duration;
    const rawProgramId = item.section.program_id ?? sectionPrograms?.get(item.section.id) ?? '';
    const meta = CATALOG_PROGRAM_META.get(rawProgramId.toLowerCase());
    const programLabel =
      item.section.program_acronym ?? meta?.acronym ?? (rawProgramId ? rawProgramId.toUpperCase() : '');
    const roomType = resolveOccurrenceRoomType(item.room);
    return {
      id: item.id,
      day: weekdayIndex(item.date),
      start,
      end,
      roomId: item.room.id,
      roomName: item.room.name,
      roomBuilding: item.room.building,
      roomType,
      roomTypeLabel: roomTypeLabel(roomType),
      teacherId: item.teacher.id,
      teacherName: facultyDisplayName(item.teacher.name),
      sectionId: item.section.id,
      sectionName: item.section.name,
      programId: rawProgramId,
      programLabel,
      institute: (meta?.institute as InstituteCode | '') ?? '',
      subjectId: item.subject.id,
      subjectCode: item.subject.code,
      subjectName: item.subject.name,
    };
  });
}

/** Normalize draft / generated `Assignment` items + `GenerationInput` into the shared filterable shape. */
export function normalizeDraftSessions(
  input: GenerationInput,
  assignments: readonly Assignment[],
): FilterableSession[] {
  const programs = new Map((input.programs ?? []).map((p) => [p.id, p]));
  const sections = new Map((input.sections ?? []).map((s) => [s.id, s]));
  const teachers = new Map((input.teachers ?? []).map((t) => [t.id, t]));
  const rooms = new Map((input.rooms ?? []).map((r) => [r.id, r]));
  const offerings = new Map((input.offerings ?? []).map((o) => [o.id, o]));

  return assignments.map((a) => {
    const offering = offerings.get(a.offering_id);
    const section = sections.get(a.section_id);
    const program = section ? programs.get(section.program_id) : undefined;
    const teacher = teachers.get(a.teacher_id);
    const room = rooms.get(a.room_id);
    const meta = section ? CATALOG_PROGRAM_META.get(section.program_id.toLowerCase()) : undefined;
    const rawRoomType = room?.room_type ?? offering?.required_room_type ?? null;
    const normalizedRoomType =
      rawRoomType ??
      (sessionType(offering).type === 'athletic'
        ? 'athletic_space'
        : sessionType(offering).type === 'lecture'
          ? 'lecture_classroom'
          : sessionType(offering).type);

    return {
      id: a.id,
      day: a.day,
      start: a.start,
      end: a.end,
      roomId: a.room_id,
      roomName: room?.name ?? 'Unknown room',
      roomBuilding: room?.building ?? '',
      roomType: normalizedRoomType,
      roomTypeLabel: roomTypeLabel(normalizedRoomType),
      teacherId: a.teacher_id,
      teacherName: teacher?.name ?? 'Unknown instructor',
      sectionId: a.section_id,
      sectionName: sectionLabel(section, input),
      programId: section?.program_id ?? '',
      programLabel: program?.acronym ?? meta?.acronym ?? section?.program_id?.toUpperCase() ?? '',
      institute: (instituteCode(program?.institute) ?? meta?.institute ?? '') as InstituteCode | '',
      subjectId: a.subject_id,
      subjectCode: offering?.subject_code ?? '',
      subjectName: offering?.subject_name ?? 'Unknown subject',
    };
  });
}

/** Build deduplicated, sorted facet options from the active period's real sessions. */
export function buildFilterCatalog(sessions: readonly FilterableSession[]): ScheduleFilterCatalog {
  const programMap = new Map<string, FacetOption>();
  const sectionMap = new Map<string, FacetOption>();
  const teacherMap = new Map<string, FacetOption>();
  const roomMap = new Map<string, FacetOption>();
  const roomTypeMap = new Map<string, FacetOption>();
  const subjectMap = new Map<string, FacetOption>();
  const activeDays = new Set<number>();

  for (const s of sessions) {
    activeDays.add(s.day);
    if (s.programId && !programMap.has(s.programId)) {
      const meta = CATALOG_PROGRAM_META.get(s.programId.toLowerCase());
      programMap.set(s.programId, {
        value: s.programId,
        label: s.programLabel || s.programId.toUpperCase(),
        secondary: meta?.name,
        searchText: `${s.programId} ${s.programLabel} ${meta?.name ?? ''} ${s.institute}`.toLowerCase(),
      });
    }
    if (s.sectionId && !sectionMap.has(s.sectionId)) {
      sectionMap.set(s.sectionId, {
        value: s.sectionId,
        label: s.sectionName,
        secondary: s.programLabel || undefined,
        searchText: `${s.sectionName} ${s.programLabel}`.toLowerCase(),
      });
    }
    if (s.teacherId && !teacherMap.has(s.teacherId)) {
      teacherMap.set(s.teacherId, {
        value: s.teacherId,
        label: s.teacherName,
        searchText: s.teacherName.toLowerCase(),
      });
    }
    if (s.roomId && !roomMap.has(s.roomId)) {
      roomMap.set(s.roomId, {
        value: s.roomId,
        label: s.roomName,
        secondary: s.roomBuilding || undefined,
        searchText: `${s.roomName} ${s.roomBuilding} ${s.roomTypeLabel}`.toLowerCase(),
      });
    }
    if (s.roomType && !roomTypeMap.has(s.roomType)) {
      const aliases = ROOM_TYPE_ALIASES[s.roomType] ?? [];
      roomTypeMap.set(s.roomType, {
        value: s.roomType,
        label: s.roomTypeLabel,
        searchText: `${s.roomTypeLabel} ${s.roomType} ${aliases.join(' ')}`.toLowerCase(),
      });
    }
    if (s.subjectId && !subjectMap.has(s.subjectId)) {
      const label = s.subjectCode ? `${s.subjectCode} · ${s.subjectName}` : s.subjectName;
      subjectMap.set(s.subjectId, {
        value: s.subjectId,
        label,
        secondary: s.subjectCode ? s.subjectName : undefined,
        searchText: `${s.subjectCode} ${s.subjectName}`.toLowerCase(),
      });
    }
  }

  const byLabel = (a: FacetOption, b: FacetOption) => a.label.localeCompare(b.label, undefined, { numeric: true });

  // Include Mon–Sat always, plus Sunday when present in the period.
  const dayIndices = [0, 1, 2, 3, 4, 5, ...(activeDays.has(6) ? [6] : [])];

  return {
    programs: [...programMap.values()].sort(byLabel),
    sections: [...sectionMap.values()].sort(byLabel),
    teachers: [...teacherMap.values()].sort(byLabel),
    rooms: [...roomMap.values()].sort(byLabel),
    roomTypes: [...roomTypeMap.values()].sort(byLabel),
    subjects: [...subjectMap.values()].sort(byLabel),
    days: dayIndices.map((day) => ({
      value: day,
      label: DAY_NAMES[day],
      short: DAY_NAMES[day].slice(0, 3),
      aliases: DAY_ALIASES[day],
    })),
  };
}

/**
 * Time-range overlap matcher:
 * - Single clock point (`point: true`, e.g. `8:00 AM`): matches sessions running at that time
 *   (`session.start <= t && t < session.end`), so a `7:00–10:00 AM` lab matches `8:00 AM`.
 * - Range (`[from, to)`, e.g. `Morning 7:00 AM–12:00 PM` or `7:00 AM–10:00 AM`):
 *   half-open overlap (`session.start < to && from < session.end`).
 */
export function matchesTimeFilter(session: Pick<FilterableSession, 'start' | 'end'>, time: TimeFilter | null): boolean {
  if (!time) return true;
  if (time.point && time.from !== null) {
    return session.start <= time.from && time.from < session.end;
  }
  const from = time.from ?? 0;
  const to = time.to ?? 1440;
  if (from >= to) return false;
  return session.start < to && from < session.end;
}

export function matchesScheduleFilters(
  session: FilterableSession,
  state: ScheduleFilterState,
): boolean {
  if (state.institute && session.institute !== state.institute) return false;
  if (state.programs.length && !state.programs.includes(session.programId)) return false;
  if (state.sections.length && !state.sections.includes(session.sectionId)) return false;
  if (state.teachers.length && !state.teachers.includes(session.teacherId)) return false;
  if (state.rooms.length && !state.rooms.includes(session.roomId)) return false;
  if (state.roomTypes.length && !state.roomTypes.includes(session.roomType)) return false;
  if (state.subjects.length && !state.subjects.includes(session.subjectId)) return false;
  if (state.days.length && !state.days.includes(session.day)) return false;
  if (!matchesTimeFilter(session, state.time)) return false;
  return true;
}

export function filterSessions(
  sessions: readonly FilterableSession[],
  state: ScheduleFilterState,
): FilterableSession[] {
  if (!hasActiveFilters(state)) return [...sessions];
  return sessions.filter((s) => matchesScheduleFilters(s, state));
}

export function hasActiveFilters(state: ScheduleFilterState): boolean {
  return Boolean(
    state.institute ||
      state.programs.length ||
      state.sections.length ||
      state.teachers.length ||
      state.rooms.length ||
      state.roomTypes.length ||
      state.subjects.length ||
      state.days.length ||
      state.time,
  );
}

export function countActiveFilters(state: ScheduleFilterState): number {
  return (
    (state.institute ? 1 : 0) +
    state.programs.length +
    state.sections.length +
    state.teachers.length +
    state.rooms.length +
    state.roomTypes.length +
    state.subjects.length +
    state.days.length +
    (state.time ? 1 : 0)
  );
}

/**
 * Parse a single clock token into minutes after midnight.
 * Supports 12-hour (`7am`, `1:30 pm`, `12pm`, `12am`) and 24-hour (`13:00`, `07:30`, `7:30`).
 * Bare numbers like `3` or `8` without am/pm or `:mm` return `null` so ambiguous digits are not guessed.
 */
function parseClockPart(raw: string, fallbackMeridiem?: 'am' | 'pm'): { minutes: number; meridiem?: 'am' | 'pm' } | null {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '');
  // 12-hour with explicit am/pm: `7am`, `7:30am`, `12pm`, `1:30pm`
  const m12 = /^(\d{1,2})(?::(\d{2}))?(am|pm)$/.exec(cleaned);
  if (m12) {
    const hour = Number(m12[1]);
    const minute = m12[2] ? Number(m12[2]) : 0;
    const meridiem = m12[3] as 'am' | 'pm';
    if (hour < 1 || hour > 12 || minute > 59) return null;
    const h24 = meridiem === 'am' ? (hour === 12 ? 0 : hour) : hour === 12 ? 12 : hour + 12;
    return { minutes: h24 * 60 + minute, meridiem };
  }
  // 24-hour with colon: `13:00`, `07:30`, `8:00`
  const m24 = /^(\d{1,2}):(\d{2})$/.exec(cleaned);
  if (m24) {
    const hour = Number(m24[1]);
    const minute = Number(m24[2]);
    if (hour > 23 || minute > 59) return null;
    if (fallbackMeridiem && hour >= 1 && hour <= 12) {
      const h24 = fallbackMeridiem === 'am' ? (hour === 12 ? 0 : hour) : hour === 12 ? 12 : hour + 12;
      return { minutes: h24 * 60 + minute, meridiem: fallbackMeridiem };
    }
    return { minutes: hour * 60 + minute };
  }
  // Bare integer hour ONLY when inheriting meridiem in a range (e.g. `7-10am`)
  if (fallbackMeridiem) {
    const bare = /^(\d{1,2})$/.exec(cleaned);
    if (bare) {
      const hour = Number(bare[1]);
      if (hour < 1 || hour > 12) return null;
      const h24 = fallbackMeridiem === 'am' ? (hour === 12 ? 0 : hour) : hour === 12 ? 12 : hour + 12;
      return { minutes: h24 * 60, meridiem: fallbackMeridiem };
    }
  }
  return null;
}

export function formatTimeFilterLabel(from: number | null, to: number | null, point = false): string {
  if (point && from !== null) return formatTime12h(from);
  if (from !== null && to !== null) {
    const preset = TIME_PRESETS.find((p) => p.from === from && p.to === to);
    if (preset) return preset.label;
    return `${formatTime12h(from)}–${formatTime12h(to)}`;
  }
  if (from !== null) return `From ${formatTime12h(from)}`;
  if (to !== null) return `Until ${formatTime12h(to)}`;
  return '';
}

/**
 * Deterministic human time parser.
 * Recognizes:
 * - Named bands: `morning` (7:00 AM–12:00 PM), `afternoon` (12:00 PM–5:00 PM), `evening` (5:00 PM–9:00 PM)
 * - 12-hour clocks: `7am`, `1:30 PM`, `8:00 am`
 * - 24-hour clocks: `13:00`, `07:30`
 * - Time ranges: `7am-10am`, `7-10am`, `1:00 PM - 3:30 PM`, `13:00 to 15:00`
 */
export function parseHumanTime(input: string): TimeFilter | null {
  const q = input.trim().toLowerCase();
  if (!q) return null;

  // Named time bands (exact match on keyword or alias)
  for (const preset of TIME_PRESETS) {
    if (q === preset.keyword || (q.length >= 4 && preset.keyword.startsWith(q))) {
      return { from: preset.from, to: preset.to, label: preset.label };
    }
  }

  // Range syntax: `<start> - <end>`, `<start>–<end>`, `<start> to <end>`
  const rangeParts = q.split(/\s*(?:-|–|—|\bto\b)\s*/);
  if (rangeParts.length === 2 && rangeParts[0] && rangeParts[1]) {
    const right = parseClockPart(rangeParts[1]);
    if (right) {
      const left = parseClockPart(rangeParts[0], right.meridiem);
      if (left && left.minutes < right.minutes) {
        return {
          from: left.minutes,
          to: right.minutes,
          label: formatTimeFilterLabel(left.minutes, right.minutes, false),
        };
      }
    }
  }

  // Single clock value: `7am`, `1:30 PM`, `13:00`
  const single = parseClockPart(q);
  if (single) {
    return {
      from: single.minutes,
      to: single.minutes,
      point: true,
      label: formatTime12h(single.minutes),
    };
  }

  return null;
}

/**
 * Return candidate time suggestions for a typed query (including bare digits like `3` or `8`
 * offered explicitly as `3:00 PM` / `8:00 AM` inside the Time group without auto-guessing).
 */
function suggestTimeTokens(rawQuery: string): FilterToken[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const results: FilterToken[] = [];
  const seen = new Set<string>();
  const push = (tf: TimeFilter) => {
    const key = serializeTimeFilter(tf);
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ facet: 'time', value: key, label: tf.label, time: tf });
  };

  // Exact or prefix match on morning / afternoon / evening
  for (const preset of TIME_PRESETS) {
    if (preset.aliases.some((alias) => alias.startsWith(q) || q === alias)) {
      push({ from: preset.from, to: preset.to, label: preset.label });
    }
  }

  // Explicit range or clock value
  const parsed = parseHumanTime(q);
  if (parsed) push(parsed);

  // Bare hour digit (e.g. `3` or `8` or `10`) -> offer campus hours (7 AM–9 PM) as explicit choices
  if (/^\d{1,2}$/.test(q)) {
    const n = Number(q);
    if (n >= 7 && n <= 11) {
      push({ from: n * 60, to: n * 60, point: true, label: formatTime12h(n * 60) });
    }
    if (n === 12) {
      push({ from: 720, to: 720, point: true, label: formatTime12h(720) });
    }
    if (n >= 1 && n <= 9) {
      const pm = (n + 12) * 60;
      push({ from: pm, to: pm, point: true, label: formatTime12h(pm) });
    }
    if (n >= 13 && n <= 21) {
      push({ from: n * 60, to: n * 60, point: true, label: formatTime12h(n * 60) });
    }
  }

  return results;
}

export function serializeTimeFilter(time: TimeFilter): string {
  return `${time.point ? 'at' : 'range'}:${time.from ?? ''}:${time.to ?? ''}`;
}

export function isTokenActive(state: ScheduleFilterState, token: FilterToken): boolean {
  switch (token.facet) {
    case 'room':
      return state.rooms.includes(token.value);
    case 'teacher':
      return state.teachers.includes(token.value);
    case 'section':
      return state.sections.includes(token.value);
    case 'program':
      return state.programs.includes(token.value);
    case 'subject':
      return state.subjects.includes(token.value);
    case 'roomType':
      return state.roomTypes.includes(token.value);
    case 'day':
      return state.days.includes(Number(token.value));
    case 'time':
      return Boolean(state.time && serializeTimeFilter(state.time) === token.value);
  }
}

export function applyFilterToken(state: ScheduleFilterState, token: FilterToken): ScheduleFilterState {
  const addUnique = <T,>(list: T[], item: T) => (list.includes(item) ? list : [...list, item]);
  switch (token.facet) {
    case 'room':
      return { ...state, rooms: addUnique(state.rooms, token.value) };
    case 'teacher':
      return { ...state, teachers: addUnique(state.teachers, token.value) };
    case 'section':
      return { ...state, sections: addUnique(state.sections, token.value) };
    case 'program':
      return { ...state, programs: addUnique(state.programs, token.value) };
    case 'subject':
      return { ...state, subjects: addUnique(state.subjects, token.value) };
    case 'roomType':
      return { ...state, roomTypes: addUnique(state.roomTypes, token.value) };
    case 'day':
      return { ...state, days: addUnique(state.days, Number(token.value)).sort((a, b) => a - b) };
    case 'time':
      return { ...state, time: token.time ?? null };
  }
}

export function applyFilterTokens(
  state: ScheduleFilterState,
  tokens: readonly FilterToken[],
): ScheduleFilterState {
  return tokens.reduce((acc, token) => applyFilterToken(acc, token), state);
}

export function removeFilterChip(
  state: ScheduleFilterState,
  facet: FilterFacet | 'institute',
  value: string,
): ScheduleFilterState {
  switch (facet) {
    case 'institute':
      return { ...state, institute: '' };
    case 'room':
      return { ...state, rooms: state.rooms.filter((v) => v !== value) };
    case 'teacher':
      return { ...state, teachers: state.teachers.filter((v) => v !== value) };
    case 'section':
      return { ...state, sections: state.sections.filter((v) => v !== value) };
    case 'program':
      return { ...state, programs: state.programs.filter((v) => v !== value) };
    case 'subject':
      return { ...state, subjects: state.subjects.filter((v) => v !== value) };
    case 'roomType':
      return { ...state, roomTypes: state.roomTypes.filter((v) => v !== value) };
    case 'day':
      return { ...state, days: state.days.filter((v) => v !== Number(value)) };
    case 'time':
      return { ...state, time: null };
  }
}

/**
 * Count how many classes in the active scope match a candidate token.
 * Other active facets narrow the count, while the candidate's own facet is replaced by the candidate
 * so multi-selecting a second Room or Day shows its true class count instead of `0`.
 */
function countMatchesForToken(
  sessions: readonly FilterableSession[],
  state: ScheduleFilterState,
  token: FilterToken,
): number {
  const probe: ScheduleFilterState = { ...state };
  switch (token.facet) {
    case 'room':
      probe.rooms = [token.value];
      break;
    case 'teacher':
      probe.teachers = [token.value];
      break;
    case 'section':
      probe.sections = [token.value];
      break;
    case 'program':
      probe.programs = [token.value];
      break;
    case 'subject':
      probe.subjects = [token.value];
      break;
    case 'roomType':
      probe.roomTypes = [token.value];
      break;
    case 'day':
      probe.days = [Number(token.value)];
      break;
    case 'time':
      probe.time = token.time ?? null;
      break;
  }
  let count = 0;
  for (const session of sessions) {
    if (matchesScheduleFilters(session, probe)) count += 1;
  }
  return count;
}

/** Match words in a query against a search string (all words must appear). */
function matchesWords(haystack: string, words: readonly string[]): boolean {
  return words.every((w) => haystack.includes(w));
}

/**
 * Attempt to greedily resolve a multi-word query (e.g. `PRRC 302 mon morning` or `BSIT 3A afternoon`)
 * into a sequence of 2+ unambiguous tokens. Returns `null` if any segment is ambiguous or unmatched.
 */
function parseMultiTokenCombo(
  rawQuery: string,
  catalog: ScheduleFilterCatalog,
): FilterToken[] | null {
  const parts = rawQuery.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;

  const exactCandidates = (phrase: string): FilterToken[] => {
    const q = phrase.toLowerCase();
    const hits: FilterToken[] = [];
    const time = parseHumanTime(q);
    if (time) hits.push({ facet: 'time', value: serializeTimeFilter(time), label: time.label, time });
    for (const day of catalog.days) {
      if (day.aliases.includes(q)) {
        hits.push({ facet: 'day', value: String(day.value), label: day.label });
      }
    }
    const checkList = (facet: Exclude<FilterFacet, 'day' | 'time'>, options: FacetOption[]) => {
      for (const opt of options) {
        const normLabel = opt.label.toLowerCase();
        const codePart = facet === 'subject' ? opt.label.split(' · ')[0].toLowerCase() : '';
        if (normLabel === q || (codePart && codePart === q)) {
          hits.push({ facet, value: opt.value, label: opt.label, secondary: opt.secondary });
        }
      }
    };
    checkList('room', catalog.rooms);
    checkList('section', catalog.sections);
    checkList('program', catalog.programs);
    checkList('teacher', catalog.teachers);
    checkList('subject', catalog.subjects);
    for (const rt of catalog.roomTypes) {
      const aliases = ROOM_TYPE_ALIASES[rt.value] ?? [];
      if (rt.label.toLowerCase() === q || aliases.includes(q)) {
        hits.push({ facet: 'roomType', value: rt.value, label: rt.label });
      }
    }
    return hits;
  };

  const resolved: FilterToken[] = [];
  let cursor = 0;
  while (cursor < parts.length) {
    let matched: FilterToken | null = null;
    let matchedLen = 0;
    // Try longest phrase first (up to 4 words, e.g. `PRRC 302`, `BSIT 3A`, `Computer lab`)
    for (let len = Math.min(4, parts.length - cursor); len >= 1; len -= 1) {
      const phrase = parts.slice(cursor, cursor + len).join(' ');
      const candidates = exactCandidates(phrase);
      if (candidates.length === 1) {
        matched = candidates[0];
        matchedLen = len;
        break;
      }
    }
    if (!matched) return null;
    resolved.push(matched);
    cursor += matchedLen;
  }

  return resolved.length >= 2 ? resolved : null;
}

const GROUP_META: Array<{ facet: FilterFacet; label: string }> = [
  { facet: 'room', label: 'Rooms' },
  { facet: 'teacher', label: 'Teachers' },
  { facet: 'section', label: 'Sections' },
  { facet: 'program', label: 'Programs' },
  { facet: 'subject', label: 'Subjects' },
  { facet: 'roomType', label: 'Room types' },
  { facet: 'day', label: 'Days' },
  { facet: 'time', label: 'Time' },
];

const MAX_PER_GROUP = 6;

/**
 * Produce grouped type-ahead suggestions with live class counts.
 * Ambiguous input (e.g., `3`) returns all matching groups for explicit selection rather than guessing.
 */
export function buildFilterSuggestions(
  rawQuery: string,
  sessions: readonly FilterableSession[],
  catalog: ScheduleFilterCatalog,
  state: ScheduleFilterState,
): SuggestionGroup[] {
  const trimmed = rawQuery.trim();
  const q = trimmed.toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const groups: SuggestionGroup[] = [];

  if (!trimmed) {
    // Helpful default suggestions when the search input is focused and empty: Days & Time bands.
    const timeItems = TIME_PRESETS.map((preset): SuggestionItem => {
      const time: TimeFilter = { from: preset.from, to: preset.to, label: preset.label };
      const token: FilterToken = {
        facet: 'time',
        value: serializeTimeFilter(time),
        label: preset.label,
        time,
      };
      return {
        id: `time:${token.value}`,
        tokens: [token],
        facet: 'time',
        label: preset.label,
        matchCount: countMatchesForToken(sessions, state, token),
        alreadyActive: isTokenActive(state, token),
      };
    });
    const roomItems = catalog.rooms.slice(0, 4).map((opt): SuggestionItem => {
      const token: FilterToken = { facet: 'room', value: opt.value, label: opt.label, secondary: opt.secondary };
      return {
        id: `room:${opt.value}`,
        tokens: [token],
        facet: 'room',
        label: opt.label,
        secondary: opt.secondary,
        matchCount: countMatchesForToken(sessions, state, token),
        alreadyActive: isTokenActive(state, token),
      };
    });
    if (timeItems.length) groups.push({ id: 'time', label: 'Quick time ranges', items: timeItems });
    if (roomItems.length) groups.push({ id: 'room', label: 'Rooms', items: roomItems });
    return groups;
  }

  // Multi-token combo suggestion (e.g. `PRRC 302 mon morning`)
  const combo = parseMultiTokenCombo(trimmed, catalog);
  if (combo) {
    const nextState = applyFilterTokens(state, combo);
    const matchCount = filterSessions(sessions, nextState).length;
    groups.push({
      id: 'combo',
      label: 'Combined filter',
      items: [
        {
          id: `combo:${combo.map((t) => `${t.facet}=${t.value}`).join('+')}`,
          tokens: combo,
          facet: 'combo',
          label: combo.map((t) => t.label).join(' + '),
          matchCount,
          alreadyActive: combo.every((t) => isTokenActive(state, t)),
        },
      ],
    });
  }

  const facetOptions: Record<Exclude<FilterFacet, 'day' | 'time'>, FacetOption[]> = {
    room: catalog.rooms,
    teacher: catalog.teachers,
    section: catalog.sections,
    program: catalog.programs,
    subject: catalog.subjects,
    roomType: catalog.roomTypes,
  };

  for (const { facet, label } of GROUP_META) {
    let tokens: FilterToken[] = [];
    if (facet === 'day') {
      tokens = catalog.days
        .filter((day) => day.aliases.some((alias) => alias.startsWith(q) || day.label.toLowerCase().includes(q)))
        .map((day) => ({ facet: 'day', value: String(day.value), label: day.label }));
    } else if (facet === 'time') {
      tokens = suggestTimeTokens(trimmed);
    } else {
      tokens = facetOptions[facet]
        .filter((opt) => matchesWords(opt.searchText, words))
        .slice(0, MAX_PER_GROUP)
        .map((opt) => ({
          facet,
          value: opt.value,
          label: opt.label,
          secondary: opt.secondary,
        }));
    }

    if (!tokens.length) continue;

    const items: SuggestionItem[] = tokens.map((token) => ({
      id: `${token.facet}:${token.value}`,
      tokens: [token],
      facet: token.facet,
      label: token.label,
      secondary: token.secondary,
      matchCount: countMatchesForToken(sessions, state, token),
      alreadyActive: isTokenActive(state, token),
    }));

    // Sort matching items with active classes first, preserving alphabetical order within ties.
    items.sort((a, b) => Number(b.matchCount > 0) - Number(a.matchCount > 0));
    groups.push({ id: facet, label, items });
  }

  return groups;
}

const FACET_CHIP_LABELS: Record<FilterFacet | 'institute', string> = {
  institute: 'Institute',
  program: 'Program',
  section: 'Section',
  teacher: 'Teacher',
  room: 'Room',
  roomType: 'Room type',
  subject: 'Subject',
  day: 'Day',
  time: 'Time',
};

/** Flatten active filter state into removable chip descriptors shared by the bar and empty state. */
export function buildActiveFilterChips(
  state: ScheduleFilterState,
  catalog: ScheduleFilterCatalog,
): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  const labelOf = (list: FacetOption[], value: string) =>
    list.find((item) => item.value === value)?.label ?? value;

  if (state.institute) {
    chips.push({
      key: `institute:${state.institute}`,
      facet: 'institute',
      value: state.institute,
      label: FACET_CHIP_LABELS.institute,
      displayValue: state.institute,
    });
  }
  for (const value of state.programs) {
    chips.push({
      key: `program:${value}`,
      facet: 'program',
      value,
      label: FACET_CHIP_LABELS.program,
      displayValue: labelOf(catalog.programs, value) || value.toUpperCase(),
    });
  }
  for (const value of state.sections) {
    chips.push({
      key: `section:${value}`,
      facet: 'section',
      value,
      label: FACET_CHIP_LABELS.section,
      displayValue: labelOf(catalog.sections, value),
    });
  }
  for (const value of state.teachers) {
    chips.push({
      key: `teacher:${value}`,
      facet: 'teacher',
      value,
      label: FACET_CHIP_LABELS.teacher,
      displayValue: labelOf(catalog.teachers, value),
    });
  }
  for (const value of state.rooms) {
    chips.push({
      key: `room:${value}`,
      facet: 'room',
      value,
      label: FACET_CHIP_LABELS.room,
      displayValue: labelOf(catalog.rooms, value),
    });
  }
  for (const value of state.roomTypes) {
    chips.push({
      key: `roomType:${value}`,
      facet: 'roomType',
      value,
      label: FACET_CHIP_LABELS.roomType,
      displayValue: labelOf(catalog.roomTypes, value),
    });
  }
  for (const value of state.subjects) {
    chips.push({
      key: `subject:${value}`,
      facet: 'subject',
      value,
      label: FACET_CHIP_LABELS.subject,
      displayValue: labelOf(catalog.subjects, value),
    });
  }
  for (const day of state.days) {
    chips.push({
      key: `day:${day}`,
      facet: 'day',
      value: String(day),
      label: FACET_CHIP_LABELS.day,
      displayValue: DAY_NAMES[day] ?? String(day),
    });
  }
  if (state.time) {
    chips.push({
      key: `time:${serializeTimeFilter(state.time)}`,
      facet: 'time',
      value: serializeTimeFilter(state.time),
      label: FACET_CHIP_LABELS.time,
      displayValue: state.time.label,
    });
  }
  return chips;
}

/** Human-readable filter summary for the Admin print-only table heading. */
export function formatPrintFilterSummary(
  state: ScheduleFilterState,
  catalog: ScheduleFilterCatalog,
): string {
  const chips = buildActiveFilterChips(state, catalog);
  if (!chips.length) return 'All programs';
  return chips.map((chip) => `${chip.label} ${chip.displayValue}`).join(' · ');
}
