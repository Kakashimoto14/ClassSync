import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import { InlineError } from '../components/ui/InlineError';
import { StatusBadge } from '../components/ui/StatusBadge';
import { timetableRequest } from '../lib/publication-api';
import { env } from '../lib/env';
import { appMode, liveFetch } from '../config/runtime-config';
import { loadAcademicPeriod } from '../lib/academic-api';
import { PublicationRecovery } from './PublicationRecovery';
import './publication.css';
import { OccurrenceExceptionEditor } from './OccurrenceExceptionEditor';
import type { DraftDetail } from '../lib/scheduling-api';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { institutionalRequest } from '../lib/institutional-api';
import type { ClassroomRequest } from './ClassroomRequestsPage';
import { FailureBanner, FieldError } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';

type Version = {
  id: string;
  draft_id: string;
  calendar: Record<string, unknown>;
  revision: number;
  status: string;
  actor: string;
  created_at: string;
  review: { sections: number; teachers: number; rooms: number; occurrences: number };
};
const recorded = (value: string) => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat('en-PH', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Manila',
      }).format(parsed);
};

/** Never expose raw Firebase UIDs or technical identifiers in audit rows. */
function formatAuditActor(actor: string | null | undefined): string {
  const trimmed = actor?.trim() ?? '';
  if (!trimmed) return 'Administrator';
  if (trimmed.includes('@') || trimmed.includes(' ')) return trimmed;
  if (/^(administrator|system)$/i.test(trimmed)) {
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  }
  return 'Administrator';
}

export function PublicationPanel({
  draft,
  source,
  blockedReason,
}: {
  draft: DraftDetail;
  source: 'synthetic' | 'academic';
  /** When set, blocks revalidation and publication (e.g. unsaved manual edits or H1–H15 conflicts). */
  blockedReason?: string;
}) {
  const [params] = useSearchParams();
  const requestScope = appMode === 'institutional' ? (params.get('request') ?? '') : '';
  return (
    <PublicationContent
      key={`${draft.id}:${requestScope}`}
      draft={draft}
      source={source}
      blockedReason={blockedReason}
    />
  );
}
/** Why the chosen effective dates cannot be published, per field. */
function dateProblems(
  calendar: Record<string, unknown> | null,
  term: { effective_start?: unknown; effective_end?: unknown } | null,
) {
  const start = String(calendar?.effective_start ?? '');
  const end = String(calendar?.effective_end ?? '');
  const first = String(term?.effective_start ?? '');
  const last = String(term?.effective_end ?? '');
  const outside = (value: string) =>
    !value
      ? 'Choose a date.'
      : first && last && (value < first || value > last)
        ? `Choose a date within the term, ${first} to ${last}.`
        : undefined;
  if (!calendar) return {};
  return {
    start: outside(start),
    end: end && start && end < start ? 'The end date must not be before the start.' : outside(end),
  };
}
function PublicationContent({
  draft,
  source,
  blockedReason,
}: {
  draft: DraftDetail;
  source: 'synthetic' | 'academic';
  blockedReason?: string;
}) {
  const [search] = useSearchParams();
  const requestId = appMode === 'institutional' ? search.get('request') : null;
  const [classroomRequest, setClassroomRequest] = useState<ClassroomRequest | null>(null);
  const [calendar, setCalendar] = useState<Record<string, unknown> | null>(null);
  const [academicRevision, setAcademicRevision] = useState(0);
  const [revision, setRevision] = useState(0);
  const [versions, setVersions] = useState<Version[]>([]);
  const [state, setState] = useState('draft');
  const [error, setError] = useFailure();
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Version['review'] | null>(null);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [term, setTerm] = useState<Record<string, unknown> | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [stale, setStale] = useState(false);
  const { hash } = useLocation();
  const panel = useRef<HTMLElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (hash !== '#publication') return;
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: 'start' });
  }, [hash]);
  useEffect(() => {
    if (confirming) confirmButton.current?.focus();
  }, [confirming]);
  const problems = dateProblems(calendar, term);
  const invalidDates = Boolean(problems.start || problems.end);
  // Any edit to what was reviewed requires another revalidation.
  const reopen = () => {
    setState('draft');
    setReport(null);
    setConfirming(false);
  };
  const dataset = draft.input_snapshot.synthetic ? 'synthetic' : 'institutional';
  useEffect(() => {
    let ignore = false;
    if (source !== 'academic') return;
    setLoadError('');
    Promise.all([
      appMode === 'institutional'
        ? loadAcademicPeriod(draft.period_id).then((data) => ({ data }))
        : liveFetch(`${env.apiBaseUrl}/academic/sandbox/periods/${draft.period_id}`).then((r) =>
            r.json(),
          ),
      timetableRequest<{ versions: Version[] }>(
        'history/' + draft.period_id + '?dataset=' + dataset + '&limit=1&include_details=true',
      ),
      requestId
        ? institutionalRequest<ClassroomRequest>(
            `timetables/requests/${encodeURIComponent(requestId)}`,
            { role: 'administrator' },
          )
        : Promise.resolve(null),
    ])
      .then(([p, h, requested]) => {
        if (ignore) return;
        const period = p.data?.period;
        if (!period?.calendar) throw new Error('Academic calendar dates are required.');
        const currentCalendar =
          h.versions[0]?.draft_id === draft.id ? h.versions[0].calendar : period.calendar;
        if (requested) {
          if (
            requested.status !== 'approved' ||
            requested.draft_id !== draft.id ||
            requested.publication_id !== h.versions[0]?.id
          )
            throw new Error(
              'This request or timetable changed. Reload classroom requests before reviewing.',
            );
          const session = requested.context.class;
          const date = requested.context.original_date;
          const exceptions = (
            (currentCalendar.exceptions ?? []) as Array<Record<string, unknown>>
          ).filter((item) => !(item.assignment_id === session.assignment_id && item.date === date));
          setCalendar({
            ...currentCalendar,
            exceptions: [
              ...exceptions,
              {
                date,
                assignment_id: session.assignment_id,
                cancelled: false,
                moved_to: session.date,
                room_id: requested.context.proposed_room.id,
                start:
                  Number(session.starts_at.slice(11, 13)) * 60 +
                  Number(session.starts_at.slice(14, 16)),
                reason: 'Approved classroom change request',
              },
            ],
          });
          setClassroomRequest(requested);
          setState('draft');
          setKey(crypto.randomUUID());
        } else {
          setCalendar(currentCalendar);
          if (h.versions[0]?.draft_id === draft.id) setState('published');
        }
        setTerm(period.calendar);
        setAcademicRevision(period.revision);
        setVersions(h.versions);
        setRevision(h.versions[0]?.revision ?? 0);
      })
      .catch((e) => {
        if (!ignore) setLoadError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [draft.id, draft.period_id, source, dataset, requestId, attempt]);
  async function act(publish: boolean) {
    if (!calendar || busy) return;
    setBusy(true);
    setError('');
    setStale(false);
    setConfirming(false);
    if (publish) setState('publishing');
    try {
      const body = {
        draft_id: draft.id,
        source: dataset === 'synthetic' ? 'academic-sandbox' : 'administrator',
        dataset,
        expected_version: revision,
        expected_academic_revision: academicRevision,
        idempotency_key: key,
        calendar: { ...calendar, published_version: null },
      };
      if (publish) {
        const v = await timetableRequest<Version>('publish', body);
        setState('published');
        setVersions((old) => [v, ...old]);
        setRevision(v.revision);
        if (classroomRequest?.status === 'approved') {
          try {
            const confirmed = await institutionalRequest<ClassroomRequest>(
              `timetables/requests/${classroomRequest.id}/fulfill`,
              {
                role: 'administrator',
                method: 'POST',
                body: { expected_revision: classroomRequest.revision },
              },
            );
            setClassroomRequest(confirmed);
          } catch {
            setError(
              'The timetable was published. Confirm the classroom request from the requests page.',
            );
          }
        }
      } else {
        const r = await timetableRequest<
          Version | (Version['review'] & { current_revision: number })
        >('review', body);
        if ('id' in r) {
          setState('published');
          setVersions((old) => [r, ...old.filter((v) => v.id !== r.id)]);
          setRevision(r.revision);
        } else {
          setReport(r);
          setState('ready-for-review');
        }
      }
    } catch (e) {
      const changed = (e as { serverCode?: string }).serverCode === 'academic_input_changed';
      setStale(changed);
      // The recovery panel explains this one in full.
      if (changed) setReport(null);
      else setError(e, 'Publication not confirmed');
      const status = (e as { status?: number }).status;
      setState(
        status === 409 || status === 422
          ? 'validation-failed'
          : publish
            ? 'publication-unconfirmed'
            : 'review-unavailable',
      );
    } finally {
      setBusy(false);
    }
  }
  const stateTone =
    state === 'published'
      ? ('success' as const)
      : state === 'validation-failed' || state === 'publication-unconfirmed' || state === 'review-unavailable'
        ? ('warning' as const)
        : state === 'ready-for-review'
          ? ('info' as const)
          : ('neutral' as const);
  const stateLabel = state.replaceAll('-', ' ');
  const formattedState = stateLabel.charAt(0).toUpperCase() + stateLabel.slice(1);

  return (
    <section
      id="publication"
      ref={panel}
      tabIndex={-1}
      className="workspace-card publication-panel"
      aria-labelledby="publication-heading"
      aria-busy={busy}
    >
      <div className="publication-panel__head">
        <h2 id="publication-heading">Review and publish</h2>
        <span role="status" className="publication-state-wrap">
          <StatusBadge tone={stateTone}>{formattedState}</StatusBadge>
        </span>
      </div>
      {blockedReason && (
        <div className="draft-stale-banner" role="alert">
          <strong>Publication blocked</strong>
          <span>{blockedReason}</span>
        </div>
      )}
      {classroomRequest && (
        <p className="publication-request-note">
          Approved request: {classroomRequest.context.class.subject.code} ·{' '}
          {classroomRequest.context.class.date} · {classroomRequest.context.class.room.name} →{' '}
          {classroomRequest.context.proposed_room.name}. Revalidation checks this proposed change
          before publication.
        </p>
      )}
      {appMode !== 'institutional' && (
        <p>
          Publication requires a verified Administrator token. Selecting Administrator in the
          preview never grants this permission. Synthetic publication is restricted to the
          explicitly enabled local service.
        </p>
      )}
      {loadError && (
        <InlineError
          title="Couldn't load publication details"
          message={loadError}
          onRetry={() => setAttempt((value) => value + 1)}
        />
      )}
      <FailureBanner failure={error} />
      {stale && <PublicationRecovery periodId={draft.period_id} title={draft.title} />}

      <div className="publication-grid">
        <div className="publication-primary">
          {calendar && (
            <div className="academic-field-grid">
              {(['start', 'end'] as const).map((side) => (
                <div key={side}>
                  <label>
                    {side === 'start' ? 'Effective start' : 'Effective end'}
                    <input
                      type="date"
                      value={String(calendar[`effective_${side}`])}
                      disabled={busy || state === 'published'}
                      aria-invalid={Boolean(problems[side])}
                      aria-describedby={problems[side] ? `publication-${side}-error` : undefined}
                      onChange={(e) => {
                        setCalendar({ ...calendar, [`effective_${side}`]: e.target.value });
                        reopen();
                      }}
                    />
                  </label>
                  <FieldError id={`publication-${side}-error`}>{problems[side]}</FieldError>
                </div>
              ))}
            </div>
          )}
          {source !== 'academic' && (
            <p>Publication requires a draft generated from an effective-dated academic period.</p>
          )}
          {report && (
            <p className="publication-impact">
              Review impact: {report.sections} sections · {report.teachers} teachers · {report.rooms}{' '}
              rooms · {report.occurrences} dated sessions.
            </p>
          )}
          {(error as { title?: string } | null) && !stale && state === 'validation-failed' && (
            <div className="draft-actions">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setAttempt((value) => value + 1)}
              >
                Reload publication details
              </Button>
            </div>
          )}
          <div className="draft-actions">
            {state === 'published' ? (
              <Button
                onClick={() => {
                  setState('draft');
                  setKey(crypto.randomUUID());
                  setReport(null);
                }}
              >
                Prepare revised version
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  disabled={!calendar || busy || invalidDates || Boolean(blockedReason)}
                  onClick={() => void act(false)}
                >
                  Revalidate for publication
                </Button>
                <Button
                  loading={busy}
                  disabled={state !== 'ready-for-review' || busy || confirming || Boolean(blockedReason)}
                  onClick={() => setConfirming(true)}
                >
                  {busy ? 'Publishing…' : 'Publish reviewed timetable'}
                </Button>
              </>
            )}
          </div>
          {confirming && calendar && (
            <div className="publication-confirm" role="group" aria-label="Confirm publication">
              <p>
                Publish for {String(calendar.effective_start)} to {String(calendar.effective_end)}
                {report ? ` · ${report.occurrences} dated sessions` : ''}? Students and Teachers see
                it immediately.
              </p>
              <div className="draft-actions">
                <button
                  ref={confirmButton}
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => void act(true)}
                >
                  Confirm and publish
                </button>
                <Button variant="secondary" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="publication-secondary">
          {calendar && (
            <OccurrenceExceptionEditor
              draft={draft}
              start={String(calendar.effective_start)}
              exceptions={
                (calendar.exceptions ?? []) as Parameters<
                  typeof OccurrenceExceptionEditor
                >[0]['exceptions']
              }
              disabled={busy || state === 'published'}
              onChange={(exceptions) => {
                setCalendar({ ...calendar, exceptions });
                reopen();
              }}
            />
          )}
          {appMode === 'institutional' && (
            <p className="publication-secondary__link">
              <Link to="/admin/requests">Review Teacher classroom requests</Link>
            </p>
          )}
          {versions.length > 0 && (
            <details open={state === 'published'} className="publication-audit">
              <summary>Publication history and audit</summary>
              <ul>
                {versions.map((v) => (
                  <li key={v.id}>
                    {v.status} · version {v.revision} ·{' '}
                    <time dateTime={v.created_at}>{recorded(v.created_at)}</time> ·{' '}
                    {formatAuditActor(v.actor)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}
