import { useState } from 'react';
import { Link } from 'react-router-dom';
import { assignmentLabel, readableText } from '../lib/scheduling-labels';
import { Button } from '../components/ui/Button';
import {
  validateWeeklySchedule,
  type GenerationInput,
  type GenerationResult,
} from '../lib/scheduling-api';
import type { ValidationResult } from '../../../../packages/shared-types/src/scheduling';
import { FailureBanner } from '../components/ui/AlertBanner';
import { useFailure } from '../lib/failure';

export function IndependentValidation({
  input,
  assignments,
  standalone = false,
}: {
  input: GenerationInput;
  assignments: GenerationResult['assignments'];
  /** The Conflict Center: this check is the page's main section and action. */
  standalone?: boolean;
}) {
  const Heading = standalone ? 'h2' : 'h3';
  const [result, setResult] = useState<ValidationResult | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useFailure();
  async function validate() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    setError('');
    try {
      setResult(await validateWeeklySchedule(input, assignments));
    } catch (e) {
      setError(e, 'Validation was not confirmed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="workspace-card ux-validation">
      <div className="ux-section-heading">
        <Heading>Independent conflict check</Heading>
        <Button
          variant={standalone ? 'primary' : 'secondary'}
          loading={busy}
          disabled={busy}
          onClick={validate}
        >
          {busy ? 'Checking constraints…' : 'Validate timetable'}
        </Button>
      </div>
      <p className="muted">
        Deterministic backend validation of this exact snapshot. No AI explanation or automatic
        resolution.
      </p>
      <FailureBanner failure={error} />
      {result && (
        <>
          <p role="status">
            {result.valid
              ? `Validated · ${result.hard_conflict_count} hard conflicts`
              : `Validation failed · ${result.hard_conflict_count} hard conflicts`}
          </p>
          <ul>
            {result.conflicts.map((c, i) => (
              <li key={i}>
                <strong>Blocking · {c.code.replaceAll('_', ' ')}</strong>
                <p>{readableText(c.message, assignments, input)}</p>
                {(c.assignment_ids ?? []).map((id) => {
                  const a = assignments.find((v) => v.id === id);
                  return a ? (
                    <a
                      key={id}
                      href={'#assignment-' + encodeURIComponent(id)}
                      onClick={() => {
                        const target = document.getElementById('assignment-' + id);
                        const details = target?.closest('details');
                        if (details) details.open = true;
                        if (target) {
                          target.tabIndex = -1;
                          target.focus();
                        }
                      }}
                    >
                      {assignmentLabel(a, input)} ·{' '}
                      {input.teachers?.find((t) => t.id === a.teacher_id)?.name}
                    </a>
                  ) : null;
                })}
              </li>
            ))}
          </ul>
          {!result.valid && (
            <Link to={'/admin/academic?period=' + encodeURIComponent(input.period_id)}>
              Review source constraints
            </Link>
          )}
        </>
      )}
    </section>
  );
}
