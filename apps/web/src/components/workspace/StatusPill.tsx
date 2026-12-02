import type { StatusTone } from '../../types/ui';
import './workspace.css';

/** A dot plus a text label: the state is never carried by colour alone. */
export function StatusPill({ tone, children }: { tone: StatusTone; children: string }) {
  return (
    <span className={`ws-pill ws-pill--${tone}`}>
      <span className="ws-pill__dot" aria-hidden="true" />
      {children}
    </span>
  );
}
