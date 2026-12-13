/** The header that names what is AI here and what is not. Lazy Administrator pages only. */
import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import './draft-ai-review.css';

export function AiSpotlight({
  headingId,
  summary,
  action,
  status,
  compact = false,
}: {
  headingId: string;
  summary?: string;
  action?: ReactNode;
  /** A pill saying which engine produced the latest result. */
  status?: ReactNode;
  /** Slim single-row banner variant (used below generation when a draft is ready). */
  compact?: boolean;
}) {
  return (
    <header className={`ai-spotlight${compact ? ' ai-spotlight--compact' : ''}`}>
      <span className="ai-spotlight__mark" aria-hidden="true">
        <Sparkles size={compact ? 16 : 20} />
      </span>
      <div className="ai-spotlight__text">
        <div className="ai-spotlight__title-row">
          <h2 id={headingId}>Gemini AI Schedule Intelligence</h2>
          {status && <span className="ai-spotlight__engine">{status}</span>}
        </div>
        {summary && <p>{summary}</p>}
      </div>
      {action && <div className="ai-spotlight__action">{action}</div>}
    </header>
  );
}
