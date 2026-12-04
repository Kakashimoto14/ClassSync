import { useEffect, useRef, useState } from 'react';
import type { CalendarOccurrence } from './calendar-model';

/**
 * Class reminders are computed in memory from the signed-in person's already loaded published
 * timetable. Nothing here is written to storage except one on/off preference for this browser
 * tab session, and nothing is sent to a server.
 */
export const REMINDER_LEAD_MINUTES = 15;
export const BANNER_WINDOW_MINUTES = 30;

const manilaDay = (ms: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(ms));

const clock = (iso: string) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));

export interface ClassReminder {
  item: CalendarOccurrence;
  /** Whole minutes until the class starts; negative once it is under way. */
  minutes: number;
  day: 'today' | 'tomorrow';
  /** `Starting in 25 min`, `Today · 2:30 PM`, `Tomorrow · 7:00 AM`, `In progress`. */
  label: string;
  urgent: boolean;
}

export function minutesLabel(minutes: number) {
  if (minutes < 60) return `${Math.max(minutes, 1)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

/** Classes that have not ended yet, for today and tomorrow in Manila time, earliest first. */
export function upcomingReminders(records: CalendarOccurrence[], now: number): ClassReminder[] {
  const today = manilaDay(now);
  const tomorrow = manilaDay(now + 86_400_000);
  return records
    .filter((item) => Date.parse(item.ends_at) > now && [today, tomorrow].includes(manilaDay(Date.parse(item.starts_at))))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .map((item) => {
      const start = Date.parse(item.starts_at);
      const minutes = Math.ceil((start - now) / 60_000);
      const day = manilaDay(start) === today ? 'today' : 'tomorrow';
      const label =
        start <= now
          ? 'In progress'
          : day === 'today' && minutes <= BANNER_WINDOW_MINUTES
            ? `Starting in ${minutesLabel(minutes)}`
            : `${day === 'today' ? 'Today' : 'Tomorrow'} · ${clock(item.starts_at)}`;
      return { item, minutes, day, label, urgent: start > now && minutes <= BANNER_WINDOW_MINUTES } as ClassReminder;
    });
}

/** The class that starts within the next 30 minutes, if any. */
export function soonestWithin(records: CalendarOccurrence[], now: number) {
  return upcomingReminders(records, now).find((entry) => entry.urgent && entry.day === 'today');
}

/** A clock that re-renders every 30 seconds. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

const PREF_KEY = 'classsync.class-reminder-alerts';

export type AlertSupport = 'unsupported' | 'denied' | 'default' | 'granted';

export function alertSupport(): AlertSupport {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

const readPref = () => {
  try {
    return sessionStorage.getItem(PREF_KEY) === '1';
  } catch {
    return false;
  }
};

/** Browser alerts 15 minutes before class, only while this tab is open and permitted. */
export function useClassReminderAlerts(records: CalendarOccurrence[] | null) {
  const [enabled, setEnabled] = useState(readPref);
  const [support, setSupport] = useState<AlertSupport>(alertSupport);
  const fired = useRef(new Set<string>());
  const now = useNow();
  const active = enabled && support === 'granted';

  useEffect(() => {
    if (!active || !records) return;
    for (const entry of upcomingReminders(records, now)) {
      const key = entry.item.id + entry.item.starts_at;
      if (entry.minutes > REMINDER_LEAD_MINUTES || entry.minutes <= 0 || fired.current.has(key)) continue;
      fired.current.add(key);
      try {
        new Notification(`${entry.item.subject.name} in ${minutesLabel(entry.minutes)}`, {
          body: `${clock(entry.item.starts_at)} · ${entry.item.room.name}`,
          tag: key,
        });
      } catch {
        // A browser that refuses the alert still has the in-app banner.
      }
    }
  }, [active, records, now]);

  // Signing out unmounts the page; also drop what was already announced.
  useEffect(() => {
    const announced = fired.current;
    return () => announced.clear();
  }, []);

  async function turnOn() {
    let permission = alertSupport();
    if (permission === 'default') permission = await Notification.requestPermission();
    setSupport(permission);
    if (permission === 'granted') {
      setEnabled(true);
      try {
        sessionStorage.setItem(PREF_KEY, '1');
      } catch {
        // The choice then lasts until the page reloads.
      }
    }
  }
  function turnOff() {
    setEnabled(false);
    try {
      sessionStorage.removeItem(PREF_KEY);
    } catch {
      // Nothing was stored.
    }
  }
  return { enabled: active, support, turnOn, turnOff };
}
