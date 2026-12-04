import { useState, type ReactNode } from 'react';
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
import { instituteCode } from '../lib/program-scope';
import { InstituteChips } from '../components/scheduling/InstituteChips';
import { Button } from '../components/ui/Button';
import { ScheduleDetailDialog } from '../components/scheduling/ScheduleDetailDialog';
import { WeekGrid, type WeekEntry } from '../components/scheduling/WeekGrid';
export function SchedulingTimetable({
  input,
  result,
  onEdit,
  detail,
  onFindSlot,
}: {
  input: GenerationInput;
  result: GenerationResult;
  onEdit?: (assignmentId: string) => void;
  /** Edit controls, shown after "Edit assignment" in the class's detail dialog. */
  detail?: (assignmentId: string, close: () => void) => ReactNode;
  /** "Find a better slot" in the dialog; omitted when nothing can suggest moves. */
  onFindSlot?: (assignmentId: string) => void;
}) {
  const [grouping, setGrouping] = useState('day');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [filters, setFilters] = useState({
    institute: '',
    program: '',
    section: '',
    teacher: '',
    room: '',
    day: '',
  });
  const [search, setSearch] = useState('');
  const sections = input.sections ?? [];
  const offerings = input.offerings ?? [];
  const programInstitute = new Map((input.programs ?? []).map((p) => [p.id, instituteCode(p.institute)]));
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = (a: Assignment) => {
    const offering = offerings.find((o) => o.id === a.offering_id);
    return [
      offering?.subject_name,
      offering?.subject_code,
      sectionLabel(sections.find((s) => s.id === a.section_id), input),
      input.teachers?.find((t) => t.id === a.teacher_id)?.name,
      input.rooms?.find((r) => r.id === a.room_id)?.name,
      days[a.day],
    ]
      .join(' ')
      .toLowerCase();
  };
  const filtered = (result?.assignments ?? []).filter((a) => {
    const section = sections.find((s) => s.id === a.section_id);
    return (
      words.every((word) => haystack(a).includes(word)) &&
      (!filters.institute || programInstitute.get(section?.program_id ?? '') === filters.institute) &&
      (!filters.program || section?.program_id === filters.program) &&
      (!filters.section || a.section_id === filters.section) &&
      (!filters.teacher || a.teacher_id === filters.teacher) &&
      (!filters.room || a.room_id === filters.room) &&
      (!filters.day || a.day === Number(filters.day))
    );
  });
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
      room: room ? `${room.name} · ${room.building}` : 'Unknown room',
      note: `${a.end - a.start} instructional minutes`,
      onOpen: detail
        ? () => {
            setEditing(false);
            setOpenId(a.id);
          }
        : undefined,
      onEdit: !detail && onEdit ? () => onEdit(a.id) : undefined,
      editLabel: `Edit ${assignmentLabel(a, input)}`,
    };
  };
  return (
    <>
      <InstituteChips
        value={filters.institute}
        // A program or section from another institute would silently empty the grid.
        onChange={(code) => setFilters({ ...filters, institute: code, program: '', section: '' })}
      />
      <div className="ux-timetable-filters" role="group" aria-label="Filter timetable">
        <div className="scheduler-filters" aria-label="Timetable filters">
          <label className="scheduler-filters__search">
            Search classes
            <input
              type="search"
              value={search}
              placeholder="Subject, teacher, room or section"
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {(
            [
              ['program', 'Program', (input.programs ?? [])
                .filter((p) => !filters.institute || programInstitute.get(p.id) === filters.institute)
                .map((p) => [p.id, p.acronym])],
              ['section', 'Section', sections.map((s) => [s.id, sectionLabel(s, input)])],
              ['teacher', 'Teacher', (input.teachers ?? []).map((t) => [t.id, t.name])],
              ['room', 'Room', (input.rooms ?? []).map((r) => [r.id, r.name])],
              ['day', 'Day', days.map((day, i) => [String(i), day])],
            ] as const
          ).map(([key, label, values]) => (
            <label key={key}>
              {label}
              <select
                value={filters[key]}
                onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
              >
                <option value="">All {label.toLowerCase()}s</option>
                {values.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <p role="status">
          Showing {filtered.length} of {result.assignments.length} generated sessions. Coverage
          below always describes the complete run.
        </p>
      </div>
      <WeekGrid
        label="Weekly timetable"
        entries={filtered.map(entry)}
        showSunday={Boolean(input.operating_windows?.some((window) => window.day === 6))}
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
      />
      {detail && openId && (() => {
        const found = (result?.assignments ?? []).find((a) => a.id === openId);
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
        <p>No sessions match these filters. Choose All to recover the complete timetable.</p>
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
