// Loaded on demand. Plain text of a week the viewer is already authorized to see.
import { exportRange } from './calendar-ics';
import { calendarDateLabel, type CalendarOccurrence } from './calendar-model';
import { timeRange } from './student-presentation';

/** One line per class, grouped by day, for pasting into a chat or note. */
export function weekText(records: readonly CalendarOccurrence[], date: string) {
  const [start, end] = exportRange('week', date);
  const week = records
    .filter((item) => item.date >= start && item.date <= end)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const lines = [`My classes · week of ${calendarDateLabel(start)}`];
  let day = '';
  for (const item of week) {
    if (item.date !== day) {
      day = item.date;
      lines.push('', calendarDateLabel(day));
    }
    const room = [item.room.name, item.room.building].filter(Boolean).join(', ');
    lines.push(
      `${timeRange(item.starts_at, item.ends_at)} · ${item.subject.code} ${item.subject.name} · ${room} · ${item.teacher.name}`,
    );
  }
  return { text: lines.join('\n'), count: week.length };
}
