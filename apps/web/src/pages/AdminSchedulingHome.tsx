import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  DoorOpen,
  FileBarChart,
  Inbox,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { checkAcademicReadiness, type AcademicReadiness } from '../lib/academic-api';
import type { DraftList } from '../lib/scheduling-api';
import {
  draftsQuery as adminDrafts,
  periodsQuery as adminPeriods,
  selectablePeriods,
} from '../lib/admin-queries';
import { timetableRequest } from '../lib/publication-api';
import { institutionalRequest } from '../lib/institutional-api';
import {
  defaultPeriod,
  periodLabel,
  readWorkspace,
  rememberWorkspace,
  type WorkspacePeriod,
} from '../lib/workspace-context';
import { presentationData, presentationOnlyBuild } from '../lib/presentation-sample';
import { appMode } from '../config/runtime-config';
import { readinessActionForIssue } from '../lib/readiness-navigation';
import { Button } from '../components/ui/Button';
import { ClassSyncInlineSpinner, ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { WakingNotice } from '../components/loading/WakingNotice';
import { isDenied, useAppQuery, useAuthorityKey, useSlow } from '../lib/app-query';
import { MetricStrip } from '../components/workspace/MetricStrip';
import { StatusPill } from '../components/workspace/StatusPill';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { EmptyPanel, ErrorPanel, WorkspaceHeader } from '../components/workspace/Panels';
import type { ClassroomRequest } from './ClassroomRequestsPage';
import '../components/workspace/workspace.css';

export function AdminSchedulingHome() {
  return presentationOnlyBuild ? <PresentationOverview /> : <ConnectedOverview />;
}

function PresentationOverview() {
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof presentationData>>>();
  useEffect(() => {
    let ignore = false;
    presentationData().then((p) => {
      if (!ignore) setSummary(p);
    });
    return () => {
      ignore = true;
    };
  }, []);
  return (
    <section className="ws-page admin-overview" aria-labelledby="admin-dashboard-title">
      <WorkspaceHeader
        titleId="admin-dashboard-title"
        title="Scheduling overview"
        description={`Read-only presentation · ${summary?.metadata.version ?? 'Loading sample…'}`}
        actions={
          <Link className="button" to="/admin/calendar">
            Review sample timetable
          </Link>
        }
      />
      {summary ? (
        <MetricStrip
          label="Sample campus week"
          items={[
            { label: 'Sections', value: summary.calendar.sections.length, hint: 'In the sample week' },
            { label: 'Subject offerings', value: summary.metadata.offerings, hint: 'Frozen sample' },
            { label: 'Weekly sessions', value: summary.metadata.sessions_per_week, hint: 'Scheduled classes' },
            {
              label: 'Hard conflicts',
              value: summary.metadata.hard_conflicts_at_export,
              hint: 'When the sample was exported',
              attention: summary.metadata.hard_conflicts_at_export > 0,
            },
          ]}
        />
      ) : (
        <ClassSyncSkeleton layout="kpis" label="Loading the sample week" />
      )}
      <section className="ws-card" aria-labelledby="sample-next">
        <p className="ws-section-title">Sample academic scenario</p>
        <h2 id="sample-next">Review the sample campus week</h2>
        <p className="ws-card__hint">AY 2026–2027 · 1st Semester · BSIT 3A</p>
        <p className="ws-card__hint">
          No live synchronization or campus metrics. Generation, database writes and publication
          require the connected authorized backend.
        </p>
      </section>
    </section>
  );
}

type QueueItem =
  | { kind: 'blocker'; key: string; title: string; detail: string; to: string; fix: string }
  | { kind: 'request'; key: string; title: string; detail: string; request: ClassroomRequest }
  | { kind: 'draft'; key: string; title: string; detail: string; draftId: string; unvalidated: boolean };

const when = (iso: string) =>
  new Date(iso).toLocaleString('en', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' });

function ConnectedOverview() {
  const authority = useAuthorityKey();
  // null means "not chosen yet": the remembered or current term applies once terms arrive.
  const [chosen, setPeriod] = useState<string | null>(null);
  const [saved] = useState(() => readWorkspace('administrator').period);
  const [inspect, setInspect] = useState<QueueItem | null>(null);
  const [showAll, setShowAll] = useState(false);
  // Administrators edit these records elsewhere: show the cache, then always revalidate.
  const periodsQuery = useAppQuery({
    ...adminPeriods(authority),
    select: (list) => selectablePeriods(list),
  });
  const draftsQuery = useAppQuery(adminDrafts(authority));
  const periods: WorkspacePeriod[] = periodsQuery.data?.periods ?? [];
  const period =
    chosen === ''
      ? ''
      : periodsQuery.data
        ? defaultPeriod(periods, chosen ?? saved)
        : (chosen ?? saved);
  const readinessQuery = useAppQuery({
    queryKey: ['admin', authority, 'readiness', period],
    staleTime: 0,
    enabled: !!period,
    queryFn: () => checkAcademicReadiness(period),
  });
  const publishedQuery = useAppQuery({
    queryKey: ['admin', authority, 'published'],
    staleTime: 0,
    enabled: !!period,
    queryFn: () =>
      timetableRequest<{ periods: WorkspacePeriod[] }>(
        appMode === 'sandbox' ? 'sandbox/periods' : 'periods',
      ),
  });
  // Only the connected institutional service keeps classroom-change requests.
  const requestsQuery = useAppQuery({
    queryKey: ['admin', authority, 'requests'],
    staleTime: 0,
    enabled: appMode === 'institutional',
    queryFn: () =>
      institutionalRequest<{ requests: ClassroomRequest[] }>('timetables/requests', {
        role: 'administrator',
      }),
  });
  useEffect(() => {
    if (period)
      rememberWorkspace('administrator', { ...readWorkspace('administrator'), period });
  }, [period]);
  const drafts: DraftList | undefined = draftsQuery.data;
  const checked: AcademicReadiness | undefined = period ? readinessQuery.data : undefined;
  const published = publishedQuery.data?.periods;
  const publicationError = publishedQuery.isError && !published;
  // A failed background refresh keeps the shown figures; a denial or first load does not.
  const failed = [periodsQuery, draftsQuery, ...(period ? [readinessQuery] : [])].find(
    (query) => query.error && (!query.data || isDenied(query.error)),
  );
  const error = failed?.error?.message ?? '';
  const loading = !error && (periodsQuery.isPending || draftsQuery.isPending);
  const checking = !!period && readinessQuery.isFetching;
  const waking = useSlow(loading || (!!period && !error && readinessQuery.isPending));
  function reload() {
    void periodsQuery.refetch();
    void draftsQuery.refetch();
    if (period) {
      void readinessQuery.refetch();
      void publishedQuery.refetch();
    }
    if (appMode === 'institutional') void requestsQuery.refetch();
  }
  const selected = periods.find((p) => p.id === period);
  const currentReadiness = checked?.period.id === period ? checked : undefined;
  const periodDrafts = useMemo(
    () =>
      (drafts?.drafts ?? [])
        .filter((draft) => draft.period_id === period)
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)),
    [drafts, period],
  );
  const latest = periodDrafts[0];
  const currentDraft =
    latest?.data_version === `academic:${period}:revision:${currentReadiness?.period.revision}` &&
    latest.validated === true;
  const blockers = currentReadiness?.issues.filter((issue) => issue.severity === 'blocking') ?? [];
  const warnings = currentReadiness?.issues.filter((issue) => issue.severity !== 'blocking') ?? [];
  const publication = published?.find((item) => item.id === period && (item.revision ?? 0) > 0);
  const periodQuery = period ? `?period=${encodeURIComponent(period)}` : '';
  const pending = (requestsQuery.data?.requests ?? []).filter(
    (request) => request.status === 'pending' && (!period || request.period_id === period),
  );

  // One queue, most urgent first: blockers stop generation, then drafts, then requests.
  const queue: QueueItem[] = [
    ...blockers.map((issue, index): QueueItem => {
      const destination = readinessActionForIssue(issue, period);
      return {
        kind: 'blocker',
        key: `${issue.code}-${issue.record_id ?? index}`,
        title: issue.message,
        detail: 'Blocks schedule generation',
        to: destination.to,
        fix: destination.label,
      };
    }),
    ...(latest && latest.validated !== true
      ? [
          {
            kind: 'draft',
            key: `unvalidated-${latest.id}`,
            title: 'The latest draft has not been validated',
            detail: latest.title,
            draftId: latest.id,
            unvalidated: true,
          } as QueueItem,
        ]
      : []),
    ...pending.map(
      (request): QueueItem => ({
        kind: 'request',
        key: request.id,
        title: `${request.context.class.subject.code} · room change requested`,
        detail: `${request.context.class.section.name} · ${request.context.class.room.name} → ${request.context.proposed_room.name}`,
        request,
      }),
    ),
  ];
  const LIMIT = 5;
  const visible = showAll ? queue : queue.slice(0, LIMIT);

  const action = !period
    ? { label: 'Set up academic period', to: '/admin/academic' }
    : !currentReadiness
      ? null
      : !currentReadiness.ready
        ? blockers[0]
          ? { label: 'Resolve next blocker', to: readinessActionForIssue(blockers[0], period).to }
          : { label: 'Review scheduling readiness', to: `/admin/ai-scheduling${periodQuery}` }
        : currentDraft
          ? {
              label: 'Review saved draft',
              to: `/admin/schedule-manager/drafts/${encodeURIComponent(latest!.id)}?source=academic`,
            }
          : { label: 'Generate weekly schedule', to: `/admin/ai-scheduling${periodQuery}` };
  const workspaceLabel =
    appMode === 'institutional'
      ? 'Institutional workspace'
      : appMode === 'sandbox'
        ? 'Development sandbox'
        : 'Read-only presentation';
  const setupSteps = [
    {
      title: 'Academic setup',
      to: '/admin/academic',
      done:
        !!currentReadiness &&
        currentReadiness.programs > 0 &&
        currentReadiness.subjects > 0 &&
        currentReadiness.sections > 0 &&
        currentReadiness.offerings > 0,
    },
    {
      title: 'Rooms & faculty',
      to: '/admin/academic/resources',
      done:
        !!currentReadiness &&
        currentReadiness.faculty > 0 &&
        (currentReadiness.assigned_faculty ?? 0) > 0 &&
        currentReadiness.eligible_resources > 0,
    },
    // A published timetable came from a saved draft, so generating is done even when the term's
    // records have changed since (which makes the newest draft look out of date).
    { title: 'Generate schedule', to: '/admin/ai-scheduling', done: !!currentDraft || !!publication },
    {
      title: 'Publish & access',
      to: '/admin/calendar',
      done: !!publication,
      doneLabel: publication ? `Live · Rev ${publication.revision}` : undefined,
    },
  ];
  const nextSetupStep = setupSteps.findIndex((step) => !step.done);
  const periodOptions = periods.map((item) => ({ value: item.id, label: periodLabel(item) }));

  return (
    <section className="ws-page admin-overview" aria-labelledby="admin-dashboard-title">
      <WorkspaceHeader
        titleId="admin-dashboard-title"
        title="Scheduling overview"
        description={
          <>
            {selected ? periodLabel(selected) : 'Choose an academic period'} ·{' '}
            <StatusPill tone={appMode === 'institutional' ? 'success' : 'neutral'}>
              {workspaceLabel}
            </StatusPill>
          </>
        }
        actions={
          <>
            <WorkspaceSelect
              label="Academic period"
              value={period}
              options={periodOptions}
              placeholder="Choose an academic period"
              disabled={loading || periods.length === 0}
              onChange={setPeriod}
            />
            <Button
              variant="secondary"
              aria-label="Refresh scheduling readiness"
              title="Refresh scheduling data"
              disabled={loading || checking}
              onClick={reload}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
            {action && (
              <Link className="button" to={action.to}>
                {action.label}
              </Link>
            )}
          </>
        }
      />

      <WakingNotice show={waking} pending={loading} />
      {loading && <ClassSyncSkeleton layout="kpis" label="Loading scheduling data" />}

      {error && (
        <ErrorPanel
          title="Scheduling data is unavailable"
          message={error}
          fix="Check your connection, then retry. Nothing was changed."
          onRetry={reload}
        />
      )}

      {!loading && !error && period && currentReadiness && (
        <>
          <MetricStrip
            label="Academic period summary"
            items={[
              {
                label: 'Active sections',
                value: currentReadiness.sections,
                hint: 'Configured this period',
                to: `/admin/sections${periodQuery}`,
              },
              {
                label: 'Subject offerings',
                value: currentReadiness.offerings,
                hint: currentReadiness.offerings ? 'Saved for this period' : 'Setup needed',
                to: `/admin/offerings${periodQuery}`,
                attention: !currentReadiness.offerings,
              },
              {
                label: 'Schedulable spaces',
                value: currentReadiness.eligible_resources,
                hint: 'Candidate rooms',
                to: `/admin/academic/resources${periodQuery}`,
              },
              {
                label: 'Saved drafts',
                value: periodDrafts.length,
                hint: 'Recent results',
                to: '/admin/schedule-manager/drafts?source=academic',
              },
            ]}
          />

          <div className="ws-split">
            <section className="ws-card ws-card--flush" aria-labelledby="admin-queue-title">
              <div className="ws-card__head">
                <h2 id="admin-queue-title">Action queue</h2>
                <StatusPill tone={queue.length ? 'warning' : 'success'}>
                  {queue.length
                    ? `${queue.length} ${queue.length === 1 ? 'item needs' : 'items need'} you`
                    : 'All clear'}
                </StatusPill>
              </div>
              {queue.length === 0 ? (
                <div role="status" className="ws-empty">
                  <CheckCircle2 size={28} aria-hidden="true" color="var(--status-success)" />
                  <h3>Nothing is blocking this period</h3>
                  <p>
                    {currentReadiness.ready
                      ? 'No blocking requirements, hard conflicts or pending requests. You can generate or review a schedule.'
                      : 'No blocking requirements. Review any data notes before generation.'}
                  </p>
                </div>
              ) : (
                <ul className="ws-queue" aria-label="Items that need attention">
                  {visible.map((item) => (
                    <li key={item.key}>
                      <span className="ws-queue__icon" aria-hidden="true">
                        {item.kind === 'blocker' ? (
                          <AlertCircle size={18} />
                        ) : item.kind === 'draft' ? (
                          <ShieldAlert size={18} />
                        ) : (
                          <Inbox size={18} />
                        )}
                      </span>
                      <span className="ws-queue__copy">
                        <strong>{item.title}</strong>
                        <span>{item.detail}</span>
                      </span>
                      <Button
                        variant="secondary"
                        aria-label={`Inspect: ${item.title}`}
                        onClick={() => setInspect(item)}
                      >
                        Inspect
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {queue.length > LIMIT && (
                <div className="ws-card__foot">
                  <Button variant="ghost" onClick={() => setShowAll((value) => !value)}>
                    {showAll ? 'Show fewer' : `Show ${queue.length - LIMIT} more`}
                  </Button>
                </div>
              )}
              {warnings.length > 0 && (
                <details className="ws-card__foot admin-readiness-warnings">
                  <summary>
                    {warnings.length} {warnings.length === 1 ? 'data note' : 'data notes'}
                  </summary>
                  <ul>
                    {warnings.map((issue, index) => (
                      <li key={`${issue.code}-${issue.record_id ?? index}`}>{issue.message}</li>
                    ))}
                  </ul>
                </details>
              )}
            </section>

            <aside className="ws-stack" aria-label="Schedule health">
              <section className="ws-card" aria-labelledby="admin-publication-title">
                <div className="ws-card__head" style={{ padding: 0, border: 0 }}>
                  <h2 id="admin-publication-title">Published timetable</h2>
                  <StatusPill
                    tone={publicationError ? 'warning' : publication ? 'success' : 'neutral'}
                  >
                    {publicationError
                      ? 'Unavailable'
                      : !published
                        ? 'Checking'
                        : publication
                          ? `Published · Rev ${publication.revision}`
                          : 'Unpublished'}
                  </StatusPill>
                </div>
                {publicationError ? (
                  <p className="ws-card__hint" role="status">
                    Publication status is unavailable.
                  </p>
                ) : !published ? (
                  <p className="ws-card__hint" role="status">
                    Checking publication status…
                  </p>
                ) : !publication ? (
                  <p className="ws-card__hint">No published timetable is recorded for this period.</p>
                ) : null}
                {latest ? (
                  <p className="ws-card__hint">
                    Latest draft: {latest.title} · {when(latest.created_at)} · {latest.session_count}{' '}
                    sessions ·{' '}
                    {latest.validated === true
                      ? `${latest.hard_conflict_count ?? 0} hard conflicts`
                      : 'Validation not confirmed'}
                  </p>
                ) : (
                  <p className="ws-card__hint">
                    No saved draft is recorded in the loaded results for this period.
                  </p>
                )}
                <p>
                  <Link className="admin-inline-action" to={`/admin/calendar${periodQuery}`}>
                    View timetable <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </p>
              </section>

              <section className="ws-card" aria-labelledby="admin-journey-title">
                <h2 id="admin-journey-title">Setup journey</h2>
                <ol className="ws-journey" aria-label="Administrator setup journey">
                  {setupSteps.map((step, index) => {
                    const state = step.done ? (step.doneLabel ?? 'Done') : index === nextSetupStep ? 'Next' : 'Later';
                    return (
                      <li key={step.title}>
                        <Link
                          to={step.to}
                          aria-current={index === nextSetupStep ? 'step' : undefined}
                          data-state={step.done ? 'done' : index === nextSetupStep ? 'next' : 'later'}
                        >
                          <span>{step.title}</span>
                          <StatusPill
                            tone={step.done ? 'success' : index === nextSetupStep ? 'info' : 'neutral'}
                          >
                            {state}
                          </StatusPill>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              </section>

              <nav className="ws-card ws-quicklinks" aria-label="Quick links">
                <Link to="/admin/rooms">
                  <DoorOpen size={16} aria-hidden="true" /> Rooms
                </Link>
                <Link to="/admin/reports">
                  <FileBarChart size={16} aria-hidden="true" /> Reports
                </Link>
                <Link to="/admin/schedule-manager/drafts?source=academic">
                  <ClipboardList size={16} aria-hidden="true" /> Saved drafts
                </Link>
              </nav>
            </aside>
          </div>
          {drafts?.has_more && (
            <p className="ws-card__hint">
              Draft count reflects the recent results loaded here.{' '}
              <Link to="/admin/schedule-manager/drafts?source=academic">Open all drafts</Link>.
            </p>
          )}
        </>
      )}

      {!loading && !error && !period && (
        <section className="ws-card">
          <EmptyPanel
            icon={ClipboardList}
            title="Choose or create an academic period"
            actions={
              <Link className="button button--secondary" to="/admin/academic">
                Open Academic Setup
              </Link>
            }
          >
            Once selected, this overview shows saved records, readiness and what needs your
            attention for that period.
            {periods.length === 0 ? ' No periods are available yet.' : ''}
          </EmptyPanel>
        </section>
      )}

      {!loading && !error && period && !currentReadiness && (
        <div className="admin-checking-state" role="status" aria-live="polite">
          <ClassSyncInlineSpinner />
          Checking academic readiness…
        </div>
      )}

      {inspect && (
        <QueueDrawer item={inspect} period={period} onClose={() => setInspect(null)} />
      )}
    </section>
  );
}

function QueueDrawer({ item, period, onClose }: { item: QueueItem; period: string; onClose: () => void }) {
  if (item.kind === 'blocker')
    return (
      <SlideOverDrawer
        title="Blocking requirement"
        eyebrow="Needs to be fixed before generation"
        onClose={onClose}
        primary={
          <Link className="button" to={item.to} onClick={onClose}>
            {item.fix}
          </Link>
        }
      >
        <div className="ws-callout ws-callout--danger">
          <p>
            <strong>{item.title}</strong>
          </p>
        </div>
        <p>
          The scheduler will not generate a timetable for this period until this requirement is
          met. Nothing is changed by opening this panel.
        </p>
        <p className="ws-card__hint">
          {item.fix} opens the page where this is set. Your period stays selected
          {period ? '' : ' once you choose one'}.
        </p>
      </SlideOverDrawer>
    );
  if (item.kind === 'draft')
    return (
      <SlideOverDrawer
        title="Draft needs validation"
        eyebrow="Latest saved draft"
        onClose={onClose}
        primary={
          <Link className="button" to="/admin/conflicts" onClick={onClose}>
            Open Conflict Center
          </Link>
        }
      >
        <dl className="ws-facts">
          <div>
            <dt>Draft</dt>
            <dd>{item.detail}</dd>
          </div>
          <div>
            <dt>Result</dt>
            <dd>{item.title}</dd>
          </div>
        </dl>
        <p>
          Validation was not confirmed for this draft, so it cannot be treated as conflict-free.
          The Conflict Center checks it against its saved academic snapshot, lists any overlap
          with the classes involved and suggests moves that are verified before you can apply one.
        </p>
      </SlideOverDrawer>
    );
  const { request } = item;
  return (
    <SlideOverDrawer
      title="Classroom change request"
      eyebrow="Awaiting your decision"
      onClose={onClose}
      primary={
        <Link
          className="button"
          to={`/admin/requests?review=${encodeURIComponent(request.id)}`}
          onClick={onClose}
        >
          Review and decide
        </Link>
      }
    >
      <dl className="ws-facts">
        <div>
          <dt>Class</dt>
          <dd>
            <span className="ws-code">{request.context.class.subject.code}</span> ·{' '}
            {request.context.class.subject.name}
          </dd>
        </div>
        <div>
          <dt>Section</dt>
          <dd>{request.context.class.section.name}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>{request.context.class.date}</dd>
        </div>
        <div>
          <dt>Room change</dt>
          <dd>
            {request.context.class.room.name} → {request.context.proposed_room.name}
          </dd>
        </div>
        <div>
          <dt>Reason</dt>
          <dd>{request.reason}</dd>
        </div>
      </dl>
      <p className="ws-card__hint">
        Approving re-checks conflicts first and publishes the new room to the teacher and
        students.
      </p>
    </SlideOverDrawer>
  );
}
