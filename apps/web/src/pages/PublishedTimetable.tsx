import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download, Printer } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { CommandBar, CommandField } from '../components/layout/CommandBar';
import { WeekGrid } from '../components/scheduling/WeekGrid';
import {
  ScheduleFilterBar,
  ScheduleFilterEmptyState,
} from '../components/scheduling/ScheduleFilterBar';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { FilterChips } from '../components/workspace/FilterChips';
import { ExportIcsButton } from '../components/scheduling/ExportIcsButton';
import { useToast } from '../components/workspace/Toast';
import { addDays, manilaToday, type CalendarOccurrence } from '../lib/calendar-model';
import type { CalendarRange } from '../lib/calendar-ics';
import { facultyDisplayName } from '../lib/presentation-sample';
import {
  buildFilterCatalog,
  EMPTY_SCHEDULE_FILTERS,
  formatPrintFilterSummary,
  hasActiveFilters,
  matchesScheduleFilters,
  normalizePublishedSessions,
  type ScheduleFilterState,
} from '../lib/schedule-filter-model';
import { timeRange } from '../lib/student-presentation';
import {
  mondayOf,
  occurrenceEntry,
  weekDayLabels,
  weekRecords,
} from '../lib/week-entries';
import '../components/layout/page.css';
import './scheduling.css';
import './published-print.css';

const printDay = (value: string) =>
  new Date(value + 'T00:00:00Z').toLocaleDateString('en', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

function CompactIcsExport({
  records,
  role,
  date,
}: {
  records: readonly CalendarOccurrence[];
  role: 'administrator' | 'teacher';
  date: string;
}) {
  const [open, setOpen] = useState(false);
  const [toast, toaster] = useToast(5000);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  async function download(range: CalendarRange) {
    setOpen(false);
    try {
      const { exportSchedule } = await import('../lib/calendar-ics');
      const count = exportSchedule(records, role, range, date);
      toast(
        count
          ? {
              title: 'Calendar file ready',
              detail: `${count} ${count === 1 ? 'class' : 'classes'} this ${range}. Open the downloaded .ics file to add them to your calendar.`,
            }
          : {
              title: `No classes this ${range}`,
              detail: 'There was nothing to export.',
              tone: 'info',
            },
      );
    } catch {
      toast({ title: 'Calendar file not prepared', detail: 'Try again.', tone: 'error' });
    }
  }

  return (
    <div className="export-ics-menu" ref={menuRef}>
      <Button
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Download size={15} aria-hidden="true" />
        Export .ics
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      {open && (
        <div className="export-ics-menu__list" role="menu" aria-label="Export calendar range">
          <button type="button" role="menuitem" onClick={() => void download('week')}>
            This week (.ics)
          </button>
          <button type="button" role="menuitem" onClick={() => void download('day')}>
            Selected day (.ics)
          </button>
          <button type="button" role="menuitem" onClick={() => void download('month')}>
            This month (.ics)
          </button>
        </div>
      )}
      {toaster}
    </div>
  );
}

/**
 * One published week as a time matrix or agenda list.
 * Administrators get the hybrid tokenized search bar, multi-variable Filters popover, and
 * synchronized print-only table; Teachers keep their clean Section/Room filters.
 */
export function PublishedTimetable({
  records,
  date,
  onDate,
  role = 'administrator',
  sectionPrograms,
  scope,
  printHeading,
  exportable,
  loading,
  onSelect,
}: {
  records: CalendarOccurrence[];
  date: string;
  onDate: (date: string) => void;
  role?: 'administrator' | 'teacher';
  /** Section -> program_id lookup for occurrences emitted without `section.program_id`. */
  sectionPrograms?: ReadonlyMap<string, string>;
  /** Optional external Institute/Program scope metadata for callers that pre-filter records. */
  scope?: {
    institute: string;
    onInstitute: (value: string) => void;
    program: string;
    programIds: string[];
    onProgram: (value: string) => void;
  };
  /** Administrator print heading; the print table lists the filtered week one class per row. */
  printHeading?: { title: string; meta: string };
  exportable: boolean;
  loading: boolean;
  onSelect: (record: CalendarOccurrence) => void;
}) {
  // Administrator multi-variable client-side filter state (100% in-memory, zero extra Neon queries).
  const [adminFilters, setAdminFilters] = useState<ScheduleFilterState>(EMPTY_SCHEDULE_FILTERS);
  // Teachers narrow their own week by section or room.
  const [sectionFilter, setSectionFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('');

  const sections = useMemo(() => [...new Set(records.map((o) => o.section.name))].sort(), [records]);
  const rooms = useMemo(() => [...new Set(records.map((o) => o.room.name))].sort(), [records]);
  const monday = mondayOf(date);
  const weekAll = useMemo(() => weekRecords(records, date), [records, date]);

  // Normalize loaded records once for the catalog and active week for live counts + filtering.
  const allNormalized = useMemo(
    () => (role === 'administrator' ? normalizePublishedSessions(records, sectionPrograms) : []),
    [role, records, sectionPrograms],
  );
  const normalizedById = useMemo(
    () => new Map(allNormalized.map((item) => [item.id, item])),
    [allNormalized],
  );
  const weekNormalized = useMemo(
    () => (role === 'administrator' ? normalizePublishedSessions(weekAll, sectionPrograms) : []),
    [role, weekAll, sectionPrograms],
  );
  const catalog = useMemo(() => buildFilterCatalog(allNormalized), [allNormalized]);
  const adminFiltersActive = role === 'administrator' && hasActiveFilters(adminFilters);

  const filteredRecordsForExport = useMemo(() => {
    if (role !== 'administrator' || !adminFiltersActive) return records;
    return records.filter((item) => {
      const normalized = normalizedById.get(item.id);
      return normalized ? matchesScheduleFilters(normalized, adminFilters) : true;
    });
  }, [role, adminFiltersActive, records, normalizedById, adminFilters]);

  const filteredWeek = useMemo(() => {
    if (role === 'teacher') {
      return weekAll.filter(
        (o) =>
          (!sectionFilter || o.section.name === sectionFilter) &&
          (!roomFilter || o.room.name === roomFilter),
      );
    }
    if (!adminFiltersActive) return weekAll;
    return weekAll.filter((o) => {
      const normalized = normalizedById.get(o.id);
      return normalized ? matchesScheduleFilters(normalized, adminFilters) : true;
    });
  }, [role, weekAll, sectionFilter, roomFilter, adminFiltersActive, normalizedById, adminFilters]);

  const entries = useMemo(
    () =>
      filteredWeek.map((o) =>
        occurrenceEntry(o, role === 'teacher' ? '' : facultyDisplayName(o.teacher.name), () =>
          onSelect(o),
        ),
      ),
    [filteredWeek, role, onSelect],
  );
  const dayLabels = weekDayLabels(monday);

  const printable = useMemo(
    () =>
      role === 'administrator'
        ? filteredWeek
            .slice()
            .sort(
              (a, b) =>
                a.starts_at.localeCompare(b.starts_at) ||
                a.section.name.localeCompare(b.section.name) ||
                a.room.name.localeCompare(b.room.name),
            )
        : [],
    [role, filteredWeek],
  );

  const legacyScopeSummary = scope
    ? [
        scope.institute !== 'all' ? `Institute ${scope.institute.toUpperCase()}` : '',
        scope.program !== 'all' ? `Program ${scope.program.toUpperCase()}` : 'All programs',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const printScope =
    role === 'administrator'
      ? adminFiltersActive
        ? formatPrintFilterSummary(adminFilters, catalog)
        : legacyScopeSummary || 'All programs'
      : '';

  const short = (value: string) =>
    new Date(value + 'T00:00:00Z').toLocaleDateString('en', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
    });

  const dateControls = (
    <div className="published-date-controls">
      <div className="published-nav">
        <Button variant="secondary" aria-label="Previous week" onClick={() => onDate(addDays(date, -7))}>
          <ChevronLeft size={16} aria-hidden="true" />
        </Button>
        <strong>
          {short(monday)} – {short(addDays(monday, 6))}
        </strong>
        <Button variant="secondary" aria-label="Next week" onClick={() => onDate(addDays(date, 7))}>
          <ChevronRight size={16} aria-hidden="true" />
        </Button>
        <Button variant="secondary" onClick={() => onDate(manilaToday())}>
          Today
        </Button>
      </div>
      <label className="published-date-picker">
        <span className="visually-hidden">Show week of</span>
        <input type="date" value={date} onChange={(e) => e.target.value && onDate(e.target.value)} />
      </label>
    </div>
  );

  return (
    <>
      {role === 'administrator' ? (
        <ScheduleFilterBar
          sessions={weekNormalized}
          catalog={catalog}
          value={adminFilters}
          onChange={setAdminFilters}
          totalCount={weekAll.length}
          filteredCount={filteredWeek.length}
          resultNoun="classes this week"
          leading={dateControls}
        />
      ) : (
        <CommandBar label="Timetable controls">
          <div className="published-nav">
            <Button variant="secondary" aria-label="Previous week" onClick={() => onDate(addDays(date, -7))}>
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <strong>
              {short(monday)} – {short(addDays(monday, 6))}
            </strong>
            <Button variant="secondary" aria-label="Next week" onClick={() => onDate(addDays(date, 7))}>
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
            <Button variant="secondary" onClick={() => onDate(manilaToday())}>
              Today
            </Button>
          </div>
          <CommandField label="Show week of">
            <input type="date" value={date} onChange={(e) => e.target.value && onDate(e.target.value)} />
          </CommandField>
        </CommandBar>
      )}

      {role === 'teacher' && (sections.length > 1 || rooms.length > 1 || sectionFilter || roomFilter) && (
        <div className="ws-stack">
          <div className="ws-toolbar">
            <WorkspaceSelect
              label="Section"
              value={sectionFilter}
              options={[{ value: '', label: 'All sections' }, ...sections.map((name) => ({ value: name, label: name }))]}
              onChange={setSectionFilter}
            />
            <WorkspaceSelect
              label="Room"
              value={roomFilter}
              options={[{ value: '', label: 'All rooms' }, ...rooms.map((name) => ({ value: name, label: name }))]}
              onChange={setRoomFilter}
            />
          </div>
          <FilterChips
            filters={[
              ...(sectionFilter ? [{ key: 's', label: 'Section', value: sectionFilter, onClear: () => setSectionFilter('') }] : []),
              ...(roomFilter ? [{ key: 'r', label: 'Room', value: roomFilter, onClear: () => setRoomFilter('') }] : []),
            ]}
            onClearAll={() => {
              setSectionFilter('');
              setRoomFilter('');
            }}
            count={sectionFilter || roomFilter ? `${entries.length} classes this week` : undefined}
          />
        </div>
      )}

      <WeekGrid
        label={role === 'teacher' ? 'Teaching week timetable' : 'Published weekly timetable'}
        entries={entries}
        dayLabels={dayLabels}
        visibleDays={role === 'administrator' && adminFilters.days.length ? adminFilters.days : undefined}
        actions={
          exportable && (
            <div className="published-export">
              {role === 'administrator' ? (
                <CompactIcsExport records={filteredRecordsForExport} role={role} date={date} />
              ) : (
                <ExportIcsButton
                  records={filteredRecordsForExport}
                  role={role}
                  view="week"
                  date={date}
                />
              )}
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer size={16} aria-hidden="true" />
                Print
              </Button>
            </div>
          )
        }
      />

      {!loading && !entries.length && (
        role === 'administrator' && adminFiltersActive && weekAll.length > 0 ? (
          <ScheduleFilterEmptyState
            value={adminFilters}
            catalog={catalog}
            totalCount={weekAll.length}
            onChange={setAdminFilters}
            noun="classes"
          />
        ) : (
          <p className="muted">No classes in this week.</p>
        )
      )}

      {role === 'administrator' && !loading && (
        <section className="published-print" aria-hidden="true" data-testid="published-print">
          <p className="published-print__title">{printHeading?.title ?? 'Published timetable'}</p>
          <p className="published-print__meta">
            {[printHeading?.meta, `Week of ${short(monday)} – ${short(addDays(monday, 6))}`, printScope]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {printable.length ? (
            <table>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Time</th>
                  <th scope="col">Subject</th>
                  <th scope="col">Section</th>
                  <th scope="col">Room</th>
                  <th scope="col">Instructor</th>
                </tr>
              </thead>
              <tbody>
                {printable.map((o) => (
                  <tr key={o.id}>
                    <td>{printDay(o.date)}</td>
                    <td>{timeRange(o.starts_at, o.ends_at)}</td>
                    <td>
                      <strong>{o.subject.code}</strong> {o.subject.name}
                    </td>
                    <td>{o.section.name}</td>
                    <td>{o.room.name}</td>
                    <td>{facultyDisplayName(o.teacher.name)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>{adminFiltersActive && weekAll.length > 0 ? 'No classes match these filters.' : 'No classes in this week.'}</p>
          )}
        </section>
      )}
    </>
  );
}
