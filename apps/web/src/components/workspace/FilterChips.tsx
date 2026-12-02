import { X } from 'lucide-react';
import './workspace.css';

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
