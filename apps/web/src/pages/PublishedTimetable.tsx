import { useState } from 'react';
import { ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { CommandBar, CommandField } from '../components/layout/CommandBar';
import { InstituteChips } from '../components/scheduling/InstituteChips';
import { WeekGrid } from '../components/scheduling/WeekGrid';
import { WorkspaceSelect } from '../components/workspace/WorkspaceSelect';
import { FilterChips, FilterDisclosure } from '../components/workspace/FilterChips';
import { ExportIcsButton } from '../components/scheduling/ExportIcsButton';
import { addDays, manilaToday, type CalendarOccurrence } from '../lib/calendar-model';
import type { CalendarRange } from '../lib/calendar-ics';
import { facultyDisplayName } from '../lib/presentation-sample';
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

/**
 * One published week as a time matrix or agenda list. Administrators pass `scope` for the
 * Institute and Program filters; Teachers see their own assignments without it.
 */
export function PublishedTimetable({
  records,
  date,
  onDate,
  role = 'administrator',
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
  const [range, setRange] = useState<CalendarRange>('week');
  // Teachers narrow their own week by section or room.
  const [sectionFilter, setSectionFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const sections = [...new Set(records.map((o) => o.section.name))].sort();
  const rooms = [...new Set(records.map((o) => o.room.name))].sort();
  const monday = mondayOf(date);
  const entries = weekRecords(
    role === 'teacher'
      ? records.filter(
          (o) => (!sectionFilter || o.section.name === sectionFilter) && (!roomFilter || o.room.name === roomFilter),
        )
      : records,
    date,
  ).map((o) =>
    occurrenceEntry(o, role === 'teacher' ? '' : facultyDisplayName(o.teacher.name), () =>
      onSelect(o),
    ),
  );
  const dayLabels = weekDayLabels(monday);
  const printable =
    role === 'administrator'
      ? weekRecords(records, date)
          .slice()
          .sort(
            (a, b) =>
              a.starts_at.localeCompare(b.starts_at) ||
              a.section.name.localeCompare(b.section.name) ||
              a.room.name.localeCompare(b.room.name),
          )
      : [];
  const printScope = scope
    ? [
        scope.institute !== 'all' ? `Institute ${scope.institute.toUpperCase()}` : '',
        scope.program !== 'all' ? `Program ${scope.program.toUpperCase()}` : 'All programs',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const short = (value: string) =>
    new Date(value + 'T00:00:00Z').toLocaleDateString('en', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
    });
  return (
    <>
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
        <FilterDisclosure
          label="Timetable filters"
          count={scope ? (scope.program !== 'all' ? 1 : 0) + (scope.institute !== 'all' ? 1 : 0) : 0}
          onClear={
            scope
              ? () => {
                  scope.onProgram('all');
                  scope.onInstitute('all');
                }
              : undefined
          }
        >
          <CommandField label="Show week of">
            <input type="date" value={date} onChange={(e) => e.target.value && onDate(e.target.value)} />
          </CommandField>
          {scope && (
            <>
              <CommandField label="Program">
                <select value={scope.program} onChange={(e) => scope.onProgram(e.target.value)}>
                  <option value="all">All programs</option>
                  {scope.programIds.map((id) => (
                    <option key={id} value={id}>
                      {id.toUpperCase()}
                    </option>
                  ))}
                </select>
              </CommandField>
              <InstituteChips
                value={scope.institute === 'all' ? '' : scope.institute}
                onChange={(code) => scope.onInstitute(code || 'all')}
              />
            </>
          )}
        </FilterDisclosure>
      </CommandBar>
      {scope && (scope.program !== 'all' || scope.institute !== 'all') && (
        <FilterChips
          filters={[
            ...(scope.program !== 'all' ? [{ key: 'p', label: 'Program', value: scope.program.toUpperCase(), onClear: () => scope.onProgram('all') }] : []),
            ...(scope.institute !== 'all' ? [{ key: 'i', label: 'Institute', value: scope.institute.toUpperCase(), onClear: () => scope.onInstitute('all') }] : []),
          ]}
          onClearAll={() => {
            scope.onProgram('all');
            scope.onInstitute('all');
          }}
        />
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
        actions={
          exportable && (
            <div className="published-export">
              <label>
                <span className="visually-hidden">Export range</span>
                <select value={range} onChange={(e) => setRange(e.target.value as CalendarRange)}>
                  <option value="day">Selected day</option>
                  <option value="week">Week</option>
                  <option value="month">Month</option>
                </select>
              </label>
              <ExportIcsButton records={records} role={role} view={range} date={date} />
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer size={16} aria-hidden="true" />
                Print
              </Button>
            </div>
          )
        }
      />
      {!loading && !entries.length && <p className="muted">No classes in this week.</p>}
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
            <p>No classes in this week.</p>
          )}
        </section>
      )}
    </>
  );
}
