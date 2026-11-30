/**
 * Room Utilization's "right now" strip, derived in the browser from the selected period's published
 * timetable and the recorded room restrictions. It reads existing endpoints only and senses nothing.
 */
import { useEffect, useState } from 'react';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { InlineError } from '../components/ui/InlineError';
import { listRestrictions, type SchedulingReport } from '../lib/admin-operations-api';
import { isDenied, useAppQuery, useAuthorityKey } from '../lib/app-query';
import { manilaToday, type CalendarData } from '../lib/calendar-model';
import {
  calendarKeyFor,
  calendarSearch,
  readTimetableCalendar,
} from '../lib/use-schedule-workspace';

type Restriction = Awaited<ReturnType<typeof listRestrictions>>['restrictions'][number];

const TICK_MS = 30_000;
const REFRESH_MS = 60_000;

/** Each schedulable room counts once: a restriction outranks a scheduled class. */
function countRooms(
  rooms: SchedulingReport['rooms'],
  occurrences: CalendarData['occurrences'],
  restrictions: Restriction[],
  now: number,
) {
  const current = (item: { starts_at: string; ends_at: string }) =>
    Date.parse(item.starts_at) <= now && now < Date.parse(item.ends_at);
  const restricted = new Set(
    restrictions
      .filter((item) => item.status === 'active' && current(item))
      .map((item) => item.room_id),
  );
  const occupied = new Set(occurrences.filter(current).map((item) => item.room.id));
  const count = { occupied: 0, available: 0, restricted: 0 };
  for (const { id } of rooms)
    count[restricted.has(id) ? 'restricted' : occupied.has(id) ? 'occupied' : 'available'] += 1;
  return count;
}

const asOf = (now: number) =>
  new Date(now).toLocaleString('en', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

export function LiveRoomStatus({ report }: { report: SchedulingReport }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const authority = useAuthorityKey();
  const today = manilaToday();
  const inTerm =
    !!report.basis &&
    today >= report.basis.effective_start &&
    today <= report.basis.effective_end;
  const live = !!report.published && inTerm;
  const period = report.period.id;
  const search = calendarSearch('administrator', '', today, today);
  const calendar = useAppQuery<CalendarData>({
    queryKey: calendarKeyFor(authority, 'published', 'administrator', period, search),
    queryFn: ({ signal }) => readTimetableCalendar('administrator', period, search, signal),
    enabled: live,
    staleTime: 0,
    refetchInterval: REFRESH_MS,
  });
  const restrictions = useAppQuery<Restriction[]>({
    queryKey: ['admin', authority, 'restrictions'],
    queryFn: () => listRestrictions().then((result) => result.restrictions),
    enabled: live,
    staleTime: 0,
    refetchInterval: REFRESH_MS,
  });

  const failure = calendar.error ?? restrictions.error;
  // A denial removes what was shown; any other failed refresh keeps it and says so.
  const ready =
    !!calendar.data && !!restrictions.data && !(failure && isDenied(failure));
  const unpublished = !report.published || calendar.data?.status === 'not-published';
  const counts =
    live && ready && !unpublished
      ? countRooms(report.rooms, calendar.data!.occurrences, restrictions.data!, now)
      : null;

  return (
    <section className="live-rooms" aria-labelledby="live-rooms-title">
      <h2 id="live-rooms-title">Live Campus Room Monitoring (Asia/Manila)</h2>
      {unpublished ? (
        <p className="muted">Live room status appears once this period’s timetable is published.</p>
      ) : !inTerm ? (
        <p className="muted">
          Today is outside this period’s term dates, so live room status is not shown.
        </p>
      ) : counts ? (
        <>
          <dl>
            {(['occupied', 'available', 'restricted'] as const).map((state) => (
              <div key={state} data-state={state}>
                <dt>{state[0].toUpperCase() + state.slice(1)}</dt>
                <dd>{counts[state]}</dd>
              </div>
            ))}
          </dl>
          <p className="muted">
            {failure ? 'Could not refresh just now; showing the last loaded data. ' : ''}
            As of {asOf(now)}, from this period’s published timetable and recorded restrictions.
            Operating hours are not checked, and no room is physically sensed.
          </p>
        </>
      ) : failure ? (
        <InlineError
          title="Couldn't check live room status"
          message={failure.message}
          onRetry={() => {
            void calendar.refetch();
            void restrictions.refetch();
          }}
        />
      ) : (
        <ClassSyncSkeleton layout="kpis" label="Checking rooms now" />
      )}
    </section>
  );
}
