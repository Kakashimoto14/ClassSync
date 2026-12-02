import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import './workspace.css';

export interface Metric {
  label: string;
  value: ReactNode;
  /** One short line of context; keep it under about 40 characters. */
  hint?: string;
  to?: string;
  /** Marks a figure that needs attention without relying on colour alone. */
  attention?: boolean;
}

/** At most four headline figures in one hairline strip: a longer list belongs in a table. */
export function MetricStrip({ label, items }: { label: string; items: Metric[] }) {
  const shown = items.slice(0, 4);
  return (
    <ul className="ws-metrics" aria-label={label} data-count={shown.length}>
      {shown.map((item) => {
        const body = (
          <>
            <span className="ws-metrics__label">{item.label}</span>
            <strong className="ws-metrics__value" data-numeric>
              {item.value}
            </strong>
            {item.hint && <span className="ws-metrics__hint">{item.hint}</span>}
          </>
        );
        return (
          <li key={item.label} data-attention={item.attention || undefined}>
            {item.to ? (
              <Link className="ws-metrics__cell" to={item.to}>
                {body}
              </Link>
            ) : (
              <div className="ws-metrics__cell">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
