import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Inbox, Wrench } from 'lucide-react';
import { AlertsHeader } from '../components/scheduling/AlertsHeader';
import { ReminderAlertsToggle, UpcomingRemindersCard } from '../components/scheduling/ClassReminders';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { termLabel } from '../lib/student-presentation';
import '../components/scheduling/alerts-feed.css';
import {
  issueUpdatesQuery,
  requestDecisionsQuery,
  type DecidedRequest,
} from '../lib/facility-issues';
import { useScheduleWorkspace } from '../lib/use-schedule-workspace';
import { calendarDateLabel } from '../lib/calendar-model';
import { timeRange } from '../lib/student-presentation';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import type { UserRole } from '../types/ui';
import { WakingNotice } from '../components/loading/WakingNotice';
import './teacher-workspace.css';
import { AlertsFeed } from '../components/scheduling/AlertsFeed';
import {
  issueCategories,
  issueRoom,
  issueStatusLabel,
  type FacilityIssue,
} from '../lib/facility-issues';
import { FailureBanner } from '../components/ui/AlertBanner';
import { describeFailure } from '../lib/failure';
import { isDenied, useAppQuery, useAppQueryClient, useAuthorityKey } from '../lib/app-query';

const decisionLabel = {
  approved: 'Approved · awaiting publication',
  fulfilled: 'Approved · new room published',
  rejected: 'Declined',
} as const;

/** Teacher-only: Administrator decisions on this Teacher's own classroom requests. */
function RequestDecisions() {
  const authority = useAuthorityKey();
  const query = useAppQuery<DecidedRequest[]>(requestDecisionsQuery(authority));
  const error =
    query.error && (!query.data || isDenied(query.error))
      ? describeFailure(query.error, 'Request decisions unavailable.')
      : null;
  const decided = query.data;
  return (
    <section className="teacher-section alerts-card" aria-labelledby="request-decisions-heading">
      <h2 id="request-decisions-heading">Classroom request decisions</h2>
      {error ? (
        <FailureBanner
        failure={error}
        focus={false}
        onRetry={() => void query.refetch()}
      />
      ) : !decided ? (
        <ClassSyncSkeleton rows={2} label="Loading request decisions" />
      ) : decided.length ? (
        <ul>
          {decided.map((item) => (
            <li key={item.id}>
              <strong>{decisionLabel[item.status as keyof typeof decisionLabel]}</strong> ·{' '}
              {item.context.class.subject.code} · {calendarDateLabel(item.context.class.date)} ·{' '}
              {item.context.class.room.name} → {item.context.proposed_room.name}
              {item.decision_note && <p className="muted">Note: {item.decision_note}</p>}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyStateCard icon={Inbox} title="No decided requests yet" />
      )}
      <Link to="/teacher/change-requests">All classroom requests</Link>
    </section>
  );
}

/** Teacher-only: status changes on this Teacher's own facility issue reports. */
function IssueUpdates() {
  const authority = useAuthorityKey();
  const query = useAppQuery<FacilityIssue[]>(issueUpdatesQuery(authority));
  const error =
    query.error && (!query.data || isDenied(query.error))
      ? describeFailure(query.error, 'Issue updates unavailable.')
      : null;
  const issues = query.data;
  return (
    <section className="teacher-section alerts-card" aria-labelledby="issue-updates-heading">
      <h2 id="issue-updates-heading">Issue report updates</h2>
      {error ? (
        <FailureBanner
        failure={error}
        focus={false}
        onRetry={() => void query.refetch()}
      />
      ) : !issues ? (
        <ClassSyncSkeleton rows={2} label="Loading issue report updates" />
      ) : issues.length ? (
        <ul>
          {issues.map((item) => (
            <li key={item.id}>
              <strong>{issueStatusLabel[item.status]}</strong> ·{' '}
              {issueRoom(item.room_id)?.name ?? item.room_id} · {issueCategories[item.category]}
              {item.resolution_note && <p className="muted">Note: {item.resolution_note}</p>}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyStateCard icon={Wrench} title="No updates on your issue reports" />
      )}
      <Link to="/teacher/report-issue">Report a classroom issue</Link>
    </section>
  );
}

export function ConnectedUpdatesPage({ role }: { role: UserRole }) {
  const w = useScheduleWorkspace(role, true);
  const client = useAppQueryClient();
  const base = role === 'administrator' ? '/admin' : `/${role}`;
  const changes = w.records.filter((item) => item.changed);
  const teacher = role === 'teacher';
  const refresh = () => {
    w.retry();
    void client.invalidateQueries({ queryKey: ['alerts'] });
  };
  return (
    <section className="updates-page page-view alerts-page">
      <AlertsHeader
        title={teacher ? 'Alerts & Reminders' : 'Notifications'}
        pill={termLabel(w.data?.calendar)}
        onRefresh={refresh}
        refreshing={w.loading && !!w.data}
      >
        {!teacher && (
          <Link className="button button--secondary" to={base + '/announcements'}>
            Announcements
          </Link>
        )}
      </AlertsHeader>
      {w.error ? (
        <div role="alert" className="workspace-card">
          <p>{w.error}</p>
          <Button onClick={w.retry}>Try again</Button>
        </div>
      ) : w.loading && !w.data ? (
        <>
          <WakingNotice show={w.status === 'waking'} pending={w.status === 'loading_initial'} />
          <ClassSyncSkeleton layout="rows" label="Loading schedule updates" />
        </>
      ) : null}
      {teacher && <UpcomingRemindersCard role="teacher" />}
      {teacher && <ReminderAlertsToggle role="teacher" />}
      {teacher ? (
        <>
          <AlertsFeed
            role="teacher"
            changes={w.loading || w.error ? [] : changes}
            scheduleReady={!w.loading && !w.error}
            action={(item) => (
              <Link
                to={`/teacher/schedule?${new URLSearchParams({ period: w.context.period, date: item.date })}`}
              >
                View updated class
              </Link>
            )}
          />
          <RequestDecisions />
          <IssueUpdates />
        </>
      ) : (
        !w.error &&
        !(w.loading && !w.data) && (
          <section className="alerts-card" aria-labelledby="admin-changes-heading">
            <h2 id="admin-changes-heading">
              <AlertTriangle size={18} aria-hidden="true" /> Schedule changes
            </h2>
            {changes.length ? (
              changes.map((item) => (
                <article className="alert-entry alert-entry--urgent" key={item.id}>
                  <h3>{item.subject.name}</h3>
                  <p>
                    {calendarDateLabel(item.date)} · {timeRange(item.starts_at, item.ends_at)}
                  </p>
                  <p>
                    Current classroom: {item.room.name} · {item.section.name}
                  </p>
                  <Link
                    to={`${base}/calendar?${new URLSearchParams({ period: w.context.period, date: item.date })}`}
                  >
                    View updated class
                  </Link>
                </article>
              ))
            ) : (
              <EmptyStateCard icon={CheckCircle2} title="All caught up — no schedule changes" />
            )}
          </section>
        )
      )}
    </section>
  );
}
