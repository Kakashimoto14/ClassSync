import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  readableText,
  roomLabel,
  slotLabel,
} from '../lib/scheduling-labels';
import './draft-ai-review.css';

const MATCHES_SHOWN = 8;

function fallbackReason(code: string | null | undefined) {
  if (code === 'not_configured' || code === 'invalid_model') return 'Gemini is not configured.';
  if (code === 'provider_timeout') return 'Gemini did not answer in time.';
  if (code === 'provider_http_429') return 'Gemini is rate limited right now.';
  if (code?.startsWith('provider_http_'))
    return `Gemini refused the request (HTTP ${code.slice('provider_http_'.length)}).`;
  if (code === 'provider_unavailable') return 'Gemini could not be reached.';
  if (code === 'invalid_response') return 'Gemini’s answer did not match the validated options.';
  if (code === 'failed_validation') return 'Gemini’s move failed validation and was discarded.';
  if (code === 'no_single_move') return 'No single move exists, so a two-step search was used.';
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

export function DraftAiReview({ draft }: { draft: DraftDetail }) {
  const navigate = useNavigate();
  const input = draft.input_snapshot;
  const assignments = draft.generation_result.assignments;
  const [busy, setBusy] = useState<'health' | 'conflict' | 'apply' | null>(null);
  const [analysis, setAnalysis] = useState<ScheduleAnalysis | null>(null);
  const [moves, setMoves] = useState<{ target: Assignment; advice: MoveAdvice } | null>(null);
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
  const analyze = () =>
    run('health', async () => setAnalysis(await requestDraftAdvice(draft.id, 'health', undefined)));
  const suggest = (id: string) =>
    run('conflict', async () => {
      const found = assignments.find((item) => item.id === id);
      if (!found) return;
      setTargetId(id);
      setMoves(null);
      setMoves({
        target: found,
        advice: await requestDraftAdvice(draft.id, 'conflict', { assignment_id: id }),
      });
    });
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
        title: `${draft.title} · revised`,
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
        ['Sessions', analysis.metrics.sessions],
        ['Hard conflicts', analysis.metrics.hard_conflicts],
        ['Room use', `${analysis.metrics.room_utilization_percent}%`],
        [
          'Faculty load',
          `${analysis.metrics.faculty_load_min_hours}–${analysis.metrics.faculty_load_max_hours} h`,
        ],
        ['Section idle time', `${analysis.metrics.section_gap_minutes} min`],
      ]
    : [];

  return (
    <section
      id="ai-review"
      className="workspace-card ai-review"
      aria-labelledby="ai-review-heading"
      aria-busy={busy !== null}
    >
      <h2 id="ai-review-heading">AI schedule review</h2>
      <p>Every suggested move is checked by the deterministic validator before you can apply it.</p>
      <div className="draft-actions">
        <Button
          variant="secondary"
          loading={busy === 'health'}
          disabled={busy !== null}
          onClick={() => void analyze()}
        >
          Analyze whole draft
        </Button>
      </div>

      {analysis && (
        <section className="ai-block" aria-label="Whole-draft analysis">
          <RunBadge run={analysis.ai} />
          <dl className="ai-metrics">
            {metrics.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <ul className="ai-findings">
            {analysis.findings.map((finding) => (
              <li key={finding.id}>
                <div>
                  <strong>{finding.title}</strong>
                  <p>{finding.detail}</p>
                  {finding.rationale && (
                    <p className="ai-rationale">{readable(finding.rationale)}</p>
                  )}
                </div>
                {finding.assignment_id && (
                  <Button
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => void suggest(finding.assignment_id!)}
                  >
                    Find a better slot
                  </Button>
                )}
              </li>
            ))}
          </ul>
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
                <p className="ai-rationale">{readable(suggestion.reason)}</p>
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
                        <dt>{kind}</dt>
                        <dd>
                          {from} → {to}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ))}
                <p className="ai-valid">Validated · no hard conflicts</p>
                <Button
                  variant="secondary"
                  loading={busy === 'apply'}
                  disabled={busy !== null}
                  onClick={() => void apply(suggestion)}
                >
                  Apply as new draft
                </Button>
              </article>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
