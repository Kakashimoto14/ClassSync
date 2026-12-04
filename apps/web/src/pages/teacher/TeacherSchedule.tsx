import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Filter } from 'lucide-react';
import { ClassSessionDetails } from '../../components/scheduling/ClassSessionDetails';
import { WeekGrid } from '../../components/scheduling/WeekGrid';
import { addDays, calendarDateLabel, manilaToday, type CalendarOccurrence } from '../../lib/calendar-model';
import { formatTime12h } from '../../lib/time-format';
import { schedulingSandboxEnabled } from '../../lib/scheduling-api';
import { hoursLabel, teacherPeriodLabel, weekLoad } from '../../lib/teacher-load';
import { useScheduleWorkspace } from '../../lib/use-schedule-workspace';
import { mondayOf, occurrenceEntry, weekDayLabels, weekRecords } from '../../lib/week-entries';
import { EmptyStateCard } from '../../components/ui/EmptyStateCard';
import { CalendarX } from 'lucide-react';
import {
  ClassLine,
  LoadGate,
  PeriodSelect,
  PrintableLoad,
  PrintLoadButton,
  RefreshButton,
  SampleTeacher,
  TeacherHeader,
} from './parts';

type Range = 'day' | 'week' | 'month';
type Layout = 'grid' | 'agenda';

const short = (value: string) =>
  new Date(value + 'T00:00:00Z').toLocaleDateString('en', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const monthLabel = (value: string) =>
  new Date(value + 'T00:00:00Z').toLocaleDateString('en', { timeZone: 'UTC', month: 'long', year: 'numeric' });

function shiftMonth(date: string, delta: number) {
  const d = new Date(date.slice(0, 7) + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 10);
}

function MonthGrid({
  records,
  date,
  onPick,
}: {
  records: CalendarOccurrence[];
  date: string;
  onPick: (day: string) => void;
}) {
  const first = date.slice(0, 7) + '-01';
  const start = mondayOf(first);
  const last = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const weeks = Math.ceil((Date.parse(last) - Date.parse(start)) / 86_400_000 / 7 + 1 / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  const today = manilaToday();
  return (
    <div className="tw-month" role="group" aria-label={`${monthLabel(date)} calendar`}>
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name) => (
        <span key={name} className="tw-month__dow">
          {name}
        </span>
      ))}
      {days.map((day) => {
        const items = records.filter((item) => item.date === day);
        const inMonth = day.slice(0, 7) === date.slice(0, 7);
        return (
          <button
            key={day}
            type="button"
            className="tw-month__cell"
            data-out={!inMonth || undefined}
            data-today={day === today || undefined}
            aria-label={`${calendarDateLabel(day)}, ${items.length} ${items.length === 1 ? 'class' : 'classes'}`}
            onClick={() => onPick(day)}
          >
            <span className="tw-month__num">{Number(day.slice(8))}</span>
            {items.length > 0 && (
              <span className="tw-month__count" data-numeric>
                {items.length}
                <span className="tw-month__word"> {items.length === 1 ? 'class' : 'classes'}</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function TeacherSchedule() {
  const w = useScheduleWorkspace('teacher', false);
  const { context, data, records, date } = w;
  const range: Range = context.view ?? 'week';
  const [layout, setLayout] = useState<Layout>(() =>
    typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches ? 'agenda' : 'grid',
  );
  const [section, setSection] = useState('');
  const [room, setRoom] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<CalendarOccurrence | null>(null);
  const [message, setMessage] = useState('');

  const sections = [...new Set(records.map((item) => item.section.name))].sort();
  const rooms = [...new Set(records.map((item) => item.room.name))].sort();
  const filtered = records.filter(
    (item) => (!section || item.section.name === section) && (!room || item.room.name === room),
  );
  const activeFilters = (section ? 1 : 0) + (room ? 1 : 0);
  const monday = mondayOf(date);
  const load = weekLoad(records, date);
  const period = w.periods.find((item) => item.id === context.period);
  const teacherName = data?.teachers.find((t) => t.id === context.identity)?.name ?? data?.teachers[0]?.name ?? '';

  const label =
    range === 'day' ? calendarDateLabel(date) : range === 'week' ? `${short(monday)} – ${short(addDays(monday, 6))}` : monthLabel(date);
  const step = (direction: 1 | -1) =>
    w.change({
      date: range === 'day' ? addDays(date, direction) : range === 'week' ? addDays(date, 7 * direction) : shiftMonth(date, direction),
    });
  const unit = range === 'day' ? 'day' : range === 'week' ? 'week' : 'month';

  const weekEntries = weekRecords(filtered, date).map((item) => occurrenceEntry(item, '', () => setSelected(item)));
  const dayItems = filtered
    .filter((item) => item.date === date)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const detail = selected ? records.find((item) => item.id === selected.id) : undefined;

  async function exportIcs() {
    try {
      const { exportSchedule } = await import('../../lib/calendar-ics');
      const count = exportSchedule(filtered, 'teacher', range, date);
      setMessage(
        count ? `Calendar file prepared with ${count} ${count === 1 ? 'class' : 'classes'}.` : `No classes in this ${range} to export.`,
      );
    } catch {
      setMessage('The calendar file could not be prepared. Try again.');
    }
  }

  return (
    <section className="tw-page tw-schedule" aria-busy={w.loading}>
      <TeacherHeader
        title="My teaching schedule"
        summary={
          data && load.sessions > 0 ? (
            <p className="tw-load-pill" data-numeric>
              {hoursLabel(load.minutes)}/wk · {load.sections.length} {load.sections.length === 1 ? 'section' : 'sections'}
            </p>
          ) : undefined
        }
      >
        <PeriodSelect periods={w.periods} value={context.period} onChange={(id) => w.change({ period: id, identity: '' })} />
        <SampleTeacher w={w} />
        <PrintLoadButton />
        <button
          type="button"
          className="button button--secondary tw-action"
          aria-label="Export .ics"
          title="Export .ics"
          onClick={() => void exportIcs()}
        >
          <Download size={16} aria-hidden="true" />
          <span className="tw-btn-text">Export .ics</span>
        </button>
        <RefreshButton onClick={w.retry} busy={w.loading && !!data} />
      </TeacherHeader>
      <span className="visually-hidden" role="status" aria-live="polite">
        {message}
      </span>
      <LoadGate w={w}>
        <div className="tw-toolbar">
          <div className="tw-toolbar__row">
            <div className="tw-nav" role="group" aria-label="Timetable navigation">
              <button type="button" className="tw-icon-button" aria-label={`Previous ${unit}`} onClick={() => step(-1)}>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <strong className="tw-nav__label" data-numeric aria-live="polite">
                {label}
              </strong>
              <button type="button" className="tw-icon-button" aria-label={`Next ${unit}`} onClick={() => step(1)}>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <button type="button" className="button button--secondary tw-today" onClick={() => w.change({ date: manilaToday() })}>
                Today
              </button>
            </div>
            <div className="tw-segmented" role="group" aria-label="Range">
              {(['day', 'week', 'month'] as const).map((value) => (
                <button key={value} type="button" aria-pressed={range === value} onClick={() => w.change({ view: value })}>
                  {value === 'day' ? 'Day' : value === 'week' ? 'Week' : 'Month'}
                </button>
              ))}
            </div>
            {range === 'week' && (
              <div className="tw-segmented" role="group" aria-label="Layout">
                {(['grid', 'agenda'] as const).map((value) => (
                  <button key={value} type="button" aria-pressed={layout === value} onClick={() => setLayout(value)}>
                    {value === 'grid' ? 'Grid' : 'Agenda'}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="button button--secondary tw-filter-toggle"
              aria-expanded={filtersOpen}
              aria-controls="tw-filters"
              aria-label="Filters"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <Filter size={16} aria-hidden="true" />
              <span className="tw-btn-text">Filters</span>
              {activeFilters > 0 && (
                <span className="tw-badge" data-numeric aria-label={`${activeFilters} active`}>
                  {activeFilters}
                </span>
              )}
            </button>
          </div>
          <div className="tw-toolbar__row tw-filters" id="tw-filters" data-open={filtersOpen || undefined}>
            <label className="tw-field tw-field--inline">
              <span className="tw-field__label">Section</span>
              <select value={section} onChange={(event) => setSection(event.target.value)}>
                <option value="">All sections</option>
                {sections.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="tw-field tw-field--inline">
              <span className="tw-field__label">Room</span>
              <select value={room} onChange={(event) => setRoom(event.target.value)}>
                <option value="">All rooms</option>
                {rooms.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {activeFilters > 0 && (
              <button
                type="button"
                className="tw-link-button"
                onClick={() => {
                  setSection('');
                  setRoom('');
                }}
              >
                Clear filters
              </button>
            )}
            <ul className="tw-legend" aria-label="Room types">
              <li data-session-type="lecture">Lecture room</li>
              <li data-session-type="computer_lab">Computer lab</li>
              <li data-session-type="science_lab">Science lab</li>
            </ul>
          </div>
        </div>
        {range === 'month' ? (
          <MonthGrid records={filtered} date={date} onPick={(day) => w.change({ date: day, view: 'day' })} />
        ) : range === 'day' ? (
          dayItems.length ? (
            <ul className="tw-class-list tw-card">
              {dayItems.map((item) => (
                <ClassLine key={item.id} item={item} onOpen={() => setSelected(item)} />
              ))}
            </ul>
          ) : (
            <div className="tw-card">
              <EmptyStateCard icon={CalendarX} title="No classes on this day" />
            </div>
          )
        ) : (
          <>
            <WeekGrid
              label="Teaching week timetable"
              entries={weekEntries}
              dayLabels={weekDayLabels(monday)}
              clock={formatTime12h}
              view={layout === 'grid' ? 'week' : 'agenda'}
              hideBar
            />
            {!w.loading && !weekEntries.length && (
              <div className="tw-card">
                <EmptyStateCard icon={CalendarX} title="No classes in this week" detail={activeFilters ? 'Try clearing the filters.' : undefined} />
              </div>
            )}
          </>
        )}
        {load.sessions > 0 && (
          <PrintableLoad load={load} teacher={teacherName} period={period ? teacherPeriodLabel(period) : ''} />
        )}
      </LoadGate>
      {detail && data && (
        <ClassSessionDetails
          session={detail}
          role="teacher"
          sample={schedulingSandboxEnabled || context.mode !== 'published'}
          presentation={context.mode === 'presentation'}
          published={context.mode === 'published'}
          period={context.period}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}
