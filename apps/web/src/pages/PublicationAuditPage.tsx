import { useEffect, useState } from 'react';
import { timetableRequest } from '../lib/publication-api';
import { schedulingSandboxEnabled } from '../lib/scheduling-api';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { InlineError } from '../components/ui/InlineError';
import { Button } from '../components/ui/Button';
import { DataTable } from '../components/ui/DataTable';
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar, CommandField } from '../components/layout/CommandBar';
import { MetaDetails } from '../components/layout/MetaDetails';
import './admin-operations.css';
import { useAppQueryClient, useAuthorityKey } from '../lib/app-query';
import { publishedListQuery } from '../lib/use-schedule-workspace';
import { periodsStaleTime } from '../lib/app-query';
import { pickPeriod, setActivePeriod } from '../lib/active-period';

const HISTORY_PAGE_SIZE = 50;

type ActivityEvent = {
  event_id: string;
  event_type: string;
  entity_type: string;
  entity_ref: string;
  revision: number | null;
  actor_uid: string;
  created_at: string;
};

const eventLabel: Record<string, string> = {
  'academic.period.created': 'Academic period created',
  'academic.record.created': 'Academic record created',
  'academic.record.updated': 'Academic record updated',
  'academic.calendar.saved': 'Academic calendar saved',
  'scheduling.draft.saved': 'Schedule draft saved',
  'scheduling.publication.published': 'Timetable published',
  'academic.record.deleted': 'Academic record deleted',
  'academic.period.archived': 'Academic period archived',
  'academic.period.cloned': 'Academic period cloned',
  'academic.student.created': 'Student added to roster',
  'academic.student.updated': 'Student roster record updated',
  'academic.student.deleted': 'Student removed from roster',
  'academic.roster.imported': 'Student roster imported',
  'scheduling.restriction.saved': 'Room restriction saved',
};

const moment = (value: string) => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat('en-PH', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Manila',
      }).format(parsed);
};

export function PublicationAuditPage() {
  const [periods, setPeriods] = useState<Array<{ id: string; title: string }>>([]);
  const [period, setPeriod] = useState('');
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [error, setError] = useState('');
  const [periodsError, setPeriodsError] = useState('');
  const [periodsAttempt, setPeriodsAttempt] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const client = useAppQueryClient();
  const authority = useAuthorityKey();
  useEffect(() => {
    setPeriodsError('');
    client
      .fetchQuery({
        ...publishedListQuery(authority, 'administrator'),
        staleTime: periodsStaleTime,
        retry: false,
      })
      .then((v) => {
        setPeriods(v.periods);
        // Start on the Active Academic Period (or the first listed) instead of a blank picker.
        setPeriod((current) => current || pickPeriod(v.periods.map((p) => p.id), '', v.periods[0]?.id ?? ''));
      })
      .catch((e) => setPeriodsError(e.message));
    // The cache client and identity are stable for a mounted page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodsAttempt]);
  useEffect(() => {
    if (!period) return;
    let ignore = false;
    setError('');
    setEvents([]);
    setHistoryHasMore(false);
    setLoading(true);
    const historyRequest = schedulingSandboxEnabled
      ? timetableRequest<{
          has_more?: boolean;
          versions: Array<{
            id: string;
            revision: number;
            actor: string;
            created_at: string;
            status: string;
          }>;
        }>(
          'history/' +
            encodeURIComponent(period) +
            '?dataset=synthetic&limit=' +
            HISTORY_PAGE_SIZE +
            '&offset=' +
            historyOffset,
        ).then(({ versions, has_more }) => {
          if (!ignore) setHistoryHasMore(Boolean(has_more));
          return versions.map((version) => ({
            event_id: version.id,
            event_type: 'scheduling.publication.published',
            entity_type: 'publication',
            entity_ref: version.id,
            revision: version.revision,
            actor_uid: version.actor,
            created_at: version.created_at,
          }));
        })
      : timetableRequest<{ events: ActivityEvent[] }>(
          `audit/${encodeURIComponent(period)}`,
        ).then(({ events: rows }) => rows);
    historyRequest
      .then((v) => {
        if (!ignore) {
          setEvents(v);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!ignore) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, [period, historyOffset, attempt]);
  return (
    <div className="admin-ops">
      <PageHeader
        title={schedulingSandboxEnabled ? 'Preview publication history' : 'Audit Logs'}
      />
      <CommandBar label="Activity filters">
        <CommandField label="Academic period" wide>
          <select
            value={period}
            onChange={(e) => {
              setHistoryOffset(0);
              setPeriod(e.target.value);
              if (e.target.value) setActivePeriod(e.target.value);
            }}
          >
            {!period && <option value="">Choose a period</option>}
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </CommandField>
      </CommandBar>
      {periodsError && (
        <InlineError
          title="Couldn't load academic periods"
          message={periodsError}
          onRetry={() => setPeriodsAttempt((value) => value + 1)}
        />
      )}
      {error && (
        <InlineError
          title="Couldn't load activity"
          message={error}
          onRetry={() => setAttempt((value) => value + 1)}
        />
      )}
      {loading && <ClassSyncSkeleton layout="table" label="Loading activity" />}
      {!period && !error && !periodsError && !loading && (
        <p className="muted">Choose an academic period to see its recorded activity.</p>
      )}
      {period && !error && !loading && events.length === 0 && (
        <p role="status">No activity is recorded for this period.</p>
      )}
      {events.length > 0 && (
        <DataTable
          label="Recorded activity"
          rows={events}
          rowKey={(event) => event.event_id}
          columns={[
            {
              header: 'Event',
              cell: (event) => (
                <span className="cell-title">
                  {eventLabel[event.event_type] ?? 'Administrative activity'}
                </span>
              ),
            },
            { header: 'Record type', cell: (event) => <span>{event.entity_type}</span> },
            {
              header: 'Revision',
              className: 'nowrap',
              cell: (event) => (
                <span>{event.revision === null ? '—' : `revision ${event.revision}`}</span>
              ),
            },
            {
              header: 'When',
              className: 'nowrap',
              cell: (event) => (
                <time dateTime={event.created_at}>{moment(event.created_at)}</time>
              ),
            },
            {
              header: 'Actor',
              cell: (event) => (
                <MetaDetails summary="Administrator">
                  <p>Account reference: {event.actor_uid}</p>
                </MetaDetails>
              ),
            },
          ]}
        />
      )}
      {schedulingSandboxEnabled && period && !error && (
        <nav className="history-pager" aria-label="Publication history pages">
          <Button
            type="button"
            variant="secondary"
            disabled={loading || historyOffset === 0}
            onClick={() => setHistoryOffset((current) => Math.max(0, current - HISTORY_PAGE_SIZE))}
          >
            Newer history
          </Button>
          <span>Page {Math.floor(historyOffset / HISTORY_PAGE_SIZE) + 1}</span>
          <Button
            type="button"
            variant="secondary"
            disabled={loading || !historyHasMore}
            onClick={() => setHistoryOffset((current) => current + HISTORY_PAGE_SIZE)}
          >
            Older history
          </Button>
        </nav>
      )}
      <p className="muted">
        {schedulingSandboxEnabled
          ? 'Preview mode shows publication history only; it is not an authoritative activity audit.'
          : 'Each entry records who did what and when. It never includes the academic records themselves.'}
      </p>
    </div>
  );
}
