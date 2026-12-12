import { formatTime12h } from './time-format';
import type { WeekEntry } from '../components/scheduling/WeekGrid';
import { provisionalCdmRooms } from '../data/cdm-room-inventory';
import { addDays, calendarDateLabel, type CalendarOccurrence } from './calendar-model';

// Published meetings carry room_type when emitted by the server; fall back to the provisional catalog.
const roomTypes = new Map(provisionalCdmRooms.map((room) => [room.id, room.room_type]));
export function resolveOccurrenceRoomType(room: CalendarOccurrence['room']): string {
  return room.room_type ?? roomTypes.get(room.id) ?? 'other';
}
export function roomTypeLabel(roomType: string | null | undefined): string {
  switch (roomType) {
    case 'computer_lab':
      return 'Computer lab';
    case 'science_lab':
      return 'Science lab';
    case 'athletic_space':
      return 'PE / Athletic';
    case 'lecture_classroom':
      return 'Lecture room';
    default:
      return 'Class';
  }
}
function roomKind(room: CalendarOccurrence['room']): Pick<WeekEntry, 'type' | 'typeLabel'> {
  const resolved = resolveOccurrenceRoomType(room);
  switch (resolved) {
    case 'computer_lab':
      return { type: 'computer_lab', typeLabel: 'Computer lab' };
    case 'science_lab':
      return { type: 'science_lab', typeLabel: 'Science lab' };
    case 'athletic_space':
      return { type: 'athletic', typeLabel: 'PE / Athletic' };
    case 'lecture_classroom':
      return { type: 'lecture', typeLabel: 'Lecture room' };
    default:
      return { type: 'other', typeLabel: 'Class' };
  }
}

const manilaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
function minuteOfDay(value: string) {
  const [hour, minute] = manilaClock.format(new Date(value)).split(':').map(Number);
  return hour * 60 + minute;
}

/** 0 = Monday. */
export const weekdayIndex = (date: string) => (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7;
export const mondayOf = (date: string) => addDays(date, -weekdayIndex(date));
export const weekDayLabels = (monday: string) =>
  Array.from({ length: 7 }, (_, day) => calendarDateLabel(addDays(monday, day)));

/** Only the occurrences of the week containing `date`. */
export function weekRecords<T extends CalendarOccurrence>(records: readonly T[], date: string) {
  const monday = mondayOf(date);
  return records.filter((item) => item.date >= monday && item.date < addDays(monday, 7));
}

export function occurrenceEntry(
  item: CalendarOccurrence,
  teacher: string,
  onOpen: () => void,
): WeekEntry {
  const start = minuteOfDay(item.starts_at);
  return {
    id: item.id,
    day: weekdayIndex(item.date),
    start,
    end: start + (Date.parse(item.ends_at) - Date.parse(item.starts_at)) / 60000,
    ...roomKind(item.room),
    title: item.subject.name,
    section: item.section.name,
    teacher,
    room: item.room.name,
    changed: item.changed,
    onOpen,
  };
}

/** 12-hour labels for Student views, matching their other times. */
export const clockLabel12 = formatTime12h;
