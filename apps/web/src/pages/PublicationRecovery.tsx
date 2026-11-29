import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { FailureBanner } from '../components/ui/AlertBanner';
import { checkAcademicReadiness, generateAcademicSchedule } from '../lib/academic-api';
import { saveSchedulingDraft } from '../lib/scheduling-api';
import { draftPath } from '../lib/scheduling-labels';
import { useFailure } from '../lib/failure';

/**
 * Shown when academic records changed after a draft was generated. Publication stays blocked;
 * the way forward is a new draft from the current records.
 */
export function PublicationRecovery({ periodId, title }: { periodId: string; title: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState('');
  const [error, setError] = useFailure();
  const running = useRef(false);

  async function regenerate() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setBlocked('');
    setError('');
    try {
      const readiness = await checkAcademicReadiness(periodId);
      if (!readiness.ready) {
        const count = readiness.issues.filter((issue) => issue.severity === 'blocking').length;
        setBlocked(
          `${count} ${count === 1 ? 'item' : 'items'} must be fixed before a new draft can be generated.`,
        );
        return;
      }
      const result = await generateAcademicSchedule(periodId, readiness.period.revision);
      if (!['feasible', 'optimal'].includes(result.solver_status) || !result.validation?.valid) {
        setBlocked('No valid timetable was found for the current records. Nothing was saved.');
        return;
      }
      const saved = await saveSchedulingDraft(
        {
          run_id: result.run_id,
          input_hash: result.input_hash,
          title: `${title.replace(/ · regenerated$/, '').slice(0, 140)} · regenerated`,
          idempotency_key: crypto.randomUUID(),
        },
        'academic',
      );
      navigate(draftPath(saved.id, 'academic'));
    } catch (failure) {
      setError(failure, 'A new draft was not confirmed. Check Saved Drafts before retrying.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="publication-recovery" aria-labelledby="publication-recovery-heading">
      <h3 id="publication-recovery-heading">This draft is out of date</h3>
      <p>
        Enrollments, offerings, faculty, rooms or rules changed after this draft was generated, so
        it may no longer match your students and resources. Publishing it is blocked. The current
        published timetable is unchanged, and this draft is kept.
      </p>
      <div className="draft-actions">
        <Button loading={busy} disabled={busy} onClick={() => void regenerate()}>
          {busy ? 'Generating a new draft…' : 'Regenerate draft from current data'}
        </Button>
      </div>
      {blocked && (
        <p role="status">
          {blocked}{' '}
          <Link to={`/admin/ai-scheduling?period=${encodeURIComponent(periodId)}`}>
            Show what to fix
          </Link>
        </p>
      )}
      <FailureBanner failure={error} />
    </section>
  );
}
