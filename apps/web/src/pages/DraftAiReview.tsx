import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { Button } from '../components/ui/Button';
import { FailureBanner } from '../components/ui/AlertBanner';
import { BeforeAfter, SourceChip, VerifiedBadge } from '../components/scheduling/AdviceParts';
import { useFailure } from '../lib/failure';
import { useElapsedSeconds } from '../lib/use-elapsed';
import { analysisHeadline, moveRows, progressText } from '../lib/advice-summary';
import {
  requestDraftAdvice,
  saveDraftRevision,
  type AdviceIssue,
  type AiRun,
  type Assignment,
  type DraftDetail,
  type MoveAdvice,
  type MoveSuggestion,
  type ScheduleAnalysis,
} from '../lib/scheduling-api';
import {
  assignmentLabel,
  draftPath,
  nextRevisionTitle,
  readableText,
} from '../lib/scheduling-labels';
import { AiSpotlight } from './AiSpotlight';

const MATCHES_SHOWN = 8;

type Finding = ScheduleAnalysis['findings'][number];

/** The server's finding kinds, grouped the way an Administrator reads a campus week. */
const INSIGHTS = [
  {
    kind: 'conflict',
    title: 'Conflict Hotspots',
    empty: 'No hard conflicts found by the validator.',
    figure: (m: ScheduleAnalysis['metrics']) =>
      `${m.hard_conflicts} hard ${m.hard_conflicts === 1 ? 'conflict' : 'conflicts'}`,
  },
  {
    kind: 'room',
    title: 'Room Utilization Balance',
    empty: 'No room hotspot reported.',
    figure: (m: ScheduleAnalysis['metrics']) => `${m.room_utilization_percent}% of room hours used`,
  },
  {
    kind: 'faculty',
    title: 'Faculty Workload Insights',
    empty: 'No workload outlier reported.',
    figure: (m: ScheduleAnalysis['metrics']) =>
      `${m.faculty_load_min_hours}–${m.faculty_load_max_hours} h per week`,
  },
  {
    kind: 'gap',
    title: 'Section Idle Time',
    empty: 'No long gap between classes reported.',
    figure: (m: ScheduleAnalysis['metrics']) => `${m.section_gap_minutes} idle min`,
  },
];

function StatusPill({ run }: { run: AiRun | null }) {
  if (!run) return <span className="ai-pill">Gemini + Validator</span>;
  const live = run.source === 'gemini';
  return (
    <span className={`ai-pill ${live ? 'ai-pill--live' : 'ai-pill--fallback'}`}>
      <span className="ai-pill__dot" aria-hidden="true" />
      {live ? 'Live Gemini + Validator' : 'Deterministic Fallback'}
    </span>
  );
}

export function DraftAiReview({
  draft,
  focus = 'campus',
  analysis: controlledAnalysis,
  onAnalysis,
  staleAfterEdits = false,
}: {
  draft: DraftDetail;
  /** `conflicts` goes from the analysis straight to fixes for the first conflict. */
  focus?: 'campus' | 'conflicts';
  /** Optional controlled analysis state lifted by parent so tab switches preserve results. */
  analysis?: ScheduleAnalysis | null;
  onAnalysis?: (value: ScheduleAnalysis | null) => void;
  /** True when unsaved manual edits exist on the draft working copy. */
  staleAfterEdits?: boolean;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [addressed, setAddressed] = useState('');
  const [clear, setClear] = useState(false);
  const input = draft.input_snapshot;
  const assignments = draft.generation_result.assignments;
  const [busy, setBusy] = useState<'health' | 'conflict' | 'apply' | null>(null);
  const [localAnalysis, setLocalAnalysis] = useState<ScheduleAnalysis | null>(null);
  const analysis = onAnalysis ? (controlledAnalysis ?? null) : localAnalysis;
  const setAnalysis = (value: ScheduleAnalysis | null) => {
    if (onAnalysis) onAnalysis(value);
    else setLocalAnalysis(value);
  };
  const [moves, setMoves] = useState<{ target: Assignment; advice: MoveAdvice } | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [targetId, setTargetId] = useState('');
  const [error, setError] = useFailure();
  const running = useRef(false);
  const elapsed = useElapsedSeconds(busy === 'health' || busy === 'conflict');
  const readable = (text: string) => readableText(text, assignments, input);

  const searchable = useMemo(
    () =>
      assignments.map((item) => ({
        item,
        label: assignmentLabel(item, input),
        text: `${assignmentLabel(item, input)} ${
          input.teachers?.find((teacher) => teacher.id === item.teacher_id)?.name ?? ''
        }`.toLowerCase(),
      })),
    [assignments, input],
  );
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matching = words.length
    ? searchable.filter((entry) => words.every((word) => entry.text.includes(word)))
    : [];
  const target = searchable.find((entry) => entry.item.id === targetId);

  async function run(kind: 'health' | 'conflict' | 'apply', work: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(
        failure,
        kind === 'apply'
          ? 'The proposed move failed deterministic validation.'
          : 'The schedule review is unavailable.',
      );
    } finally {
      running.current = false;
      setBusy(null);
    }
  }
  async function fetchMoves(id: string, issue: string, addresses?: AdviceIssue) {
    const found = assignments.find((item) => item.id === id);
    if (!found) return;
    setTargetId(id);
    setAddressed(issue);
    setDrawer(true);
    setMoves(null);
    setMoves({
      target: found,
      advice: await requestDraftAdvice(
        draft.id,
        'conflict',
        addresses ? { assignment_id: id, addresses } : { assignment_id: id },
      ),
    });
  }
  const analyze = () =>
    run('health', async () => {
      setClear(false);
      // Every click is a fresh attempt: the previous answer is cleared so it cannot pass for this one.
      setAnalysis(null);
      const result = await requestDraftAdvice(draft.id, 'health', undefined);
      setAnalysis(result);
      if (focus !== 'conflicts') return;
      const first = result.findings.find((f) => f.kind === 'conflict' && f.assignment_id);
      if (first) await fetchMoves(first.assignment_id!, first.title, 'conflict');
      else setClear(true);
    });
  const suggest = (id: string, issue = 'A class you selected to move', addresses?: AdviceIssue) =>
    run('conflict', () => fetchMoves(id, issue, addresses));
  // "Run" pressed on another page arrives here and starts the analysis once.
  const requested = !!(location.state as { runAi?: boolean } | null)?.runAi;
  useEffect(() => {
    if (!requested) return;
    navigate(location.pathname + location.search + location.hash, { replace: true, state: null });
    void analyze();
    // Only the arrival itself starts a run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // "Find a better slot" in a class's detail dialog arrives here with the class to move.
  const findSlot = (location.state as { findSlot?: string } | null)?.findSlot;
  useEffect(() => {
    if (!findSlot) return;
    navigate(location.pathname + location.search + location.hash, { replace: true, state: null });
    if (assignments.some((item) => item.id === findSlot)) void suggest(findSlot);
    // Only a new request starts a search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findSlot]);
  const apply = (suggestion: MoveSuggestion) =>
    run('apply', async () => {
      // A two-step repair moves both sessions together; the server revalidates the whole draft.
      const changed = new Map(
        [suggestion.assignment, ...(suggestion.also_moves ? [suggestion.also_moves] : [])].map(
          (item) => [item.id, item],
        ),
      );
      const saved = await saveDraftRevision(draft.id, {
        assignments: assignments.map((item) => changed.get(item.id) ?? item),
        title: nextRevisionTitle(draft.title),
        idempotency_key: crypto.randomUUID(),
      });
      navigate(draftPath(saved.id, 'academic'));
    });

  const conflictFindings = analysis
    ? (analysis.findings ?? []).filter((item) => item.kind === 'conflict')
    : [];
  const conflictsClear = Boolean(
    analysis && analysis.metrics.hard_conflicts === 0 && conflictFindings.length === 0,
  );
  const visibleInsights = conflictsClear
    ? INSIGHTS.filter((group) => group.kind !== 'conflict')
    : INSIGHTS;
  const FINDINGS_SHOWN = 2;
  const insight = (finding: Finding) => (
    <li key={finding.id}>
      <strong>{finding.title}</strong>
      <p>{finding.detail}</p>
      {finding.rationale && <p className="ai-rationale">{readable(finding.rationale)}</p>}
      {finding.assignment_id && (
        <Button
          variant="ghost"
          disabled={busy !== null || staleAfterEdits}
          aria-label={`Find a better slot: ${finding.title}`}
          onClick={() => void suggest(finding.assignment_id!, finding.title, finding.kind as AdviceIssue)}
        >
          Find a better slot <ArrowRight size={14} aria-hidden="true" />
        </Button>
      )}
    </li>
  );
  const offerings = input.offerings?.length ?? 0;
  const byGemini = moves?.advice.ai.source === 'gemini';

  return (
    <section
      id="ai-review"
      className="ai-review"
      aria-labelledby="ai-review-heading"
      aria-busy={busy !== null}
    >
      {staleAfterEdits && (
        <div className="draft-stale-banner" role="status">
          <strong>Gemini AI Review is outdated after manual edits</strong>
          <span>
            {analysis
              ? 'The findings below reflect the previously saved draft. Save a validated revision (or discard changes) before running a fresh Gemini review or applying AI moves.'
              : 'You have unsaved manual edits in the working copy. Save a validated revision (or discard changes) before running Gemini AI Review.'}
          </span>
        </div>
      )}
      <AiSpotlight
        headingId="ai-review-heading"
        status={<StatusPill run={analysis?.ai ?? null} />}
        action={
          <Button
            loading={busy === 'health'}
            disabled={busy !== null || staleAfterEdits}
            onClick={() => void analyze()}
          >
            {focus === 'conflicts' ? 'Get AI Conflict Fixes' : 'Run Gemini AI Campus Analysis'}
          </Button>
        }
      />

      {(busy === 'health' || busy === 'conflict') && (
        <div className="ai-scan" role="status">
          <span className="ai-scan__track" aria-hidden="true" />
          {progressText(busy, elapsed, offerings)}
          <span className="ai-scan__time" data-numeric aria-hidden="true">
            {elapsed} s
          </span>
        </div>
      )}
      {clear && (
        <p role="status">
          This draft has no hard conflicts to fix. The insights below show imbalances you can still
          improve.
        </p>
      )}

      {analysis && (
        <section className="ai-block" aria-label="Whole-draft analysis">
          <div className="ai-analysis-head">
            <div>
              <h3 className="ai-headline">{analysisHeadline(analysis)}</h3>
              <SourceChip run={analysis.ai} chip={false} />
            </div>
            <div className="ai-inline-metrics" aria-label="Campus summary">
              <span>
                Room use <strong data-numeric>{analysis.metrics.room_utilization_percent}%</strong>
              </span>
              <span aria-hidden="true" className="ai-inline-metrics__sep">
                ·
              </span>
              <span>
                Faculty load{' '}
                <strong data-numeric>
                  {analysis.metrics.faculty_load_min_hours}–{analysis.metrics.faculty_load_max_hours} h
                </strong>
              </span>
            </div>
          </div>
          {conflictsClear && (
            <div className="ai-conflicts-clear" role="status" aria-label="Conflict Hotspots">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>
                <strong>0 hard conflicts</strong> · All H1–H15 constraints verified
              </span>
            </div>
          )}
          <div className={`ai-insights${conflictsClear ? ' ai-insights--three' : ''}`}>
            {visibleInsights.map((group) => {
              const found = analysis.findings.filter((item) => item.kind === group.kind);
              const open = expanded.includes(group.kind);
              const shown = open ? found : found.slice(0, FINDINGS_SHOWN);
              return (
                <article
                  key={group.kind}
                  className={`ai-insight ai-insight--${group.kind}`}
                  aria-label={group.title}
                >
                  <h3>
                    <span className="ai-insight__dot" aria-hidden="true" />
                    {group.title}
                  </h3>
                  <p className="ai-insight__figure" data-numeric>
                    {group.figure(analysis.metrics)}
                  </p>
                  {found.length ? (
                    <ul>{shown.map(insight)}</ul>
                  ) : (
                    <p className="muted">{group.empty}</p>
                  )}
                  {found.length > FINDINGS_SHOWN && (
                    <Button
                      variant="ghost"
                      aria-expanded={open}
                      onClick={() =>
                        setExpanded((list) =>
                          open ? list.filter((k) => k !== group.kind) : [...list, group.kind],
                        )
                      }
                    >
                      {open ? 'Show fewer' : `Show ${found.length - FINDINGS_SHOWN} more`}
                    </Button>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="ai-picker" aria-label="Find a class to move">
        <label>
          Find a class to move
          <input
            type="search"
            value={query}
            placeholder="Subject, section, room or instructor"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {words.length > 0 && (
          <>
            <ul aria-label="Matching classes">
              {matching.slice(0, MATCHES_SHOWN).map(({ item, label }) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={item.id === targetId}
                    onClick={() => setTargetId(item.id)}
                  >
                    {label}
                  </button>
                </li>
              ))}
            </ul>
            <p role="status" className="muted">
              {matching.length > MATCHES_SHOWN
                ? `Showing ${MATCHES_SHOWN} of ${matching.length} matches. Type more to narrow.`
                : `${matching.length} ${matching.length === 1 ? 'match' : 'matches'}`}
            </p>
          </>
        )}
        {target && <p className="ai-selected">Selected: {target.label}</p>}
        <Button
          variant="secondary"
          loading={busy === 'conflict'}
          disabled={busy !== null || !target || staleAfterEdits}
          onClick={() => void suggest(targetId)}
        >
          Suggest validated moves
        </Button>
      </section>

      <FailureBanner failure={error} message={error ? readable(error.message) : undefined} />

      {drawer && (busy === 'conflict' || moves) && (
        <SlideOverDrawer
          title="Better slot options"
          eyebrow={moves ? readable(addressed) : 'Checking candidate moves'}
          cancelLabel="Close"
          busy={busy !== null}
          wide
          onClose={() => {
            if (busy === 'apply') return;
            setDrawer(false);
            setMoves(null);
          }}
        >
          {!moves && (
            <p role="status">
              {progressText('conflict', elapsed, offerings)}
              <span data-numeric aria-hidden="true"> {elapsed} s</span>
            </p>
          )}
          {moves && (
            <section className="ai-block" aria-label="Suggested moves">
              <h3>{assignmentLabel(moves.target, input)}</h3>
              <SourceChip run={moves.advice.ai} ranked />
              {moves.advice.suggestions.length === 0 && (
                <p role="status">{readable(moves.advice.message)}</p>
              )}
              {moves.advice.suggestions.length > 0 && (
                <p className="muted">Applying a move saves a new draft. Nothing is published.</p>
              )}
              <div className="ai-moves">
                {moves.advice.suggestions.map((suggestion, index) => (
                  <article
                    key={`${suggestion.assignment.id}-${index}`}
                    aria-label={`Validated move ${index + 1}`}
                  >
                    <p className="ai-moves__issue">
                      <span>Fixes</span> {readable(addressed)}
                    </p>
                    {[
                      suggestion.assignment,
                      ...(suggestion.also_moves ? [suggestion.also_moves] : []),
                    ].map((move) => (
                      <div className="ai-move" key={move.id}>
                        <p className="ai-move__class">
                          {input.offerings?.find((item) => item.id === move.offering_id)?.subject_name}
                        </p>
                        {moveRows(move, assignments, input).map((row) => (
                          <BeforeAfter key={row.label} row={row} />
                        ))}
                      </div>
                    ))}
                    <p className="advice-why">
                      <strong>Why this helps</strong>
                      <span>{readable(suggestion.reason)}</span>
                    </p>
                    <VerifiedBadge />
                    <Button
                      variant="secondary"
                      loading={busy === 'apply'}
                      disabled={busy !== null || staleAfterEdits}
                      onClick={() => void apply(suggestion)}
                    >
                      {byGemini ? 'Apply AI Suggestion' : 'Apply validated move'}
                    </Button>
                  </article>
                ))}
              </div>
            </section>
          )}
        </SlideOverDrawer>
      )}
    </section>
  );
}
