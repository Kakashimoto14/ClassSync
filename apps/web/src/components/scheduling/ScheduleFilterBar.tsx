import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { FilterX, Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { DialogSurface } from '../ui/DialogSurface';
import { FilterChips, type ActiveFilter } from '../workspace/FilterChips';
import { INSTITUTES, type InstituteCode } from '../../lib/program-scope';
import {
  applyFilterTokens,
  buildActiveFilterChips,
  buildFilterSuggestions,
  countActiveFilters,
  EMPTY_SCHEDULE_FILTERS,
  formatTimeFilterLabel,
  removeFilterChip,
  type FacetOption,
  type FilterableSession,
  type ScheduleFilterCatalog,
  type ScheduleFilterState,
  type SuggestionItem,
  type TimeFilter,
} from '../../lib/schedule-filter-model';
import { formatTime12h } from '../../lib/time-format';
import '../workspace/filter-disclosure.css';
import './schedule-filter-bar.css';

const NARROW_QUERY = '(max-width: 1024px)';

/** 30-minute campus hour options from 6:00 AM through 10:00 PM in 12-hour AM/PM labels. */
const TIME_OPTIONS = Array.from({ length: 33 }, (_, i) => {
  const minutes = 360 + i * 30;
  return { value: String(minutes), label: formatTime12h(minutes) };
});

const TIME_PRESET_BUTTONS: Array<{ label: string; from: number; to: number }> = [
  { label: 'Morning', from: 420, to: 720 },
  { label: 'Afternoon', from: 720, to: 1020 },
  { label: 'Evening', from: 1020, to: 1260 },
];

const classCountText = (n: number) => `${n} ${n === 1 ? 'class' : 'classes'}`;

function useIsNarrow() {
  const [narrow, setNarrow] = useState(() =>
    typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY).matches : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(NARROW_QUERY);
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return narrow;
}

/**
 * Shared Admin hybrid filter bar:
 * 1. Deterministic tokenized search bar with grouped type-ahead suggestions and live class counts.
 * 2. Compact `Filters` popover (bottom sheet on tablet/phone <= 1024px) for click-based filtering.
 * 3. Bidirectional removable active filter chips and one-click `Clear all`.
 */
export function ScheduleFilterBar({
  sessions,
  catalog,
  value,
  onChange,
  totalCount,
  filteredCount,
  showInstitute = true,
  resultNoun = 'classes',
  resultContext,
  showCount = true,
  leading,
  actions,
}: {
  sessions: readonly FilterableSession[];
  catalog: ScheduleFilterCatalog;
  value: ScheduleFilterState;
  onChange: (next: ScheduleFilterState) => void;
  totalCount: number;
  filteredCount: number;
  /** Show ICS / IBE / ITE institute toggle inside the Filters popover. */
  showInstitute?: boolean;
  /** Noun used in status announcements (e.g. `classes` or `generated sessions`). */
  resultNoun?: string;
  /** Optional suffix appended to the status line (e.g. coverage notice on drafts). */
  resultContext?: string;
  /** Set false to omit the verbose "Showing X of Y..." sentence when the caller displays a compact counter. */
  showCount?: boolean;
  /** Optional controls placed to the left of the search bar on the same row (e.g. date nav). */
  leading?: ReactNode;
  /** Optional controls placed to the right of the Filters button on the same row (e.g. Add/Select). */
  actions?: ReactNode;
}) {
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [popoverOpen, setPopoverOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const narrow = useIsNarrow();

  const groups = useMemo(
    () => buildFilterSuggestions(query, sessions, catalog, value),
    [query, sessions, catalog, value],
  );
  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const chips = useMemo(() => buildActiveFilterChips(value, catalog), [value, catalog]);
  const activeCount = countActiveFilters(value);

  // Close search dropdown on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!searchRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [menuOpen]);

  // Close desktop Filters popover on outside click or Escape
  useEffect(() => {
    if (!popoverOpen || narrow) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!popoverRef.current?.contains(event.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPopoverOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [popoverOpen, narrow]);

  function selectSuggestion(item: SuggestionItem) {
    onChange(applyFilterTokens(value, item.tokens));
    setQuery('');
    setActiveIndex(-1);
    setMenuOpen(false);
    inputRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!menuOpen) {
        setMenuOpen(true);
        setActiveIndex(flatItems.length ? 0 : -1);
      } else if (flatItems.length) {
        setActiveIndex((prev) => (prev + 1) % flatItems.length);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!menuOpen) {
        setMenuOpen(true);
        setActiveIndex(flatItems.length ? flatItems.length - 1 : -1);
      } else if (flatItems.length) {
        setActiveIndex((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
      }
      return;
    }
    if (event.key === 'Escape') {
      if (menuOpen) {
        event.preventDefault();
        setMenuOpen(false);
        setActiveIndex(-1);
      }
      return;
    }
    if (event.key === 'Enter') {
      if (activeIndex >= 0 && flatItems[activeIndex]) {
        event.preventDefault();
        selectSuggestion(flatItems[activeIndex]);
      } else if (query.trim() && flatItems.length === 1) {
        // Exactly one unambiguous match: apply cleanly.
        event.preventDefault();
        selectSuggestion(flatItems[0]);
      } else if (query.trim() && flatItems.length > 1) {
        // Ambiguous input (e.g. "3"): never auto-guess; keep list open and highlight first choice.
        event.preventDefault();
        setMenuOpen(true);
        setActiveIndex(0);
      }
      return;
    }
    if (event.key === 'Backspace' && !query && chips.length > 0) {
      const last = chips[chips.length - 1];
      onChange(removeFilterChip(value, last.facet, last.value));
    }
  }

  const clearAll = () => {
    onChange(EMPTY_SCHEDULE_FILTERS);
    setQuery('');
    setActiveIndex(-1);
  };

  const activeFiltersForChips: ActiveFilter[] = chips.map((chip) => ({
    key: chip.key,
    label: chip.label,
    value: chip.displayValue,
    onClear: () => onChange(removeFilterChip(value, chip.facet, chip.value)),
  }));

  const toggleString = (list: string[], item: string) =>
    list.includes(item) ? list.filter((v) => v !== item) : [...list, item];

  const toggleDay = (day: number) => {
    const next = value.days.includes(day)
      ? value.days.filter((d) => d !== day)
      : [...value.days, day].sort((a, b) => a - b);
    onChange({ ...value, days: next });
  };

  const setTimeRange = (fromStr: string, toStr: string) => {
    const from = fromStr === '' ? null : Number(fromStr);
    const to = toStr === '' ? null : Number(toStr);
    if (from === null && to === null) {
      onChange({ ...value, time: null });
      return;
    }
    // Keep range valid when user picks a From >= To by clearing the conflicting end.
    const safeTo = from !== null && to !== null && from >= to ? null : to;
    const label = formatTimeFilterLabel(from, safeTo, false);
    const nextTime: TimeFilter = { from, to: safeTo, label };
    onChange({ ...value, time: nextTime });
  };

  const toggleTimePreset = (from: number, to: number) => {
    if (value.time && !value.time.point && value.time.from === from && value.time.to === to) {
      onChange({ ...value, time: null });
    } else {
      onChange({
        ...value,
        time: { from, to, label: formatTimeFilterLabel(from, to, false) },
      });
    }
  };

  const renderSelectFacet = (
    id: string,
    label: string,
    options: FacetOption[],
    selected: string[],
    onSelect: (next: string[]) => void,
    placeholder: string,
  ) => {
    if (!options.length) return null;
    return (
      <div className="sfb-field">
        <label htmlFor={id}>{label}</label>
        <select
          id={id}
          value=""
          onChange={(e) => {
            if (!e.target.value) return;
            onSelect(toggleString(selected, e.target.value));
          }}
        >
          <option value="">{placeholder}</option>
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {selected.includes(opt.value) ? `✓ ${opt.label}` : opt.label}
            </option>
          ))}
        </select>
        {selected.length > 0 && (
          <div className="sfb-selected-mini">
            {selected.map((val) => {
              const found = options.find((o) => o.value === val);
              return (
                <button
                  key={val}
                  type="button"
                  className="sfb-mini-tag"
                  aria-label={`Remove ${label}: ${found?.label ?? val}`}
                  onClick={() => onSelect(selected.filter((item) => item !== val))}
                >
                  <span>{found?.label ?? val}</span>
                  <X size={12} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const popoverControls = (
    <>
      {showInstitute && (
        <div className="sfb-section">
          <p className="sfb-section__title">Institute</p>
          <div className="sfb-pills" role="group" aria-label="Institute">
            <button
              type="button"
              className="sfb-pill"
              aria-pressed={!value.institute}
              onClick={() => onChange({ ...value, institute: '' })}
            >
              All
            </button>
            {INSTITUTES.map((code: InstituteCode) => (
              <button
                key={code}
                type="button"
                className="sfb-pill"
                aria-pressed={value.institute === code}
                onClick={() =>
                  onChange({
                    ...value,
                    institute: value.institute === code ? '' : code,
                    programs: [],
                  })
                }
              >
                {code}
              </button>
            ))}
          </div>
        </div>
      )}

      {catalog.programs.length > 0 && (
        <div className="sfb-section">
          <p className="sfb-section__title">Program</p>
          <div className="sfb-pills" role="group" aria-label="Program filter">
            {catalog.programs.map((prog) => (
              <button
                key={prog.value}
                type="button"
                className="sfb-pill"
                aria-pressed={value.programs.includes(prog.value)}
                onClick={() =>
                  onChange({ ...value, programs: toggleString(value.programs, prog.value) })
                }
              >
                {prog.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sfb-select-grid">
        {renderSelectFacet(
          `${baseId}-section`,
          'Section',
          catalog.sections,
          value.sections,
          (sections) => onChange({ ...value, sections }),
          'Add section…',
        )}
        {renderSelectFacet(
          `${baseId}-teacher`,
          'Teacher',
          catalog.teachers,
          value.teachers,
          (teachers) => onChange({ ...value, teachers }),
          'Add teacher…',
        )}
        {renderSelectFacet(
          `${baseId}-room`,
          'Room',
          catalog.rooms,
          value.rooms,
          (rooms) => onChange({ ...value, rooms }),
          'Add room…',
        )}
        {renderSelectFacet(
          `${baseId}-subject`,
          'Subject',
          catalog.subjects,
          value.subjects,
          (subjects) => onChange({ ...value, subjects }),
          'Add subject…',
        )}
      </div>

      {catalog.roomTypes.length > 0 && (
        <div className="sfb-section">
          <p className="sfb-section__title">Room type</p>
          <div className="sfb-pills" role="group" aria-label="Room type filter">
            {catalog.roomTypes.map((rt) => (
              <button
                key={rt.value}
                type="button"
                className="sfb-pill"
                aria-pressed={value.roomTypes.includes(rt.value)}
                onClick={() =>
                  onChange({ ...value, roomTypes: toggleString(value.roomTypes, rt.value) })
                }
              >
                {rt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sfb-section">
        <p className="sfb-section__title">Day</p>
        <div className="sfb-pills" role="group" aria-label="Day filter">
          {catalog.days.map((day) => (
            <button
              key={day.value}
              type="button"
              className="sfb-pill"
              aria-pressed={value.days.includes(day.value)}
              aria-label={day.label}
              onClick={() => toggleDay(day.value)}
            >
              {day.short}
            </button>
          ))}
        </div>
      </div>

      <div className="sfb-section">
        <p className="sfb-section__title">Time range</p>
        <div className="sfb-pills" role="group" aria-label="Time presets">
          {TIME_PRESET_BUTTONS.map((preset) => {
            const pressed = Boolean(
              value.time && !value.time.point && value.time.from === preset.from && value.time.to === preset.to,
            );
            return (
              <button
                key={preset.label}
                type="button"
                className="sfb-pill"
                aria-pressed={pressed}
                onClick={() => toggleTimePreset(preset.from, preset.to)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <div className="sfb-time-row">
          <label className="sfb-field" htmlFor={`${baseId}-from`}>
            <span>From hour</span>
            <select
              id={`${baseId}-from`}
              value={value.time && !value.time.point && value.time.from !== null ? String(value.time.from) : ''}
              onChange={(e) =>
                setTimeRange(
                  e.target.value,
                  value.time && !value.time.point && value.time.to !== null ? String(value.time.to) : '',
                )
              }
            >
              <option value="">Any start</option>
              {TIME_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="sfb-field" htmlFor={`${baseId}-to`}>
            <span>To hour</span>
            <select
              id={`${baseId}-to`}
              value={value.time && !value.time.point && value.time.to !== null ? String(value.time.to) : ''}
              onChange={(e) =>
                setTimeRange(
                  value.time && !value.time.point && value.time.from !== null ? String(value.time.from) : '',
                  e.target.value,
                )
              }
            >
              <option value="">Any end</option>
              {TIME_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </>
  );

  const activeItem = activeIndex >= 0 ? flatItems[activeIndex] : undefined;
  const activeOptionDomId = activeItem ? `${baseId}-opt-${activeItem.id}` : undefined;
  const statusSummary =
    showCount && (activeCount > 0 || resultContext)
      ? `Showing ${filteredCount} of ${totalCount} ${resultNoun}.${resultContext ? ` ${resultContext}` : ''}`
      : undefined;

  return (
    <div className="schedule-filter-bar" role="search" aria-label="Filter schedule">
      <div className="sfb-row">
        {leading && <div className="sfb-leading">{leading}</div>}
        <div className="sfb-search" ref={searchRef}>
          <div className="sfb-search__box">
            <Search size={16} className="sfb-search__icon" aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              className="sfb-search__input"
              aria-label="Search classes, rooms, teachers, sections, days, or times"
              aria-expanded={menuOpen}
              aria-controls={listboxId}
              aria-autocomplete="list"
              aria-activedescendant={menuOpen ? activeOptionDomId : undefined}
              placeholder="Search room, teacher, section, day, or time (e.g. PRRC 302, morning, 8am)…"
              value={query}
              onFocus={() => setMenuOpen(true)}
              onChange={(event) => {
                setQuery(event.target.value);
                setMenuOpen(true);
                setActiveIndex(-1);
              }}
              onKeyDown={handleKeyDown}
            />
            {query && (
              <button
                type="button"
                className="sfb-search__clear"
                aria-label="Clear search text"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(-1);
                  inputRef.current?.focus();
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          {menuOpen && (
            <div id={listboxId} role="listbox" aria-label="Filter suggestions" className="sfb-dropdown">
              {groups.length === 0 ? (
                <div className="sfb-dropdown__empty">
                  No matching rooms, teachers, sections, subjects, days, or times for “{query}”.
                </div>
              ) : (
                groups.map((group) => (
                  <div key={group.id} role="group" aria-label={group.label} className="sfb-group">
                    <div className="sfb-group__label" aria-hidden="true">
                      {group.label}
                    </div>
                    {group.items.map((item) => {
                      const idx = flatItems.indexOf(item);
                      const highlighted = idx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          id={`${baseId}-opt-${item.id}`}
                          type="button"
                          role="option"
                          aria-selected={highlighted}
                          className="sfb-option"
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => selectSuggestion(item)}
                        >
                          <span className="sfb-option__main">
                            <span className="sfb-option__title">{item.label}</span>
                            {item.secondary && (
                              <span className="sfb-option__secondary">{item.secondary}</span>
                            )}
                          </span>
                          <span className="sfb-option__meta">
                            {item.alreadyActive && <span className="sfb-option__added">Active</span>}
                            <span>{classCountText(item.matchCount)}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <div className="sfb-popover-anchor" ref={popoverRef}>
          <button
            ref={triggerRef}
            type="button"
            className="button button--secondary sfb-popover-trigger"
            aria-haspopup="dialog"
            aria-expanded={popoverOpen}
            onClick={() => {
              setMenuOpen(false);
              setPopoverOpen((open) => !open);
            }}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>Filters</span>
            {activeCount > 0 && (
              <span className="sfb-popover-badge" data-numeric aria-label={`${activeCount} active`}>
                {activeCount}
              </span>
            )}
          </button>

          {popoverOpen && !narrow && (
            <div className="sfb-popover" role="dialog" aria-label="Schedule filters">
              <div className="sfb-popover__head">
                <h3>Filters</h3>
                <button
                  type="button"
                  className="sfb-popover__close"
                  aria-label="Close filters"
                  onClick={() => {
                    setPopoverOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="sfb-popover__body">{popoverControls}</div>
              <div className="sfb-popover__footer">
                {activeCount > 0 && (
                  <Button type="button" variant="ghost" onClick={clearAll}>
                    Clear all
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={() => {
                    setPopoverOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  Done
                </Button>
              </div>
            </div>
          )}
        </div>
        {actions && <div className="sfb-actions">{actions}</div>}
      </div>

      {popoverOpen && narrow && (
        <DialogSurface
          variant="sheet"
          title="Schedule filters"
          onClose={() => setPopoverOpen(false)}
          className="filter-sheet-overlay"
        >
          <div className="filter-sheet__body">{popoverControls}</div>
          <div className="filter-sheet__footer">
            {activeCount > 0 && (
              <button type="button" className="button button--ghost" onClick={clearAll}>
                Clear all
              </button>
            )}
            <button
              type="button"
              className="button button--primary"
              onClick={() => setPopoverOpen(false)}
            >
              Show results ({filteredCount})
            </button>
          </div>
        </DialogSurface>
      )}

      {(activeFiltersForChips.length > 0 || statusSummary) && (
        <FilterChips
          filters={activeFiltersForChips}
          onClearAll={clearAll}
          count={statusSummary}
        />
      )}
    </div>
  );
}

/** Shared zero-results state when active filters hide every class in the current scope. */
export function ScheduleFilterEmptyState({
  value,
  catalog,
  totalCount,
  onChange,
  noun = 'classes',
}: {
  value: ScheduleFilterState;
  catalog: ScheduleFilterCatalog;
  totalCount: number;
  onChange: (next: ScheduleFilterState) => void;
  noun?: string;
}) {
  const chips = buildActiveFilterChips(value, catalog);
  const filters: ActiveFilter[] = chips.map((chip) => ({
    key: chip.key,
    label: chip.label,
    value: chip.displayValue,
    onClear: () => onChange(removeFilterChip(value, chip.facet, chip.value)),
  }));

  return (
    <section className="sfb-empty" role="status" aria-label="No matching classes">
      <FilterX size={28} className="sfb-empty__icon" aria-hidden="true" />
      <h3>No {noun} match these filters</h3>
      <p>
        Showing 0 of {totalCount} {noun}. Remove a filter chip below or clear all filters to restore
        the schedule.
      </p>
      {filters.length > 0 && (
        <FilterChips
          filters={filters}
          onClearAll={() => onChange(EMPTY_SCHEDULE_FILTERS)}
        />
      )}
      <Button
        type="button"
        variant="secondary"
        onClick={() => onChange(EMPTY_SCHEDULE_FILTERS)}
      >
        Clear all filters
      </Button>
    </section>
  );
}
