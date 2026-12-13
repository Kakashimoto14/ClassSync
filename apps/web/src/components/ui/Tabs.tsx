import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import './tabs.css';

export interface TabItem {
  id: string;
  label: string;
  /** A short count or status shown beside the label. */
  badge?: ReactNode;
  /** Optional semantic tone for the badge pill. */
  badgeTone?: 'neutral' | 'success' | 'danger';
}

/**
 * Tab list following the WAI-ARIA tabs pattern: one tab stop, arrow keys, Home and End move and
 * select. The selected panel is the caller's content, wrapped in `TabPanel`.
 */
export function Tabs({
  label,
  items,
  value,
  onChange,
  idPrefix,
}: {
  label: string;
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  idPrefix: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(
    0,
    items.findIndex((item) => item.id === value),
  );
  function move(event: KeyboardEvent, index: number) {
    const last = items.length - 1;
    const target =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : -1;
    if (target < 0) return;
    event.preventDefault();
    onChange(items[target].id);
    refs.current[target]?.focus();
  }
  return (
    <div className="ui-tabs" role="tablist" aria-label={label}>
      {items.map((item, index) => (
        <button
          key={item.id}
          ref={(node) => {
            refs.current[index] = node;
          }}
          type="button"
          role="tab"
          id={`${idPrefix}-tab-${item.id}`}
          aria-selected={index === current}
          aria-controls={`${idPrefix}-panel-${item.id}`}
          tabIndex={index === current ? 0 : -1}
          className="ui-tab"
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => move(event, index)}
        >
          {item.label}
          {item.badge !== undefined && (
            <span
              className={`ui-tab__badge${item.badgeTone ? ` ui-tab__badge--${item.badgeTone}` : ''}`}
            >
              {item.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({
  idPrefix,
  id,
  active,
  children,
}: {
  idPrefix: string;
  id: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={`${idPrefix}-panel-${id}`}
      aria-labelledby={`${idPrefix}-tab-${id}`}
      hidden={!active}
      className="ui-tabpanel"
    >
      {active ? children : null}
    </div>
  );
}

export interface LinkTabItem {
  id: string;
  label: string;
  to: string;
  badge?: ReactNode;
}

/**
 * Tab-styled navigation between pages that each have their own address. These are links, not an
 * ARIA tablist: the current page is announced with aria-current, and every tab is a tab stop.
 */
export function LinkTabs({
  label,
  items,
  current,
}: {
  label: string;
  items: LinkTabItem[];
  current: string;
}) {
  return (
    <nav className="ui-tabs ui-tabs--links" aria-label={label}>
      {items.map((item) => (
        <Link
          key={item.id}
          to={item.to}
          className="ui-tab"
          aria-current={item.id === current ? 'page' : undefined}
        >
          {item.label}
          {item.badge !== undefined && <span className="ui-tab__badge">{item.badge}</span>}
        </Link>
      ))}
    </nav>
  );
}
