import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  loadSchedulingDraft,
  schedulingSandboxEnabled,
  type DraftDetail,
} from '../lib/scheduling-api';
import { IndependentValidation } from './TimetableValidation';
import { SchedulingTimetable } from './SchedulingTimetable';
import { Button } from '../components/ui/Button';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import { InlineError } from '../components/ui/InlineError';
import { PageHeader } from '../components/layout/PageHeader';
import { CommandBar, CommandField } from '../components/layout/CommandBar';
import { MetaDetails } from '../components/layout/MetaDetails';
import './scheduling.css';
import { useAppQuery, useAuthorityKey } from '../lib/app-query';
import { draftsQuery } from '../lib/admin-queries';
import { appMode } from '../config/runtime-config';
const connectedWorkspace = appMode === 'institutional' || schedulingSandboxEnabled;
const DraftAiReview = lazy(() =>
  import('./DraftAiReview').then((module) => ({ default: module.DraftAiReview })),
);
export function ConflictCenterPage() {
  const listing = useAppQuery({
    ...draftsQuery(useAuthorityKey()),
    enabled: connectedWorkspace,
  });
  const drafts = listing.data?.drafts ?? [];
  const [chosen, setId] = useState<string | null>(null),
    [draft, setDraft] = useState<DraftDetail | null>(null),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  const id = chosen ?? drafts[0]?.id ?? '';
  const loading = listing.isPending && connectedWorkspace;
  const listError = !listing.data && listing.error ? listing.error.message : '';
  useEffect(() => {
    if (!id || !connectedWorkspace) return;
    let ignore = false;
    setDraft(null);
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
  if (!connectedWorkspace)
    return (
      <p>
        Verified Administrator access is required. Local snapshot validation is disabled in this
        build.
      </p>
    );
  return (
    <div className="weekly-scheduler admin-conflicts scheduling-page">
      <PageHeader
        title="Conflict center"
        meta={<span>Check a saved timetable against its exact academic snapshot.</span>}
        actions={
          <Button
            variant="secondary"
            disabled={!id || loading}
            onClick={() => {
              void listing.refetch();
              setRetry((n) => n + 1);
            }}
          >
            Reload draft
          </Button>
        }
      />
      <CommandBar label="Draft to validate">
        <CommandField label="Timetable draft" wide>
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">{drafts.length ? 'Choose a draft' : 'No saved drafts'}</option>
            {drafts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        </CommandField>
      </CommandBar>
      <MetaDetails summary="How validation works">
        <p>Validation is deterministic and independent. Gemini only suggests moves, which are validated the same way.</p>
      </MetaDetails>
      {(error || listError) && (
        <InlineError
          title="Couldn't load saved timetables"
          message={error || listError}
          onRetry={() => {
            setError('');
            void listing.refetch();
            setRetry((n) => n + 1);
          }}
        />
      )}
      {loading && <ClassSyncSkeleton layout="table" label="Loading saved timetables" />}
      {!loading && !drafts.length && !error && !listError && (
        <section className="workspace-card conflict-empty-state">
          <h2>Generate a draft first</h2>
          <p>
            The conflict center reviews saved timetable drafts against their original academic
            inputs. It does not create schedules or publish changes.
          </p>
          <ul className="conflict-empty-checklist" aria-label="Checks run during validation">
            {['Room, faculty and section overlaps','Operating windows and availability','Room and instructor eligibility','Weekly and daily workload limits','Required session minutes and patterns'].map((item) => <li key={item}><span aria-hidden="true">✓</span>{item}</li>)}
          </ul>
          <div className="draft-actions">
            <Link className="button" to="/admin/ai-scheduling">
              Open schedule generation
            </Link>
            <Link className="button button--secondary" to="/admin/academic">
              Review academic setup
            </Link>
          </div>
        </section>
      )}
      {draft && (
        <>
          <Suspense fallback={<ClassSyncSkeleton rows={2} label="Loading AI assistance" />}>
            <DraftAiReview key={'ai' + draft.id} draft={draft} focus="conflicts" />
          </Suspense>
          <IndependentValidation
            key={draft.id}
            input={draft.input_snapshot}
            assignments={draft.generation_result.assignments}
            standalone
          />
          <Link
            className="button button--secondary"
            to={`/admin/schedule-manager/drafts/${draft.id}?source=academic`}
          >
            Review this saved draft
          </Link>
          <details>
            <summary>Browse the saved timetable</summary>{' '}
            <SchedulingTimetable
              key={'grid' + draft.id}
              input={draft.input_snapshot}
              result={draft.generation_result}
            />
          </details>
        </>
      )}
    </div>
  );
}
