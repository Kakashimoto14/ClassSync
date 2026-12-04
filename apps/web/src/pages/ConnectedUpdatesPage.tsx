import { Link } from 'react-router-dom';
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
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar, CommandField } from '../components/layout/CommandBar';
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
import { isDenied, useAppQuery, useAuthorityKey } from '../lib/app-query';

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
    <section className="teacher-section" aria-labelledby="request-decisions-heading">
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
        <p>No decided classroom requests yet.</p>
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
    <section className="teacher-section" aria-labelledby="issue-updates-heading">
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
        <p>No updates on your issue reports yet.</p>
      )}
      <Link to="/teacher/report-issue">Report a classroom issue</Link>
    </section>
  );
}

export function ConnectedUpdatesPage({ role }: { role: UserRole }) {
  const w = useScheduleWorkspace(role, true);
  const base = role === 'administrator' ? '/admin' : `/${role}`;
  const changes = w.records.filter((item) => item.changed);
  return (
    <section className="updates-page page-view">
      <PageHeader
        title="Schedule updates"
        meta={<span>Changes shown here come from your current published timetable.</span>}
        actions={
          <Link className="button button--secondary" to={base + '/announcements'}>
            University announcements
          </Link>
        }
      />
      {w.error ? (
        <div role="alert" className="workspace-card">
          <p>{w.error}</p>
          <Button onClick={w.retry}>Try again</Button>
        </div>
      ) : w.loading ? (
        <>
          <WakingNotice show={w.status === 'waking'} pending={w.status === 'loading_initial'} />
          <ClassSyncSkeleton layout="rows" label="Loading schedule updates" />
        </>
      ) : (
        <>
          <CommandBar label="Update filters">
            <CommandField label="Academic period">
              <select value={w.context.period} onChange={(e) => w.change({ period: e.target.value })}>
                {!w.periods.length && <option value="">No published term</option>}
                {w.periods.map((period) => (
                  <option value={period.id} key={period.id}>
                    {period.title}
                  </option>
                ))}
              </select>
            </CommandField>
            {/* A bare date needs its meaning on screen, not only to assistive technology. */}
            <label className="updates-since">
              Show changes from
              <input
                type="date"
                value={w.date}
                onChange={(e) => w.change({ date: e.target.value })}
              />
            </label>
          </CommandBar>
          {role === 'teacher' ? null : changes.length ? (
            changes.map((item) => (
              <article className="workspace-card" key={item.id}>
                <h2>{item.subject.name}</h2>
                <p>
                  {calendarDateLabel(item.date)} · {timeRange(item.starts_at, item.ends_at)}
                </p>
                <p>
                  Current classroom: {item.room.name} · {item.section.name}
                </p>
                <Link
                  to={`${base}/${role === 'administrator' ? 'calendar' : 'schedule'}?${new URLSearchParams({ period: w.context.period, date: item.date })}`}
                >
                  View updated class
                </Link>
              </article>
            ))
          ) : (
            <p>
              No changed classes in your selected date range. Open your schedule to review all
              current classes.
            </p>
          )}
        </>
      )}
      {role === 'teacher' && (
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
      )}
      <p className="muted">
        {role === 'teacher'
          ? 'Published room changes appear here. Classroom request decisions are also emailed to you when email delivery is configured.'
          : 'Published room changes appear here as soon as they take effect.'}
      </p>
    </section>
  );
}
