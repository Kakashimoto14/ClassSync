import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import {
  loadSchedulingDraft,
  saveDraftRevision,
  saveSchedulingDraft,
  schedulingSandboxEnabled,
  type DraftDetail,
  type GenerationResult,
  type ScheduleAnalysis,
} from '../lib/scheduling-api';
import { DraftAiReview } from './DraftAiReview';
import { appMode } from '../config/runtime-config';
const schedulingWorkspaceEnabled = appMode === 'institutional' || schedulingSandboxEnabled;
import { SchedulingTimetable } from './SchedulingTimetable';
import {
  DraftSessionDrawer,
  DraftUnsavedBar,
  UnscheduledOfferingsDrawer,
} from '../components/scheduling/DraftCrudDrawers';
import { useDraftWorkingCopy } from '../lib/draft-availability';
import { draftPath, nextRevisionTitle } from '../lib/scheduling-labels';
import { InlineError } from '../components/ui/InlineError';
import { TabPanel, Tabs } from '../components/ui/Tabs';
import { displayDraftTitle } from '../lib/draft-title';
import { useAppQuery, useAuthorityKey } from '../lib/app-query';
import { timetableRequest } from '../lib/publication-api';
import '../components/workspace/workspace.css';
import { PageHeader } from '../components/layout/PageHeader';
import { MetaDetails } from '../components/layout/MetaDetails';
import './scheduling.css';
import { PublicationPanel } from './PublicationPanel';
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { DraftListContent } from './SavedDraftsList';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';

const created = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const formatHours = (minutes: number) => {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours} hrs` : `${hours.toFixed(1)} hrs`;
};

const humanActorLabel = (actor: string | null | undefined) => {
  const trimmed = actor?.trim() ?? '';
  if (!trimmed) return 'Administrator';
  if (trimmed.includes('@') || trimmed.includes(' ')) return trimmed;
  if (/^(administrator|system)$/i.test(trimmed)) {
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  }
  return 'Administrator';
};

export function SaveDraftPanel({
  result,
  source = 'synthetic',
  defaultTitle,
  onStatus,
}: {
  result: GenerationResult;
  source?: 'synthetic' | 'academic';
  defaultTitle?: string;
  onStatus?: (status: 'saving' | 'saved' | 'idle') => void;
}) {
  const [title, setTitle] = useState(defaultTitle ?? `${result.period_id} — review draft`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFailure();
  const [saved, setSaved] = useState<DraftDetail | null>(null);
  const [key] = useState(() => crypto.randomUUID());
  const active = useRef(false);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (saved) savedHeading.current?.focus();
  }, [saved]);
  async function save() {
    if (active.current || saved || !title.trim()) return;
    active.current = true;
    setBusy(true);
    setError('');
    onStatus?.('saving');
    try {
      const body = {
        run_id: result.run_id,
        input_hash: result.input_hash,
        title: title.trim(),
        idempotency_key: key,
      };
      setSaved(
        await (source === 'academic'
          ? saveSchedulingDraft(body, source)
          : saveSchedulingDraft(body)),
      );
      onStatus?.('saved');
    } catch (e) {
      onStatus?.('idle');
      setError(e, 'Draft save failed. Retry safely.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="workspace-card draft-save"
      aria-labelledby="save-draft-heading"
      aria-busy={busy}
    >
      <h3 id="save-draft-heading" ref={savedHeading} tabIndex={-1}>
        {saved ? 'Draft saved' : 'Keep this validated timetable'}
      </h3>
      {saved ? (
        <>
          <p role="status">Saved as “{saved.title}”. Draft · Unpublished.</p>
          <Link className="button" to={draftPath(saved.id, source)}>
            Open saved draft
          </Link>
          <Link
            className="text-action"
            to={`/admin/schedule-manager/drafts${source === 'academic' ? '?source=academic' : ''}`}
          >
            View Saved Drafts
          </Link>
        </>
      ) : (
        <>
          <label>
            Draft title
            <input
              value={title}
              maxLength={160}
              disabled={busy}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <Button onClick={save} loading={busy} disabled={busy || !title.trim()}>
            {busy ? 'Saving draft…' : 'Save Draft'}
          </Button>
          <p role="status">
            {busy
              ? 'Saving the validated server-held timetable. Please wait.'
              : 'Saving creates an unpublished draft. Student and Teacher schedules stay unchanged.'}
          </p>
          <FailureBanner failure={error}>
            {' '}
            Retry with the same title, or check Saved Drafts if the connection was interrupted.
          </FailureBanner>
        </>
      )}
    </section>
  );
}

function DraftUnavailable() {
  return (
    <p>
      The saved synthetic-draft workflow is available only in the development scheduling sandbox.
    </p>
  );
}

export function SavedDraftsPage() {
  const [search, setSearch] = useSearchParams();
  const source =
    appMode !== 'institutional' && search.get('source') === 'synthetic' ? 'synthetic' : 'academic';
  return (
    <DraftListContent
      key={source}
      source={source}
      onSource={(value) => {
        const next = new URLSearchParams(search);
        next.set('source', value);
        setSearch(next);
      }}
    />
  );
}

export function SavedDraftDetailPage() {
  const { draftId = '' } = useParams();
  const [search] = useSearchParams();
  const source =
    appMode === 'institutional' || search.get('source') === 'academic' ? 'academic' : 'synthetic';
  return <DraftDetailContent key={`${source}:${draftId}`} draftId={draftId} source={source} />;
}

function DraftDetailContent({
  draftId,
  source,
}: {
  draftId: string;
  source: 'synthetic' | 'academic';
}) {
  const [draft, setDraft] = useState<DraftDetail | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const editable = source === 'academic' && appMode === 'institutional';
  useEffect(() => {
    if (!schedulingWorkspaceEnabled) return;
    let ignore = false;
    (source === 'academic' ? loadSchedulingDraft(draftId, source) : loadSchedulingDraft(draftId))
      .then((value) => {
        if (!ignore) setDraft(value);
      })
      .catch((e) => {
        if (!ignore) setError(e instanceof Error ? e.message : 'Draft unavailable.');
      });
    return () => {
      ignore = true;
    };
  }, [draftId, retry, source]);
  useEffect(() => {
    if (draft) heading.current?.focus({ preventScroll: true });
  }, [draft]);
  if (!schedulingWorkspaceEnabled) return <DraftUnavailable />;
  return (
    <div className="weekly-scheduler scheduling-page">
      {!draft && !error && <ClassSyncSkeleton layout="timetable" label="Loading saved timetable" />}
      {error && (
        <InlineError
          title="Couldn't load this draft"
          message={error}
          onRetry={() => {
            setError('');
            setRetry((n) => n + 1);
          }}
        />
      )}
      {draft && (
        <DraftDetailTabs
          draft={draft}
          source={source}
          editable={editable}
          heading={heading}
        />
      )}
    </div>
  );
}

const DRAFT_TABS = ['timetable', 'insights', 'publish', 'validation'] as const;
type DraftTab = (typeof DRAFT_TABS)[number];

/** The live revision of the draft's period, when this draft is the one behind it. */
function useLiveRevision(draft: DraftDetail) {
  const authority = useAuthorityKey();
  const history = useAppQuery({
    queryKey: ['admin', authority, 'live-draft', draft.input_snapshot.period_id],
    enabled: appMode === 'institutional',
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      const result = await timetableRequest<{ versions: { draft_id: string; revision: number }[] }>(
        `history/${draft.input_snapshot.period_id}?dataset=institutional&limit=1`,
      );
      return result.versions?.[0] ?? null;
    },
  });
  const live = history.data;
  return live && live.draft_id === draft.id ? live.revision : null;
}

function DraftDetailTabs({
  draft,
  source,
  editable,
  heading,
}: {
  draft: DraftDetail;
  source: 'synthetic' | 'academic';
  editable: boolean;
  heading: React.RefObject<HTMLHeadingElement | null>;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const arrival = location.state as { runAi?: boolean; findSlot?: string } | null;
  const wanted = params.get('tab');
  // Pressing Run on the generation page or "Find a better slot" arrives here for Gemini Insights.
  const [tab, setTab] = useState<DraftTab>(() =>
    DRAFT_TABS.includes(wanted as DraftTab)
      ? (wanted as DraftTab)
      : arrival?.runAi || arrival?.findSlot
        ? 'insights'
        : 'timetable',
  );
  const [aiAnalysis, setAiAnalysis] = useState<ScheduleAnalysis | null>(null);
  const liveRevision = useLiveRevision(draft);

  const editor = useDraftWorkingCopy({
    enabled: editable,
    baseKey: draft.id,
    input: draft.input_snapshot,
    baseResult: draft.generation_result,
    persist: ({ assignments, syncLocksFromAcademic, idempotencyKey }) =>
      saveDraftRevision(draft.id, {
        assignments,
        title: nextRevisionTitle(draft.title),
        idempotency_key: idempotencyKey,
        sync_locks_from_academic: syncLocksFromAcademic,
      }),
    onSaved: (value) => navigate(draftPath(value.id, 'academic')),
  });

  const choose = (next: string, state?: unknown) => {
    const value = next as DraftTab;
    setTab(value);
    const search = new URLSearchParams(location.search);
    if (value === 'timetable') search.delete('tab');
    else search.set('tab', value);
    const text = search.toString();
    navigate(
      { pathname: location.pathname, search: text ? `?${text}` : '' },
      { replace: true, state: state ?? location.state },
    );
  };

  const liveConflictCount = editor.dirty ? editor.conflicts.length : (draft.hard_conflict_count ?? 0);
  const liveOfferingsScheduled = editor.dirty
    ? editor.coverage.scheduledCount
    : draft.offerings_scheduled;
  const liveOfferingsTotal = editor.dirty ? editor.coverage.totalCount : draft.offerings_requested;
  const liveSessionsCount = editor.dirty ? editor.assignments.length : draft.session_count;
  const liveAllocatedMin = editor.dirty ? editor.coverage.allocatedMinutes : draft.allocated_minutes;
  const liveRequiredMin = editor.dirty ? editor.coverage.requiredMinutes : draft.required_minutes;

  const publishBlockedReason =
    editor.conflicts.length > 0 || editor.coverage.unscheduled.length > 0
      ? 'Publish is blocked while hard H1–H15 conflicts or unscheduled offerings exist in your working edits. Resolve all conflicts and save a validated revision first.'
      : editor.dirty
        ? 'You have unsaved manual edits in this draft. Save a validated revision (or discard changes) before publishing.'
        : undefined;

  const items = [
    { id: 'timetable', label: 'Timetable', badge: liveSessionsCount },
    { id: 'insights', label: 'Gemini Insights' },
    { id: 'publish', label: 'Publish & Exceptions' },
    {
      id: 'validation',
      label: 'Validation & History',
      badge: liveConflictCount === 0 ? '✓' : liveConflictCount,
      badgeTone: liveConflictCount === 0 ? ('success' as const) : ('danger' as const),
    },
  ];
  const panel = (id: DraftTab, children: ReactNode) => (
    <TabPanel idPrefix="draft" id={id} active={tab === id}>
      {children}
    </TabPanel>
  );

  const activeDrawer = editor.drawer;
  const editAssignment =
    activeDrawer?.kind === 'edit'
      ? editor.assignments.find((a) => a.id === activeDrawer.assignmentId)
      : undefined;
  const hoursSummary =
    liveAllocatedMin === liveRequiredMin
      ? formatHours(liveAllocatedMin)
      : `${formatHours(liveAllocatedMin)} / ${formatHours(liveRequiredMin)}`;

  return (
    <>
      <PageHeader
        title={displayDraftTitle(draft.title)}
        titleId="saved-draft-title"
        titleRef={heading}
        meta={
          <>
            {liveRevision ? (
              <StatusBadge tone="success">{`Live · Rev ${liveRevision}`}</StatusBadge>
            ) : (
              <StatusBadge tone="neutral">Saved draft</StatusBadge>
            )}
            <StatusBadge
              tone={
                editor.dirty && (liveConflictCount > 0 || editor.coverage.unscheduled.length > 0)
                  ? 'warning'
                  : 'success'
              }
            >
              {editor.dirty
                ? liveConflictCount > 0 || editor.coverage.unscheduled.length > 0
                  ? `${liveConflictCount} hard ${liveConflictCount === 1 ? 'conflict' : 'conflicts'} · Unsaved edits`
                  : 'Validated · Unsaved edits'
                : `Validated · ${draft.solver_status}`}
            </StatusBadge>
            <span>
              Saved <time dateTime={draft.created_at}>{created(draft.created_at)}</time>
            </span>
          </>
        }
      />
      <div className="draft-summary-strip" aria-label="Draft summary">
        <span>
          <strong data-numeric>
            {liveOfferingsScheduled}/{liveOfferingsTotal}
          </strong>{' '}
          offerings
        </span>
        <span aria-hidden="true" className="draft-summary-strip__sep">
          ·
        </span>
        <span>
          <strong data-numeric>{liveSessionsCount}</strong>{' '}
          {liveSessionsCount === 1 ? 'session' : 'sessions'}
        </span>
        <span aria-hidden="true" className="draft-summary-strip__sep">
          ·
        </span>
        <span>
          <strong data-numeric>{hoursSummary}</strong>
        </span>
        <span aria-hidden="true" className="draft-summary-strip__sep">
          ·
        </span>
        <span className={liveConflictCount > 0 ? 'draft-summary-strip__danger' : 'draft-summary-strip__ok'}>
          <strong data-numeric>{liveConflictCount}</strong>{' '}
          {liveConflictCount === 1 ? 'conflict' : 'conflicts'}
        </span>
      </div>
      {editable && (
        <DraftUnsavedBar
          dirty={editor.dirty}
          locksChanged={editor.locksChanged}
          validating={editor.validating}
          saving={editor.saving}
          canSave={editor.canSave}
          conflicts={editor.conflicts}
          validationError={editor.validationError}
          saveError={editor.saveError}
          scheduledCount={editor.coverage.scheduledCount}
          totalCount={editor.coverage.totalCount}
          input={draft.input_snapshot}
          assignments={editor.assignments}
          onInspectSession={(assignmentId) => {
            choose('timetable');
            editor.setDrawer({ kind: 'edit', assignmentId });
          }}
          onOpenUnscheduled={() => {
            choose('timetable');
            editor.setDrawer({ kind: 'unscheduled' });
          }}
          onDiscard={editor.discard}
          onSave={() => void editor.save()}
        />
      )}
      <Tabs label="Saved draft sections" idPrefix="draft" items={items} value={tab} onChange={choose} />
      {panel(
        'timetable',
        <SchedulingTimetable
          key={draft.id}
          input={editor.effectiveInput}
          result={editor.dirty ? editor.workingResult : draft.generation_result}
          crud={
            editable
              ? {
                  lockedIds: editor.stagedLockedIds,
                  conflictAssignmentIds: editor.conflictAssignmentIds,
                  scheduledCount: editor.coverage.scheduledCount,
                  totalOfferings: editor.coverage.totalCount,
                  unscheduledCount: editor.coverage.unscheduled.length,
                  bulkNotice: editor.bulkNotice,
                  onCardClick: (assignmentId) => editor.setDrawer({ kind: 'edit', assignmentId }),
                  onAddSession: (prefill) =>
                    editor.setDrawer({
                      kind: 'add',
                      day: prefill?.day,
                      start: prefill?.start,
                    }),
                  onOpenUnscheduled: () => editor.setDrawer({ kind: 'unscheduled' }),
                  onBulkDelete: editor.bulkDelete,
                  onBulkToggleLock: editor.bulkToggleLock,
                }
              : undefined
          }
        />,
      )}
      {panel(
        'insights',
        editable ? (
          <DraftAiReview
            draft={draft}
            analysis={aiAnalysis}
            onAnalysis={setAiAnalysis}
            staleAfterEdits={editor.dirty}
          />
        ) : (
          <EmptyStateCard
            icon={Sparkles}
            title="Insights need an institutional draft"
            detail="Sample drafts have no Gemini review."
          />
        ),
      )}
      {panel(
        'publish',
        <>
          <PublicationPanel draft={draft} source={source} blockedReason={publishBlockedReason} />
          {source === 'academic' && draft.input_snapshot.synthetic && (
            <Link
              className="button button--secondary"
              to={`/admin/calendar?review=${encodeURIComponent(draft.id)}`}
            >
              Review generated calendar
            </Link>
          )}
        </>,
      )}
      {panel(
        'validation',
        <>
          <section
            className={`draft-validation${
              editor.dirty && (liveConflictCount > 0 || editor.coverage.unscheduled.length > 0)
                ? ' draft-validation--warning'
                : ''
            }`}
            aria-label="Saved draft validation"
          >
            {editor.dirty && (liveConflictCount > 0 || editor.coverage.unscheduled.length > 0) ? (
              <AlertTriangle size={20} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={20} aria-hidden="true" />
            )}
            <div>
              <h2>Independent validation</h2>
              <p>
                {editor.dirty
                  ? editor.validating
                    ? 'Checking H1–H15 constraints on your working edits…'
                    : liveConflictCount > 0 || editor.coverage.unscheduled.length > 0
                      ? `Blocked · ${liveConflictCount} hard ${liveConflictCount === 1 ? 'conflict' : 'conflicts'} and ${editor.coverage.unscheduled.length} unscheduled ${editor.coverage.unscheduled.length === 1 ? 'offering' : 'offerings'} in unsaved working edits.`
                      : 'All H1–H15 constraints passed on working edits. Save validated revision to persist.'
                  : 'All H1–H15 constraints passed'}
              </p>
            </div>
          </section>
          <section className="workspace-card draft-provenance" aria-label="Draft provenance and lineage">
            <h3>Draft provenance &amp; lineage</h3>
            <dl className="draft-provenance__grid">
              <div>
                <dt>Data source</dt>
                <dd>
                  {draft.source === 'synthetic-preview'
                    ? 'Synthetic preview'
                    : draft.source === 'development-entered'
                      ? 'Development-entered academic data'
                      : 'Institutional data'}{' '}
                  · Immutable snapshot
                </dd>
              </div>
              <div>
                <dt>Created by</dt>
                <dd>{humanActorLabel(draft.creator)}</dd>
              </div>
              <div>
                <dt>Saved</dt>
                <dd>
                  <time dateTime={draft.created_at}>{created(draft.created_at)}</time>
                </dd>
              </div>
              <div>
                <dt>Solver &amp; optimization</dt>
                <dd>
                  {draft.generation_result.metadata.solver ?? 'OR-Tools CP-SAT'}{' '}
                  {draft.generation_result.metadata.solver_version} · seed{' '}
                  {draft.generation_result.metadata.seed}
                  {draft.generation_result.metadata.objective != null
                    ? ` · objective ${draft.generation_result.metadata.objective}`
                    : ''}
                  {draft.generation_result.metadata.best_bound != null
                    ? ` · bound ${draft.generation_result.metadata.best_bound}`
                    : ''}
                </dd>
              </div>
              <div>
                <dt>Coverage</dt>
                <dd>
                  <span data-numeric>
                    {draft.offerings_scheduled}/{draft.offerings_requested}
                  </span>{' '}
                  offerings · <span data-numeric>{draft.session_count}</span> sessions ·{' '}
                  <span data-numeric>{formatHours(draft.allocated_minutes)}</span>
                </dd>
              </div>
              <div>
                <dt>Data version</dt>
                <dd>
                  <span data-numeric>{draft.data_version}</span> · Schema{' '}
                  <span data-numeric>v{draft.schema_version}</span>
                </dd>
              </div>
            </dl>
            <MetaDetails summary="Technical references & hash">
              <p>Draft reference: {draft.id}</p>
              <p>Run: {draft.run_id}</p>
              <p>Input SHA-256: {draft.input_hash}</p>
            </MetaDetails>
          </section>
        </>,
      )}
      {editable && editor.drawer?.kind === 'edit' && editAssignment && (
        <DraftSessionDrawer
          key={`edit:${editAssignment.id}`}
          mode="edit"
          input={editor.effectiveInput}
          assignments={editor.assignments}
          assignment={editAssignment}
          isLocked={editor.stagedLockedIds.has(editAssignment.id)}
          conflicts={editor.conflicts}
          onToggleLock={editor.toggleLock}
          onApply={editor.applySession}
          onDelete={editor.deleteSession}
          onFindSlot={
            !editor.dirty
              ? (id) => {
                  editor.setDrawer(null);
                  choose('insights', { findSlot: id });
                }
              : undefined
          }
          onClose={() => editor.setDrawer(null)}
        />
      )}
      {editable && editor.drawer?.kind === 'add' && (
        <DraftSessionDrawer
          key={`add:${editor.drawer.offeringId ?? ''}:${editor.drawer.day ?? ''}:${editor.drawer.start ?? ''}`}
          mode="add"
          input={editor.effectiveInput}
          assignments={editor.assignments}
          initialOfferingId={editor.drawer.offeringId}
          initialDay={editor.drawer.day}
          initialStart={editor.drawer.start}
          isLocked={false}
          conflicts={editor.conflicts}
          onApply={editor.applySession}
          onClose={() => editor.setDrawer(null)}
        />
      )}
      {editable && editor.drawer?.kind === 'unscheduled' && (
        <UnscheduledOfferingsDrawer
          items={editor.coverage.unscheduled}
          totalCount={editor.coverage.totalCount}
          scheduledCount={editor.coverage.scheduledCount}
          onScheduleOffering={(offeringId) => editor.setDrawer({ kind: 'add', offeringId })}
          onClose={() => editor.setDrawer(null)}
        />
      )}
    </>
  );
}
