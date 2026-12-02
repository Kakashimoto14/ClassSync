import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import {
  listSchedulingDrafts,
  loadSchedulingDraft,
  saveSchedulingDraft,
  schedulingSandboxEnabled,
  type DraftDetail,
  type DraftList,
  type GenerationResult,
  type Assignment,
} from '../lib/scheduling-api';
import { saveDraftRevision } from '../lib/scheduling-api';
import { DraftAiReview } from './DraftAiReview';
import { appMode } from '../config/runtime-config';
const schedulingWorkspaceEnabled = appMode === 'institutional' || schedulingSandboxEnabled;
import { SchedulingTimetable } from './SchedulingTimetable';
import {
  assignmentLabel,
  clockLabel,
  DAY_NAMES,
  draftPath,
  readableText,
} from '../lib/scheduling-labels';
import { InlineError } from '../components/ui/InlineError';
import { StatusPill } from '../components/workspace/StatusPill';
import { ErrorPanel, WorkspaceHeader } from '../components/workspace/Panels';
import '../components/workspace/workspace.css';
import { PageHeader } from '../components/layout/PageHeader';
import { KpiStrip } from '../components/layout/KpiStrip';
import { MetaDetails } from '../components/layout/MetaDetails';
import './scheduling.css';
import { PublicationPanel } from './PublicationPanel';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';

const created = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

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

function DraftListContent({
  source,
  onSource,
}: {
  source: 'synthetic' | 'academic';
  onSource: (value: string) => void;
}) {
  const [data, setData] = useState<DraftList | null>(null);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!schedulingWorkspaceEnabled) return;
    let ignore = false;
    (source === 'academic' ? listSchedulingDrafts(offset, source) : listSchedulingDrafts(offset))
      .then((value) => {
        if (!ignore) setData(value);
      })
      .catch((e) => {
        if (!ignore) setError(e instanceof Error ? e.message : 'Draft list unavailable.');
      });
    return () => {
      ignore = true;
    };
  }, [offset, retry, source]);
  if (!schedulingWorkspaceEnabled) return <DraftUnavailable />;
  const reload = () => {
    setData(null);
    setError('');
    setRetry((n) => n + 1);
  };
  const move = (next: number) => {
    setData(null);
    setError('');
    setOffset(next);
  };
  return (
    <div className="weekly-scheduler scheduling-page">
      <WorkspaceHeader
        title="Saved drafts"
        description="Unpublished timetables awaiting review."
        actions={
          <>
            <Link className="button button--secondary" to="/admin/academic">
              Guided stages
            </Link>
            <Link className="button" to="/admin/ai-scheduling">
              Generate Weekly Schedule
            </Link>
          </>
        }
      />
      <MetaDetails summary="About these drafts">
        <p>
          {appMode === 'institutional' ? 'University academic schedules' : 'Development sandbox'} ·{' '}
          {source === 'academic'
            ? 'Saved user-entered academic drafts'
            : 'Saved synthetic test drafts'}{' '}
          · Unpublished
        </p>
      </MetaDetails>
      {schedulingSandboxEnabled && (
        <details>
          <summary>Browse another draft collection</summary>
          <label>
            Draft source
            <select value={source} onChange={(e) => onSource(e.target.value)}>
              <option value="academic">Academic schedules</option>
              <option value="synthetic">Engine test samples</option>
            </select>
          </label>
        </details>
      )}
      {!data && !error && <ClassSyncSkeleton layout="table" label="Loading saved drafts" />}
      {error && (
        <ErrorPanel
          title="Couldn't load saved drafts"
          message={error}
          fix="No draft was changed. Retry to load the list again."
          onRetry={reload}
        />
      )}
      {data && (
        <>
          <p role="status" className="ws-card__hint">
            {data.drafts.length
              ? `Showing ${offset + 1}–${offset + data.drafts.length} saved drafts.`
              : 'No saved drafts yet. Generate and validate a timetable, then save it here.'}
          </p>
          {data.drafts.length > 0 && (
            <div className="ws-card ws-card--flush">
              <div className="ws-table-wrap">
                <table className="ws-table" aria-label="Saved scheduling drafts">
                  <thead>
                    <tr>
                      <th scope="col">Draft</th>
                      <th scope="col">Saved</th>
                      <th scope="col" data-numeric>
                        Offerings
                      </th>
                      <th scope="col" data-numeric>
                        Sessions
                      </th>
                      <th scope="col">Status</th>
                      <th scope="col">
                        <span className="visually-hidden">Action</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.drafts.map((draft) => (
                      <tr key={draft.id}>
                        <td data-label="Draft">
                          <div className="ws-cell-title">
                            <strong>{draft.title}</strong>
                            <small>
                              {draft.source === 'development-entered'
                                ? 'Local academic records'
                                : draft.source === 'synthetic-preview'
                                  ? 'Synthetic engine sample'
                                  : 'Institutional'}
                            </small>
                          </div>
                        </td>
                        <td data-label="Saved">
                          <time dateTime={draft.created_at}>{created(draft.created_at)}</time>
                        </td>
                        <td data-label="Offerings" data-numeric className="ws-code">
                          {draft.offerings_scheduled}/{draft.offerings_requested}
                        </td>
                        <td data-label="Sessions" data-numeric className="ws-code">
                          {draft.session_count}
                        </td>
                        <td data-label="Status">
                          <div className="ws-cell-title">
                            <StatusPill tone="neutral">Draft · Unpublished</StatusPill>
                            <StatusPill tone={draft.validated ? 'success' : 'warning'}>
                              {draft.validated
                                ? `Validated · ${draft.hard_conflict_count} conflicts`
                                : 'Validation unavailable'}
                            </StatusPill>
                          </div>
                        </td>
                        <td data-label="">
                          <Link
                            className="button button--secondary ws-row-action"
                            to={draftPath(draft.id, source)}
                            aria-label={`Open Draft: ${draft.title}`}
                          >
                            Open Draft
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <nav className="draft-actions" aria-label="Saved drafts pagination">
            <Button
              variant="secondary"
              disabled={offset === 0}
              onClick={() => move(Math.max(0, offset - 25))}
            >
              Previous
            </Button>
            <Button variant="secondary" disabled={!data.has_more} onClick={() => move(offset + 25)}>
              Next
            </Button>
          </nav>
        </>
      )}
    </div>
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
  const navigate = useNavigate();
  const [editTarget, setEditTarget] = useState<{ id: string; request: number } | null>(null);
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
  const back = `/admin/schedule-manager/drafts${source === 'academic' ? '?source=academic' : ''}`;
  return (
    <div className="weekly-scheduler scheduling-page">
      {!draft && (
        <Link className="page-header__back" to={back}>
          Back to Saved Drafts
        </Link>
      )}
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
        <>
          <PageHeader
            title={draft.title}
            titleId="saved-draft-title"
            titleRef={heading}
            back={
              <Link className="page-header__back" to={back}>
                Back to Saved Drafts
              </Link>
            }
            meta={
              <>
                <StatusBadge tone="neutral">Draft · Unpublished</StatusBadge>
                <StatusBadge tone="success">{`Validated · ${draft.solver_status}`}</StatusBadge>
                <span>
                  Saved <time dateTime={draft.created_at}>{created(draft.created_at)}</time>
                </span>
              </>
            }
          />
          <KpiStrip
            label="Draft summary"
            items={[
              {
                label: 'Offerings scheduled',
                value: `${draft.offerings_scheduled}/${draft.offerings_requested}`,
              },
              { label: 'Weekly sessions', value: draft.session_count },
              {
                label: 'Instructional minutes',
                value: `${draft.allocated_minutes}/${draft.required_minutes}`,
              },
              { label: 'Hard conflicts', value: draft.hard_conflict_count },
            ]}
          />
          {editable && <DraftAiReview draft={draft} />}
          <SchedulingTimetable
            key={draft.id}
            input={draft.input_snapshot}
            result={draft.generation_result}
            onEdit={
              editable
                ? (id) => setEditTarget((current) => ({ id, request: (current?.request ?? 0) + 1 }))
                : undefined
            }
          />
          {editable && <DraftAssignmentEditor draft={draft} target={editTarget} onSaved={(value) => navigate(draftPath(value.id, 'academic'))} />}
          <PublicationPanel draft={draft} source={source} />
          {source === 'academic' && draft.input_snapshot.synthetic && (
            <Link
              className="button button--secondary"
              to={`/admin/calendar?review=${encodeURIComponent(draft.id)}`}
            >
              Review generated calendar
            </Link>
          )}
          <section aria-label="Saved draft validation">
            <h2>Independent validation</h2>
            <p>
              Passed: the complete saved assignments satisfy the input snapshot. No solver
              regeneration was performed.
            </p>
          </section>
          <MetaDetails summary="Saved draft provenance">
            <p>
              {draft.source === 'synthetic-preview'
                ? 'Synthetic preview'
                : draft.source === 'development-entered'
                  ? 'Development-entered academic data'
                  : 'Institutional data'}{' '}
              · Immutable draft snapshot. Publication creates a separate version; saving or
              reopening this draft never publishes it.
            </p>
            <p>Draft reference: {draft.id}</p>
            <p>
              Creator: {draft.creator} · Data version: {draft.data_version} · Schema:{' '}
              {draft.schema_version}
            </p>
            <p>Run: {draft.run_id}</p>
            <p>Input SHA-256: {draft.input_hash}</p>
            <p>
              {draft.generation_result.metadata.solver}{' '}
              {draft.generation_result.metadata.solver_version} · seed{' '}
              {draft.generation_result.metadata.seed} · objective{' '}
              {draft.generation_result.metadata.objective ?? 'unavailable'} · bound{' '}
              {draft.generation_result.metadata.best_bound ?? 'unavailable'}
            </p>
          </MetaDetails>
        </>
      )}
    </div>
  );
}

function DraftAssignmentEditor({
  draft,
  target,
  onSaved,
}: {
  draft: DraftDetail;
  target: { id: string; request: number } | null;
  onSaved: (draft: DraftDetail) => void;
}) {
  const section = useRef<HTMLElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const assignments: Assignment[] = draft.generation_result.assignments;
  const [selectedId, setSelectedId] = useState(assignments[0]?.id ?? '');
  const [room, setRoom] = useState(assignments[0]?.room_id ?? '');
  const [day, setDay] = useState(assignments[0]?.day ?? 0);
  const [start, setStart] = useState(assignments[0] ? clockLabel(assignments[0].start) : '08:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFailure();
  const selected = assignments.find((item) => item.id === selectedId);
  function select(id: string) {
    const assignment = assignments.find((item) => item.id === id);
    if (!assignment) return;
    setSelectedId(id);
    setRoom(assignment.room_id);
    setDay(assignment.day);
    setStart(clockLabel(assignment.start));
  }
  useEffect(() => {
    if (!target) return;
    select(target.id);
    section.current?.scrollIntoView?.({ block: 'start' });
    picker.current?.focus({ preventScroll: true });
    // Each card click is a new request, even for the same session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  async function save() {
    if (!selected || busy) return;
    const startMinutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
    const changed = assignments.map((item) => item.id === selected.id
      ? { ...item, room_id: room, day, start: startMinutes, end: startMinutes + selected.end - selected.start }
      : item);
    setBusy(true);
    setError('');
    try {
      const value = await saveDraftRevision(draft.id, {
        assignments: changed,
        title: `${draft.title} · revised`,
        idempotency_key: crypto.randomUUID(),
      });
      onSaved(value);
    } catch (e) {
      setError(e, 'Revision was not saved.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section ref={section} className="workspace-card draft-editor" aria-labelledby="draft-edit-heading" aria-busy={busy}>
      <h2 id="draft-edit-heading">Edit draft assignment</h2>
      <p>Saving creates a separate draft. This one stays unchanged.</p>
      <div className="panel-form"><label>Class assignment<select ref={picker} value={selectedId} onChange={(event) => select(event.target.value)}>{assignments.map((item) => <option key={item.id} value={item.id}>{assignmentLabel(item, draft.input_snapshot)}</option>)}</select></label>
      {selected && <>
        <label>Room<select value={room} onChange={(event) => setRoom(event.target.value)}>{(draft.input_snapshot.rooms ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Day<select value={day} onChange={(event) => setDay(Number(event.target.value))}>{DAY_NAMES.map((item, index) => <option key={item} value={index}>{item}</option>)}</select></label>
        <label>Start time<input type="time" value={start} onChange={(event) => setStart(event.target.value)} /></label>
      </>}</div>
      <FailureBanner
        failure={error}
        message={error ? readableText(error.message, assignments, draft.input_snapshot) : undefined}
      />
      <Button variant="secondary" loading={busy} disabled={busy || !selected} onClick={() => void save()}>Save validated revision</Button>
    </section>
  );
}
