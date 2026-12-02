import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CalendarDays, MapPin } from 'lucide-react';
import { MetricStrip } from '../components/workspace/MetricStrip';
import { UpNextHero } from '../components/scheduling/UpNextHero';
import { WeekGrid } from '../components/scheduling/WeekGrid';
import { clockLabel12, occurrenceEntry, weekDayLabels, weekRecords } from '../lib/week-entries';
import '../components/layout/page.css';
import { useScheduleWorkspace } from '../lib/use-schedule-workspace';
import { addDays, calendarDateLabel, type CalendarOccurrence } from '../lib/calendar-model';
import { ClassSessionDetails } from '../components/scheduling/ClassSessionDetails';
import { Button } from '../components/ui/Button';
import { schedulingSandboxEnabled } from '../lib/scheduling-api';
import { presentationEnabled } from '../lib/presentation-sample';
import {
  nextClass,
  studentOccurrence,
  studentTime,
  termLabel,
  timeRange,
} from '../lib/student-presentation';
import { StudentPageHeader } from '../components/ui/StudentPageHeader';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import './student-home.css';
import { WakingNotice } from '../components/loading/WakingNotice';
import { AlertsFeed } from '../components/scheduling/AlertsFeed';
import { appMode } from '../config/runtime-config';
import { ExportIcsButton } from '../components/scheduling/ExportIcsButton';

export function StudentHome({
  rooms = false,
  roomDetail = false,
  alerts = false,
}: {
  rooms?: boolean;
  roomDetail?: boolean;
  alerts?: boolean;
}) {
  const [params] = useSearchParams();
  const w = useScheduleWorkspace('student', !roomDetail);
  const [selected, setSelected] = useState<CalendarOccurrence | null>(null);
  const [roomQuery, setRoomQuery] = useState('');
  const [range, setRange] = useState<'today' | 'week'>('today');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const records = w.records
    .map(studentOccurrence)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const currentSelection = selected ? records.find((item) => item.id === selected.id) : undefined;
  const today = records.filter((item) => item.date === w.date);
  const next = nextClass(records, now);
  const weekStart = addDays(w.date, -((new Date(w.date + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const changes = records.filter((item) => item.changed);
  const knownRooms = [...new Map(records.map((item) => [item.room.id, item.room])).values()];
  const visibleRooms = roomDetail
    ? knownRooms.filter((room) => room.id === params.get('id'))
    : knownRooms.filter((room) =>
        `${room.name} ${room.building}`
          .toLocaleLowerCase()
          .includes(roomQuery.trim().toLocaleLowerCase()),
      );
  const source =
    w.context.mode === 'presentation'
      ? 'Sample schedule'
      : schedulingSandboxEnabled
        ? 'Sample schedule'
        : 'Current schedule';
  const roomsPath = source === 'Sample schedule' ? '/student/rooms?schedule=1' : '/student/rooms';
  const schedulePath = '/student/schedule?period=' + encodeURIComponent(w.context.period);
  function session(item: CalendarOccurrence) {
    return (
      <button
        className={`student-agenda-row ${item.id === next?.id ? 'is-current' : ''}`}
        key={item.id}
        onClick={() => setSelected(item)}
      >
        <span className="student-agenda-time">
          {studentTime(item.starts_at)}
          <small>{studentTime(item.ends_at)}</small>
        </span>
        <span>
          <strong>{item.subject.name}</strong>
          {item.id === next?.id && (
            <small className="student-current-note">
              {Date.parse(item.starts_at) <= now ? 'Ongoing' : 'Up next'}
            </small>
          )}
          <small>{item.room.name}</small>
          <small>{item.teacher.name}</small>
        </span>
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    );
  }
  const detailsDialog = currentSelection && !w.error && w.data && (
    <ClassSessionDetails
      session={currentSelection}
      role="student"
      sample={schedulingSandboxEnabled || w.context.mode !== 'published'}
      presentation={w.context.mode === 'presentation'}
      published={w.context.mode === 'published' && w.data.status !== 'not-published'}
      onClose={() => setSelected(null)}
    />
  );
  // University alerts stay readable even when no timetable can be shown.
  if (alerts && appMode === 'institutional')
    return (
      <section className="student-home" data-published-version={w.data?.version ?? ''}>
        <StudentPageHeader
          title="Schedule updates"
          context={calendarDateLabel(w.date)}
          term={termLabel(w.data?.calendar)}
          action={
            <Link className="button button--secondary" to={`${schedulePath}&date=${w.date}`}>
              View full schedule
            </Link>
          }
        />
        {w.error && (
          <div className="student-panel" role="alert">
            <p>
              {[401, 403].includes(w.errorStatus)
                ? 'Your schedule is not accessible, so class changes are not shown.'
                : 'Class changes are unavailable right now.'}
            </p>
            <Button onClick={w.retry}>Try again</Button>
          </div>
        )}
        <AlertsFeed
          role="student"
          changes={w.error ? [] : changes}
          scheduleReady={!w.error && !!w.data}
          action={(item) => (
            <button className="text-action" onClick={() => setSelected(item)}>
              Review class
            </button>
          )}
        />
        {detailsDialog}
      </section>
    );
  return (
    <section className="student-home" data-published-version={w.data?.version ?? ''}>
      <StudentPageHeader
        title={rooms ? 'Find your room' : alerts ? 'Schedule updates' : 'Your next class'}
        context={calendarDateLabel(w.date)}
        term={termLabel(w.data?.calendar)}
        action={
          <Link className="button button--secondary" to={`${schedulePath}&date=${w.date}`}>
            <CalendarDays size={18} aria-hidden="true" />
            View full schedule
          </Link>
        }
      />
      {schedulingSandboxEnabled && (
        <details className="student-sample-options">
          <summary>Sample options</summary>
          <p>Local synthetic data only.</p>
          {presentationEnabled && (
            <Button
              variant="secondary"
              onClick={() => w.change({ mode: 'presentation', identity: '', draft: '' })}
            >
              Open read-only presentation
            </Button>
          )}
          <Link className="button button--secondary" to="/student/schedule">
            Choose saved sample
          </Link>
        </details>
      )}
      {w.notice && (
        <p role="status" className="student-notice">
          {w.notice}
        </p>
      )}
      {!rooms && !alerts && !w.error && w.data && w.data.status !== 'not-published' && (
        <MetricStrip
          label="Your day at a glance"
          items={[
            { label: 'Classes today', value: today.length, hint: today.length ? 'On your timetable' : 'None scheduled' },
            {
              label: 'Next room',
              value: next ? next.room.name : '—',
              hint: next ? `${studentTime(next.starts_at)} · ${next.subject.code}` : 'No upcoming class',
            },
            {
              label: 'Schedule updates',
              value: changes.length,
              hint: changes.length ? 'Changed classes' : 'No changes',
              to: '/student/notifications',
              attention: changes.length > 0,
            },
          ]}
        />
      )}
      {w.error ? (
        <div className="student-panel" role="alert">
          <h2>
            {[401, 403].includes(w.errorStatus)
              ? 'Your schedule is not accessible'
              : 'Your timetable is unavailable'}
          </h2>
          <p>
            {[401, 403].includes(w.errorStatus)
              ? 'Your current account may not have an assigned schedule or active access. Check your university membership.'
              : 'We cannot reach your timetable right now. Try again in a moment.'}
          </p>
          <Button onClick={w.retry}>Try again</Button>
          <details>
            <summary>Request details</summary>
            <p>{w.error}</p>
          </details>
        </div>
      ) : w.loading && !w.data ? (
        <div className="student-panel student-loading" aria-busy="true">
          <WakingNotice show={w.status === 'waking'} />
          <ClassSyncSkeleton layout="kpis" label="Loading your timetable" />
          <div />
          <div />
          <div />
        </div>
      ) : !w.data || w.data.status === 'not-published' ? (
        <div className="student-panel">
          <CalendarDays aria-hidden="true" />
          <h2>No schedule available yet</h2>
          <p>
            Your schedule has not been shared for this term. If you expected classes, ask your
            university to check your enrollment and schedule access.
          </p>
          <Button variant="secondary" onClick={w.retry}>
            Check again
          </Button>
        </div>
      ) : alerts ? (
        <section className="student-panel student-alerts-panel">
          <CalendarDays className="student-alert-symbol" size={28} aria-hidden="true" />
          <h2>Changes to your classes</h2>
          {changes.length ? (
            changes.map(session)
          ) : (
            <p>No changes flagged in your current schedule.</p>
          )}
          <p className="muted">Approved room changes appear here as soon as they are published.</p>
          {source === 'Sample schedule' && (
            <Link to="/student/announcements">Sample announcements</Link>
          )}
        </section>
      ) : rooms ? (
        <>
          {!roomDetail && (
            <label className="student-room-search">
              Search rooms
              <input
                type="search"
                placeholder="Room name or building"
                value={roomQuery}
                onChange={(e) => setRoomQuery(e.target.value)}
              />
            </label>
          )}
          <p className="muted">Rooms in your schedule · Room details are provisional.</p>
          <div className={`student-room-grid ${roomDetail ? 'is-room-detail' : ''}`}>
            {visibleRooms.map((room) => (
              <article className="student-panel" key={room.id}>
                <MapPin aria-hidden="true" />
                <h2>{room.name}</h2>
                <p>
                  {room.building}
                  {room.floor ? ` · ${room.floor}` : ''}
                </p>
                {!roomDetail && (
                  <Link
                    className="text-action"
                    to={`/student/rooms/detail?id=${encodeURIComponent(room.id)}&date=${w.date}&schedule=1`}
                  >
                    Room details <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                )}
                {roomDetail && (
                  <>
                    <Link to={`${schedulePath}&date=${w.date}`}>Back to schedule</Link>
                    <section className="student-room-classes">
                      <h3>Classes in this room</h3>
                      {records.filter((item) => item.room.id === room.id && item.date === w.date)
                        .length ? (
                        records
                          .filter((item) => item.room.id === room.id && item.date === w.date)
                          .map(session)
                      ) : (
                        <p>No classes listed for this date.</p>
                      )}
                    </section>
                  </>
                )}
              </article>
            ))}
            {!visibleRooms.length && (
              <p>
                {roomDetail
                  ? 'This classroom is not in your available timetable for this date.'
                  : 'No classrooms in the selected timetable range.'}
              </p>
            )}
            {roomDetail && <Link to={roomsPath}>All your classrooms</Link>}
          </div>
        </>
      ) : (
        <div className={`student-home-grid ${range === 'week' ? 'is-week' : ''}`}>
          <div className="student-home-primary">
            <UpNextHero
              status={next && Date.parse(next.starts_at) <= now ? 'In progress' : 'Next class'}
              next={
                next && {
                  time: timeRange(next.starts_at, next.ends_at),
                  date: `${next.date === addDays(w.date, 1) ? 'Tomorrow · ' : ''}${calendarDateLabel(next.date)}`,
                  code: next.subject.code,
                  title: next.subject.name,
                  room: next.room.name,
                  place: `${next.room.building}${next.room.floor ? ` · ${next.room.floor}` : ''}`,
                  context: `${next.teacher.name} · ${next.section.name}`,
                  changed: next.changed,
                  onOpen: () => setSelected(next),
                }
              }
              emptyTitle="You're all caught up."
              emptyDetail="No upcoming classes in the loaded date range."
              actions={
                (next || w.context.mode === 'published') && (
                  <>
                    {next && (
                      <Link
                        className="button"
                        to={`/student/rooms/detail?id=${encodeURIComponent(next.room.id)}&date=${next.date}&schedule=1`}
                      >
                        Find room
                      </Link>
                    )}
                    {w.context.mode === 'published' && (
                      <ExportIcsButton
                        records={w.records}
                        role="student"
                        view={range === 'today' ? 'day' : 'week'}
                        date={w.date}
                      />
                    )}
                  </>
                )
              }
            />
            <div className="segmented student-range" role="group" aria-label="Schedule range">
              {(['today', 'week'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={range === value}
                  onClick={() => setRange(value)}
                >
                  {value === 'today' ? 'Today' : 'Week'}
                </button>
              ))}
            </div>
            {range === 'today' ? (
              <section className="student-panel">
                <div className="student-section-heading">
                  <h2>Today's classes</h2>
                  <span data-numeric="">
                    {today.length} {today.length === 1 ? 'class' : 'classes'}
                  </span>
                </div>
                {today.length ? (
                  today.map(session)
                ) : (
                  <p className="student-empty">
                    No classes today. Choose Week to see what is ahead.
                  </p>
                )}
              </section>
            ) : (
              <section className="student-week-section">
                <div className="student-section-heading">
                  <h2>This week</h2>
                  <Link to={`${schedulePath}&date=${w.date}`}>
                    View full schedule <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
                <nav className="student-week-strip" aria-label="This week's classes">
                  {days.map((day) => {
                    const count = records.filter((item) => item.date === day).length;
                    return (
                      <Link
                        key={day}
                        to={`${schedulePath}&date=${day}`}
                        aria-label={`${calendarDateLabel(day)}, ${count} classes`}
                        aria-current={day === w.date ? 'date' : undefined}
                        className={count ? '' : 'student-empty-day'}
                      >
                        <span>
                          {new Date(day + 'T00:00:00Z').toLocaleDateString('en', {
                            weekday: 'short',
                            timeZone: 'UTC',
                          })}
                        </span>
                        <strong>{Number(day.slice(-2))}</strong>
                        <small>
                          {count}
                          <span className="student-class-word">
                            {' '}
                            {count === 1 ? 'class' : 'classes'}
                          </span>
                        </small>
                      </Link>
                    );
                  })}
                </nav>
                <WeekGrid
                  label="Your week timetable"
                  entries={weekRecords(records, w.date).map((item) =>
                    occurrenceEntry(item, item.teacher.name, () => setSelected(item)),
                  )}
                  dayLabels={weekDayLabels(weekStart)}
                  clock={clockLabel12}
                />
                {!weekRecords(records, w.date).length && (
                  <p className="student-empty">No classes this week.</p>
                )}
              </section>
            )}
          </div>
          <aside className="student-home-secondary">
            <section className="student-panel">
              <h2>Schedule updates</h2>
              {changes.length ? (
                changes.map((item) => (
                  <div className="student-change" key={item.id}>
                    <strong>{item.subject.name} · Schedule changed</strong>
                    <p>
                      {calendarDateLabel(item.date)} · {item.room.name}
                    </p>
                    <button className="text-action" onClick={() => setSelected(item)}>
                      Review class
                    </button>
                  </div>
                ))
              ) : (
                <p>No changes flagged in your current schedule.</p>
              )}
            </section>
            <section className="student-panel student-discovery">
              <MapPin size={24} aria-hidden="true" />
              <h2>Find your room</h2>
              <p>Check room and building details before you head out.</p>
              <Link to={roomsPath}>
                Browse rooms <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <small>Room availability is not confirmed.</small>
            </section>
          </aside>
        </div>
      )}
      {detailsDialog}
    </section>
  );
}
