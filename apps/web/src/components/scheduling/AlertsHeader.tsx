import { RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import './alerts-header.css';

/** One row: the page title, the term pill and a compact icon Refresh. */
export function AlertsHeader({
  title,
  pill,
  onRefresh,
  refreshing = false,
  children,
}: {
  title: string;
  pill?: string;
  onRefresh: () => void;
  refreshing?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className="alerts-header">
      <h1>{title}</h1>
      <div className="alerts-header__tools">
        {pill && <span className="alerts-header__pill">{pill}</span>}
        {children}
        <button
          type="button"
          className="icon-refresh"
          aria-label="Refresh"
          title="Refresh"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCw size={18} aria-hidden="true" className={refreshing ? 'is-spinning' : undefined} />
        </button>
      </div>
    </header>
  );
}
