import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Search } from 'lucide-react';
import {
  loadSchedulingDraft,
  schedulingSandboxEnabled,
  validateWeeklySchedule,
  type DraftDetail,
} from '../lib/scheduling-api';
import type { ValidationResult } from '../../../../packages/shared-types/src/scheduling';
import { SchedulingTimetable } from './SchedulingTimetable';
import { ConflictDrawer } from './ConflictDrawer';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { MetaDetails } from '../components/layout/MetaDetails';
import { MetricStrip } from '../components/workspace/MetricStrip';
import { StatusPill } from '../components/workspace/StatusPill';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { FilterChips } from '../components/workspace/FilterChips';
import { EmptyPanel, ErrorPanel, WorkspaceHeader } from '../components/workspace/Panels';
import { useToast } from '../components/workspace/Toast';
import './scheduling.css';
import { useAppQuery, useAuthorityKey } from '../lib/app-query';
import { draftsQuery } from '../lib/admin-queries';
import { describeFailure, type Failure } from '../lib/failure';
import { assignmentLabel, conflictType, draftPath, readableText } from '../lib/scheduling-labels';
import { displayDraftTitle } from '../lib/draft-title';
import { appMode } from '../config/runtime-config';
import { useActivePeriod } from '../lib/active-period';
const connectedWorkspace = appMode === 'institutional' || schedulingSandboxEnabled;
const DraftAiReview = lazy(() =>
  import('./DraftAiReview').then((module) => ({ default: module.DraftAiReview })),
);
const ALL = '';

export function ConflictCenterPage() {
  const listing = useAppQuery({
    ...draftsQuery(useAuthorityKey()),
    enabled: connectedWorkspace,
  });
  const drafts = listing.data?.drafts ?? [];
  const [chosen, setId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftDetail | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<Failure | null>(null);
  const [type, setType] = useState(ALL);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [analysis, setAnalysis] = useState(false);
  const [browse, setBrowse] = useState(false);
  const [toast, toaster] = useToast();
  const scroll = useRef(0);
  const [params] = useSearchParams();
  const activePeriod = useActivePeriod();
  // Start on the latest draft of the Active Academic Period, else the latest draft.
  const id =
    chosen ??
    (drafts.some((d) => d.id === params.get('draft')) ? params.get('draft') : null) ??
    drafts.find((d) => d.period_id === activePeriod)?.id ??
    drafts[0]?.id ??
    '';
  const loading = listing.isPending && connectedWorkspace;
  const listError = !listing.data && listing.error ? listing.error.message : '';

  useEffect(() => {
    if (!id || !connectedWorkspace) return;
    let ignore = false;
    setDraft(null);
    setResult(null);
    setError('');
    loadSchedulingDraft(id, 'academic')
      .then((v) => {
        if (!ignore) setDraft(v);
      })
      .catch((e) => {
        if (!ignore) setError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [id, retry]);

  async function check(target: DraftDetail | null = draft) {
    if (!target) return;
    setChecking(true);
    setCheckError(null);
    try {
      const next = await validateWeeklySchedule(
        target.input_snapshot,
        target.generation_result.assignments,
      );
      setResult(next);
      setCheckedAt(new Date());
    } catch (failure) {
      setResult(null);
      setCheckError(describeFailure(failure, 'Validation was not confirmed.'));
    } finally {
      setChecking(false);
    }
  }
  // Validation is deterministic and changes nothing, so it runs as soon as a draft is open.
  useEffect(() => {
    if (draft) void check(draft);
    // A new draft is the only trigger; "Check again" is the manual one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const conflicts = useMemo(() => result?.conflicts ?? [], [result]);
  const labelFor = (ids: string[] | undefined) =>
    draft
      ? (ids ?? [])
          .map((item) => draft.generation_result.assignments.find((a) => a.id === item))
          .filter((a): a is NonNullable<typeof a> => !!a)
          .map((a) => assignmentLabel(a, draft.input_snapshot))
      : [];
  const shown = conflicts.filter((item) => {
    if (type !== ALL && item.code !== type) return false;
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const text = `${item.message} ${labelFor(item.assignment_ids).join(' ')}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const typeOptions = [
    { value: ALL, label: 'All conflict types' },
    ...[...new Set(conflicts.map((item) => item.code))].map((code) => ({
      value: code,
      label: conflictType(code),
    })),
  ];
  const filters = [
    ...(type !== ALL
      ? [{ key: 'type', label: 'Type', value: conflictType(type), onClear: () => setType(ALL) }]
      : []),
    ...(query.trim()
      ? [{ key: 'q', label: 'Search', value: query.trim(), onClear: () => setQuery('') }]
      : []),
  ];
  const clearAll = () => {
    setType(ALL);
    setQuery('');
  };
  const reloadAll = () => {
    void listing.refetch();
    setRetry((n) => n + 1);
  };

  if (!connectedWorkspace)
    return (
      <p>
        Verified Administrator access is required. Local snapshot validation is disabled in this
        build.
      </p>
    );
  const opened = open !== null ? shown[open] : undefined;
  const assignmentCount = draft?.generation_result.assignments.length ?? 0;

  return (
    <div className="ws-page admin-conflicts scheduling-page">
      <WorkspaceHeader
        title="Conflict center"
        description="Check a saved timetable against its exact academic snapshot."
        actions={
          <div className="conflict-controls">
            <WorkspaceSelect
              label="Timetable draft"
              value={id}
              options={[
                ...drafts.map((d) => ({ value: d.id, label: displayDraftTitle(d.title) })),
                // A just-saved revision can be open before the list has refreshed.
                ...(draft && !drafts.some((d) => d.id === draft.id)
                  ? [{ value: draft.id, label: displayDraftTitle(draft.title) }]
                  : []),
              ]}
              placeholder={drafts.length ? 'Choose a draft' : 'No saved drafts'}
              disabled={!drafts.length}
              onChange={setId}
            />
            <Button
              loading={checking}
              disabled={!draft || checking}
              onClick={() => void check()}
            >
              {checking ? 'Checking constraints…' : result ? 'Check again' : 'Check for conflicts'}
            </Button>
            {draft && (
              <Link
                className="button button--secondary"
                to={`${draftPath(draft.id, 'academic')}&tab=insights`}
              >
                Gemini Insights
              </Link>
            )}
            <Button variant="secondary" disabled={!id || loading} onClick={reloadAll}>
              Reload draft
            </Button>
          </div>
        }
      />
      <MetaDetails summary="How validation works">
        <p>
          Validation is deterministic and independent. Gemini only suggests moves, which are
          validated the same way.
        </p>
      </MetaDetails>
      {(error || listError) && (
        <ErrorPanel
          title="Couldn't load saved timetables"
          message={error || listError}
          fix="Your saved drafts are unchanged. Retry, or reload the page if it keeps happening."
          onRetry={reloadAll}
        />
      )}
      {loading && <ClassSyncSkeleton layout="table" label="Loading saved timetables" />}
      {!loading && id && !draft && !error && !listError && (
        <section className="ws-card" aria-busy="true">
          <p role="status">Loading the saved timetable and its academic snapshot…</p>
          <ClassSyncSkeleton layout="table" rows={3} label="Loading the saved timetable" />
        </section>
      )}
      {!loading && !drafts.length && !error && !listError && (
        <section className="ws-card conflict-empty-state">
          <EmptyPanel
            icon={CheckCircle2}
            title="Generate a draft first"
            actions={
              <>
                <Link className="button" to="/admin/ai-scheduling">
                  Open schedule generation
                </Link>
                <Link className="button button--secondary" to="/admin/academic">
                  Review academic setup
                </Link>
              </>
            }
          >
            The conflict center reviews saved timetable drafts against their original academic
            inputs. It does not create schedules or publish changes.
          </EmptyPanel>
          <ul className="conflict-empty-checklist" aria-label="Checks run during validation">
            {[
              'Room, faculty and section overlaps',
              'Operating windows and availability',
              'Room and instructor eligibility',
              'Weekly and daily workload limits',
              'Required session minutes and patterns',
            ].map((item) => (
              <li key={item}>
                <span aria-hidden="true">✓</span>
                {item}
              </li>
            ))}
          </ul>
        </section>
      )}

      {draft && (
        <>
          <MetricStrip
            label="Validation summary"
            items={[
              {
                label: 'Hard conflicts',
                value: result ? result.hard_conflict_count : '—',
                hint: result ? (result.valid ? 'Verified clear' : 'Must be resolved') : 'Checking…',
                attention: !!result && !result.valid,
              },
              { label: 'Classes checked', value: assignmentCount, hint: draft.title },
              {
                label: 'Last check',
                value: checkedAt
                  ? checkedAt.toLocaleTimeString('en', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', hour12: true })
                  : '—',
                hint: 'Manila time · independent validator',
              },
            ]}
          />

          {checking && !result && <ClassSyncSkeleton layout="table" rows={3} label="Checking the timetable" />}
          {!checking && !result && !checkError && (
            <section className="ws-card conflict-ready">
              <EmptyPanel
                icon={CheckCircle2}
                title="Ready to check this draft"
                actions={<Button onClick={() => void check()}>Check for conflicts</Button>}
              >
                {assignmentCount} classes in “{draft.title}” will be validated against rooms,
                instructors, sections, hours and workload. Nothing is changed or published.
              </EmptyPanel>
            </section>
          )}
          {checkError && (
            <ErrorPanel
              title={checkError.title}
              message={checkError.message}
              fix="Validation was not confirmed, so this draft is not shown as clear."
              onRetry={() => void check()}
            />
          )}

          {result?.valid && (
            <div role="status" className="ws-callout ws-callout--success ws-verified-banner">
              <p>
                <CheckCircle2 size={18} aria-hidden="true" />{' '}
                <strong>Verified · {result.hard_conflict_count} hard conflicts</strong>
              </p>
              <p>
                The independent validator checked {assignmentCount} classes in “{draft.title}”
                against rooms, instructors, sections, hours and workload. Nothing is published.
              </p>
              <p>
                <Link
                  className="button button--secondary"
                  to={`/admin/schedule-manager/drafts/${draft.id}?source=academic`}
                >
                  Review this saved draft
                </Link>
              </p>
            </div>
          )}

          {result && !result.valid && (
            <section className="ws-card ws-card--flush" aria-labelledby="conflict-list-title">
              <div className="ws-card__head">
                <h2 id="conflict-list-title">Conflicts to resolve</h2>
                <StatusPill tone="danger">{`${conflicts.length} blocking`}</StatusPill>
              </div>
              <div className="ws-card ws-toolbar" style={{ border: 0, borderRadius: 0 }}>
                <WorkspaceSelect
                  label="Conflict type"
                  value={type}
                  options={typeOptions}
                  onChange={setType}
                />
                <label className="ws-search">
                  <Search size={16} aria-hidden="true" />
                  <span className="visually-hidden">Search conflicts</span>
                  <input
                    type="search"
                    placeholder="Search by subject, section or room"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
              </div>
              <div style={{ padding: '0 20px 12px' }}>
                <FilterChips
                  filters={filters}
                  onClearAll={clearAll}
                  count={`${shown.length} of ${conflicts.length} conflicts`}
                />
              </div>
              {shown.length === 0 ? (
                <EmptyPanel
                  icon={Search}
                  title="No conflicts match these filters"
                  actions={
                    <Button variant="secondary" onClick={clearAll}>
                      Clear all filters
                    </Button>
                  }
                >
                  {conflicts.length} blocking conflicts exist; your filters hide all of them.
                </EmptyPanel>
              ) : (
                <div className="ws-table-wrap">
                  <table className="ws-table" aria-label="Conflicts">
                    <thead>
                      <tr>
                        <th scope="col">Type</th>
                        <th scope="col">What is wrong</th>
                        <th scope="col">Classes involved</th>
                        <th scope="col">
                          <span className="visually-hidden">Action</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((item, index) => (
                        <tr key={`${item.code}-${index}`}>
                          <td data-label="Type">
                            <StatusPill tone="danger">{conflictType(item.code)}</StatusPill>
                          </td>
                          <td data-label="What is wrong">
                            {draft ? readableText(item.message, draft.generation_result.assignments, draft.input_snapshot) : item.message}
                          </td>
                          <td data-label="Classes involved">
                            <div className="ws-cell-title">
                              {labelFor(item.assignment_ids).map((label) => (
                                <span key={label} className="ws-code">
                                  {label}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td data-label="">
                            <Button
                              variant="secondary"
                              className="ws-row-action"
                              aria-label={`Resolve: ${conflictType(item.code)}`}
                              onClick={() => {
                                scroll.current = window.scrollY;
                                setOpen(index);
                              }}
                            >
                              Resolve
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="ws-card__foot">
                <Link to={'/admin/academic?period=' + encodeURIComponent(draft.input_snapshot.period_id)}>
                  Review source constraints
                </Link>
              </div>
            </section>
          )}

          <details
            className="ws-card"
            onToggle={(event) => setAnalysis(event.currentTarget.open)}
          >
            <summary>AI campus analysis (optional)</summary>
            {analysis && (
              <Suspense fallback={<ClassSyncSkeleton rows={2} label="Loading AI assistance" />}>
                <DraftAiReview key={'ai' + draft.id} draft={draft} focus="campus" />
              </Suspense>
            )}
          </details>
          <details className="ws-card" onToggle={(event) => setBrowse(event.currentTarget.open)}>
            <summary>Browse the saved timetable</summary>{' '}
            {browse && (
              <SchedulingTimetable
                key={'grid' + draft.id}
                input={draft.input_snapshot}
                result={draft.generation_result}
              />
            )}
          </details>
        </>
      )}

      {toaster}
      {draft && opened && (
        <ConflictDrawer
          key={`${draft.id}-${open}`}
          draft={draft}
          conflict={opened}
          onClose={() => {
            setOpen(null);
            requestAnimationFrame(() => window.scrollTo({ top: scroll.current }));
          }}
          onApplied={(saved) => {
            setOpen(null);
            setId(saved.id);
            void listing.refetch();
            toast({
              title: 'Move applied',
              detail: `Saved as “${saved.title}”. Nothing is published; the new draft is being re-checked.`,
            });
          }}
        />
      )}
    </div>
  );
}
