import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { MetaDetails } from '../components/layout/MetaDetails';
import { StatusPill } from '../components/workspace/StatusPill';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { FilterChips, FilterDisclosure } from '../components/workspace/FilterChips';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { EmptyPanel, ErrorPanel, WorkspaceHeader } from '../components/workspace/Panels';
import { listSchedulingDrafts, schedulingSandboxEnabled, type DraftList } from '../lib/scheduling-api';
import { draftPath } from '../lib/scheduling-labels';
import { periodsQuery, selectablePeriods } from '../lib/admin-queries';
import { timetableRequest } from '../lib/publication-api';
import { useAppQuery, useAuthorityKey } from '../lib/app-query';
import { getActivePeriod, setActivePeriod } from '../lib/active-period';
import { periodLabel, type WorkspacePeriod } from '../lib/workspace-context';
import { displayDraftTitle } from '../lib/draft-title';
import { appMode } from '../config/runtime-config';
import '../components/workspace/workspace.css';
import './scheduling.css';

const ALL = '';
const when = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

type Summary = DraftList['drafts'][number];

/**
 * Saved drafts as one scannable table that follows the Active Academic Period. Drafts are
 * append-only: there is no delete, and publishing happens on the draft's own page, so the
 * actions here are inspect, check conflicts and open.
 */
export function DraftListContent({
  source,
  onSource,
}: {
  source: 'synthetic' | 'academic';
  onSource: (value: string) => void;
}) {
  const authority = useAuthorityKey();
  const [data, setData] = useState<DraftList | null>(null);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [period, setPeriod] = useState(() => getActivePeriod());
  const [status, setStatus] = useState(ALL);
  const [openId, setOpenId] = useState('');
  const periods = useAppQuery({ ...periodsQuery(authority), select: (list) => selectablePeriods(list) });
  const published = useAppQuery({
    queryKey: ['admin', authority, 'published'],
    staleTime: 0,
    retry: false,
    queryFn: () =>
      timetableRequest<{ periods: WorkspacePeriod[] }>(appMode === 'sandbox' ? 'sandbox/periods' : 'periods'),
  });
  useEffect(() => {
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

  const periodList = useMemo(() => periods.data?.periods ?? [], [periods.data]);
  const labelFor = (id: string) => {
    const found = periodList.find((item) => item.id === id);
    return found ? periodLabel(found) : 'Academic period';
  };
  const drafts = useMemo(() => data?.drafts ?? [], [data]);
  // Only the draft behind the published timetable is live; its siblings are earlier or later work.
  const periodIds = useMemo(
    () =>
      [...new Set(drafts.map((draft) => draft.period_id))].filter((id) =>
        published.data?.periods.some((item) => item.id === id && (item.revision ?? 0) > 0),
      ),
    [drafts, published.data],
  );
  const liveByPeriod = useAppQuery({
    queryKey: ['admin', authority, 'live-drafts', periodIds.join(',')],
    enabled: periodIds.length > 0,
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      const found: Record<string, { draft_id: string; revision: number } | null> = {};
      await Promise.all(
        periodIds.map(async (id) => {
          const result = await timetableRequest<{ versions: { draft_id: string; revision: number }[] }>(
            `history/${id}?dataset=institutional&limit=1`,
          );
          found[id] = result.versions?.[0] ?? null;
        }),
      );
      return found;
    },
  });
  const liveDraft = (draft: Summary) => {
    const live = liveByPeriod.data?.[draft.period_id];
    return live && live.draft_id === draft.id ? live.revision : null;
  };
  const shown = drafts.filter(
    (draft) =>
      (!period || draft.period_id === period) &&
      (status === ALL || (status === 'validated' ? draft.validated === true : draft.validated !== true)),
  );
  const opened: Summary | undefined = drafts.find((draft) => draft.id === openId);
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
  const choosePeriod = (value: string) => {
    setPeriod(value);
    if (value) setActivePeriod(value);
  };
  const filters = [
    ...(period ? [{ key: 'period', label: 'Period', value: labelFor(period), onClear: () => setPeriod(ALL) }] : []),
    ...(status ? [{ key: 'status', label: 'Status', value: status === 'validated' ? 'Validated' : 'Not validated', onClear: () => setStatus(ALL) }] : []),
  ];
  const clearAll = () => {
    setPeriod(ALL);
    setStatus(ALL);
  };
  const periodOptions = [
    { value: ALL, label: 'All periods' },
    ...periodList.map((item) => ({ value: item.id, label: periodLabel(item) })),
  ];
  const empty = !!data && drafts.length === 0;

  return (
    <div className="ws-page weekly-scheduler scheduling-page">
      <WorkspaceHeader
        title="Saved drafts"
        description="Saved timetables to review, check and publish. The one marked Live is what everyone sees now."
        actions={
          <>
            <Link className="button button--secondary" to="/admin/academic">
              Guided stages
            </Link>
            {!empty && (
              <Link className="button" to="/admin/ai-scheduling">
                Generate Weekly Schedule
              </Link>
            )}
          </>
        }
      />
      <MetaDetails summary="About these drafts">
        <p>
          {appMode === 'institutional' ? 'University academic schedules' : 'Development sandbox'} ·{' '}
          {source === 'academic' ? 'Saved user-entered academic drafts' : 'Saved synthetic test drafts'} · Review before publishing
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
      {empty && (
        <section className="ws-card">
          <EmptyPanel
            icon={CalendarPlus}
            title="No saved drafts yet"
            actions={
              <Link className="button" to="/admin/ai-scheduling">
                Generate weekly schedule
              </Link>
            }
          >
            Generate and validate a timetable, then save it here to review and publish it.
          </EmptyPanel>
        </section>
      )}
      {data && !empty && (
        <section className="ws-card ws-card--flush" aria-label="Saved drafts">
          <div className="ws-toolbar" style={{ padding: '16px 20px 8px' }}>
            <FilterDisclosure label="Draft filters" count={filters.length} onClear={clearAll}>
              <WorkspaceSelect label="Academic period" value={period} options={periodOptions} onChange={choosePeriod} />
              <WorkspaceSelect
                label="Validation"
                value={status}
                options={[
                  { value: ALL, label: 'Any validation' },
                  { value: 'validated', label: 'Validated' },
                  { value: 'unvalidated', label: 'Not validated' },
                ]}
                onChange={setStatus}
              />
            </FilterDisclosure>
          </div>
          <div style={{ padding: '0 20px 12px' }}>
            <FilterChips filters={filters} onClearAll={clearAll} count={`${shown.length} of ${drafts.length} drafts`} />
          </div>
          {shown.length === 0 ? (
            <EmptyPanel
              icon={CalendarPlus}
              title="No drafts match these filters"
              actions={
                <Button variant="secondary" onClick={clearAll}>
                  Clear all filters
                </Button>
              }
            >
              {drafts.length} saved drafts exist; your filters hide them all.
            </EmptyPanel>
          ) : (
            <div className="ws-table-wrap">
              <table className="ws-table" aria-label="Saved scheduling drafts">
                <thead>
                  <tr>
                    <th scope="col">Draft</th>
                    <th scope="col">Period</th>
                    <th scope="col">Status</th>
                    <th scope="col" data-numeric>
                      Conflicts
                    </th>
                    <th scope="col">Saved</th>
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((draft) => {
                    const liveRevision = liveDraft(draft);
                    return (
                      <tr key={draft.id}>
                        <td data-label="Draft">
                          <div className="ws-cell-title">
                            <strong>{displayDraftTitle(draft.title)}</strong>
                            <small>
                              {draft.session_count} sessions · {draft.offerings_scheduled}/{draft.offerings_requested} offerings
                            </small>
                          </div>
                        </td>
                        <td data-label="Period">
                          <div className="ws-cell-title">
                            <span>{labelFor(draft.period_id)}</span>
                            {liveRevision ? (
                              <StatusPill tone="success">{`Live · Rev ${liveRevision}`}</StatusPill>
                            ) : null}
                          </div>
                        </td>
                        <td data-label="Status">
                          <StatusPill tone={draft.validated ? 'success' : 'warning'}>
                            {draft.validated ? 'Validated' : 'Not validated'}
                          </StatusPill>
                        </td>
                        <td data-label="Conflicts" data-numeric className="ws-code">
                          {draft.validated ? (draft.hard_conflict_count ?? 0) : '—'}
                        </td>
                        <td data-label="Saved">
                          <time dateTime={draft.created_at}>{when(draft.created_at)}</time>
                        </td>
                        <td data-label="">
                          <div className="ws-row-actions">
                            <Button
                              variant="secondary"
                              className="ws-row-action"
                              aria-label={`Inspect: ${displayDraftTitle(draft.title)}`}
                              onClick={() => setOpenId(draft.id)}
                            >
                              Inspect
                            </Button>
                            <Link
                              className="button button--secondary ws-row-action"
                              to={draftPath(draft.id, source)}
                              aria-label={`Open Draft: ${displayDraftTitle(draft.title)}`}
                            >
                              Open
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="ws-card__foot ws-row-actions">
            <Button variant="secondary" disabled={offset === 0} onClick={() => move(Math.max(0, offset - 25))}>
              Previous
            </Button>
            <Button variant="secondary" disabled={!data.has_more} onClick={() => move(offset + 25)}>
              Next
            </Button>
          </div>
        </section>
      )}
      {opened && (
        <SlideOverDrawer
          title={displayDraftTitle(opened.title)}
          eyebrow="Saved draft"
          cancelLabel="Close"
          onClose={() => setOpenId('')}
          primary={
            <Link className="button" to={draftPath(opened.id, source)}>
              Open draft to review and publish
            </Link>
          }
        >
          <dl className="ws-facts">
            <div>
              <dt>Period</dt>
              <dd>{labelFor(opened.period_id)}</dd>
            </div>
            <div>
              <dt>Saved</dt>
              <dd>{when(opened.created_at)}</dd>
            </div>
            <div>
              <dt>Validation</dt>
              <dd>{opened.validated ? `Validated · ${opened.hard_conflict_count ?? 0} hard conflicts` : 'Validation not confirmed'}</dd>
            </div>
            <div>
              <dt>Offerings</dt>
              <dd className="ws-code">
                {opened.offerings_scheduled}/{opened.offerings_requested} scheduled
              </dd>
            </div>
            <div>
              <dt>Sessions</dt>
              <dd className="ws-code">{opened.session_count}</dd>
            </div>
            <div>
              <dt>Contact minutes</dt>
              <dd className="ws-code">
                {opened.allocated_minutes}/{opened.required_minutes}
              </dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>
                {opened.source === 'development-entered'
                  ? 'Local academic records'
                  : opened.source === 'synthetic-preview'
                    ? 'Synthetic engine sample'
                    : 'Institutional'}
              </dd>
            </div>
          </dl>
          <p className="ws-card__hint">
            Drafts are never deleted or published from this list. <Link to={`/admin/conflicts?draft=${encodeURIComponent(opened.id)}`}>Check conflicts</Link>{' '}
            first, then open the draft to publish it.
          </p>
        </SlideOverDrawer>
      )}
    </div>
  );
}
