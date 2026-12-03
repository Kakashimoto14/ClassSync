/** The header that names what is AI here and what is not. Lazy Administrator pages only. */
import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import './draft-ai-review.css';

export function AiSpotlight({
  headingId,
  summary,
  action,
  status,
}: {
  headingId: string;
  summary: string;
  action?: ReactNode;
  /** A pill saying which engine produced the latest result. */
  status?: ReactNode;
}) {
  return (
    <header className="ai-spotlight">
      <span className="ai-spotlight__mark" aria-hidden="true">
        <Sparkles size={20} />
      </span>
      <div className="ai-spotlight__text">
        <h2 id={headingId}>Gemini AI Schedule Intelligence</h2>
        <p className="ai-spotlight__engine">
          {status ?? <strong>Gemini + Validator</strong>}
          <span>Every move is checked by the deterministic validator</span>
        </p>
        <p>{summary}</p>
      </div>
      {action && <div className="ai-spotlight__action">{action}</div>}
    </header>
  );
}
