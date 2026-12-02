import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { institutionalRequest } from '../lib/institutional-api';
import { appMode } from '../config/runtime-config';
import { isDenied, useAppQuery, useAuthorityKey } from '../lib/app-query';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { MetricStrip, type Metric } from '../components/workspace/MetricStrip';
import { StatusPill } from '../components/workspace/StatusPill';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { EmptyPanel, ErrorPanel } from '../components/workspace/Panels';
import type { ClassroomRequest } from './ClassroomRequestsPage';
import '../components/workspace/workspace.css';

const requestStateLabel = {
  pending: 'Awaiting review',
  approved: 'Approved · awaiting publication',
  rejected: 'Not approved',
  fulfilled: 'Classroom change published',
} as const;
const requestStateTone = {
  pending: 'warning',
  approved: 'info',
  rejected: 'neutral',
  fulfilled: 'success',
} as const;

/**
 * Teacher dashboard extras: the headline figures and the requests queue. The metric strip and
 * the aside are siblings so the page grid can place them; the class spotlight and timeline stay
 * with the schedule code that owns the timetable.
 */
export function TeacherRequestsPanel({
  today,
  weekMinutes,
  period,
}: {
  today: number;
  weekMinutes: number;
  period: string;
}) {
  const authority = useAuthorityKey();
  const [openId, setOpenId] = useState('');
  const connected = appMode === 'institutional';
  const query = useAppQuery<{ requests: ClassroomRequest[] }>({
    queryKey: ['teacher', authority, 'requests'],
    enabled: connected,
    staleTime: 0,
    queryFn: () =>
      institutionalRequest<{ requests: ClassroomRequest[] }>('timetables/requests', { role: 'teacher' }),
  });
  const requests = (query.data?.requests ?? []).filter((item) => !period || item.period_id === period);
  const pending = requests.filter((item) => item.status === 'pending');
  const recent = requests.filter((item) => item.status !== 'pending').slice(0, 3);
  const queue = [...pending, ...recent];
  const failed = !!query.error && (!query.data || isDenied(query.error));
  const opened = requests.find((item) => item.id === openId);
  const hours = Math.round((weekMinutes / 60) * 10) / 10;
  const metrics: Metric[] = [
    { label: 'Classes today', value: today, hint: today ? 'Published timetable' : 'None scheduled' },
    { label: 'Teaching hours this week', value: hours, hint: 'Published classes' },
    ...(connected
      ? [
          {
            label: 'Pending requests',
            value: query.data ? pending.length : '—',
            hint: 'Awaiting an Administrator',
            to: '/teacher/change-requests',
            attention: pending.length > 0,
          },
        ]
      : []),
  ];
  return (
    <>
      <MetricStrip label="Your teaching summary" items={metrics} />
      <aside className="ws-card ws-card--flush teacher-board__aside" aria-labelledby="teacher-queue-title">
        <div className="ws-card__head">
          <h2 id="teacher-queue-title">Classroom requests</h2>
          {connected && query.data && (
            <StatusPill tone={pending.length ? 'warning' : 'success'}>
              {pending.length ? `${pending.length} pending` : 'None pending'}
            </StatusPill>
          )}
        </div>
        {!connected ? (
          <EmptyPanel icon={Inbox} title="Requests need the university service">
            Classroom requests are sent to an Administrator once you are signed in with your
            university account.
          </EmptyPanel>
        ) : failed ? (
          <div style={{ padding: 16 }}>
            <ErrorPanel
              title="Couldn't load your requests"
              message="Your timetable above is unaffected."
              fix="Retry to load the latest decisions."
              onRetry={() => void query.refetch()}
            />
          </div>
        ) : !query.data ? (
          <ClassSyncSkeleton rows={2} label="Loading classroom requests" />
        ) : queue.length === 0 ? (
          <EmptyPanel
            icon={Inbox}
            title="No requests yet"
            actions={
              <Link className="button button--secondary" to="/teacher/schedule">
                Pick a class to change
              </Link>
            }
          >
            Open any class in your schedule and choose Request room change. Decisions appear here.
          </EmptyPanel>
        ) : (
          <ul className="ws-queue" aria-label="Pending requests and recent decisions">
            {queue.map((item) => (
              <li key={item.id}>
                <span className="ws-queue__icon" aria-hidden="true">
                  <Inbox size={18} />
                </span>
                <span className="ws-queue__copy">
                  <strong>{item.context.class.subject.code}</strong>
                  <span>
                    {item.context.class.room.name} → {item.context.proposed_room.name}
                  </span>
                  <StatusPill tone={requestStateTone[item.status]}>{requestStateLabel[item.status]}</StatusPill>
                </span>
                <Button
                  variant="secondary"
                  aria-label={`Inspect request for ${item.context.class.subject.code}`}
                  onClick={() => setOpenId(item.id)}
                >
                  Inspect
                </Button>
              </li>
            ))}
          </ul>
        )}
        {connected && (
          <div className="ws-card__foot">
            <Link to="/teacher/change-requests">All requests and decisions</Link>
          </div>
        )}
      </aside>
      {opened && (
        <SlideOverDrawer
          title={`${opened.context.class.subject.code} · classroom change`}
          eyebrow={<StatusPill tone={requestStateTone[opened.status]}>{requestStateLabel[opened.status]}</StatusPill>}
          cancelLabel="Close"
          onClose={() => setOpenId('')}
          primary={
            <Link className="button" to={`/teacher/change-requests/detail?id=${encodeURIComponent(opened.id)}`}>
              Open full request
            </Link>
          }
        >
          <dl className="ws-facts">
            <div>
              <dt>Class</dt>
              <dd>{opened.context.class.subject.name}</dd>
            </div>
            <div>
              <dt>Section</dt>
              <dd>{opened.context.class.section.name}</dd>
            </div>
            <div>
              <dt>Class date</dt>
              <dd className="ws-code">{opened.context.class.date}</dd>
            </div>
            <div>
              <dt>Room change</dt>
              <dd>
                {opened.context.class.room.name} → {opened.context.proposed_room.name}
              </dd>
            </div>
            <div>
              <dt>Your reason</dt>
              <dd>{opened.reason}</dd>
            </div>
            {opened.decision_note && (
              <div>
                <dt>Administrator note</dt>
                <dd>{opened.decision_note}</dd>
              </div>
            )}
          </dl>
        </SlideOverDrawer>
      )}
    </>
  );
}
