import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import {
  loadSchedulingDraft,
  saveSchedulingDraft,
  schedulingSandboxEnabled,
  type DraftDetail,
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
  nextRevisionTitle,
  clockValue24,
  DAY_NAMES,
  draftPath,
  readableText,
} from '../lib/scheduling-labels';
import { InlineError } from '../components/ui/InlineError';
import { TabPanel, Tabs } from '../components/ui/Tabs';
import { displayDraftTitle } from '../lib/draft-title';
import { useAppQuery, useAuthorityKey } from '../lib/app-query';
import { timetableRequest } from '../lib/publication-api';
import '../components/workspace/workspace.css';
import { PageHeader } from '../components/layout/PageHeader';
import { KpiStrip } from '../components/layout/KpiStrip';
import { MetaDetails } from '../components/layout/MetaDetails';
import './scheduling.css';
import { PublicationPanel } from './PublicationPanel';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { DraftListContent } from './SavedDraftsList';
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
        <DraftDetailTabs
          draft={draft}
          source={source}
          editable={editable}
          back={back}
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
  back,
  heading,
}: {
  draft: DraftDetail;
  source: 'synthetic' | 'academic';
  editable: boolean;
  back: string;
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
  const liveRevision = useLiveRevision(draft);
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
  const items = [
    { id: 'timetable', label: 'Timetable', badge: draft.generation_result.assignments.length },
    { id: 'insights', label: 'Gemini Insights' },
    { id: 'publish', label: 'Publish & Exceptions' },
    { id: 'validation', label: 'Validation & History', badge: draft.hard_conflict_count },
  ];
  const panel = (id: DraftTab, children: ReactNode) => (
    <TabPanel idPrefix="draft" id={id} active={tab === id}>
      {children}
    </TabPanel>
  );
  return (
    <>
      <PageHeader
        title={displayDraftTitle(draft.title)}
        titleId="saved-draft-title"
        titleRef={heading}
        back={
          <Link className="page-header__back" to={back}>
            Back to Saved Drafts
          </Link>
        }
        meta={
          <>
            {liveRevision ? (
              <StatusBadge tone="success">{`Live · Rev ${liveRevision}`}</StatusBadge>
            ) : (
              <StatusBadge tone="neutral">Saved draft</StatusBadge>
            )}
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
      <Tabs label="Saved draft sections" idPrefix="draft" items={items} value={tab} onChange={choose} />
      {panel(
        'timetable',
        <SchedulingTimetable
          key={draft.id}
          input={draft.input_snapshot}
          result={draft.generation_result}
          onFindSlot={editable ? (id) => choose('insights', { findSlot: id }) : undefined}
          detail={
            editable
              ? (id) => (
                  <DraftAssignmentEditor
                    draft={draft}
                    target={{ id, request: 1 }}
                    onSaved={(value) => navigate(draftPath(value.id, 'academic'))}
                  />
                )
              : undefined
          }
        />,
      )}
      {panel(
        'insights',
        editable ? (
          <DraftAiReview draft={draft} />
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
          <PublicationPanel draft={draft} source={source} />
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
          <section className="draft-validation" aria-label="Saved draft validation">
            <CheckCircle2 size={20} aria-hidden="true" />
            <div>
              <h2>Independent validation</h2>
              <p>Passed · saved assignments satisfy the input snapshot.</p>
            </div>
          </section>
          <MetaDetails summary="Saved draft provenance">
            <p>
              {draft.source === 'synthetic-preview'
                ? 'Synthetic preview'
                : draft.source === 'development-entered'
                  ? 'Development-entered academic data'
                  : 'Institutional data'}{' '}
              · Immutable snapshot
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
        </>,
      )}
    </>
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
  const [start, setStart] = useState(assignments[0] ? clockValue24(assignments[0].start) : '08:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFailure();
  const selected = assignments.find((item) => item.id === selectedId);
  function select(id: string) {
    const assignment = assignments.find((item) => item.id === id);
    if (!assignment) return;
    setSelectedId(id);
    setRoom(assignment.room_id);
    setDay(assignment.day);
    setStart(clockValue24(assignment.start));
  }
  useEffect(() => {
    if (!target) return;
    select(target.id);
    section.current?.scrollIntoView?.({ block: 'start' });
    // After the drawer has placed its own focus, so the class picker is where focus lands.
    const focus = window.setTimeout(() => picker.current?.focus({ preventScroll: true }), 0);
    return () => window.clearTimeout(focus);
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
        title: nextRevisionTitle(draft.title),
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
