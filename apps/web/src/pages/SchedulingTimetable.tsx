import { useMemo, useState, type ReactNode } from 'react';
import {
  assignmentLabel,
  DAY_NAMES as days,
  formatTimeRange12h,
  sectionLabel,
  sessionType,
} from '../lib/scheduling-labels';
import type {
  Assignment,
  GenerationInput,
  GenerationResult,
} from '../../../../packages/shared-types/src/scheduling';
import {
  buildFilterCatalog,
  EMPTY_SCHEDULE_FILTERS,
  hasActiveFilters,
  matchesScheduleFilters,
  normalizeDraftSessions,
  type ScheduleFilterState,
} from '../lib/schedule-filter-model';
import {
  ScheduleFilterBar,
  ScheduleFilterEmptyState,
} from '../components/scheduling/ScheduleFilterBar';
import { DraftBulkBar, DraftCrudActions } from '../components/scheduling/DraftCrudDrawers';
import { Button } from '../components/ui/Button';
import { ScheduleDetailDialog } from '../components/scheduling/ScheduleDetailDialog';
import { WeekGrid, type WeekEntry } from '../components/scheduling/WeekGrid';

export interface SchedulingTimetableCrud {
  lockedIds: ReadonlySet<string>;
  conflictAssignmentIds: ReadonlySet<string>;
  scheduledCount: number;
  totalOfferings: number;
  unscheduledCount: number;
  bulkNotice?: string;
  onCardClick: (assignmentId: string) => void;
  onAddSession: (prefill?: { day?: number; start?: number }) => void;
  onOpenUnscheduled: () => void;
  onBulkDelete: (ids: string[]) => void;
  onBulkToggleLock: (ids: string[]) => void;
}

export function SchedulingTimetable({
  input,
  result,
  onEdit,
  detail,
  onFindSlot,
  crud,
}: {
  input: GenerationInput;
  result: GenerationResult;
  onEdit?: (assignmentId: string) => void;
  /** Edit controls, shown after "Edit assignment" in the class's detail dialog. */
  detail?: (assignmentId: string, close: () => void) => ReactNode;
  /** "Find a better slot" in the dialog; omitted when nothing can suggest moves. */
  onFindSlot?: (assignmentId: string) => void;
  /** Optional manual draft CRUD controls (right-side drawer, Add, Select mode, open-slot click). */
  crud?: SchedulingTimetableCrud;
}) {
  const [grouping, setGrouping] = useState('day');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [filters, setFilters] = useState<ScheduleFilterState>(EMPTY_SCHEDULE_FILTERS);

  const sections = useMemo(() => input.sections ?? [], [input.sections]);
  const offerings = useMemo(() => input.offerings ?? [], [input.offerings]);
  const assignments = useMemo(() => result?.assignments ?? [], [result?.assignments]);

  const activeSelectedIds = useMemo(() => {
    if (!selectMode || selectedIds.size === 0) return new Set<string>();
    const present = new Set(assignments.map((a) => a.id));
    const pruned = new Set<string>();
    for (const id of selectedIds) {
      if (present.has(id)) pruned.add(id);
    }
    return pruned;
  }, [selectMode, selectedIds, assignments]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const normalized = useMemo(
    () => normalizeDraftSessions(input, assignments),
    [input, assignments],
  );
  const normalizedById = useMemo(
    () => new Map(normalized.map((item) => [item.id, item])),
    [normalized],
  );
  const catalog = useMemo(() => buildFilterCatalog(normalized), [normalized]);
  const active = hasActiveFilters(filters);

  const filtered = useMemo(() => {
    if (!active) return assignments;
    return assignments.filter((a) => {
      const item = normalizedById.get(a.id);
      return item ? matchesScheduleFilters(item, filters) : true;
    });
  }, [active, assignments, normalizedById, filters]);

  const entry = (a: Assignment): WeekEntry => {
    const offering = offerings.find((o) => o.id === a.offering_id);
    const room = input.rooms?.find((r) => r.id === a.room_id);
    const kind = sessionType(offering);
    return {
      id: a.id,
      elementId: 'assignment-' + a.id,
      day: a.day,
      start: a.start,
      end: a.end,
      type: kind.type,
      typeLabel: kind.label,
      title: offering?.subject_name ?? 'Unknown subject',
      section: sectionLabel(sections.find((s) => s.id === a.section_id), input),
      teacher: input.teachers?.find((t) => t.id === a.teacher_id)?.name ?? 'Unknown instructor',
      room: room ? room.name : 'Unknown room',
      note: `${a.end - a.start} instructional minutes`,
      locked: crud?.lockedIds.has(a.id),
      hasConflict: crud?.conflictAssignmentIds.has(a.id),
      selected: selectMode ? activeSelectedIds.has(a.id) : undefined,
      onToggleSelect: crud && selectMode ? () => toggleSelect(a.id) : undefined,
      onOpen: crud
        ? () => {
            if (selectMode) toggleSelect(a.id);
            else crud.onCardClick(a.id);
          }
        : detail
          ? () => {
              setEditing(false);
              setOpenId(a.id);
            }
          : undefined,
      onEdit: !crud && !detail && onEdit ? () => onEdit(a.id) : undefined,
      editLabel: `Edit ${assignmentLabel(a, input)}`,
    };
  };

  return (
    <>
      <ScheduleFilterBar
        sessions={normalized}
        catalog={catalog}
        value={filters}
        onChange={setFilters}
        totalCount={assignments.length}
        filteredCount={filtered.length}
        resultNoun="generated sessions"
        showCount={false}
        actions={
          crud && (
            <DraftCrudActions
              scheduledCount={crud.scheduledCount}
              totalOfferings={crud.totalOfferings}
              unscheduledCount={crud.unscheduledCount}
              selectMode={selectMode}
              onAddSession={() => crud.onAddSession()}
              onOpenUnscheduled={crud.onOpenUnscheduled}
              onToggleSelectMode={() => {
                setSelectMode((prev) => {
                  if (prev) setSelectedIds(new Set());
                  return !prev;
                });
              }}
            />
          )
        }
      />

      {crud && (
        <DraftBulkBar
          selectMode={selectMode}
          selectedCount={activeSelectedIds.size}
          bulkNotice={crud.bulkNotice}
          onBulkToggleLock={() => {
            crud.onBulkToggleLock([...activeSelectedIds]);
          }}
          onBulkDelete={() => {
            const ids = [...activeSelectedIds];
            crud.onBulkDelete(ids);
            setSelectedIds(new Set());
          }}
          onClearSelection={() => setSelectedIds(new Set())}
        />
      )}

      <WeekGrid
        label="Weekly timetable"
        entries={filtered.map(entry)}
        showSunday={Boolean(input.operating_windows?.some((window) => window.day === 6))}
        visibleDays={filters.days.length ? filters.days : undefined}
        onEmptySlotClick={
          crud && !selectMode ? (day, start) => crud.onAddSession({ day, start }) : undefined
        }
        agendaShowsDay={grouping === 'section'}
        agendaGroups={
          grouping === 'section'
            ? sections.map((section) => ({
                id: section.id,
                label: sectionLabel(section, input),
                entries: filtered.filter((a) => a.section_id === section.id).map(entry),
              }))
            : undefined
        }
        agendaControls={
          <label>
            Group timetable by
            <select value={grouping} onChange={(e) => setGrouping(e.target.value)}>
              <option value="day">Day</option>
              <option value="section">Section</option>
            </select>
          </label>
        }
        actions={
          <span className="week-view__count" data-numeric aria-label="Visible sessions">
            {filtered.length} / {assignments.length}
          </span>
        }
      />

      {!crud && detail && openId && (() => {
        const found = assignments.find((a) => a.id === openId);
        const offering = offerings.find((o) => o.id === found?.offering_id);
        if (!found) return null;
        const room = input.rooms?.find((r) => r.id === found.room_id);
        const teacher = input.teachers?.find((t) => t.id === found.teacher_id);
        const close = () => {
          setOpenId(null);
          setEditing(false);
        };
        return (
          <ScheduleDetailDialog
            title={offering?.subject_name ?? 'Class session'}
            code={offering?.subject_code ?? undefined}
            status="Draft"
            day={days[found.day]}
            time={formatTimeRange12h(found.start, found.end).replace('–', ' – ')}
            facts={[
              { label: 'Section', value: sectionLabel(sections.find((x) => x.id === found.section_id), input) },
              { label: 'Room', value: room ? `${room.name} · ${room.building}` : 'Unknown room' },
              { label: 'Instructor', value: teacher?.name ?? 'Unknown instructor' },
              { label: 'Instructional time', value: `${found.end - found.start} minutes`, numeric: true },
            ]}
            onClose={close}
            secondary={
              <>
                {editing && (
                  <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                    Back to details
                  </Button>
                )}
                {!editing && onFindSlot && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      close();
                      onFindSlot(found.id);
                    }}
                  >
                    Find a better slot
                  </Button>
                )}
              </>
            }
            primary={
              !editing && (
                <Button type="button" onClick={() => setEditing(true)}>
                  Edit assignment
                </Button>
              )
            }
          >
            {editing && detail(found.id, close)}
          </ScheduleDetailDialog>
        );
      })()}

      {!filtered.length && (
        active && assignments.length > 0 ? (
          <ScheduleFilterEmptyState
            value={filters}
            catalog={catalog}
            totalCount={assignments.length}
            onChange={setFilters}
            noun="sessions"
          />
        ) : (
          <p>No sessions match these filters. Clear filters to recover the complete timetable.</p>
        )
      )}

      <details aria-label="Weekly instructional coverage">
        <summary>Weekly instructional coverage</summary>
        <h3>Instructional coverage — complete run</h3>
        <ul className="scheduler-coverage">
          {result.coverage.map((c) => (
            <li key={c.offering_id}>
              <strong>
                {offerings.find((o) => o.id === c.offering_id)?.subject_name ?? 'Unknown subject'}
              </strong>
              <span>
                {sectionLabel(
                  sections.find(
                    (s) => s.id === offerings.find((o) => o.id === c.offering_id)?.section_id,
                  ),
                  input,
                )}
              </span>
              <span>
                {c.allocated_minutes}/{c.required_minutes} min
              </span>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
