import { useEffect, useRef, useState } from 'react';
import { getActivePeriod, setActivePeriod } from '../lib/active-period';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import {
  checkAcademicReadiness,
  generateAcademicSchedule,
  type AcademicReadiness,
  type AcademicPeriod,
} from '../lib/academic-api';
import {
  saveRunRevision,
  type GenerationInput,
  type GenerationResult,
} from '../lib/scheduling-api';
import { appMode } from '../config/runtime-config';
import { readinessActionForIssue } from '../lib/readiness-navigation';
const schedulingSandboxEnabled = appMode !== 'presentation';
import {
  defaultPeriod,
  periodLabel,
  readWorkspace,
  rememberWorkspace,
} from '../lib/workspace-context';
import { PolishSummary } from './PolishSummary';
import { SaveDraftPanel } from './SchedulingDraftPages';
import { SchedulingTimetable } from './SchedulingTimetable';
import { WeeklySchedulingPage } from './WeeklySchedulingPage';
import { IndependentValidation } from './TimetableValidation';
import {
  DraftSessionDrawer,
  DraftUnsavedBar,
  UnscheduledOfferingsDrawer,
} from '../components/scheduling/DraftCrudDrawers';
import { useDraftWorkingCopy } from '../lib/draft-availability';
import { draftPath } from '../lib/scheduling-labels';
import { ArrowRight } from 'lucide-react';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { InlineError } from '../components/ui/InlineError';
import { PageHeader } from '../components/layout/PageHeader';
import './scheduling.css';
import { draftsQuery, fetchPeriods, periodsKey, selectablePeriods } from '../lib/admin-queries';
import { AiSpotlight } from './AiSpotlight';
import { useAppQuery, useAppQueryClient, useAuthorityKey } from '../lib/app-query';

export function SchedulingSourcePage() {
  const [search] = useSearchParams();
  return (
    <div className="weekly-scheduler ux-generator">
      {appMode === 'sandbox' && search.get('source') === 'synthetic' ? (
        <>
          <p>Explicit synthetic engine test scenario</p>
          <WeeklySchedulingPage />
        </>
      ) : (
        <AcademicGenerationPage />
      )}
    </div>
  );
}
/** The setup screen for one issue, opening the named record when the server gave one. */
function fixPath(issue: AcademicReadiness['issues'][number], period: string) {
  const to = readinessActionForIssue(issue, period).to;
  return issue.record_id && !to.includes('#')
    ? `${to}&record=${encodeURIComponent(issue.record_id)}`
    : to;
}
export function ReadinessSummary({
  checked,
  hideHeader = false,
  hideNotes = false,
}: {
  checked: AcademicReadiness;
  hideHeader?: boolean;
  hideNotes?: boolean;
}) {
  const blocking = checked.issues.filter((i) => i.severity === 'blocking');
  const warnings = checked.issues.filter((i) => i.severity !== 'blocking');
  const groups = [
    {
      name: 'Curriculum and cohort',
      test: /curriculum|cohort/,
      action: 'Review curriculum sources',
      path: '/admin/subjects',
      reason:
        'Confirm the assigned cohort, exact prospectus codes and source review before generation.',
    },
    {
      name: 'Classroom requirements',
      test: /room|resource/,
      action: 'Review room requirements',
      path: '/admin/offerings',
      reason:
        'Review classroom requirements and eligible resources. Unverified rooms are not assumed suitable.',
    },
    {
      name: 'Faculty availability',
      test: /faculty|teacher|workload/,
      action: 'Review faculty availability',
      path: '/admin/teachers',
      reason: 'Check subject eligibility, availability and workload limits.',
    },
    {
      name: 'Teaching windows',
      test: /operating|placement|distinct_days|weekly_time/,
      action: 'Review teaching windows',
      path: '/admin/scheduling-constraints',
      reason: 'Recorded teaching windows must support every required meeting.',
    },
    {
      name: 'Academic period and calendar',
      test: /calendar/,
      action: 'Review academic calendar',
      path: '/admin/academic',
      reason: 'Enter the approved academic year, semester, effective dates and instructional days.',
    },
    {
      name: 'Scope and shared commitments',
      test: /scope|locked|commitment/,
      action: 'Review period scope and fixed assignments',
      path: '/admin/scheduling-constraints',
      reason:
        'Include all intended ICS, IBE and ITE offerings, shared rooms, faculty and locked sessions in this same period.',
    },
    {
      name: 'Subject offerings',
      test: /offering|subject|minute|pattern|reference|session|section|program/,
      action: 'Review subject offerings',
      path: '/admin/offerings',
      reason: 'Complete the required academic records and meeting patterns.',
    },
    {
      name: 'Institutional constraints',
      test: /.*/,
      action: 'Review constraints',
      path: '/admin/scheduling-constraints',
      reason: 'Review the recorded scheduling rules before generating.',
    },
  ];
  const remaining = [...blocking];
  const grouped = groups
    .map((g) => {
      const items = remaining.filter((i) => g.test.test(i.code));
      items.forEach((i) => remaining.splice(remaining.indexOf(i), 1));
      return { ...g, items };
    })
    .filter((g) => g.items.length);
  const teacherCount =
    checked.assigned_faculty ?? checked.inputs?.teachers?.length ?? checked.faculty;
  return (
    <section className="ux-readiness" aria-label="Academic readiness">
      {!hideHeader && (
        <div className="ux-section-heading">
          <h2>Readiness</h2>
          <StatusBadge tone={checked.ready ? 'success' : 'warning'}>
            {checked.ready
              ? 'Ready for generation'
              : `${blocking.length} blocking ${blocking.length === 1 ? 'issue' : 'issues'}`}
          </StatusBadge>
        </div>
      )}
      <div className="gen-metric-strip" aria-label="Period scope">
        <span>
          <strong data-numeric>{checked.sections}</strong> Sections
        </span>
        <span aria-hidden="true" className="gen-metric-strip__sep">
          ·
        </span>
        <span>
          <strong data-numeric>{checked.offerings}</strong> Offerings
        </span>
        <span aria-hidden="true" className="gen-metric-strip__sep">
          ·
        </span>
        <span>
          <strong data-numeric>{teacherCount}</strong>{' '}
          {checked.assigned_faculty != null || checked.inputs ? 'Teachers' : 'Faculty'}
        </span>
        <span aria-hidden="true" className="gen-metric-strip__sep">
          ·
        </span>
        <span>
          <strong data-numeric>{checked.eligible_resources}</strong> Rooms
        </span>
      </div>
      {blocking.length > 0 && (
        <section
          className="readiness-issues"
          id="readiness-issues"
          tabIndex={-1}
          aria-label="Requirements to resolve"
        >
          <h3>What needs attention</h3>
          {grouped.map((g) => (
            <article key={g.name} className="readiness-issue-group">
              <div>
                <h4>{g.name}</h4>
                <span>
                  {g.items.length} {g.items.length === 1 ? 'issue' : 'issues'}
                </span>
              </div>
              <p>
                {g.items.every((i) => i.code === 'no_eligible_room')
                  ? `${new Set(g.items.map((i) => i.record_id)).size} offerings need suitable classrooms. No classroom satisfies the recorded requirements.`
                  : g.reason}
              </p>
              <Link
                className="button button--secondary"
                to={g.path + '?period=' + encodeURIComponent(checked.period.id)}
              >
                {g.action}
              </Link>
              <details>
                <summary>Affected records and validation details</summary>
                <ul>
                  {g.items.map((i, n) => (
                    <li key={n}>
                      <p>{i.message}</p>
                      <Link className="text-action" to={fixPath(i, checked.period.id)}>
                        Review related academic data
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            </article>
          ))}
        </section>
      )}
      {!hideNotes && (warnings.length > 0 || checked.ready) && (
        <details className="readiness-notes">
          <summary>{warnings.length ? `${warnings.length} data notes` : 'Scope & suitability'}</summary>
          <p>
            Classroom candidates are checked against each offering's requirements. Their count does
            not confirm suitability. The solver determines feasibility; generation does not publish.
          </p>
          <ul>
            {warnings.map((i, n) => (
              <li key={n}>{i.message}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
function AcademicGenerationPage() {
  const [search, setSearch] = useSearchParams();
  const client = useAppQueryClient();
  const authority = useAuthorityKey();
  // A cached list paints the term picker at once.
  const [cached] = useState(() =>
    selectablePeriods(client.getQueryData(periodsKey(authority)) as never),
  );
  const [periods, setPeriods] = useState<AcademicPeriod[]>(cached?.periods ?? []),
    [period, setPeriod] = useState(
      search.get('period') || getActivePeriod() || readWorkspace('administrator').period,
    );
  const [checked, setChecked] = useState<AcademicReadiness | null>(null),
    [result, setResult] = useState<GenerationResult | null>(null);
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(!cached),
    [busy, setBusy] = useState(false),
    [retry, setRetry] = useState(0),
    [readinessError, setReadinessError] = useState(''),
    [readinessTry, setReadinessTry] = useState(0),
    [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'idle'>('idle');
  const drafts = useAppQuery({
    ...draftsQuery(authority),
    enabled: schedulingSandboxEnabled && !!period,
  });
  const active = useRef(false),
    heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!schedulingSandboxEnabled) return;
    let ignore = false;
    fetchPeriods(client, authority, false, search.get('period') ?? '')
      .then((v) => {
        if (!ignore) {
          setPeriods(v.periods);
          setPeriod((p) => defaultPeriod(v.periods, p));
        }
      })
      .catch((e) => {
        if (!ignore) setError(e.message);
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
    // The cache client and identity are stable for a mounted page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retry]);
  useEffect(() => {
    if (!period || !schedulingSandboxEnabled) return;
    let ignore = false;
    setChecked(null);
    setReadinessError('');
    checkAcademicReadiness(period)
      .then((v) => {
        if (!ignore) setChecked(v);
      })
      .catch((e) => {
        if (!ignore) setReadinessError(e instanceof Error ? e.message : 'Readiness could not be checked.');
      });
    setActivePeriod(period);
    rememberWorkspace('administrator', { ...readWorkspace('administrator'), period });
    return () => {
      ignore = true;
    };
  }, [period, retry, readinessTry]);
  useEffect(() => {
    if (result) heading.current?.focus();
  }, [result]);
  if (!schedulingSandboxEnabled)
    return (
      <p>
        Verified Administrator sign-in is required for academic scheduling. Local preview mutations
        are disabled in this build.
      </p>
    );
  async function generate() {
    if (!checked?.ready || active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    setResult(null);
    setSaveStatus('idle');
    try {
      setResult(await generateAcademicSchedule(checked.period.id, checked.period.revision));
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Generation was not confirmed. Recheck readiness and retry.',
      );
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  const latest = (drafts.data?.drafts ?? [])
    .filter((item) => item.period_id === period)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  const success =
    result && ['feasible', 'optimal'].includes(result.solver_status) && result.validation?.valid;
  // Publishing happens on the saved draft, so it is the active step once a save is confirmed.
  const afterGeneration = saveStatus === 'saved' ? 4 : saveStatus === 'saving' ? 3 : 2;
  const step = success ? afterGeneration : period ? 1 : 0;
  const blockingCount = checked ? checked.issues.filter((i) => i.severity === 'blocking').length : 0;
  const warnings = checked ? checked.issues.filter((i) => i.severity !== 'blocking') : [];
  const totalAllocatedMin = result ? result.coverage.reduce((n, c) => n + c.allocated_minutes, 0) : 0;
  const totalRequiredMin = result ? result.coverage.reduce((n, c) => n + c.required_minutes, 0) : 0;
  const formatHours = (mins: number) => {
    const h = mins / 60;
    return Number.isInteger(h) ? `${h} hrs` : `${h.toFixed(1)} hrs`;
  };
  return (
    <div className="ux-generation-flow scheduling-page" aria-busy={busy}>
      <PageHeader
        title="Generate a weekly timetable"
        meta={
          <span>
            Deterministic CP-SAT solver · Zero hard conflicts (H1–H15)
            {checked?.inputs?.synthetic ? ' · Sample data' : ''}
          </span>
        }
        actions={
          <>
            <Link
              className="button button--secondary"
              to={`/admin/academic${period ? '?period=' + encodeURIComponent(period) : ''}`}
            >
              Manage academic setup
            </Link>
            <Link className="button button--secondary" to="/admin/schedule-manager/drafts?source=academic">
              Saved Drafts
            </Link>
          </>
        }
      />
      <ol className="ux-steps" aria-label="Scheduling steps">
        {['Select period', 'Generate', 'Review', 'Save draft', 'Publish'].map((name, index) => (
          <li
            key={name}
            data-done={index < step || undefined}
            aria-current={index === step ? 'step' : undefined}
          >
            {name}
          </li>
        ))}
      </ol>
      <section className="workspace-card ux-generation-setup">
        <div className="gen-card__header">
          <label className="gen-card__period">
            Academic period
            <select
              value={period}
              disabled={busy}
              onChange={(e) => {
                setPeriod(e.target.value);
                setResult(null);
                setSaveStatus('idle');
                setError('');
                const next = new URLSearchParams(search);
                next.set('period', e.target.value);
                setSearch(next);
              }}
            >
              <option value="">Choose a period</option>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {periodLabel(p)}
                </option>
              ))}
            </select>
          </label>
          <div className="gen-card__badge">
            {period && !checked && !readinessError && (
              <StatusBadge tone="neutral">Checking…</StatusBadge>
            )}
            {checked && (
              <StatusBadge tone={checked.ready ? 'success' : 'warning'}>
                {checked.ready
                  ? 'Ready for generation'
                  : `${blockingCount} blocking ${blockingCount === 1 ? 'issue' : 'issues'}`}
              </StatusBadge>
            )}
          </div>
        </div>
        {loading && <ClassSyncSkeleton layout="kpis" label="Loading academic periods" />}
        {!loading && !periods.length && !error && (
          <section className="generation-empty-state">
            <h3>Start with academic setup</h3>
            <p>
              Create a period and add its calendar, curriculum, sections, faculty availability,
              classroom requirements and scheduling rules before generating.
            </p>
            <Link className="button" to="/admin/academic">
              Create an academic period
            </Link>
          </section>
        )}
        {period && !checked && !readinessError && (
          <section
            className="ux-readiness readiness-loading"
            aria-label="Academic readiness"
            aria-busy="true"
          >
            <p role="status">Checking sections, offerings, faculty and classrooms for this period…</p>
            <ClassSyncSkeleton layout="kpis" label="Checking readiness" />
          </section>
        )}
        {period && !checked && readinessError && (
          <div className="readiness-error">
            <InlineError
              title="Couldn't check readiness"
              message={readinessError}
              onRetry={() => setReadinessTry((n) => n + 1)}
            />
          </div>
        )}
        {checked && <ReadinessSummary checked={checked} hideHeader hideNotes />}
        <div className="gen-card__cta">
          <Button
            variant={result ? 'secondary' : 'primary'}
            loading={busy}
            disabled={!checked?.ready || busy}
            onClick={generate}
          >
            {busy ? 'Generating weekly schedule…' : 'Generate Weekly Schedule'}
          </Button>
          {checked && !checked.ready && (
            <Button
              variant="secondary"
              onClick={() => {
                document.getElementById('readiness-issues')?.focus();
                document.getElementById('readiness-issues')?.scrollIntoView({ block: 'start' });
              }}
            >
              Resolve Requirements
            </Button>
          )}
        </div>
        {checked && !checked.ready && (
          <p className="gen-card__blocked-note">
            {blockingCount} blocking {blockingCount === 1 ? 'issue' : 'issues'} must be resolved
            before generation.
          </p>
        )}
        {busy && (
          <p role="status">
            OR-Tools is checking the complete selected scope. You can review only after the server
            returns a validated result.
          </p>
        )}
        <div className="gen-card__footer">
          {checked && (warnings.length > 0 || checked.ready) && (
            <details className="readiness-notes">
              <summary>{warnings.length ? `${warnings.length} data notes` : 'Scope & suitability'}</summary>
              <p>
                Classroom candidates are checked against each offering's requirements. Their count
                does not confirm suitability. The solver determines feasibility; generation does not
                publish.
              </p>
              {warnings.length > 0 && (
                <ul>
                  {warnings.map((i, n) => (
                    <li key={n}>{i.message}</li>
                  ))}
                </ul>
              )}
            </details>
          )}
          <details className="gen-card__advanced">
            <summary>Advanced setup</summary>
            <div className="draft-actions">
              <Link
                className="button button--secondary"
                to={`/admin/academic${period ? '?period=' + encodeURIComponent(period) : ''}`}
              >
                Manage Academic Data
              </Link>
              <Link
                className="button button--secondary"
                to={'/admin/scheduling-constraints?period=' + encodeURIComponent(period)}
              >
                Teaching windows and solver objectives
              </Link>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setError('');
                  setRetry((n) => n + 1);
                }}
              >
                Recheck readiness
              </Button>
            </div>
          </details>
        </div>
      </section>
      {error && (
        <InlineError
          // A failed generation is not a failed read, so it says so.
          title={checked ? "Couldn't generate the timetable" : "Couldn't load scheduling data"}
          message={error}
          retryLabel={checked?.ready ? 'Retry generation' : 'Retry'}
          onRetry={() => {
            setError('');
            if (checked?.ready) void generate();
            else setRetry((n) => n + 1);
          }}
        />
      )}
      {latest && (
        <section className="ai-review" aria-labelledby="ai-spotlight-heading">
          <AiSpotlight
            compact
            headingId="ai-spotlight-heading"
            summary="Latest draft ready"
            action={
              <Link
                className="button button--secondary"
                to={`/admin/schedule-manager/drafts/${encodeURIComponent(latest.id)}?source=academic#ai-review`}
                state={{ runAi: true }}
              >
                Run Gemini AI Campus Analysis
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            }
          />
        </section>
      )}
      {result && (
        <section className="scheduler-result">
          <div className="ux-section-heading">
            <h2 ref={heading} tabIndex={-1}>
              Review generated timetable
            </h2>
            <StatusBadge tone={success ? 'success' : 'warning'}>
              {result.solver_status === 'infeasible'
                ? 'Infeasible — no solution satisfies these constraints'
                : result.solver_status === 'unknown'
                  ? 'Unknown — no validated solution returned'
                  : result.solver_status}
            </StatusBadge>
          </div>
          <div className="gen-metric-strip" aria-label="Generated schedule summary">
            <span>
              <strong data-numeric>
                {result.total_offerings_scheduled}/{result.total_offerings_requested}
              </strong>{' '}
              offerings
            </span>
            <span aria-hidden="true" className="gen-metric-strip__sep">
              ·
            </span>
            <span>
              <strong data-numeric>{result.assignments.length}</strong> sessions
            </span>
            <span aria-hidden="true" className="gen-metric-strip__sep">
              ·
            </span>
            <span>
              <strong data-numeric>
                {totalAllocatedMin === totalRequiredMin
                  ? formatHours(totalAllocatedMin)
                  : `${formatHours(totalAllocatedMin)}/${formatHours(totalRequiredMin)}`}
              </strong>
            </span>
            <span aria-hidden="true" className="gen-metric-strip__sep">
              ·
            </span>
            <span>
              <strong data-numeric>{result.hard_conflict_count ?? 'Not validated'}</strong>{' '}
              {result.hard_conflict_count === 1 ? 'conflict' : 'conflicts'}
            </span>
          </div>
          {!success && (
            <p>
              Review academic constraints and availability, then generate again. Unknown does not
              prove infeasibility.
            </p>
          )}
          <ul>
            {result.diagnostics.map((d, i) => (
              <li key={i}>{d.message}</li>
            ))}
          </ul>
          {success && checked?.inputs && result.metadata.polish && (
            <PolishSummary report={result.metadata.polish} input={checked.inputs} />
          )}
          {success && checked?.inputs && (
            <GeneratedScheduleReview
              key={result.run_id}
              period={checked.period}
              input={checked.inputs}
              result={result}
              onSaveStatus={setSaveStatus}
            />
          )}
        </section>
      )}
    </div>
  );
}

function GeneratedScheduleReview({
  period,
  input,
  result,
  onSaveStatus,
}: {
  period: AcademicPeriod;
  input: GenerationInput;
  result: GenerationResult;
  onSaveStatus: (status: 'saving' | 'saved' | 'idle') => void;
}) {
  const navigate = useNavigate();
  const editable = appMode === 'institutional';
  const editor = useDraftWorkingCopy({
    enabled: editable,
    baseKey: result.run_id,
    input,
    baseResult: result,
    persist: async ({ assignments, syncLocksFromAcademic, idempotencyKey }) => {
      onSaveStatus('saving');
      try {
        const saved = await saveRunRevision(result.run_id, {
          assignments,
          title: `${periodLabel(period)} — Edited Draft`,
          idempotency_key: idempotencyKey,
          sync_locks_from_academic: syncLocksFromAcademic,
        });
        onSaveStatus('saved');
        return saved;
      } catch (err) {
        onSaveStatus('idle');
        throw err;
      }
    },
    onSaved: (saved) => navigate(draftPath(saved.id, 'academic')),
  });

  const activeDrawer = editor.drawer;
  const editAssignment =
    activeDrawer?.kind === 'edit'
      ? editor.assignments.find((a) => a.id === activeDrawer.assignmentId)
      : undefined;

  return (
    <>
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
          input={input}
          assignments={editor.assignments}
          onInspectSession={(assignmentId) => editor.setDrawer({ kind: 'edit', assignmentId })}
          onOpenUnscheduled={() => editor.setDrawer({ kind: 'unscheduled' })}
          onDiscard={editor.discard}
          onSave={() => void editor.save()}
        />
      )}
      {!editor.dirty && (
        <SaveDraftPanel
          key={'save:' + result.run_id}
          result={result}
          source="academic"
          defaultTitle={`${periodLabel(period)} — Draft`}
          onStatus={onSaveStatus}
        />
      )}
      <SchedulingTimetable
        key={result.run_id}
        input={editor.effectiveInput}
        result={editor.dirty ? editor.workingResult : result}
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
      />
      <IndependentValidation input={editor.effectiveInput} assignments={editor.assignments} />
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
