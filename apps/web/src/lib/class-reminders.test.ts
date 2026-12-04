import { describe, expect, it } from 'vitest';
import type { CalendarOccurrence } from './calendar-model';
import { minutesLabel, soonestWithin, upcomingReminders } from './class-reminders';

const occurrence = (id: string, start: string, end: string): CalendarOccurrence => ({
  id,
  assignment_id: id,
  offering_id: id,
  date: start.slice(0, 10),
  starts_at: start,
  ends_at: end,
  changed: false,
  subject: { id, code: 'HCI', name: `Class ${id}` },
  section: { id: 's', name: 'BSIT 3A' },
  teacher: { id: 't', name: 'Prof. Reyes' },
  room: { id: 'r', name: 'PRRC 304', building: 'PRRC', floor: 'Floor 3' },
});

// 2026-03-02 08:00 in Manila (UTC+8).
const now = Date.parse('2026-03-02T08:00:00+08:00');
const records = [
  occurrence('late', '2026-03-02T14:30:00+08:00', '2026-03-02T16:00:00+08:00'),
  occurrence('soon', '2026-03-02T08:25:00+08:00', '2026-03-02T09:25:00+08:00'),
  occurrence('tomorrow', '2026-03-03T07:00:00+08:00', '2026-03-03T08:00:00+08:00'),
  occurrence('later', '2026-03-05T07:00:00+08:00', '2026-03-05T08:00:00+08:00'),
  occurrence('done', '2026-03-02T06:00:00+08:00', '2026-03-02T07:00:00+08:00'),
];

describe('class reminders', () => {
  it('lists only unfinished classes for today and tomorrow, earliest first', () => {
    const list = upcomingReminders(records, now);
    expect(list.map((entry) => entry.item.id)).toEqual(['soon', 'late', 'tomorrow']);
  });
  it('labels countdowns and clock times in 12-hour Manila time', () => {
    const labels = upcomingReminders(records, now).map((entry) => entry.label);
    expect(labels).toEqual(['Starting in 25 min', 'Today · 2:30 PM', 'Tomorrow · 7:00 AM']);
  });
  it('flags a class starting within 30 minutes and ignores tomorrow', () => {
    expect(soonestWithin(records, now)?.item.id).toBe('soon');
    expect(soonestWithin(records.filter((r) => r.id !== 'soon'), now)).toBeUndefined();
  });
  it('reports a class under way as in progress', () => {
    const list = upcomingReminders(records, Date.parse('2026-03-02T08:30:00+08:00'));
    expect(list[0].label).toBe('In progress');
    expect(list[0].urgent).toBe(false);
  });
  it('formats minutes', () => {
    expect(minutesLabel(25)).toBe('25 min');
    expect(minutesLabel(90)).toBe('1 hr 30 min');
  });
});
