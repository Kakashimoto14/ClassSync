import { useEffect, useState, type ReactNode } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { DialogSurface } from '../ui/DialogSurface';
import './workspace.css';
import './filter-disclosure.css';

export interface ActiveFilter {
  key: string;
  /** The filter's name, for example "Status". */
  label: string;
  /** What it is set to, for example "Awaiting review". */
  value: string;
  onClear: () => void;
}

/** Shows exactly what is filtered. Each chip clears itself; "Clear all" resets every filter. */
export function FilterChips({
  filters,
  onClearAll,
  count,
}: {
  filters: ActiveFilter[];
  onClearAll: () => void;
  /** Result summary announced politely, for example "4 of 12 requests". */
  count?: string;
}) {
  return (
    <div className="ws-filters" role="group" aria-label="Active filters">
      <ul>
        {filters.map((filter) => (
          <li key={filter.key}>
            <button
              type="button"
              className="ws-chip"
              onClick={filter.onClear}
              aria-label={`Remove filter ${filter.label}: ${filter.value}`}
            >
              <span>
                {filter.label}: <strong>{filter.value}</strong>
              </span>
              <X size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {filters.length > 0 && (
        <button type="button" className="ws-filters__clear" onClick={onClearAll}>
          Clear all
        </button>
      )}
      {count && (
        <p className="ws-filters__count" role="status">
          {count}
        </p>
      )}
    </div>
  );
}

const NARROW = '(max-width: 1024px)';

/**
 * Progressive disclosure for secondary filters. Desktop: the fields sit inline in the toolbar.
 * Tablet and phone (<= 1024px): one "Filters (N)" button opens the same fields in a bottom sheet,
 * so the page's data starts above the fold. The fields render once, in one place at a time.
 */
export function FilterDisclosure({
  label = 'Filters',
  count,
  onClear,
  children,
}: {
  /** Sheet title, for example "Schedule filters". */
  label?: string;
  /** Number of filters that differ from their default. */
  count: number;
  /** Resets every filter in the group. */
  onClear?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(NARROW);
    const close = () => {
      if (!query.matches) setOpen(false);
    };
    query.addEventListener?.('change', close);
    return () => query.removeEventListener?.('change', close);
  }, [open]);
  return (
    <div className="filter-disclosure">
      <button
        type="button"
        className="button button--secondary filter-disclosure__toggle"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        <span>Filters</span>
        {count > 0 && (
          <span className="filter-disclosure__badge" data-numeric aria-label={`${count} active`}>
            {count}
          </span>
        )}
      </button>
      {!open && <div className="filter-disclosure__inline">{children}</div>}
      {open && (
        <DialogSurface variant="sheet" title={label} onClose={() => setOpen(false)} className="filter-sheet-overlay">
          <div className="filter-sheet__body">{children}</div>
          <div className="filter-sheet__footer">
            {onClear && count > 0 && (
              <button type="button" className="button button--ghost" onClick={onClear}>
                Clear all
              </button>
            )}
            <button type="button" className="button button--primary" onClick={() => setOpen(false)}>
              Show results
            </button>
          </div>
        </DialogSurface>
      )}
    </div>
  );
}
