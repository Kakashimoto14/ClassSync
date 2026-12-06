import { useId, useRef, useState, type ReactNode } from 'react';
import { useRevealHost } from '../../lib/reveal-host';
import './disclosure.css';

/**
 * A full-width header button that shows or hides one panel: the accessible replacement for a
 * raw `<details>` triangle. The panel stays mounted while closed, so its fields keep their values.
 */
export function Disclosure({
  label,
  count,
  countLabel = 'selected',
  defaultOpen = false,
  badge,
  children,
  className = '',
}: {
  label: ReactNode;
  /** Shown as a live "N selected" badge beside the label. */
  count?: number;
  countLabel?: string;
  defaultOpen?: boolean;
  /** Any other status shown beside the label, for example "2 required". */
  badge?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const panelId = `disclosure-panel-${id}`;
  const panel = useRef<HTMLDivElement>(null);
  useRevealHost(panel, () => setOpen(true));
  return (
    <div className={`disclosure${open ? ' is-open' : ''} ${className}`.trim()}>
      <button
        type="button"
        className="disclosure__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="disclosure__label">{label}</span>
        {count !== undefined && (
          <span className="disclosure__count">
            {count} {countLabel}
          </span>
        )}
        {badge}
        <svg className="disclosure__chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div id={panelId} ref={panel} className="disclosure__panel" data-reveal-host="" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
