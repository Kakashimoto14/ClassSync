import { describe, expect, it } from 'vitest';
import type { CalendarOccurrence } from './calendar-model';
import {
  applyFilterToken,
  applyFilterTokens,
  buildActiveFilterChips,
  buildFilterCatalog,
  buildFilterSuggestions,
  EMPTY_SCHEDULE_FILTERS,
  filterSessions,
  formatPrintFilterSummary,
  matchesTimeFilter,
  normalizePublishedSessions,
  parseHumanTime,
  removeFilterChip,
} from './schedule-filter-model';

const occ = (
  id: string,
  date: string,
  start: string,
  end: string,
  subject: { code: string; name: string },
  section: { id: string; name: string; program_id: string; program_acronym: string },
  room: { id: string; name: string; building?: string; room_type?: string | null },
  teacher: { id: string; name: string },
): CalendarOccurrence => ({
  id,
  assignment_id: `a-${id}`,
  offering_id: `o-${id}`,
  date,
  starts_at: `${date}T${start}:00+08:00`,
  ends_at: `${date}T${end}:00+08:00`,
  changed: false,
  subject: { id: subject.code, code: subject.code, name: subject.name },
  section,
  teacher,
  room: {
    id: room.id,
    name: room.name,
    building: room.building ?? 'PRRC',
    floor: '3rd',
    room_type: room.room_type ?? null,
  },
});

const SAMPLE_OCCURRENCES: CalendarOccurrence[] = [
  occ(
    '1',
    '2026-11-30', // Mon
    '07:00',
    '10:00',
    { code: 'ITOPSYS', name: 'Operating Systems Lab' },
    { id: 'sec-3a', name: 'BSIT 3A', program_id: 'bsit', program_acronym: 'BSIT' },
    { id: 'room-302', name: 'PRRC 302', room_type: 'computer_lab' },
    { id: 't-noel', name: 'Noel Villanueva' },
  ),
  occ(
    '2',
    '2026-11-30', // Mon
    '13:00',
    '16:00',
    { code: 'ITNETW2', name: 'Networking 2' },
    { id: 'sec-3b', name: 'BSIT 3B', program_id: 'bsit', program_acronym: 'BSIT' },
    { id: 'room-304', name: 'PRRC 304', room_type: 'lecture_classroom' },
    { id: 't-liza', name: 'Liza Mendoza' },
  ),
  occ(
    '3',
    '2026-12-02', // Wed
    '17:30',
    '20:30',
    { code: 'PE1', name: 'Physical Fitness' },
    { id: 'sec-hrm1a', name: 'BSBA-HRM 1A', program_id: 'bsba-hrm', program_acronym: 'BSBA-HRM' },
    { id: 'room-gym', name: 'Covered Court', building: 'Campus', room_type: 'athletic_space' },
    { id: 't-ben', name: 'Benjamin Soria' },
  ),
  occ(
    '4',
    '2026-12-03', // Thu
    '08:00',
    '11:00',
    { code: 'ITDBSYS', name: 'Database Systems' },
    { id: 'sec-3a', name: 'BSIT 3A', program_id: 'bsit', program_acronym: 'BSIT' },
    { id: 'room-302', name: 'PRRC 302', room_type: 'computer_lab' },
    { id: 't-noel', name: 'Noel Villanueva' },
  ),
];

const sessions = normalizePublishedSessions(SAMPLE_OCCURRENCES);
const catalog = buildFilterCatalog(sessions);

describe('parseHumanTime & overlap matching', () => {
  it('parses morning, afternoon, and evening bands in 12-hour AM/PM labels', () => {
    expect(parseHumanTime('morning')).toEqual({
      from: 420,
      to: 720,
      label: 'Morning (7:00 AM–12:00 PM)',
    });
    expect(parseHumanTime('afternoon')).toEqual({
      from: 720,
      to: 1020,
      label: 'Afternoon (12:00 PM–5:00 PM)',
    });
    expect(parseHumanTime('evening')).toEqual({
      from: 1020,
      to: 1260,
      label: 'Evening (5:00 PM–9:00 PM)',
    });
  });

  it('parses 12-hour, 24-hour, and range expressions without guessing bare digits', () => {
    expect(parseHumanTime('7am')).toEqual({ from: 420, to: 420, point: true, label: '7:00 AM' });
    expect(parseHumanTime('1:30 PM')).toEqual({ from: 810, to: 810, point: true, label: '1:30 PM' });
    expect(parseHumanTime('13:00')).toEqual({ from: 780, to: 780, point: true, label: '1:00 PM' });
    expect(parseHumanTime('7am-10am')).toEqual({
      from: 420,
      to: 600,
      label: '7:00 AM–10:00 AM',
    });
    expect(parseHumanTime('7-10am')).toEqual({
      from: 420,
      to: 600,
      label: '7:00 AM–10:00 AM',
    });
    expect(parseHumanTime('13:00-15:00')).toEqual({
      from: 780,
      to: 900,
      label: '1:00 PM–3:00 PM',
    });
    expect(parseHumanTime('3')).toBeNull();
  });

  it('matches a 7:00–10:00 AM lab against an 8:00 AM filter and overlapping ranges', () => {
    const lab = { start: 420, end: 600 }; // 7:00–10:00 AM
    expect(matchesTimeFilter(lab, parseHumanTime('8am'))).toBe(true);
    expect(matchesTimeFilter(lab, parseHumanTime('7:00 AM'))).toBe(true);
    expect(matchesTimeFilter(lab, parseHumanTime('9:30 AM'))).toBe(true);
    expect(matchesTimeFilter(lab, parseHumanTime('10:00 AM'))).toBe(false);
    expect(matchesTimeFilter(lab, parseHumanTime('morning'))).toBe(true);
    expect(matchesTimeFilter(lab, parseHumanTime('afternoon'))).toBe(false);
    expect(matchesTimeFilter(lab, parseHumanTime('9am-11am'))).toBe(true);
  });
});

describe('grouped type-ahead suggestions & ambiguous input protection', () => {
  it('returns multiple groups for ambiguous input like "3" with accurate live match counts', () => {
    const groups = buildFilterSuggestions('3', sessions, catalog, EMPTY_SCHEDULE_FILTERS);
    const groupIds = groups.map((g) => g.id);
    expect(groupIds).toContain('room');
    expect(groupIds).toContain('section');
    expect(groupIds).toContain('time');

    const room302 = groups.find((g) => g.id === 'room')?.items.find((i) => i.label === 'PRRC 302');
    expect(room302?.matchCount).toBe(2);

    const time3pm = groups.find((g) => g.id === 'time')?.items.find((i) => i.label === '3:00 PM');
    expect(time3pm?.matchCount).toBe(1); // 1:00–4:00 PM Networking 2 overlaps 3:00 PM
  });

  it('offers a combined filter suggestion when a multi-token query resolves unambiguously', () => {
    const groups = buildFilterSuggestions(
      'PRRC 302 mon morning',
      sessions,
      catalog,
      EMPTY_SCHEDULE_FILTERS,
    );
    expect(groups[0]?.id).toBe('combo');
    expect(groups[0]?.items[0]?.tokens.map((t) => t.facet)).toEqual(['room', 'day', 'time']);
    expect(groups[0]?.items[0]?.matchCount).toBe(1);
  });

  it('updates live counts in context of other active filters while allowing multi-select in the same facet', () => {
    const mondayOnly = applyFilterToken(EMPTY_SCHEDULE_FILTERS, {
      facet: 'day',
      value: '0',
      label: 'Monday',
    });
    const groups = buildFilterSuggestions('PRRC', sessions, catalog, mondayOnly);
    const roomItems = groups.find((g) => g.id === 'room')?.items ?? [];
    expect(roomItems.find((i) => i.label === 'PRRC 302')?.matchCount).toBe(1);
    expect(roomItems.find((i) => i.label === 'PRRC 304')?.matchCount).toBe(1);

    // Selecting PRRC 302 should still report 1 class for PRRC 304 so multi-select works clearly.
    const withRoom302 = applyFilterToken(mondayOnly, {
      facet: 'room',
      value: 'room-302',
      label: 'PRRC 302',
    });
    const nextGroups = buildFilterSuggestions('PRRC 304', sessions, catalog, withRoom302);
    expect(nextGroups.find((g) => g.id === 'room')?.items[0]?.matchCount).toBe(1);
  });
});

describe('multi-variable filtering, chips & print heading summary', () => {
  it('filters across room, roomType, program, teacher, section, subject, day, and time', () => {
    const filtered = filterSessions(
      sessions,
      applyFilterTokens(EMPTY_SCHEDULE_FILTERS, [
        { facet: 'roomType', value: 'computer_lab', label: 'Computer lab' },
        { facet: 'time', value: 'at:480:480', label: '8:00 AM', time: parseHumanTime('8am')! },
      ]),
    );
    expect(filtered.map((s) => s.id)).toEqual(['1', '4']);

    const chips = buildActiveFilterChips(
      { ...EMPTY_SCHEDULE_FILTERS, programs: ['bsit'], rooms: ['room-302'], days: [0] },
      catalog,
    );
    expect(chips.map((c) => `${c.label}: ${c.displayValue}`)).toEqual([
      'Program: BSIT',
      'Room: PRRC 302',
      'Day: Monday',
    ]);

    const afterRemove = removeFilterChip(
      { ...EMPTY_SCHEDULE_FILTERS, programs: ['bsit'], rooms: ['room-302'] },
      'room',
      'room-302',
    );
    expect(afterRemove.rooms).toEqual([]);
    expect(afterRemove.programs).toEqual(['bsit']);
  });

  it('preserves server-supplied room_type on custom non-catalog rooms', () => {
    const custom = normalizePublishedSessions([
      occ(
        'custom-1',
        '2026-11-30',
        '09:00',
        '12:00',
        { code: 'CHEM1', name: 'General Chemistry' },
        { id: 'sec-sci1a', name: 'BSEd-SCI 1A', program_id: 'bsed-sci', program_acronym: 'BSEd-SCI' },
        { id: 'custom-admin-room-99', name: 'Annex SciLab 2', room_type: 'science_lab' },
        { id: 't-ana', name: 'Ana Cruz' },
      ),
    ]);
    expect(custom[0].roomType).toBe('science_lab');
    expect(custom[0].roomTypeLabel).toBe('Science lab');
  });

  it('formats print heading filter summary consistently', () => {
    expect(formatPrintFilterSummary(EMPTY_SCHEDULE_FILTERS, catalog)).toBe('All programs');
    expect(
      formatPrintFilterSummary(
        {
          ...EMPTY_SCHEDULE_FILTERS,
          programs: ['bsit'],
          rooms: ['room-302'],
          time: parseHumanTime('morning'),
        },
        catalog,
      ),
    ).toBe('Program BSIT · Room PRRC 302 · Time Morning (7:00 AM–12:00 PM)');
  });
});
