import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { MetricStrip } from '../components/workspace/MetricStrip';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';
import {
  requestDraftAdvice,
  saveDraftRevision,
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
  roomLabel,
  slotLabel,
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

const REASONS: Record<string, string> = {
  not_configured: 'Gemini is not configured on the server.',
  invalid_model: 'The configured Gemini model name is not valid.',
  provider_timeout: 'Gemini did not answer in time.',
  provider_http_429: 'Gemini is rate limited right now.',
  provider_quota_exhausted: 'The Gemini quota is exhausted for now.',
  provider_key_invalid: 'Gemini rejected the server API key.',
  provider_key_restricted: 'The Gemini API key is restricted from this server.',
  provider_permission_denied: 'The Gemini API key lacks permission for this model.',
  provider_model_not_found: 'The configured Gemini model was not found.',
  provider_precondition_failed: 'Gemini is not available for this project or region.',
  provider_invalid_argument: 'Gemini rejected the request format.',
  provider_unavailable: 'Gemini could not be reached.',
  invalid_response: 'Gemini’s answer did not match the validated options.',
  failed_validation: 'Gemini’s move failed validation and was discarded.',
  no_single_move: 'No single move exists, so a two-step search was used.',
};
function fallbackReason(code: string | null | undefined) {
  if (code && REASONS[code]) return REASONS[code];
  if (code?.startsWith('provider_http_'))
    return `Gemini refused the request (HTTP ${code.slice('provider_http_'.length)}).`;
  return 'Gemini was not used.';
}

/** Which system produced the result: the evidence shown to the Administrator. */
function RunBadge({ run }: { run: AiRun }) {
  const gemini = run.source === 'gemini';
  return (
    <p className="ai-run">
      <StatusBadge tone={gemini ? 'info' : 'neutral'}>
        {gemini ? 'AI-Analyzed' : 'Deterministic Fallback'}
      </StatusBadge>
      <span>
        {gemini
          ? `${run.model} · ${((run.latency_ms ?? 0) / 1000).toFixed(1)} s`
          : fallbackReason(run.reason_code)}
      </span>
    </p>
  );
}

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
}: {
  draft: DraftDetail;
  /** `conflicts` goes from the analysis straight to fixes for the first conflict. */
  focus?: 'campus' | 'conflicts';
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [addressed, setAddressed] = useState('');
  const [clear, setClear] = useState(false);
  const input = draft.input_snapshot;
  const assignments = draft.generation_result.assignments;
  const [busy, setBusy] = useState<'health' | 'conflict' | 'apply' | null>(null);
  const [analysis, setAnalysis] = useState<ScheduleAnalysis | null>(null);
  const [moves, setMoves] = useState<{ target: Assignment; advice: MoveAdvice } | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [targetId, setTargetId] = useState('');
  const [error, setError] = useFailure();
  const running = useRef(false);
  const readable = (text: string) => readableText(text, assignments, input);
  const teacherName = (id: string) =>
    input.teachers?.find((teacher) => teacher.id === id)?.name ?? 'Unknown instructor';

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
  async function fetchMoves(id: string, issue: string) {
    const found = assignments.find((item) => item.id === id);
    if (!found) return;
    setTargetId(id);
    setAddressed(issue);
    setDrawer(true);
    setMoves(null);
    setMoves({
      target: found,
      advice: await requestDraftAdvice(draft.id, 'conflict', { assignment_id: id }),
    });
  }
  const analyze = () =>
    run('health', async () => {
      setClear(false);
      const result = await requestDraftAdvice(draft.id, 'health', undefined);
      setAnalysis(result);
      if (focus !== 'conflicts') return;
      const first = result.findings.find((f) => f.kind === 'conflict' && f.assignment_id);
      if (first) await fetchMoves(first.assignment_id!, first.title);
      else setClear(true);
    });
  const suggest = (id: string, issue = 'A class you selected to move') =>
    run('conflict', () => fetchMoves(id, issue));
  // "Run" pressed on another page arrives here and starts the analysis once.
  const requested = !!(location.state as { runAi?: boolean } | null)?.runAi;
  useEffect(() => {
    if (!requested) return;
    navigate(location.pathname + location.search + location.hash, { replace: true, state: null });
    void analyze();
    // Only the arrival itself starts a run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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

  function changes(move: Assignment) {
    const before = assignments.find((item) => item.id === move.id);
    if (!before) return [];
    return (
      [
        ['Time', slotLabel(before), slotLabel(move)],
        ['Room', roomLabel(before.room_id, input), roomLabel(move.room_id, input)],
        ['Instructor', teacherName(before.teacher_id), teacherName(move.teacher_id)],
      ] as const
    ).filter(([, from, to]) => from !== to);
  }
  const metrics = analysis
    ? [
        { label: 'Sessions', value: analysis.metrics.sessions },
        {
          label: 'Hard conflicts',
          value: analysis.metrics.hard_conflicts,
          attention: analysis.metrics.hard_conflicts > 0,
        },
        { label: 'Room use', value: `${analysis.metrics.room_utilization_percent}%` },
        {
          label: 'Faculty load',
          value: `${analysis.metrics.faculty_load_min_hours}–${analysis.metrics.faculty_load_max_hours} h`,
        },
      ]
    : [];
  const FINDINGS_SHOWN = 2;
  const insight = (finding: Finding) => (
    <li key={finding.id}>
      <strong>{finding.title}</strong>
      <p>{finding.detail}</p>
      {finding.rationale && <p className="ai-rationale">{readable(finding.rationale)}</p>}
      {finding.assignment_id && (
        <Button
          variant="ghost"
          disabled={busy !== null}
          aria-label={`Find a better slot: ${finding.title}`}
          onClick={() => void suggest(finding.assignment_id!, finding.title)}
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
      <AiSpotlight
        headingId="ai-review-heading"
        summary="Gemini reviews a campus summary and ranks fixes. The deterministic engine checks every move before you can apply it."
        status={<StatusPill run={analysis?.ai ?? null} />}
        action={
          <Button loading={busy === 'health'} disabled={busy !== null} onClick={() => void analyze()}>
            {focus === 'conflicts' ? 'Get AI Conflict Fixes' : 'Run Gemini AI Campus Analysis'}
          </Button>
        }
      />

      {(busy === 'health' || busy === 'conflict') && (
        <div className="ai-scan" role="status">
          <span className="ai-scan__track" aria-hidden="true" />
          {busy === 'health'
            ? `Analyzing the campus summary of ${offerings} ${offerings === 1 ? 'offering' : 'offerings'}…`
            : 'Checking candidate moves against every scheduling rule…'}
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
          <RunBadge run={analysis.ai} />
          <MetricStrip label="Campus summary" items={metrics} />
          <div className="ai-insights">
            {INSIGHTS.map((group) => {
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

      <div className="ai-picker">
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
          disabled={busy !== null || !target}
          onClick={() => void suggest(targetId)}
        >
          Suggest validated moves
        </Button>
      </div>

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
          {!moves && <p role="status">Checking candidate moves against every scheduling rule…</p>}
      {moves && (
        <section className="ai-block" aria-label="Suggested moves">
          <h3>{assignmentLabel(moves.target, input)}</h3>
          <RunBadge run={moves.advice.ai} />
          <p role="status">{readable(moves.advice.message)}</p>
          <div className="ai-moves">
            {moves.advice.suggestions.map((suggestion, index) => (
              <article
                key={`${suggestion.assignment.id}-${index}`}
                aria-label={`Validated move ${index + 1}`}
              >
                <p className="ai-moves__issue">
                  <span>Addresses</span> {readable(addressed)}
                </p>
                {[
                  suggestion.assignment,
                  ...(suggestion.also_moves ? [suggestion.also_moves] : []),
                ].map((move) => (
                  <dl className="ai-diff" key={move.id}>
                    <dt className="visually-hidden">Class</dt>
                    <dd className="ai-diff__class">
                      {input.offerings?.find((item) => item.id === move.offering_id)?.subject_name}
                    </dd>
                    {changes(move).map(([kind, from, to]) => (
                      <div key={kind}>
                        <dt>{kind}: before → after</dt>
                        <dd>
                          <span className="ai-diff__from">{from}</span>
                          {' → '}
                          <span className="ai-diff__to">{to}</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                ))}
                <p className="ai-diff__why">{byGemini ? 'AI rationale' : 'Validator note'}</p>
                <p className="ai-rationale">{readable(suggestion.reason)}</p>
                <p className="ai-valid">
                  <ShieldCheck size={15} aria-hidden="true" />
                  Deterministically Verified · 0 New Conflicts
                </p>
                <Button
                  variant="secondary"
                  loading={busy === 'apply'}
                  disabled={busy !== null}
                  onClick={() => void apply(suggestion)}
                >
                  {byGemini ? 'Apply AI Suggestion' : 'Apply validated move'}
                </Button>
                <p className="muted">Saves a new draft. Nothing is published.</p>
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
