/** One 12-hour clock for every workspace. Inputs and the API keep minutes or `HH:MM`. */
export function formatTime12h(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hour = Math.floor(total / 60) % 24;
  return `${hour % 12 || 12}:${String(total % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

export const formatTimeRange12h = (start: number, end: number) =>
  `${formatTime12h(start)}–${formatTime12h(end)}`;

/** Compact 12-hour range: omits repeated meridiem (`7:00–10:00 AM`, `11:00 AM–2:00 PM`). */
export function formatCompactTimeRange12h(start: number, end: number): string {
  const a = formatTime12h(start);
  const b = formatTime12h(end);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}

/** `HH:MM` (24-hour) to minutes after midnight; `null` when not a clock value. */
export function parseClock24(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** `07:30` or `7:30:00` as `7:30 AM`; anything else is returned unchanged. */
export function formatClock24As12h(value: string): string {
  const minutes = parseClock24(value);
  return minutes === null ? value : formatTime12h(minutes);
}

/** Machine value for `<input type="time">`; this is never shown as prose. */
export const clockValue24 = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Wall-clock part of a local ISO string (`2026-03-02T07:30:00`) as 12-hour text. */
export const isoTime12h = (value: string) => formatClock24As12h(value.slice(11, 16));
