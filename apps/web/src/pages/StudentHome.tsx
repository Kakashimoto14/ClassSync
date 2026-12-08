import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BellRing,
  CalendarDays,
  CheckCircle2,
  DoorOpen,
  MapPin,
} from 'lucide-react';
import { ScheduleStatePanel } from '../components/workspace/ScheduleStatePanel';
import { useUniversitySession } from '../auth/university-session-context';
import { periodLabel } from '../lib/workspace-context';
import { floorLabel } from '../lib/room-labels';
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
import { AlertsHeader } from '../components/scheduling/AlertsHeader';
import {
  ReminderAlertsToggle,
  ReminderBanner,
  UpcomingRemindersCard,
} from '../components/scheduling/ClassReminders';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { useAppQueryClient } from '../lib/app-query';
import { appMode } from '../config/runtime-config';
import { ExportIcsButton } from '../components/scheduling/ExportIcsButton';
import { useToast } from '../components/workspace/Toast';

function countdownLabel(start: string, now: number) {
  const minutes = Math.max(1, Math.ceil((Date.parse(start) - now) / 60_000));
  if (minutes < 60) return `In ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `In ${hours} hr ${minutes % 60} min` : `In ${hours} hr`;
  const days = Math.round(hours / 24);
  return `In ${days} ${days === 1 ? 'day' : 'days'}`;
}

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
  const queryClient = useAppQueryClient();
  const university = useUniversitySession();
  const studentNumber =
    university.state.status === 'authorized' ? university.state.membership.student_id : undefined;
  const unassigned = w.unassigned ?? [];
  const currentTerm = w.periods.find((p) => p.id === w.context.period);
  const checkedTerm = currentTerm
    ? periodLabel(currentTerm)
    : unassigned[0]?.academic_year
      ? `AY ${unassigned[0].academic_year} · ${unassigned[0].semester === 'first' ? '1st' : '2nd'} Semester`
      : '';
  const [selected, setSelected] = useState<CalendarOccurrence | null>(null);
  const [roomQuery, setRoomQuery] = useState('');
  const [range, setRange] = useState<'today' | 'week'>('today');
  const [actionToast, actionToaster] = useToast(5000);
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
  const nextDay = records.find((item) => item.date > w.date)?.date;
  const thisWeek = weekRecords(records, w.date);
  const weekMinutes = thisWeek.reduce(
    (total, item) => total + (Date.parse(item.ends_at) - Date.parse(item.starts_at)) / 60_000,
    0,
  );
  const summary = {
    weekClasses: thisWeek.length,
    weekHours: `${Math.round((weekMinutes / 60) * 10) / 10} hrs`,
    subjects: new Set(records.map((item) => item.subject.code || item.subject.name)).size,
    sections: [...new Set(records.map((item) => item.section.name).filter(Boolean))].sort(),
  };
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
      <section
        className="student-home alerts-page"
        data-published-version={w.data?.version ?? ''}
      >
        <AlertsHeader
          title="Alerts & Reminders"
          pill={termLabel(w.data?.calendar)}
          onRefresh={() => {
            w.retry();
            void queryClient.invalidateQueries({ queryKey: ['alerts'] });
          }}
          refreshing={w.loading && !!w.data}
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
        <UpcomingRemindersCard role="student" />
        <ReminderAlertsToggle role="student" />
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
      {w.error ? (
        <ScheduleStatePanel
          state={{ kind: 'error', status: w.errorStatus, message: w.error }}
          onRetry={w.retry}
          actions={
            <Link className="button button--secondary" to={roomsPath}>
              Browse rooms
            </Link>
          }
        />
      ) : w.loading && !w.data ? (
        <div className="student-panel student-loading" aria-busy="true">
          <WakingNotice show={w.status === 'waking'} pending={w.status === 'loading_initial'} />
          <ClassSyncSkeleton layout="kpis" label="Loading your timetable" />
          <div />
          <div />
          <div />
        </div>
      ) : !w.data || w.data.status === 'not-published' ? (
        <ScheduleStatePanel
          state={
            !w.periods.length && unassigned.length
              ? {
                  kind: 'not-assigned',
                  terms: unassigned.map((t) =>
                    t.academic_year ? `AY ${t.academic_year} · ${t.semester === 'first' ? '1st' : '2nd'} Semester` : 'a published term',
                  ),
                }
              : { kind: 'unpublished' }
          }
          studentNumber={studentNumber}
          term={checkedTerm}
          onRetry={w.retry}
          actions={
            <>
              <Link className="button button--secondary" to={roomsPath}>
                Browse rooms
              </Link>
              {w.periods.length > 1 && (
                <Link className="button button--secondary" to={`${schedulePath}`}>
                  Switch term
                </Link>
              )}
            </>
          }
        />
      ) : alerts ? (
        <section className="student-panel student-alerts-panel">
          <CalendarDays className="student-alert-symbol" size={28} aria-hidden="true" />
          <h2>Changes to your classes</h2>
          {changes.length ? (
            changes.map(session)
          ) : (
            <EmptyStateCard icon={CheckCircle2} title="All caught up" detail="No schedule changes." />
          )}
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
                  {[room.building, floorLabel(room.floor)].filter(Boolean).join(' · ')}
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
        <>
          <ReminderBanner role="student" />
            <UpNextHero
            status={next && Date.parse(next.starts_at) <= now ? 'In progress' : 'Next class'}
            next={
              next && {
                time: timeRange(next.starts_at, next.ends_at),
                date: `${next.date === addDays(w.date, 1) ? 'Tomorrow · ' : ''}${calendarDateLabel(next.date)}`,
                code: next.subject.code,
                title: next.subject.name,
                room: next.room.name,
                place: [next.room.building, floorLabel(next.room.floor)].filter(Boolean).join(' · '),
                context: `${next.teacher.name} · ${next.section.name}`,
                countdown: Date.parse(next.starts_at) <= now ? undefined : countdownLabel(next.starts_at, now),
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
                    <>
                      <ExportIcsButton records={w.records} role="student" view="day" date={w.date} onResult={actionToast} />
                      <ExportIcsButton records={w.records} role="student" view="week" date={w.date} onResult={actionToast} />
                    </>
                  )}
                </>
              )
            }
          />
          {records.length > 0 && (
            <dl className="student-semester" aria-label="My semester summary">
              <div>
                <dt>Classes this week</dt>
                <dd data-numeric="">{summary.weekClasses}</dd>
              </div>
              <div>
                <dt>Weekly class hours</dt>
                <dd data-numeric="">{summary.weekHours}</dd>
              </div>
              <div>
                <dt>Subjects</dt>
                <dd data-numeric="">{summary.subjects}</dd>
              </div>
              {summary.sections.length > 0 && (
                <div>
                  <dt>{summary.sections.length === 1 ? 'Section' : 'Sections'}</dt>
                  <dd>{summary.sections.join(', ')}</dd>
                </div>
              )}
            </dl>
          )}
        <div className={`student-home-grid ${range === 'week' ? 'is-week' : ''}`}>
          <div className="student-home-primary">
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
                ) : nextDay ? (
                  <>
                    <p className="student-free-note">
                      <CalendarDays size={16} aria-hidden="true" /> No classes today
                    </p>
                    <h3 className="student-next-day">
                      Next class day · <span data-numeric="">{calendarDateLabel(nextDay)}</span>
                    </h3>
                    {records.filter((item) => item.date === nextDay).map(session)}
                  </>
                ) : (
                  <EmptyStateCard
                    icon={CalendarDays}
                    title="No classes today"
                    detail="Choose Week to see what is ahead."
                  />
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
                  <EmptyStateCard icon={CalendarDays} title="No classes this week" />
                )}
              </section>
            )}
          </div>
          <aside className="student-home-secondary">
            <section className="student-panel student-summary" aria-labelledby="home-updates-heading">
              <h2 id="home-updates-heading">
                <BellRing size={18} aria-hidden="true" /> Schedule updates
              </h2>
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
                <EmptyStateCard icon={CheckCircle2} title="All caught up" detail="No schedule changes." />
              )}
            </section>
            <section className="student-panel student-summary student-discovery">
              <h2>
                <DoorOpen size={18} aria-hidden="true" /> Find your room
              </h2>
              <Link className="text-action" to={roomsPath}>
                Browse rooms <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </section>
          </aside>
        </div>
        </>
      )}
      {detailsDialog}
      {actionToaster}
    </section>
  );
}
