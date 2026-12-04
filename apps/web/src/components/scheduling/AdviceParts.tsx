/** Small shared pieces of the advisor: one source chip, one verified badge, one before/after. */
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';
import type { AiRun } from '../../lib/scheduling-api';
import { sourceNote, type MoveRow } from '../../lib/advice-summary';
import './advice-parts.css';

/** Which system produced the result, once, with the reason only when Gemini was not used. */
export function SourceChip({
  run,
  ranked = false,
  chip = true,
}: {
  run: AiRun;
  ranked?: boolean;
  /** Off where the page header already shows the chip, so it appears once. */
  chip?: boolean;
}) {
  const gemini = run.source === 'gemini';
  const note = sourceNote(run);
  return (
    <p className="advice-source">
      {chip && (
        <StatusBadge tone={gemini ? 'info' : 'neutral'}>
          {gemini ? (ranked ? 'Ranked by Gemini' : 'Analyzed by Gemini') : 'Deterministic Fallback'}
        </StatusBadge>
      )}
      {gemini && run.model && (
        <span className="advice-source__detail">
          {run.model}
          {run.latency_ms != null && ` · ${(run.latency_ms / 1000).toFixed(1)} s`}
        </span>
      )}
      {note && <span className="advice-source__detail">{note}</span>}
    </p>
  );
}

export function VerifiedBadge() {
  return (
    <p className="advice-verified">
      <ShieldCheck size={15} aria-hidden="true" />
      <span>Verified · 0 conflicts</span>
    </p>
  );
}

export function BeforeAfter({ row }: { row: MoveRow }) {
  return (
    <div className="advice-change">
      <p className="advice-change__label">{row.label}</p>
      <p className="advice-change__pill" data-numeric>
        <span className="advice-change__from">
          <span className="visually-hidden">Before: </span>
          {row.before}
        </span>
        <ArrowRight size={14} aria-hidden="true" />
        <span className="advice-change__to">
          <span className="visually-hidden">After: </span>
          {row.after}
        </span>
      </p>
    </div>
  );
}
