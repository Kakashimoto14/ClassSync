import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Inbox, Search } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { InlineError } from '../components/ui/InlineError';
import { StatusBadge } from '../components/ui/StatusBadge';
import { institutionalRequest } from '../lib/institutional-api';
import { rolePath } from '../routes/route-config';
import { IssueTriagePanel } from './IssueTriagePanel';
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar } from '../components/layout/CommandBar';
import './triage.css';
import { useScheduleWorkspace } from '../lib/use-schedule-workspace';
import type { CalendarOccurrence } from '../lib/calendar-model';
import { AlertBanner, FailureBanner } from '../components/ui/AlertBanner';
import { useConfirm } from '../components/ui/ConfirmDialog';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { FilterChips } from '../components/workspace/FilterChips';
import { StatusPill } from '../components/workspace/StatusPill';
import { EmptyPanel, ErrorPanel, WorkspaceHeader } from '../components/workspace/Panels';
import { useToast } from '../components/workspace/Toast';
import { useFailure } from '../lib/failure';
import { useFieldErrors } from '../lib/field-errors';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { teacherPeriodLabel } from '../lib/teacher-load';

const TeacherRequestsView = lazy(() =>
  import('./teacher/TeacherRequestsView').then((module) => ({ default: module.TeacherRequestsView })),
);

export interface ClassroomRequest {
  id: string;
  period_id: string;
  publication_id: string;
  draft_id?: string;
  status: 'pending' | 'approved' | 'rejected' | 'fulfilled';
  revision: number;
  reason: string;
  decision_note: string | null;
  created_at?: string;
  updated_at?: string;
  context: {
    class: CalendarOccurrence;
    proposed_room: { id: string; name: string };
    original_date: string;
  };
}
type Role = 'teacher' | 'administrator';
const stateLabel = {
  pending: 'Awaiting review',
  approved: 'Approved · awaiting publication',
  rejected: 'Not approved',
  fulfilled: 'Classroom change published',
};
const stateTone = {
  pending: 'warning',
  approved: 'info',
  rejected: 'neutral',
  fulfilled: 'success',
} as const;
type Preflight = {
  state: 'clear' | 'conflict' | 'stale' | 'decided';
  reasons: string[];
};
type RoomOption = {
  id: string;
  name: string;
  capacity?: number | null;
  occupancy?: 'available' | 'occupied';
};
// Each check reviews the whole semester, so only the first few pending cards auto-check.
const AUTO_PREFLIGHT_LIMIT = 5;
const NOT_FOUND = 'Request not found. It does not exist or it is not yours.';
const moment = (value?: string) => {
  const parsed = value ? new Date(value.replace(' ', 'T')) : null;
  return parsed && !Number.isNaN(parsed.getTime())
    ? new Intl.DateTimeFormat('en-PH', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Manila',
      }).format(parsed)
    : 'Time not recorded';
};

/** Only what the stored request records: submission, latest state and when it last changed. */
function StatusHistory({ request }: { request: ClassroomRequest }) {
  return (
    <section aria-label="Status history">
      <h3>Status history</h3>
      <ol>
        <li>Submitted · {moment(request.created_at)}</li>
        {request.status === 'fulfilled' && <li>Approved by an Administrator</li>}
        <li>
          {stateLabel[request.status]}
          {request.status !== 'pending' && ` · ${moment(request.updated_at)}`}
        </li>
      </ol>
    </section>
  );
}

function RequestPreflight({
  requestId,
  move,
  auto,
  refresh,
  onResult,
}: {
  requestId: string;
  move: string;
  auto: boolean;
  refresh: number;
  onResult: (result: Preflight | null) => void;
}) {
  const [result, setResult] = useState<Preflight | null>(null);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState('');
  const [requested, setRequested] = useState(auto ? 1 : 0);
  useEffect(() => {
    if (!requested) return;
    const controller = new AbortController();
    setChecking(true);
    setFailed('');
    institutionalRequest<Preflight>(`timetables/requests/${encodeURIComponent(requestId)}/preflight`, {
      role: 'administrator',
      signal: controller.signal,
      timeout: 30000,
    })
      .then((value) => {
        if (controller.signal.aborted) return;
        setResult(value);
        onResult(value);
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        setResult(null);
        onResult(null);
        setFailed(failure instanceof Error ? failure.message : 'Conflict check unavailable.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false);
      });
    return () => controller.abort();
    // onResult is a stable state setter wrapper owned by the parent card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId, requested, refresh]);
  // "No conflicts" is shown only for a completed server check that reported none.
  const [label, tone] =
    !checking && result?.state === 'clear'
      ? (['No conflicts', 'success'] as const)
      : !checking && result?.state === 'conflict'
        ? (['Conflict found', 'danger'] as const)
        : !checking && result?.state === 'stale'
          ? (['Request out of date', 'warning'] as const)
          : (['Not yet validated', 'neutral'] as const);
  return (
    <div className="admin-request-preflight" aria-live="polite">
      <p className="move-summary">
        <span className="move-pill">{move}</span>
        <StatusBadge tone={tone}>{label}</StatusBadge>
        {!checking && result?.reasons?.length ? <span>{result.reasons.join(' ')}</span> : null}
      </p>
      {checking && <p className="muted">Checking live schedule conflicts…</p>}
      {!checking && failed && (
        <InlineError
          title="Couldn't check conflicts"
          message={failed}
          onRetry={() => setRequested((value) => value + 1)}
        />
      )}
      {!checking && !failed && (
        <Button variant="secondary" onClick={() => setRequested((value) => value + 1)}>
          {result ? 'Re-check conflicts' : 'Check conflicts'}
        </Button>
      )}
    </div>
  );
}

export function ClassroomRequestsPage({
  role,
  create = false,
  detail = false,
}: {
  role: Role;
  create?: boolean;
  detail?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const detailId = detail ? (params.get('id') ?? '') : '';
  const issuesTab = role === 'administrator' && !detail && params.get('tab') === 'issues';
  const [missing, setMissing] = useState(false);
  const [requests, setRequests] = useState<ClassroomRequest[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useFailure();
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [statusFilter, setStatusFilter] = useState<ClassroomRequest['status'] | 'all'>('all');
  const [preflight, setPreflight] = useState<Record<string, Preflight | null>>({});
  const [recheck, setRecheck] = useState(0);
  useEffect(() => {
    if (create) return;
    const controller = new AbortController();
    setRequests(null);
    setError('');
    setLoadError('');
    setNotice('');
    setMissing(false);
    if (detail && !detailId) {
      setMissing(true);
      return;
    }
    const options = { role, signal: controller.signal };
    const load = detail
      ? institutionalRequest<ClassroomRequest>(
          `timetables/requests/${encodeURIComponent(detailId)}`,
          options,
        ).then((row) => [row])
      : institutionalRequest<{ requests: ClassroomRequest[] }>('timetables/requests', options).then(
          (data) => data.requests,
        );
    load
      .then((rows) => {
        if (!controller.signal.aborted) setRequests(rows);
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        // A malformed, unknown or foreign identifier is reported the same way.
        if (detail && [403, 404, 422].includes(failure.status)) setMissing(true);
        else setLoadError(failure.message);
      });
    return () => controller.abort();
  }, [role, reload, create, detail, detailId, setError]);
  /** Returns the confirmation text on success and null when the decision was not confirmed. */
  const decide = async (
    request: ClassroomRequest,
    decision: 'approved' | 'rejected' | 'fulfilled',
    note = notes[request.id] ?? '',
  ): Promise<string | null> => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await institutionalRequest<ClassroomRequest>(
        `timetables/requests/${request.id}/${decision === 'fulfilled' ? 'fulfill' : 'decision'}`,
        {
          role,
          method: 'POST',
          body: {
            expected_revision: request.revision,
            ...(decision === 'fulfilled' ? {} : { decision, note }),
          },
        },
      );
      setRequests(
        (current) =>
          current?.map((row) => (row.id === request.id ? { ...row, ...updated } : row)) ?? null,
      );
      const message =
        updated.status === 'fulfilled'
          ? 'Classroom change published. The Teacher and affected students see the updated room.'
          : stateLabel[updated.status];
      setNotice(message);
      return message;
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'The decision was not confirmed. Reload and retry.',
      );
      // A conflict may have appeared since the last check; refresh the live status.
      setRecheck((value) => value + 1);
      return null;
    } finally {
      setBusy(false);
    }
  };
  if (create) return <CreateClassroomRequest />;
  // A detail page only ever shows the requested identifier, never another request.
  const shown = requests?.filter((request) =>
    detail ? request.id === detailId : statusFilter === 'all' || request.status === statusFilter,
  );
  const unavailable = detail && (missing || (requests !== null && !shown?.length));
  const campus = role === 'administrator';
  const header = campus && !detail ? (
    <WorkspaceHeader
      title="Requests and issue reports"
      description="Teacher classroom changes and facility reports awaiting a decision."
    />
  ) : (
    <PageHeader
      title={detail ? 'Classroom request' : campus ? 'Requests and issue reports' : 'Classroom requests'}
      meta={
        <span>
          {campus
            ? 'Teacher classroom changes and facility reports awaiting a decision.'
            : 'Your classroom change requests and the Administrator decisions on them.'}
        </span>
      }
    />
  );
  const tabs = campus && !detail && (
    <div className="segmented" role="group" aria-label="Request type">
      {(['requests', 'issues'] as const).map((tab) => (
        <button
          key={tab}
          type="button"
          aria-pressed={issuesTab === (tab === 'issues')}
          onClick={() => setParams(tab === 'issues' ? { tab } : {})}
        >
          {tab === 'issues' ? 'Issue reports' : 'Classroom requests'}
        </button>
      ))}
    </div>
  );
  if (role === 'teacher' && !detail)
    return (
      <Suspense fallback={<ClassSyncSkeleton layout="rows" label="Loading classroom requests" />}>
        <TeacherRequestsView
          requests={requests}
          loadError={loadError}
          notice={notice}
          onReload={() => setReload((value) => value + 1)}
        />
      </Suspense>
    );
  if (campus && !detail && !issuesTab)
    return (
      <section className="ws-page admin-requests triage" aria-busy={busy}>
        {header}
        {tabs}
        <AdminRequestsBoard
          requests={requests}
          loadError={loadError}
          error={error}
          notice={notice}
          busy={busy}
          recheck={recheck}
          review={params.get('review') ?? ''}
          onReload={() => setReload((value) => value + 1)}
          decide={decide}
        />
      </section>
    );
  if (issuesTab)
    return (
      <section className="admin-requests triage">
        {header}
        {tabs}
        <IssueTriagePanel />
      </section>
    );
  return (
    <section className={`admin-requests${campus ? ' triage' : ''}`} aria-busy={busy}>
      {header}
      {tabs}
      {campus && !detail ? (
        <CommandBar label="Request filters">
          <div className="admin-filter-pills" role="group" aria-label="Filter classroom requests">
            {(['all', 'pending', 'approved', 'rejected', 'fulfilled'] as const).map((status) => {
              const count = status === 'all' ? requests?.length ?? 0 : requests?.filter((item) => item.status === status).length ?? 0;
              const label = status === 'all' ? 'All' : stateLabel[status];
              return <button key={status} type="button" aria-pressed={statusFilter === status} onClick={() => setStatusFilter(status)}>{label}<span>{count}</span></button>;
            })}
          </div>
          <div className="command-bar__end">
            <Button variant="secondary" onClick={() => setReload((value) => value + 1)} disabled={busy}>
              Reload requests
            </Button>
          </div>
        </CommandBar>
      ) : (
        <div className="admin-screen-actions admin-requests-actions">
          {detail && (
            <Link className="text-action" to={rolePath(role, 'requests')}>
              Back to requests
            </Link>
          )}
          {role === 'teacher' && !detail && (
            <Link className="button" to="/teacher/change-requests/new">
              Request a classroom change
            </Link>
          )}
          <Button variant="secondary" onClick={() => setReload((value) => value + 1)} disabled={busy}>
            Reload requests
          </Button>
        </div>
      )}
      {loadError && (
        <InlineError
          title={detail ? "Couldn't load this request" : "Couldn't load classroom requests"}
          message={loadError}
          onRetry={() => setReload((value) => value + 1)}
        />
      )}
      <FailureBanner failure={error} />
      {notice && <p role="status">{notice}</p>}
      {!requests && !loadError && !missing && <ClassSyncSkeleton layout="rows" label="Loading classroom requests" />}
      {unavailable && <p className="workspace-card admin-empty" role="status">{NOT_FOUND}</p>}
      {!detail && requests?.length === 0 && <div className="workspace-card admin-empty"><EmptyStateCard icon={Inbox} title="No classroom requests yet" /></div>}
      {!detail && requests?.length && !shown?.length ? <div className="workspace-card admin-empty"><EmptyStateCard icon={Inbox} title="No requests match this status" /></div> : null}
      {!missing && shown?.map((request) => {
        const pendingIndex = (requests ?? []).filter((item) => item.status === 'pending').indexOf(request);
        const blocked = ['conflict', 'stale'].includes(preflight[request.id]?.state ?? '');
        return (
        <article className="workspace-card admin-request-card" key={request.id}>
          <header className="admin-request-card__header"><div><StatusBadge tone={stateTone[request.status]}>{stateLabel[request.status]}</StatusBadge><h2>
            {request.context.class.subject.code} · {request.context.class.subject.name}
          </h2></div><span className="admin-request-card__date">{request.context.class.date}</span></header>
          <div className="admin-request-metadata"><span>
            {request.context.class.date} · {request.context.class.section.name}
          </span>{!(role === 'administrator' && request.status === 'pending') && <span>
            {request.context.class.room.name} → {request.context.proposed_room.name}
          </span>}</div>
          <p className="admin-request-card__reason">{request.reason}</p>
          {request.decision_note && <p className="muted">Decision: {request.decision_note}</p>}
          {detail ? (
            <StatusHistory request={request} />
          ) : (
            <Link
              className="text-action"
              to={`${rolePath(role, 'request-detail')}?id=${encodeURIComponent(request.id)}`}
            >
              View details for {request.context.class.subject.code}
            </Link>
          )}
          {role === 'administrator' && request.status === 'pending' && (
            <div>
              <RequestPreflight
                requestId={request.id}
                move={`${request.context.class.room.name} → ${request.context.proposed_room.name}`}
                auto={pendingIndex >= 0 && pendingIndex < AUTO_PREFLIGHT_LIMIT}
                refresh={recheck}
                onResult={(result) =>
                  setPreflight((current) => ({ ...current, [request.id]: result }))
                }
              />
              <label htmlFor={`note-${request.id}`}>
                Decision note for {request.context.class.subject.code}
              </label>
              <textarea
                id={`note-${request.id}`}
                maxLength={1000}
                value={notes[request.id] ?? ''}
                onChange={(event) =>
                  setNotes((current) => ({ ...current, [request.id]: event.target.value }))
                }
              />
              <div className="draft-actions">
                <Button
                  // One solid action: the oldest listed pending request.
                  variant={pendingIndex === 0 ? 'primary' : 'secondary'}
                  loading={busy}
                  disabled={busy || blocked || (notes[request.id]?.trim().length ?? 0) < 3}
                  onClick={() => void decide(request, 'approved')}
                >
                  Approve and publish change
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy || (notes[request.id]?.trim().length ?? 0) < 3}
                  onClick={() => void decide(request, 'rejected')}
                >
                  Decline request
                </Button>
              </div>
            </div>
          )}
          {role === 'administrator' && request.status === 'approved' && (
            <div className="draft-actions">
              {request.draft_id && (
                <Link
                  className="button"
                  to={`/admin/schedule-manager/drafts/${encodeURIComponent(request.draft_id)}?source=academic&request=${request.id}`}
                >
                  Review classroom change
                </Link>
              )}
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void decide(request, 'fulfilled')}
              >
                Confirm published change
              </Button>
            </div>
          )}
        </article>
        );
      })}
    </section>
  );
}

const ALL_STATUSES = 'all';
const statusOrder = ['pending', 'approved', 'rejected', 'fulfilled'] as const;

/** Administrator list: scan, filter, then review one request in a drawer without losing the list. */
function AdminRequestsBoard({
  viewer = 'administrator',
  requests,
  loadError,
  error,
  notice,
  busy,
  recheck,
  review,
  onReload,
  decide,
}: {
  viewer?: Role;
  requests: ClassroomRequest[] | null;
  loadError: string;
  error: ReturnType<typeof useFailure>[0];
  notice: string;
  busy: boolean;
  recheck: number;
  review: string;
  onReload: () => void;
  decide: (
    request: ClassroomRequest,
    decision: 'approved' | 'rejected' | 'fulfilled',
    note?: string,
  ) => Promise<string | null>;
}) {
  const [status, setStatus] = useState<string>(ALL_STATUSES);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState(review);
  const [note, setNote] = useState('');
  const [check, setCheck] = useState<Preflight | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [toast, toaster] = useToast();
  const counts = useMemo(
    () =>
      Object.fromEntries(
        statusOrder.map((key) => [key, requests?.filter((item) => item.status === key).length ?? 0]),
      ) as Record<(typeof statusOrder)[number], number>,
    [requests],
  );
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (requests ?? []).filter((item) => {
    if (status !== ALL_STATUSES && item.status !== status) return false;
    if (!words.length) return true;
    const text =
      `${item.context.class.subject.code} ${item.context.class.subject.name} ${item.context.class.section.name} ${item.context.class.room.name} ${item.context.proposed_room.name}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const opened = requests?.find((item) => item.id === openId);
  const filters = [
    ...(status !== ALL_STATUSES
      ? [
          {
            key: 'status',
            label: 'Status',
            value: stateLabel[status as keyof typeof stateLabel],
            onClear: () => setStatus(ALL_STATUSES),
          },
        ]
      : []),
    ...(query.trim()
      ? [{ key: 'q', label: 'Search', value: query.trim(), onClear: () => setQuery('') }]
      : []),
  ];
  const clearAll = () => {
    setStatus(ALL_STATUSES);
    setQuery('');
  };
  const close = () => {
    setOpenId('');
    setNote('');
    setCheck(null);
  };
  const moveText = (item: ClassroomRequest) =>
    `${item.context.class.room.name} → ${item.context.proposed_room.name}`;
  const noteReady = note.trim().length >= 3;
  const blocked = ['conflict', 'stale'].includes(check?.state ?? '');

  async function approve(item: ClassroomRequest) {
    const ok = await confirm({
      title: 'Publish this classroom change?',
      message: (
        <>
          {item.context.class.subject.code} · {item.context.class.section.name} moves from{' '}
          {item.context.class.room.name} to {item.context.proposed_room.name} on{' '}
          {item.context.class.date}. The teacher and affected students see the new room as soon as
          this is published.
        </>
      ),
      confirmLabel: 'Approve and publish change',
      tone: 'primary',
    });
    if (!ok) return;
    const message = await decide(item, 'approved', note);
    if (message) {
      toast({ title: 'Decision recorded', detail: message });
      close();
    }
  }
  async function decline(item: ClassroomRequest) {
    const ok = await confirm({
      title: 'Decline this request?',
      message: (
        <>
          The teacher sees “Not approved” with your note. The published room stays{' '}
          {item.context.class.room.name}. The teacher can submit a new request.
        </>
      ),
      confirmLabel: 'Decline request',
      cancelLabel: 'Keep reviewing',
    });
    if (!ok) return;
    const message = await decide(item, 'rejected', note);
    if (message) {
      toast({ title: 'Request declined', detail: message });
      close();
    }
  }
  async function fulfil(item: ClassroomRequest) {
    const message = await decide(item, 'fulfilled');
    if (message) {
      toast({ title: 'Change confirmed', detail: message });
      close();
    }
  }

  return (
    <>
      <div className="ws-card ws-card--flush">
        <div className="ws-toolbar" style={{ padding: '16px 20px 8px' }}>
          <div className="admin-filter-pills chip-rail" role="group" aria-label="Request status">
            {([ALL_STATUSES, ...statusOrder] as const).map((key) => (
              <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)}>
                {key === ALL_STATUSES ? 'All' : stateLabel[key]}
                <span data-numeric="" data-attention={key === 'pending' && counts.pending > 0 ? '' : undefined}>
                  {key === ALL_STATUSES ? (requests?.length ?? 0) : counts[key]}
                </span>
              </button>
            ))}
          </div>
          <label className="ws-search">
            <Search size={16} aria-hidden="true" />
            <span className="visually-hidden">Search requests</span>
            <input
              type="search"
              placeholder="Search by subject, section or room"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="ws-toolbar__end">
            <Button variant="secondary" onClick={onReload} disabled={busy}>
              Reload requests
            </Button>
          </div>
        </div>
        <div style={{ padding: '0 20px 12px' }}>
          <FilterChips
            filters={filters}
            onClearAll={clearAll}
            count={requests ? `${shown.length} of ${requests.length} requests` : undefined}
          />
        </div>

        {loadError && (
          <div style={{ padding: '0 20px 16px' }}>
            <ErrorPanel
              title="Couldn't load classroom requests"
              message={loadError}
              fix="No request was changed. Retry to load the current list."
              onRetry={onReload}
            />
          </div>
        )}
        {!requests && !loadError && (
          <ClassSyncSkeleton layout="rows" label="Loading classroom requests" />
        )}
        {requests?.length === 0 && (
          <EmptyPanel icon={Inbox} title="No classroom requests yet">
            {viewer === 'teacher'
              ? 'Open a class in your schedule and choose Request room change. Your request and the decision appear here.'
              : 'When a teacher asks for a different room for a published class, it appears here for you to review.'}
          </EmptyPanel>
        )}
        {requests && requests.length > 0 && !shown.length && (
          <EmptyPanel
            icon={Search}
            title="No requests match this status"
            actions={
              <Button variant="secondary" onClick={clearAll}>
                Clear all filters
              </Button>
            }
          >
            Your filters hide all {requests.length} requests.
          </EmptyPanel>
        )}
        {shown.length > 0 && (
          <div className="ws-table-wrap">
            <table className="ws-table" aria-label="Classroom requests">
              <thead>
                <tr>
                  <th scope="col">Class</th>
                  <th scope="col">Section</th>
                  <th scope="col">Room change</th>
                  <th scope="col">Class date</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="visually-hidden">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Class">
                      <div className="ws-cell-title">
                        <strong className="ws-code">{item.context.class.subject.code}</strong>
                        <small>{item.context.class.subject.name}</small>
                        {viewer === 'teacher' && <small>{item.reason}</small>}
                      </div>
                    </td>
                    <td data-label="Section">{item.context.class.section.name}</td>
                    <td data-label="Room change">{moveText(item)}</td>
                    <td data-label="Class date" className="ws-code">
                      {item.context.class.date}
                    </td>
                    <td data-label="Status">
                      <StatusPill tone={stateTone[item.status]}>{stateLabel[item.status]}</StatusPill>
                    </td>
                    <td data-label="">
                      <Button
                        variant="secondary"
                        className="ws-row-action"
                        aria-label={`${item.status === 'pending' && viewer === 'administrator' ? 'Review' : 'View'} request for ${item.context.class.subject.code}`}
                        onClick={() => setOpenId(item.id)}
                      >
                        {item.status === 'pending' && viewer === 'administrator' ? 'Review' : 'View'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <FailureBanner failure={error} />
      {notice && (
        <p className="visually-hidden" role="status">
          {notice}
        </p>
      )}
      {toaster}
      {confirmDialog}
      {opened && (
        <SlideOverDrawer
          title={`${opened.context.class.subject.code} · classroom change`}
          eyebrow={
            <StatusPill tone={stateTone[opened.status]}>{stateLabel[opened.status]}</StatusPill>
          }
          onClose={close}
          cancelLabel={
            viewer === 'administrator' && (opened.status === 'pending' || opened.status === 'approved')
              ? 'Cancel'
              : 'Close'
          }
          busy={busy}
          primary={
            viewer === 'teacher' ? (
              <Link
                className="button"
                to={`/teacher/change-requests/detail?id=${encodeURIComponent(opened.id)}`}
              >
                Open full request
              </Link>
            ) : opened.status === 'pending' ? (
              <Button
                loading={busy}
                disabled={busy || blocked || !noteReady}
                onClick={() => void approve(opened)}
              >
                Approve and publish change
              </Button>
            ) : opened.status === 'approved' ? (
              <Button loading={busy} disabled={busy} onClick={() => void fulfil(opened)}>
                Confirm published change
              </Button>
            ) : undefined
          }
        >
          <dl className="ws-facts">
            <div>
              <dt>Class</dt>
              <dd>
                <span className="ws-code">{opened.context.class.subject.code}</span> ·{' '}
                {opened.context.class.subject.name}
              </dd>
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
              <dt>Requested</dt>
              <dd>{moment(opened.created_at)}</dd>
            </div>
            <div>
              <dt>Reason</dt>
              <dd>{opened.reason}</dd>
            </div>
            {opened.decision_note && (
              <div>
                <dt>Decision</dt>
                <dd>{opened.decision_note}</dd>
              </div>
            )}
          </dl>
          {viewer === 'administrator' && opened.status === 'pending' && (
            <>
              <RequestPreflight
                requestId={opened.id}
                move={moveText(opened)}
                auto
                refresh={recheck}
                onResult={setCheck}
              />
              <div className="ws-field">
                <label htmlFor={`note-${opened.id}`}>
                  Decision note for {opened.context.class.subject.code}
                </label>
                <textarea
                  id={`note-${opened.id}`}
                  maxLength={1000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  aria-describedby={`note-help-${opened.id}`}
                />
                <small id={`note-help-${opened.id}`}>
                  Required, at least 3 characters. The teacher sees this note with the decision.
                </small>
              </div>
              {blocked && (
                <p className="ws-callout ws-callout--danger" role="status">
                  Approval is unavailable while the live check reports a conflict or an
                  out-of-date request. You can still decline.
                </p>
              )}
              <div>
                <Button
                  variant="danger"
                  disabled={busy || !noteReady}
                  onClick={() => void decline(opened)}
                >
                  Decline request
                </Button>
              </div>
            </>
          )}
          {viewer === 'administrator' && opened.status === 'approved' && opened.draft_id && (
            <Link
              className="button button--secondary"
              to={`/admin/schedule-manager/drafts/${encodeURIComponent(opened.draft_id)}?source=academic&request=${opened.id}`}
            >
              Review classroom change
            </Link>
          )}
          <StatusHistory request={opened} />
        </SlideOverDrawer>
      )}
    </>
  );
}

function CreateClassroomRequest() {
  const fields = useFieldErrors();
  const workspace = useScheduleWorkspace('teacher');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [selected, setSelected] = useState(params.get('occurrence') ?? '');
  const wantedRoom = params.get('room');
  const event = workspace.records.find((item) => item.id === selected);
  const eventId = event?.id;
  const eventDate = event?.date;
  const [options, setOptions] = useState<{
    publication_id: string;
    rooms: RoomOption[];
  } | null>(null);
  const [room, setRoom] = useState('');
  const [reason, setReason] = useState('');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useFailure();
  const [optionsError, setOptionsError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshOptions, setRefreshOptions] = useState(0);
  const [conflict, setConflict] = useState('');
  useEffect(() => setConflict(''), [eventId]);
  const available = options?.rooms.filter((item) => item.occupancy !== 'occupied') ?? [];
  useEffect(() => {
    const controller = new AbortController();
    setOptions(null);
    setRoom('');
    setError('');
    setOptionsError('');
    setKey(crypto.randomUUID());
    if (eventId && eventDate) {
      const query = new URLSearchParams({
        period_id: workspace.context.period,
        occurrence_id: eventId,
        class_date: eventDate,
      });
      institutionalRequest<{ publication_id: string; rooms: RoomOption[] }>(
        `timetables/requests/options?${query}`,
        { role: 'teacher', signal: controller.signal },
      )
        .then((value) => {
          if (controller.signal.aborted) return;
          setOptions(value);
          // A room chosen on the Rooms page is preselected when it is still free for this class.
          if (wantedRoom && value.rooms.some((item) => item.id === wantedRoom && item.occupancy !== 'occupied'))
            setRoom(wantedRoom);
        })
        .catch((failure) => {
          if (!controller.signal.aborted) setOptionsError(failure.message);
        });
    }
    return () => controller.abort();
  }, [eventId, eventDate, workspace.context.period, workspace.data?.version, refreshOptions, setError, wantedRoom]);
  const submit = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault();
    if (!event || !options || busy) return;
    setBusy(true);
    setError('');
    try {
      await institutionalRequest('timetables/requests', {
        role: 'teacher',
        method: 'POST',
        body: {
          period_id: workspace.context.period,
          publication_id: options.publication_id,
          occurrence_id: event.id,
          class_date: event.date,
          proposed_room_id: room,
          reason,
          idempotency_key: key,
        },
      });
      navigate('/teacher/change-requests');
    } catch (failure) {
      const message =
        failure instanceof Error
          ? failure.message
          : 'Request submission was not confirmed. Check your requests before retrying.';
      if ((failure as { status?: number }).status === 409) {
        // The room was taken since the options loaded: refresh live occupancy.
        setConflict(message);
        setRefreshOptions((value) => value + 1);
      } else if (!fields.place(failure)) setError(failure, message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="workspace-card" aria-busy={busy}>
      <h1>Request a classroom change</h1>
      <p>
        Your published classroom stays in effect until an Administrator approves the change.
        Approval re-checks conflicts and publishes the new room for you and your students.
      </p>
      <Link to="/teacher/change-requests">Your requests</Link>
      {workspace.error && (
        <InlineError title="Couldn't load your classes" message={workspace.error} onRetry={workspace.retry} />
      )}
      {optionsError && (
        <InlineError
          title="Couldn't load eligible rooms"
          message={optionsError}
          onRetry={() => setRefreshOptions((value) => value + 1)}
        />
      )}
      {workspace.loading && <ClassSyncSkeleton layout="table" label="Loading your published classes" />}
      <form
        className="academic-create-period"
        ref={fields.ref}
        noValidate
        onSubmit={fields.submit(submit)}
      >
        <div>
          <label htmlFor="request-period">Academic period</label>
          <select
            id="request-period"
            value={workspace.context.period}
            onChange={(event) => workspace.change({ period: event.target.value })}
          >
            <option value="">Choose a period</option>
            {workspace.periods.map((period) => (
              <option value={period.id} key={period.id}>
                {teacherPeriodLabel(period)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="request-date">Show classes from</label>
          <input
            id="request-date"
            type="date"
            value={workspace.date}
            onChange={(event) => workspace.change({ date: event.target.value })}
          />
        </div>
        <div>
          <label htmlFor="request-class">Published class</label>
          <select
            id="request-class"
            name="class_date"
            required
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Choose your class</option>
            {workspace.records.map((event) => (
              <option key={event.id} value={event.id}>
                {event.date} · {event.subject.code} · {event.section.name} · {event.room.name}
              </option>
            ))}
          </select>
        </div>
        {!workspace.loading && !workspace.error && workspace.records.length === 0 && (
          <p>No assigned published classes in this date range.</p>
        )}
        {event && !options && !optionsError && <ClassSyncSkeleton rows={2} label="Checking eligible rooms" />}
        {options && (
          <div>
            <label htmlFor="request-room">Proposed classroom</label>
            <select
              id="request-room"
              name="proposed_room_id"
              required
              value={room}
              onChange={(event) => setRoom(event.target.value)}
            >
              <option value="">Choose a classroom</option>
              {options.rooms.map((room) => (
                <option key={room.id} value={room.id} disabled={room.occupancy === 'occupied'}>
                  {room.name}
                  {room.capacity ? ` · ${room.capacity} seats` : ''}
                  {room.occupancy === 'occupied'
                    ? ' · Occupied'
                    : room.occupancy === 'available'
                      ? ' · Available'
                      : ''}
                </option>
              ))}
            </select>
            {options.rooms.length > 0 && (
              <p className="muted" role="status" aria-live="polite">
                {available.length} of {options.rooms.length} eligible rooms are available at this
                class time. Approval re-checks reservations and every scheduling rule.
              </p>
            )}
          </div>
        )}
        {options?.rooms.length === 0 && (
          <p>
            No other eligible classroom is recorded for this published academic scope. Contact your
            Administrator.
          </p>
        )}
        <div>
          <label htmlFor="request-reason">Reason for change</label>
          <textarea
            id="request-reason"
            name="reason"
            required
            minLength={3}
            maxLength={1000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <FailureBanner failure={error} />
        {conflict && !error && (
          <AlertBanner title="That room is no longer free" focus={conflict}>
            {conflict}
          </AlertBanner>
        )}
        <Button
          type="submit"
          loading={busy}
          disabled={busy}
        >
          {busy ? 'Submitting request…' : 'Submit classroom request'}
        </Button>
      </form>
    </section>
  );
}
