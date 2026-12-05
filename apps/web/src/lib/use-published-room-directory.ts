import { useEffect, useRef, useState } from 'react';
import { useUniversitySession } from '../auth/university-session-context';
import { addDays, manilaToday } from './calendar-model';
import { useFailure } from './failure';
import { institutionalRequest } from './institutional-api';
import { isDenied, useAppQuery, useAuthorityKey } from './app-query';
import type { UserRole } from '../types/ui';

export interface PublishedRoom {
  id: string;
  name: string;
  building: string;
  floor: string | null;
  location: string | null;
  room_type: string | null;
  capacity: number | null;
  equipment: string[];
}

export const publishedRoomsQuery = (
  authority: string,
  role: UserRole,
  period: string,
  version?: string | null,
) => ({
  queryKey: ['rooms', authority, role, period, version],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    institutionalRequest<{ version: string; rooms: PublishedRoom[] }>(
      `timetables/rooms/${encodeURIComponent(period)}`,
      { role, signal },
    ),
});

export function usePublishedRoomDirectory(role: UserRole, period: string, version?: string | null) {
  const { state } = useUniversitySession();
  const authority = useAuthorityKey();
  const scoped =
    state.status === 'authorized' && state.membership.role === role && !!period && !!version;
  const query = useAppQuery<{ version: string; rooms: PublishedRoom[] }>({
    ...publishedRoomsQuery(authority, role, period, version),
    enabled: scoped,
  });
  const value = scoped ? query.data : undefined;
  // A transient refresh failure keeps the listed rooms; a denial removes them.
  const failure = scoped && query.error && (!value || isDenied(query.error)) ? query.error : null;
  const changed = !failure && !!value && value.version !== version;
  const error = failure
    ? failure.message
    : changed
      ? 'The timetable changed. Refresh your schedule to load current rooms.'
      : '';
  return {
    rooms: !error && value ? value.rooms : [],
    error,
    loading: scoped && !value && !failure,
    available: !!value && !error,
    retry: () => {
      if (scoped) void query.refetch();
    },
  };
}

// ---------- Published occupancy for one slot, with "now" presets ----------
export type Occupancy = 'free' | 'occupied' | 'restricted';
export type SlotRoom = { id: string; name: string; building: string | null; floor: string | null; occupancy: Occupancy };
export type SlotPreset = 'now' | 'next90' | 'tomorrow';
export type SlotResult = {
  restrictions_checked: boolean;
  rooms: SlotRoom[];
  start: number;
  end: number;
  date: string;
  preset: SlotPreset | null;
};
export type Slot = { date: string; start: number; end: number; preset?: SlotPreset | null };

/** Class hours, 7:00 AM to 9:00 PM, in minutes after midnight. */
export const OPEN = 420;
export const CLOSE = 1260;
export const slotTimes = Array.from({ length: 29 }, (_, index) => OPEN + index * 30);

const manilaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
export function manilaMinutes(now = new Date()) {
  const [hour, minute] = manilaClock.format(now).split(':').map(Number);
  return hour * 60 + minute;
}

/** The slot a preset stands for, or null when it falls outside class hours. */
export function presetSlot(kind: SlotPreset, now = manilaMinutes(), today = manilaToday()): Slot | null {
  if (kind === 'tomorrow') return { date: addDays(today, 1), start: 480, end: 720, preset: kind };
  const start = kind === 'now' ? Math.floor(now / 30) * 30 : Math.ceil(now / 30) * 30;
  const slot = { date: today, start, end: start + (kind === 'now' ? 30 : 90), preset: kind };
  return slot.start < OPEN || slot.end > CLOSE ? null : slot;
}

/**
 * Checks published occupancy for a slot. On first ready it answers "what is free right now";
 * outside class hours it checks tomorrow morning instead, so the page never opens on blank counts.
 */
export function useRoomSlot(role: UserRole, period: string, ready: boolean) {
  const [result, setResult] = useState<SlotResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');
  const [error, setError] = useFailure();
  const auto = useRef('');
  const busyRef = useRef(false);

  async function check(slot: Slot) {
    if (busyRef.current || !period || slot.end <= slot.start) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setHint('');
    try {
      const search = new URLSearchParams({ date: slot.date, start: String(slot.start), end: String(slot.end) });
      const value = await institutionalRequest<Omit<SlotResult, 'date' | 'preset'>>(
        `timetables/rooms/${encodeURIComponent(period)}/slot?${search}`,
        { role, timeout: 20000 },
      );
      setResult({ ...value, rooms: value.rooms ?? [], start: slot.start, end: slot.end, date: slot.date, preset: slot.preset ?? null });
    } catch (failure) {
      setResult(null);
      setError(failure, 'Room availability is unavailable.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  function preset(kind: SlotPreset): Slot | null {
    const slot = presetSlot(kind);
    if (!slot) {
      setHint('Classes run 7:00 AM–9:00 PM. Pick a time in that window, or try Tomorrow morning.');
      return null;
    }
    void check(slot);
    return slot;
  }
  useEffect(() => {
    if (!ready || !period || auto.current === period) return;
    auto.current = period;
    void check(presetSlot('now') ?? presetSlot('tomorrow')!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, period]);

  const free = result?.rooms.filter((room) => room.occupancy === 'free').length ?? 0;
  return { result, busy, hint, error, check, preset, free, used: (result?.rooms.length ?? 0) - free };
}
