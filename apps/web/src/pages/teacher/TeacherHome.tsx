import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  Clock,
  DoorOpen,
  Inbox,
  TriangleAlert,
} from 'lucide-react';
import { appMode } from '../../config/runtime-config';
import { ClassSessionDetails } from '../../components/scheduling/ClassSessionDetails';
import { ExportIcsButton } from '../../components/scheduling/ExportIcsButton';
import { ClassSyncSkeleton } from '../../components/loading/ClassSyncLoading';
import { EmptyStateCard } from '../../components/ui/EmptyStateCard';
import { StatusPill } from '../../components/workspace/StatusPill';
import { institutionalRequest } from '../../lib/institutional-api';
import { isDenied, useAppQuery, useAuthorityKey } from '../../lib/app-query';
import { calendarDateLabel, manilaTime, type CalendarOccurrence } from '../../lib/calendar-model';
import { listIssues, issueRoom, issueCategories, issueStatusLabel, type FacilityIssue } from '../../lib/facility-issues';
import { useClassReminderAlerts, useNow } from '../../lib/class-reminders';
import { sessionRoomPath, teacherClassPath } from '../../lib/session-room';
import { schedulingSandboxEnabled } from '../../lib/scheduling-api';
import { hoursLabel, startsInLabel, teacherPeriodLabel, teachingDay, weekLoad } from '../../lib/teacher-load';
import { useScheduleWorkspace } from '../../lib/use-schedule-workspace';
import type { ClassroomRequest } from '../ClassroomRequestsPage';
import { issueTone, requestLabel, requestTone } from './status';
import {
  ClassLine,
  Kpi,
  LoadGate,
  PeriodSelect,
  PrintableLoad,
  PrintLoadButton,
  RefreshButton,
  RoomPill,
  SampleTeacher,
  SubjectLoadList,
  TeacherHeader,
} from './parts';

type Feed = { id: string; when: string; title: string; detail: string; label: string; tone: Parameters<typeof StatusPill>[0]['tone']; to: string };

export function TeacherHome() {
  const w = useScheduleWorkspace('teacher', true);
  const { context, data, records, date, loading, error } = w;
  const now = useNow();
  const [selected, setSelected] = useState<CalendarOccurrence | null>(null);
  const authority = useAuthorityKey();
  const connected = appMode === 'institutional';
  const ready = !!data && data.status !== 'not-published' && !error;
  useClassReminderAlerts(ready ? records : null);

  const requestsQuery = useAppQuery<{ requests: ClassroomRequest[] }>({
    queryKey: ['teacher', authority, 'requests-all'],
    enabled: connected,
    staleTime: 0,
    queryFn: ({ signal }) =>
      institutionalRequest<{ requests: ClassroomRequest[] }>('timetables/requests', { role: 'teacher', signal }),
  });
  const issuesQuery = useAppQuery<{ issues: FacilityIssue[] }>({
    queryKey: ['teacher', authority, 'issues-all'],
    enabled: connected,
    staleTime: 0,
    queryFn: ({ signal }) => listIssues('teacher', signal),
  });
  const requests = requestsQuery.data?.requests ?? [];
  const issues = issuesQuery.data?.issues ?? [];
  const pendingRequests = requests.filter((item) => item.status === 'pending');
  const openIssues = issues.filter((item) => item.status === 'open' || item.status === 'in_progress');
  const feedReady = !!requestsQuery.data && !!issuesQuery.data;
  const feedFailed =
    (!!requestsQuery.error && (!requestsQuery.data || isDenied(requestsQuery.error))) ||
    (!!issuesQuery.error && (!issuesQuery.data || isDenied(issuesQuery.error)));
  const feed: Feed[] = [
    ...requests.map((item) => ({
      id: 'r' + item.id,
      when: item.updated_at ?? item.created_at ?? '',
      title: `${item.context.class.subject.code} · ${item.context.class.room.name} → ${item.context.proposed_room.name}`,
      detail: 'Room change request',
      label: requestLabel[item.status],
      tone: requestTone[item.status],
      to: `/teacher/change-requests/detail?id=${encodeURIComponent(item.id)}`,
    })),
    ...issues.map((item) => ({
      id: 'i' + item.id,
      when: item.updated_at ?? item.created_at,
      title: `${issueRoom(item.room_id)?.name ?? 'Room'} · ${issueCategories[item.category]}`,
      detail: 'Facility report',
      label: issueStatusLabel[item.status],
      tone: issueTone[item.status],
      to: '/teacher/report-issue',
    })),
  ]
    .sort((a, b) => b.when.localeCompare(a.when))
    .slice(0, 4);

  const day = teachingDay(records, date, now);
  const load = weekLoad(records, date);
  const todayCount = day.today.length;
  const classActions = !schedulingSandboxEnabled && context.mode === 'published' && !!context.period;
  const spot = day.spotlight;
  const teacherName = data?.teachers.find((t) => t.id === context.identity)?.name ?? data?.teachers[0]?.name ?? '';
  const period = w.periods.find((item) => item.id === context.period);
  const detail = selected ? records.find((item) => item.id === selected.id) : undefined;

  const classesHint = !todayCount
    ? 'No classes today'
    : day.spotlight
      ? `${day.inProgress ? 'Now until' : 'Next at'} ${manilaTime(day.inProgress ? day.spotlight.ends_at : day.spotlight.starts_at)}`
      : 'Done for today';

  return (
    <section className="tw-page tw-home" aria-busy={loading}>
      <TeacherHeader title="Your teaching day" eyebrow={<span data-numeric>{calendarDateLabel(date)}</span>}>
        <PeriodSelect
          periods={w.periods}
          value={context.period}
          onChange={(id) => w.change({ period: id, identity: '' })}
        />
        <SampleTeacher w={w} />
        <RefreshButton onClick={w.retry} busy={loading && !!data} />
      </TeacherHeader>
      <LoadGate w={w}>
        <>
          <ul className="tw-kpis" aria-label="Your teaching summary">
            <li>
              <Kpi icon={CalendarClock} label="Classes today" value={todayCount} hint={classesHint} />
            </li>
            <li>
              <Kpi
                icon={Clock}
                label="Weekly load"
                value={hoursLabel(load.minutes)}
                hint={`${load.sessions} ${load.sessions === 1 ? 'session' : 'sessions'} · ${load.sections.length} ${load.sections.length === 1 ? 'section' : 'sections'}`}
              />
            </li>
            <li>
              <Kpi
                icon={ClipboardList}
                label="Open requests & issues"
                value={feedReady ? pendingRequests.length + openIssues.length : '—'}
                hint={
                  connected
                    ? feedReady
                      ? `${pendingRequests.length} ${pendingRequests.length === 1 ? 'request' : 'requests'} · ${openIssues.length} ${openIssues.length === 1 ? 'issue' : 'issues'}`
                      : feedFailed
                        ? 'Unavailable'
                        : 'Loading…'
                    : 'Needs university sign-in'
                }
                to="/teacher/change-requests"
              />
            </li>
          </ul>
          <div className="tw-columns">
            <div className="tw-col">
              {spot && (
                <article className="tw-card tw-spotlight" aria-labelledby="spot-title">
                  <div className="tw-spotlight__status">
                    <span className={`tw-status${day.inProgress ? ' is-live' : ''}`}>
                      {day.inProgress
                        ? 'In progress'
                        : `Teaching next · ${startsInLabel(spot.starts_at, spot.ends_at, now)}`}
                    </span>
                    {spot.changed && <span className="tw-changed">Schedule changed</span>}
                  </div>
                  <p className="tw-spotlight__time" data-numeric>
                    {manilaTime(spot.starts_at)}–{manilaTime(spot.ends_at)}
                  </p>
                  <div className="tw-spotlight__subject">
                    {spot.subject.code && <span className="tw-code">{spot.subject.code}</span>}
                    <button type="button" id="spot-title" className="tw-title-button" onClick={() => setSelected(spot)}>
                      {spot.subject.name}
                    </button>
                  </div>
                  <p className="tw-spotlight__badges">
                    <RoomPill room={spot.room} />
                    <span className="tw-pill">{spot.section.name}</span>
                  </p>
                  <div className="tw-actions">
                    {classActions ? (
                      <Link className="button tw-actions__primary" to={teacherClassPath('room-change', context.period, spot)}>
                        Request room change
                      </Link>
                    ) : (
                      <Link className="button tw-actions__primary" to="/teacher/schedule">
                        View schedule
                      </Link>
                    )}
                    <div className="tw-actions__quiet">
                      {classActions && (
                        <Link
                          className="button button--secondary"
                          aria-label="Report issue"
                          to={teacherClassPath('issue', context.period, spot)}
                        >
                          <TriangleAlert size={16} aria-hidden="true" />
                          <span aria-hidden="true">Report</span>
                        </Link>
                      )}
                      {sessionRoomPath('teacher', spot.room.id, { period: context.period, date: spot.date }) && (
                        <Link
                          className="button button--secondary"
                          aria-label="Room details"
                          to={sessionRoomPath('teacher', spot.room.id, { period: context.period, date: spot.date })!}
                        >
                          <DoorOpen size={16} aria-hidden="true" />
                          <span aria-hidden="true">Room</span>
                        </Link>
                      )}
                      {classActions && (
                        <Link className="button button--secondary" aria-label="View schedule" to="/teacher/schedule">
                          <CalendarDays size={16} aria-hidden="true" />
                          <span aria-hidden="true">Schedule</span>
                        </Link>
                      )}
                    </div>
                  </div>
                </article>
              )}
              <section className="tw-card" aria-labelledby="timeline-title">
                <div className="tw-card__head">
                  <h2 id="timeline-title">
                    {todayCount > 0 || !day.upcomingDate ? (
                      'Today’s teaching timeline'
                    ) : (
                      <>
                        Next teaching day · <span data-numeric>{calendarDateLabel(day.upcomingDate)}</span>
                      </>
                    )}
                  </h2>
                  <Link className="tw-link" to="/teacher/schedule">
                    Full schedule →
                  </Link>
                </div>
                {todayCount > 0 && (
                  <ul className="tw-class-list tw-timeline">
                    {day.today.map((item) => (
                      <ClassLine
                        key={item.id}
                        item={item}
                        state={
                          spot?.id === item.id
                            ? day.inProgress
                              ? 'now'
                              : 'next'
                            : Date.parse(item.ends_at) <= now
                              ? 'done'
                              : undefined
                        }
                        onOpen={() => setSelected(item)}
                      />
                    ))}
                  </ul>
                )}
                {!day.remaining.length && !spot && (
                  <p className="tw-done-note">
                    <CalendarCheck size={16} aria-hidden="true" />
                    {todayCount ? 'No more classes today' : 'No classes today'}
                  </p>
                )}
                {!spot && day.upcoming.length > 0 && day.upcomingDate && (
                  todayCount > 0 ? (
                    <div className="tw-upnext">
                      <h3>
                        Coming up next · <span data-numeric>{calendarDateLabel(day.upcomingDate)}</span>
                      </h3>
                      <ul className="tw-class-list">
                        {day.upcoming.slice(0, 4).map((item) => (
                          <ClassLine key={item.id} item={item} onOpen={() => setSelected(item)} />
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <ul className="tw-class-list">
                      {day.upcoming.slice(0, 6).map((item) => (
                        <ClassLine key={item.id} item={item} onOpen={() => setSelected(item)} />
                      ))}
                    </ul>
                  )
                )}
                {!todayCount && !day.upcoming.length && (
                  <EmptyStateCard icon={CalendarCheck} title="No upcoming classes" detail="Your published timetable has no more classes this term." />
                )}
              </section>
            </div>
            <div className="tw-col">
              <section className="tw-card" aria-labelledby="load-title">
                <div className="tw-card__head">
                  <h2 id="load-title">My teaching load</h2>
                  <span className="tw-muted" data-numeric>
                    {hoursLabel(load.minutes)}/wk
                  </span>
                </div>
                {load.subjects.length ? (
                  <SubjectLoadList load={load} />
                ) : (
                  <EmptyStateCard icon={CalendarDays} title="No teaching load yet" />
                )}
                <div className="tw-card__foot">
                  <ExportIcsButton records={records} role="teacher" view="week" date={load.weekStart} />
                  <PrintLoadButton />
                </div>
              </section>
              <section className="tw-card" aria-labelledby="feed-title">
                <div className="tw-card__head">
                  <h2 id="feed-title">Requests & facility issues</h2>
                  <Link className="tw-link" to="/teacher/change-requests">
                    View all →
                  </Link>
                </div>
                {!connected ? (
                  <EmptyStateCard icon={Inbox} title="Needs university sign-in" detail="Requests and reports are sent once you sign in." />
                ) : feedFailed ? (
                  <EmptyStateCard icon={Inbox} title="Couldn't load requests" detail="Your timetable is unaffected." />
                ) : !feedReady ? (
                  <ClassSyncSkeleton rows={2} label="Loading requests and reports" />
                ) : feed.length ? (
                  <ul className="tw-feed">
                    {feed.map((item) => (
                      <li key={item.id}>
                        <Link to={item.to} className="tw-feed__row">
                          <span className="tw-feed__copy">
                            <strong>{item.title}</strong>
                            <small>{item.detail}</small>
                          </span>
                          <StatusPill tone={item.tone}>{item.label}</StatusPill>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyStateCard
                    icon={Inbox}
                    title="No requests or reports yet"
                    detail="Room change requests and facility reports appear here."
                  />
                )}
              </section>
            </div>
          </div>
          <PrintableLoad
            load={load}
            teacher={teacherName}
            period={period ? teacherPeriodLabel(period) : ''}
          />
        </>
      </LoadGate>
      {detail && data && (
        <ClassSessionDetails
          session={detail}
          role="teacher"
          sample={schedulingSandboxEnabled || context.mode !== 'published'}
          presentation={context.mode === 'presentation'}
          published={context.mode === 'published'}
          period={context.period}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}
