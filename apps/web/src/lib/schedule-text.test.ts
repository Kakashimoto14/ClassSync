import { describe, expect, it } from 'vitest';
import { weekText } from './schedule-text';
import type { CalendarOccurrence } from './calendar-model';

const item = (id: string, date: string, start: string, end: string): CalendarOccurrence => ({
  id, assignment_id: id, offering_id: id, date, changed: false,
  starts_at: `${date}T${start}:00+08:00`, ends_at: `${date}T${end}:00+08:00`,
  subject: { id: 's', code: 'IT 301', name: 'Systems Analysis' },
  section: { id: 'bsit-3a', name: 'BSIT 3A' },
  teacher: { id: 't', name: 'Ramon Dela Cruz' },
  room: { id: 'r', name: 'Room 204', building: 'Main', floor: '2' },
});

describe('weekText', () => {
  it('lists only the classes of that Monday-to-Sunday week, grouped by day, in time order', () => {
    const { text, count } = weekText(
      [
        item('b', '2026-12-09', '13:00', '14:30'),
        item('a', '2026-12-09', '07:30', '09:00'),
        item('c', '2026-12-07', '10:00', '11:30'),
        item('outside', '2026-12-14', '10:00', '11:30'),
      ],
      '2026-12-10',
    );
    expect(count).toBe(3);
    const lines = text.split('\n');
    expect(lines[0]).toMatch(/^My classes · week of /);
    expect(text).not.toContain('outside');
    const classes = lines.filter((line) => line.includes('IT 301'));
    expect(classes).toHaveLength(3);
    expect(classes[0]).toContain('Room 204, Main');
    expect(classes[0]).toContain('Ramon Dela Cruz');
    // Monday's class comes first, then Wednesday's in start order.
    expect(text.indexOf('10:00')).toBeLessThan(text.indexOf('7:30'));
  });

  it('reports an empty week as zero classes', () => {
    expect(weekText([], '2026-12-10').count).toBe(0);
  });
});
