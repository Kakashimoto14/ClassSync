import { describe, expect, it } from 'vitest';
import type { CalendarOccurrence } from './calendar-model';
import { hoursLabel, roomBadge, sectionsLabel, startsInLabel, teacherPeriodLabel, teachingDay, weekLoad } from './teacher-load';

const item = (
  id: string,
  date: string,
  from: string,
  to: string,
  code: string,
  section: string,
): CalendarOccurrence => ({
  id,
  assignment_id: id,
  offering_id: id,
  date,
  starts_at: `${date}T${from}:00+08:00`,
  ends_at: `${date}T${to}:00+08:00`,
  changed: false,
  subject: { id: code, code, name: code === 'ITINFOM' ? 'Information Management' : 'Gender and Society' },
  section: { id: section, name: section },
  teacher: { id: 't', name: 'Prof. Reyes' },
  room: { id: 'r', name: 'PRRC 304', building: 'PRRC', floor: 'Floor 3' },
});
const records = [
  item('a', '2026-12-07', '07:00', '10:00', 'ITINFOM', 'BSIT 3A'),
  item('b', '2026-12-07', '13:00', '14:30', 'GENSOC', 'BSIT 1B'),
  item('c', '2026-12-09', '07:00', '10:00', 'ITINFOM', 'BSIT 3B'),
];

describe('Teacher labels', () => {
  it('never shows the Draft stage of a period', () => {
    expect(teacherPeriodLabel({ id: 'p', title: 'AY 2026-2027 1st Semester — Draft' })).toBe('AY 2026-2027 1st Semester');
    expect(teacherPeriodLabel({ id: 'p', title: 'Term (Draft)' })).toBe('Term');
    expect(
      teacherPeriodLabel({
        id: 'p',
        title: 'AY 2026-2027 — Draft',
        calendar: { academic_year: '2026-2027', semester: 'first', effective_start: '', effective_end: '' },
      }),
    ).toBe('AY 2026-2027 · 1st Semester');
  });

  it('adds the building only when the room name does not already carry it', () => {
    expect(roomBadge({ name: 'PRRC 304', building: 'PRRC', floor: 'Floor 3' })).toBe('PRRC 304 · Floor 3');
    expect(roomBadge({ name: 'PRRC 304', building: 'PRRC', floor: '3' })).toBe('PRRC 304 · Floor 3');
    expect(roomBadge({ name: 'Room 12', building: 'Annex', floor: null })).toBe('Room 12 · Annex');
  });

  it('writes hours and sections the way a Teacher says them', () => {
    expect(hoursLabel(450)).toBe('7.5 hrs');
    expect(hoursLabel(60)).toBe('1 hr');
    expect(hoursLabel(45)).toBe('45 min');
    expect(sectionsLabel(['BSIT 3A', 'BSIT 3B'])).toBe('BSIT 3A, 3B');
    expect(sectionsLabel(['BSIT 1B', 'BSCS 2A'])).toBe('BSIT 1B · BSCS 2A');
  });
});

describe('Teaching load', () => {
  it('totals the week and groups sections by subject', () => {
    const load = weekLoad(records, '2026-12-08');
    expect(load).toMatchObject({ minutes: 450, sessions: 3, weekStart: '2026-12-07' });
    expect(load.sections).toEqual(['BSIT 1B', 'BSIT 3A', 'BSIT 3B']);
    expect(load.subjects[0]).toMatchObject({ code: 'ITINFOM', minutes: 360, sections: ['BSIT 3A', 'BSIT 3B'] });
  });

  it('uses the next teaching week when the chosen week is empty', () => {
    expect(weekLoad(records, '2026-12-05').weekStart).toBe('2026-12-07');
    expect(weekLoad(records, '2026-12-20').weekStart).toBe('2026-12-07');
  });
});

describe('Teaching day', () => {
  const at = (iso: string) => Date.parse(iso);
  it('puts the class in progress first and lists the rest', () => {
    const day = teachingDay(records, '2026-12-07', at('2026-12-07T08:00:00+08:00'));
    expect(day.spotlight?.id).toBe('a');
    expect(day.inProgress).toBe(true);
    expect(day.remaining.map((o) => o.id)).toEqual(['b']);
    expect(day.upcomingDate).toBe('2026-12-09');
  });

  it('previews the next teaching day once today is over', () => {
    const day = teachingDay(records, '2026-12-07', at('2026-12-07T16:00:00+08:00'));
    expect(day.spotlight).toBeUndefined();
    expect(day.today).toHaveLength(2);
    expect(day.upcoming.map((o) => o.id)).toEqual(['c']);
  });

  it('counts down to the next start', () => {
    expect(startsInLabel(records[1].starts_at, records[1].ends_at, at('2026-12-07T12:35:00+08:00'))).toBe('in 25 min');
    expect(startsInLabel(records[1].starts_at, records[1].ends_at, at('2026-12-07T10:50:00+08:00'))).toBe('in 2 hr 10 min');
    expect(startsInLabel(records[0].starts_at, records[0].ends_at, at('2026-12-07T08:00:00+08:00'))).toBe('In progress');
  });
});
