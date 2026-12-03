import { useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { Diagnostic } from '../../../../packages/shared-types/src/scheduling';
import { Button } from '../components/ui/Button';
import { SlideOverDrawer } from '../components/workspace/SlideOverDrawer';
import { StatusPill } from '../components/workspace/StatusPill';
import { ErrorPanel } from '../components/workspace/Panels';
import { ClassSyncInlineSpinner } from '../components/loading/ClassSyncLoading';
import {
  requestDraftAdvice,
  saveDraftRevision,
  type Assignment,
  type DraftDetail,
  type MoveAdvice,
  type MoveSuggestion,
} from '../lib/scheduling-api';
import { assignmentLabel, conflictType, nextRevisionTitle, readableText, roomLabel, slotLabel } from '../lib/scheduling-labels';
import { describeFailure, type Failure } from '../lib/failure';

/**
 * Inspect one conflict and fix it without leaving the list: pick which class to move, read the
 * validated alternatives next to the problem they solve, apply one. The server re-validates the
 * whole draft; the result is a new saved draft and nothing is published.
 */
export function ConflictDrawer({
  draft,
  conflict,
  onClose,
  onApplied,
}: {
  draft: DraftDetail;
  conflict: Diagnostic;
  onClose: () => void;
  onApplied: (saved: DraftDetail) => void;
}) {
  const input = draft.input_snapshot;
  const assignments = draft.generation_result.assignments;
  const involved = (conflict.assignment_ids ?? [])
    .map((id) => assignments.find((item) => item.id === id))
    .filter((item): item is Assignment => !!item);
  const teacher = (id: string) =>
    input.teachers?.find((item) => item.id === id)?.name ?? 'Unknown instructor';
  const readable = (text: string) => readableText(text, assignments, input);

  const [moving, setMoving] = useState<Assignment | null>(null);
  const [advice, setAdvice] = useState<MoveAdvice | null>(null);
  const [choice, setChoice] = useState(0);
  const [busy, setBusy] = useState<'advice' | 'apply' | null>(null);
  const [failure, setFailure] = useState<{ error: Failure; retry: () => void } | null>(null);
  const running = useRef(false);

  async function findFixes(target: Assignment) {
    if (running.current) return;
    running.current = true;
    setBusy('advice');
    setMoving(target);
    setAdvice(null);
    setFailure(null);
    setChoice(0);
    try {
      setAdvice(await requestDraftAdvice(draft.id, 'conflict', { assignment_id: target.id }));
    } catch (error) {
      setFailure({
        error: describeFailure(error, 'Suggested moves are unavailable.'),
        retry: () => void findFixes(target),
      });
    } finally {
      running.current = false;
      setBusy(null);
    }
  }
  const suggestion: MoveSuggestion | undefined = advice?.suggestions[choice];
  async function apply() {
    if (!suggestion || running.current) return;
    running.current = true;
    setBusy('apply');
    setFailure(null);
    try {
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
      onApplied(saved);
    } catch (error) {
      setFailure({
        error: describeFailure(error, 'The proposed move failed deterministic validation.'),
        retry: () => void apply(),
      });
    } finally {
      running.current = false;
      setBusy(null);
    }
  }
  const changes = (move: Assignment) => {
    const before = assignments.find((item) => item.id === move.id);
    if (!before) return [];
    return (
      [
        ['Time', slotLabel(before), slotLabel(move)],
        ['Room', roomLabel(before.room_id, input), roomLabel(move.room_id, input)],
        ['Instructor', teacher(before.teacher_id), teacher(move.teacher_id)],
      ] as const
    ).filter(([, from, to]) => from !== to);
  };
  const byGemini = advice?.ai.source === 'gemini';

  return (
    <SlideOverDrawer
      title="Resolve conflict"
      eyebrow={conflictType(conflict.code)}
      onClose={onClose}
      busy={busy !== null}
      primary={
        <Button
          onClick={() => void apply()}
          loading={busy === 'apply'}
          disabled={!suggestion || busy !== null}
        >
          {byGemini ? 'Apply AI suggestion' : 'Apply validated move'}
        </Button>
      }
    >
      <div className="ws-callout ws-callout--danger">
        <p>
          <StatusPill tone="danger">Blocking</StatusPill>
        </p>
        <p>{readable(conflict.message)}</p>
      </div>

      <p className="ws-section-title">Classes involved</p>
      {involved.length === 0 ? (
        <p className="ws-card__hint">
          This check is about the draft as a whole, so there is no single class to move.
        </p>
      ) : (
        <ul className="ws-involved">
          {involved.map((item) => (
            <li key={item.id}>
              <div className="ws-cell-title">
                <strong>{input.offerings?.find((o) => o.id === item.offering_id)?.subject_name}</strong>
                <small>
                  <span className="ws-code">{slotLabel(item)}</span> · {roomLabel(item.room_id, input)} ·{' '}
                  {teacher(item.teacher_id)}
                </small>
              </div>
              <Button
                variant="secondary"
                disabled={busy !== null}
                aria-pressed={moving?.id === item.id}
                aria-label={`Find fixes by moving ${assignmentLabel(item, input)}`}
                onClick={() => void findFixes(item)}
              >
                Find fixes
              </Button>
            </li>
          ))}
        </ul>
      )}

      {busy === 'advice' && (
        <p role="status" className="ws-card__hint">
          <ClassSyncInlineSpinner /> Checking candidate moves against every scheduling rule…
        </p>
      )}
      {failure && (
        <ErrorPanel
          title={failure.error.title}
          message={failure.error.message}
          fix={failure.error.retryable ? 'This is usually temporary.' : 'Adjust the choice and try again.'}
          onRetry={failure.retry}
        />
      )}
      {advice && moving && (
        <section aria-label="Suggested moves" className="ws-stack">
          <p className="ws-section-title">
            Suggested moves for {input.offerings?.find((o) => o.id === moving.offering_id)?.subject_name}
          </p>
          <p role="status" className="ws-card__hint">
            <StatusPill tone={byGemini ? 'info' : 'neutral'}>
              {byGemini ? 'AI-analyzed' : 'Deterministic fallback'}
            </StatusPill>{' '}
            {readable(advice.message)}
          </p>
          {advice.suggestions.length === 0 && (
            <p className="ws-callout">
              No valid move exists for this class. Try the other class, or change its room, teacher
              or hours in Academic Setup.
            </p>
          )}
          <div role="radiogroup" aria-label="Validated moves" className="ws-stack">
            {advice.suggestions.map((item, index) => (
              <label
                key={`${item.assignment.id}-${index}`}
                className="ws-option-card"
                data-selected={index === choice || undefined}
              >
                <input
                  type="radio"
                  name="conflict-move"
                  checked={index === choice}
                  onChange={() => setChoice(index)}
                />
                <span className="ws-stack">
                  <strong>Option {index + 1}</strong>
                  {[item.assignment, ...(item.also_moves ? [item.also_moves] : [])].map((move) => (
                    <span key={move.id} className="ws-diff">
                      {changes(move).map(([kind, from, to]) => (
                        <span key={kind}>
                          <span className="ws-diff__kind">{kind}</span>
                          <span className="ws-diff__from">{from}</span>
                          {' → '}
                          <span className="ws-diff__to">{to}</span>
                        </span>
                      ))}
                    </span>
                  ))}
                  <span className="ws-card__hint">{readable(item.reason)}</span>
                  <span className="ws-verified">
                    <ShieldCheck size={15} aria-hidden="true" />
                    Deterministically verified · 0 new conflicts
                  </span>
                </span>
              </label>
            ))}
          </div>
          {advice.suggestions.length > 0 && (
            <p className="ws-card__hint">Saves a new draft. Nothing is published.</p>
          )}
        </section>
      )}
    </SlideOverDrawer>
  );
}
