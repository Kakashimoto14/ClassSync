/** The header that names what is AI here and what is not. Lazy Administrator pages only. */
import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import './draft-ai-review.css';

export function AiSpotlight({
  headingId,
  summary,
  action,
}: {
  headingId: string;
  summary: string;
  action?: ReactNode;
}) {
  return (
    <header className="ai-spotlight">
      <span className="ai-spotlight__mark" aria-hidden="true">
        <Sparkles size={20} />
      </span>
      <div className="ai-spotlight__text">
        <h2 id={headingId}>Gemini AI Schedule Intelligence</h2>
        <p className="ai-spotlight__engine">
          <strong>Hybrid AI Engine</strong>
          <span>Deterministic Constraint Solver + Gemini</span>
        </p>
        <p>{summary}</p>
      </div>
      {action && <div className="ai-spotlight__action">{action}</div>}
    </header>
  );
}
