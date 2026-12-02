import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { CornerDownLeft, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '../ui/Modal';
import './workspace.css';

export interface JumpDestination {
  id: string;
  title: string;
  description: string;
  path: string;
  group: string;
  icon: LucideIcon;
}

/**
 * Keyboard quick-jump (Ctrl+K or "/"): type to filter the destinations this role may open,
 * move with the arrow keys, Enter to go, Escape to leave. It only lists pages, never records.
 */
export function QuickJump({
  destinations,
  current,
  onClose,
}: {
  destinations: JumpDestination[];
  current: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = useMemo(
    () =>
      words.length
        ? destinations.filter((item) =>
            words.every((word) => `${item.title} ${item.description} ${item.group}`.toLowerCase().includes(word)),
          )
        : destinations,
    // `words` is derived from `query`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [destinations, query],
  );
  // The dialog shell focuses its close button on mount; the search field takes focus right after.
  useEffect(() => {
    const timer = window.setTimeout(() => field.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  function go(item?: JumpDestination) {
    if (!item) return;
    onClose();
    navigate(item.path);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!results.length) return;
    if (event.key === 'ArrowDown') setActive((i) => (i + 1) % results.length);
    else if (event.key === 'ArrowUp') setActive((i) => (i - 1 + results.length) % results.length);
    else if (event.key === 'Home') setActive(0);
    else if (event.key === 'End') setActive(results.length - 1);
    else if (event.key === 'Enter') go(results[active]);
    else return;
    event.preventDefault();
  }

  let lastGroup = '';
  return (
    <Modal title="Jump to a page" onClose={onClose}>
      <div className="quick-jump">
        <label className="quick-jump__field">
          <Search size={18} aria-hidden="true" />
          <span className="visually-hidden">Search pages</span>
          <input
            ref={field}
            role="combobox"
            aria-expanded="true"
            aria-controls={`${base}-list`}
            aria-activedescendant={results.length ? `${base}-${active}` : undefined}
            aria-autocomplete="list"
            placeholder="Type a page name, for example Conflicts"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
          />
        </label>
        <div id={`${base}-list`} role="listbox" aria-label="Pages" ref={list} className="quick-jump__list">
          {results.map((item, index) => {
            const heading = item.group !== lastGroup ? item.group : '';
            lastGroup = item.group;
            return (
              <div key={item.id} role="presentation">
                {heading && <p className="quick-jump__group">{heading}</p>}
                <div
                  id={`${base}-${index}`}
                  role="option"
                  data-index={index}
                  aria-selected={index === active}
                  aria-current={item.path === current ? 'page' : undefined}
                  className={'quick-jump__option' + (index === active ? ' is-active' : '')}
                  onMouseMove={() => setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => go(item)}
                >
                  <item.icon size={16} aria-hidden="true" />
                  <span>
                    <strong>{item.title}</strong>
                    <small>{item.description}</small>
                  </span>
                  {index === active && <CornerDownLeft size={14} aria-hidden="true" />}
                </div>
              </div>
            );
          })}
          {!results.length && (
            <p className="quick-jump__empty" role="status">
              No page matches “{query.trim()}”. Try a shorter word, such as “rooms” or “reports”.
            </p>
          )}
        </div>
        <p className="quick-jump__hint">
          <kbd>↑</kbd> <kbd>↓</kbd> to move · <kbd>Enter</kbd> to open · <kbd>Esc</kbd> to close
        </p>
      </div>
    </Modal>
  );
}
