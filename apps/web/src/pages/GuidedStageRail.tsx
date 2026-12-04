import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Lock, Sparkles } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import {
  checkAcademicReadiness,
  type AcademicReadiness,
  type AcademicSnapshot,
} from '../lib/academic-api';
import { useAppQuery, useAuthorityKey } from '../lib/app-query';
import { buildStages, type Stage, type StageDraft, type StagePublication } from '../lib/guided-stages';
import { draftsQuery } from '../lib/admin-queries';
import { timetableRequest } from '../lib/publication-api';
import { AcademicCalendarEditor } from './AcademicCalendarEditor';
import './guided-stages.css';

const BLOCKERS_SHOWN = 3;
const tones = { done: 'success', attention: 'warning', locked: 'neutral' } as const;
const labels = { done: 'Done', attention: 'Needs attention', locked: 'Locked' } as const;

/** Server facts the stage states depend on. Each fails on its own without hiding the rail. */
function useStageFacts(snapshot: AcademicSnapshot, checked: AcademicReadiness | null | undefined) {
  const authority = useAuthorityKey();
  const { id, revision } = snapshot.period;
  const readiness = useAppQuery<AcademicReadiness>({
    queryKey: ['admin', authority, 'stage-readiness', id, revision],
    queryFn: async () => {
      const result = await checkAcademicReadiness(id);
      if (!result?.issues) throw new Error('Readiness is unavailable.');
      return result;
    },
    staleTime: 0,
  });
  const drafts = useAppQuery(draftsQuery(authority));
  const publication = useAppQuery<StagePublication | null>({
    queryKey: ['admin', authority, 'stage-publication', id],
    queryFn: async () => {
      const result = await timetableRequest<{ versions: StagePublication[] }>(
        `history/${id}?dataset=institutional&limit=1`,
      );
      if (!result?.versions) throw new Error('Publication history is unavailable.');
      return result.versions[0] ?? null;
    },
    staleTime: 0,
  });
  const readinessNow = checked ?? readiness.data ?? (readiness.isError ? null : undefined);
  const draftsNow =
    (drafts.data?.drafts as StageDraft[] | undefined) ?? (drafts.isError ? null : undefined);
  return {
    // A check the Administrator just ran is newer than the background one.
    readiness: readinessNow,
    drafts: draftsNow,
    publication: publication.data,
    // Until each fact has answered (or failed), no stage may claim to be done or locked.
    settled:
      readinessNow !== undefined &&
      draftsNow !== undefined &&
      (publication.data !== undefined || publication.isError),
    recheck: () => void readiness.refetch(),
  };
}

export function GuidedStageRail({
  snapshot,
  checked,
  onSaved,
  onProgress,
}: {
  snapshot: AcademicSnapshot;
  checked?: AcademicReadiness | null;
  onSaved: (snapshot: AcademicSnapshot) => void;
  /** `done` is null while the stages are still being checked. */
  onProgress?: (done: number | null, total: number) => void;
}) {
  const facts = useStageFacts(snapshot, checked);
  const stages = buildStages({ snapshot, ...facts });
  const settled = facts.settled;
  const done = stages.filter((stage) => stage.state === 'done').length;
  const [editCalendar, setEditCalendar] = useState(false);
  const { hash } = useLocation();
  useEffect(
    () => onProgress?.(settled ? done : null, stages.length),
    [done, settled, stages.length, onProgress],
  );
  useEffect(() => {
    if (!/^#stage-\d$/.test(hash)) return;
    const target = document.getElementById(hash.slice(1));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'start' });
  }, [hash]);
  // The first unfinished stage is where the Administrator's next step is.
  const current = stages.find((stage) => stage.state !== 'done')?.number;

  return (
    <ol
      className="guided-stages"
      aria-label="Guided scheduling stages"
    >
      {stages.map((stage) => (
        <li
          key={stage.number}
          id={`stage-${stage.number}`}
          tabIndex={-1}
          className={`guided-stage guided-stage--${settled ? stage.state : 'checking'}`}
          aria-current={stage.number === current ? 'step' : undefined}
        >
          <div className="guided-stage__head">
            <span className="guided-stage__number">Stage {stage.number}</span>
            <h3>{stage.title}</h3>
            {settled ? (
              <StatusBadge tone={tones[stage.state]} icon={stage.state === 'locked' ? Lock : undefined}>
                {labels[stage.state]}
              </StatusBadge>
            ) : (
              <StatusBadge tone="neutral">Checking…</StatusBadge>
            )}
          </div>
          <p className="guided-stage__summary" id={`stage-${stage.number}-summary`}>
            {stage.summary}
          </p>
          {stage.number === 0 &&
            (snapshot.period.calendar && !editCalendar ? (
              <Button variant="ghost" onClick={() => setEditCalendar(true)}>
                Edit term calendar
              </Button>
            ) : (
              <>
                <AcademicCalendarEditor
                  key={snapshot.period.revision}
                  snapshot={snapshot}
                  onSaved={(next) => {
                    setEditCalendar(false);
                    onSaved(next);
                  }}
                />
                {snapshot.period.calendar && (
                  <Button variant="ghost" onClick={() => setEditCalendar(false)}>
                    Close calendar
                  </Button>
                )}
              </>
            ))}
          {stage.number === 5 && (
            <p className="ai-ready">
              <Sparkles size={15} aria-hidden="true" />
              <strong>
                {!settled
                  ? 'AI Advisor'
                  : stage.state === 'locked'
                    ? 'AI Advisor opens after readiness'
                    : 'AI Advisor Ready'}
              </strong>
              <span>Gemini analysis and validated fixes</span>
            </p>
          )}
          {settled && <Blockers stage={stage} />}
          {stage.number === 5 && facts.readiness === null && (
            <Button variant="secondary" onClick={facts.recheck}>
              Check again
            </Button>
          )}
          {settled && (stage.action || stage.links.length > 0) && (
            <div className="guided-stage__actions">
              {stage.action &&
                (stage.action.to ? (
                  <Link className="button button--secondary" to={stage.action.to}>
                    {stage.action.label}
                  </Link>
                ) : (
                  <>
                    <Button
                      variant="secondary"
                      disabled
                      aria-describedby={`stage-${stage.number}-${stage.action.reason ? 'why' : 'summary'}`}
                    >
                      {stage.action.label}
                    </Button>
                    {stage.action.reason && (
                      <span id={`stage-${stage.number}-why`} className="muted">
                        {stage.action.reason}
                      </span>
                    )}
                  </>
                ))}
              {stage.links.map((item) => (
                <span className="guided-stage__link" key={item.label}>
                  {stage.linksDisabled ? (
                    <span role="link" aria-disabled="true" className="guided-stage__locked">
                      {item.label}
                    </span>
                  ) : (
                    <Link className="text-action" to={item.to}>
                      {item.label}
                    </Link>
                  )}
                  {!!item.required && (
                    <span className="required-badge">{item.required} required</span>
                  )}
                </span>
              ))}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

function Blockers({ stage }: { stage: Stage }) {
  const [all, setAll] = useState(false);
  if (!stage.blockers.length) return null;
  const shown = all ? stage.blockers : stage.blockers.slice(0, BLOCKERS_SHOWN);
  const hidden = stage.blockers.length - shown.length;
  return (
    <>
      <ul className="guided-stage__blockers" aria-label={`Stage ${stage.number} items to fix`}>
        {shown.map((item, index) => (
          <li key={`${item.to}:${index}`}>
            <Link to={item.to}>{item.label}</Link>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <Button variant="ghost" onClick={() => setAll(true)}>
          Show {hidden} more
        </Button>
      )}
    </>
  );
}
