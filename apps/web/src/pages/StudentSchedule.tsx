import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarX, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { useScheduleWorkspace } from '../lib/use-schedule-workspace';
import {
  addDays,
  calendarDateLabel,
  manilaToday,
  type CalendarOccurrence,
} from '../lib/calendar-model';
import { studentOccurrence, termLabel, timeRange } from '../lib/student-presentation';
import { WeekGrid } from '../components/scheduling/WeekGrid';
import { clockLabel12, occurrenceEntry, weekDayLabels, weekRecords } from '../lib/week-entries';
import { periodLabel } from '../lib/workspace-context';
import { presentationEnabled, presentationOnlyBuild } from '../lib/presentation-sample';
import { schedulingSandboxEnabled } from '../lib/scheduling-api';
import { ClassSessionDetails } from '../components/scheduling/ClassSessionDetails';
import { ExportIcsButton } from '../components/scheduling/ExportIcsButton';
import { CopyWeekButton } from '../components/scheduling/CopyWeekButton';
import { useToast } from '../components/workspace/Toast';
import { Button } from '../components/ui/Button';
import { StudentPageHeader } from '../components/ui/StudentPageHeader';
import { ClassSyncSkeleton } from '../components/loading/ClassSyncLoading';
import './student-schedule.css';
import { WakingNotice } from '../components/loading/WakingNotice';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';

const weekday = (date: string) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' });

/** One printable row per class meeting pattern: same subject, section, time and room. */
function printRows(items: CalendarOccurrence[]) {
  const rows = new Map<string, { key: string; item: CalendarOccurrence; days: string[] }>();
  for (const item of items) {
    const key = [item.subject.id, item.section.id, item.starts_at.slice(11), item.ends_at.slice(11), item.room.id].join('|');
    const row = rows.get(key) ?? { key, item, days: [] };
    const day = weekday(item.date);
    if (!row.days.includes(day)) row.days.push(day);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.item.starts_at.localeCompare(b.item.starts_at));
}

export function StudentSchedule() {
  const w = useScheduleWorkspace('student');
  const [actionToast, actionToaster] = useToast(5000);
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!params.has('date')) {
      const canonical = new URLSearchParams(params);
      canonical.set('date', w.date);
      setParams(canonical, { replace: true });
    }
  }, [params, setParams, w.date]);
  const [selected, setSelected] = useState<CalendarOccurrence | null>(null);
  const records = w.records
    .map(studentOccurrence)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const current = selected ? records.find((item) => item.id === selected.id) : undefined;
  const monday = addDays(w.date, -((new Date(w.date + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const week = records.filter((item) => days.includes(item.date));
  const agenda = records.filter((item) => item.date === w.date);
  const view = w.context.view ?? 'week';
  const monthStart = w.date.slice(0, 7) + '-01';
  const monthCount = new Date(
    Date.UTC(Number(w.date.slice(0, 4)), Number(w.date.slice(5, 7)), 0),
  ).getUTCDate();
  function move(direction: number) {
    const date =
      view === 'month'
        ? new Date(
            Date.UTC(Number(w.date.slice(0, 4)), Number(w.date.slice(5, 7)) - 1 + direction, 1),
          )
            .toISOString()
            .slice(0, 10)
        : addDays(w.date, direction * (view === 'day' ? 1 : 7));
    w.change({ date });
  }
  const sample = w.context.mode !== 'published' || schedulingSandboxEnabled;
  // Counts and export wait for real records; a placeholder zero would be a false statement.
  const counted = !!w.data && !w.error;
  const exportBlocked =
    w.loading && !w.data
      ? 'Available once your schedule loads.'
      : w.error
        ? 'Unavailable until your schedule loads.'
        : !w.data || w.data.status === 'not-published'
          ? 'No published schedule to export yet.'
          : undefined;
  const event = (item: CalendarOccurrence) => (
    <button key={item.id} className="student-agenda-row ux-agenda-row" onClick={() => setSelected(item)}>
      <span className="student-agenda-time">{timeRange(item.starts_at, item.ends_at)}</span>
      <span>
        <strong>{item.subject.name}</strong>
        <small>{item.room.name}</small>
        <small>{item.teacher.name}</small>
      </span>
    </button>
  );
  return (
    <section
      className={`student-schedule student-home is-${view}`}
      data-published-version={w.data?.version ?? ''}
    >
      <StudentPageHeader
        title="My Schedule"
        term={termLabel(w.data?.calendar)}
        action={
          <div className="student-schedule-actions">
            <button
              type="button"
              className="button button--secondary"
              disabled={!!exportBlocked}
              title={exportBlocked}
              onClick={() => window.print()}
            >
              <Printer size={16} aria-hidden="true" />
              <span className="student-btn-text">Print schedule</span>
            </button>
            {w.context.mode === 'published' && (
              <CopyWeekButton records={records} date={w.date} disabledReason={exportBlocked} onResult={actionToast} />
            )}
            {w.context.mode === 'published' && (
              <ExportIcsButton
                records={records}
                role="student"
                view={view}
                date={w.date}
                disabledReason={exportBlocked}
                onResult={actionToast}
              />
            )}
          </div>
        }
      />
      <div className="student-schedule-bar">
        <div className="segmented student-view-tabs" role="group" aria-label="Calendar views">
          {(['day', 'week', 'month'] as const).map((option) => (
            <button
              key={option}
              aria-pressed={view === option}
              onClick={() => w.change({ view: option })}
            >
              {option[0].toUpperCase() + option.slice(1)}
            </button>
          ))}
        </div>
        <div className="student-calendar-toolbar">
          <div>
            <Button
              variant="secondary"
              aria-label={`Previous ${view === 'month' ? 'month' : view === 'day' ? 'day' : 'week'}`}
              onClick={() => move(-1)}
            >
              <ChevronLeft size={18} />
            </Button>
            <strong>
              {view === 'month'
                ? new Date(w.date + 'T00:00:00Z').toLocaleDateString('en', {
                    month: 'long',
                    year: 'numeric',
                    timeZone: 'UTC',
                  })
                : view === 'day'
                  ? calendarDateLabel(w.date)
                  : `${calendarDateLabel(monday)} – ${calendarDateLabel(addDays(monday, 6))}`}
            </strong>
            <Button
              variant="secondary"
              aria-label={`Next ${view === 'month' ? 'month' : view === 'day' ? 'day' : 'week'}`}
              onClick={() => move(1)}
            >
              <ChevronRight size={18} />
            </Button>
          </div>
          <Button variant="secondary" onClick={() => w.change({ date: manilaToday() })}>
            Today
          </Button>
        </div>
        {w.periods.length > 1 && (
          <label className="student-period-select">
            Academic period
            <select
              value={w.context.period}
              onChange={(e) => w.change({ period: e.target.value, identity: '' })}
            >
              {w.periods.map((period) => (
                <option key={period.id} value={period.id}>
                  {periodLabel(period)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {sample && (
        <details className="student-preview-tools">
          <summary>Preview tools</summary>
          {w.data && (
            <label>
              Sample section
              <select
                value={w.context.identity}
                onChange={(e) => w.change({ identity: e.target.value })}
              >
                {w.data.sections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.custom_label ??
                      `${section.program_id.toUpperCase()} ${section.year_level ?? ''}${section.section_letter ?? ''}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          {presentationEnabled && !presentationOnlyBuild && (
            <Button
              variant="secondary"
              onClick={() => w.change({ mode: 'presentation', identity: '', draft: '' })}
            >
              Open sample schedule
            </Button>
          )}
          {schedulingSandboxEnabled && !presentationOnlyBuild && (
            <>
              <Button
                variant="secondary"
                onClick={() => w.change({ mode: 'published', identity: '', draft: '' })}
              >
                Use local published schedule
              </Button>
              <Button
                variant="secondary"
                onClick={() => w.change({ mode: 'review', draft: '', identity: '' })}
              >
                Choose saved sample
              </Button>
              <label>
                Saved sample
                <select
                  value={w.context.draft}
                  onChange={(e) => {
                    if (e.target.value !== w.context.draft)
                      w.change({ mode: 'review', draft: e.target.value, identity: '' });
                  }}
                >
                  <option value="">Choose a sample</option>
                  {w.drafts.map((draft) => (
                    <option key={draft.id} value={draft.id}>
                      {draft.title}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </details>
      )}
      <nav className="student-week-strip" aria-label="Select a day">
        {days.map((day) => (
          <a
            key={day}
            href={`?period=${encodeURIComponent(w.context.period)}&date=${day}`}
            onClick={(e) => {
              e.preventDefault();
              w.change({ date: day });
            }}
            aria-current={day === w.date ? 'date' : undefined}
            aria-label={calendarDateLabel(day)}
          >
            <span>
              {new Date(day + 'T00:00:00Z').toLocaleDateString('en', {
                weekday: 'short',
                timeZone: 'UTC',
              })}
            </span>
            <strong>{Number(day.slice(-2))}</strong>
            {counted ? (
              <small>
                {records.filter((item) => item.date === day).length}
                <span className="student-class-word">
                  {records.filter((item) => item.date === day).length === 1 ? ' class' : ' classes'}
                </span>
              </small>
            ) : (
              <small aria-hidden="true">&nbsp;</small>
            )}
          </a>
        ))}
      </nav>
      {w.error ? (
        <section className="student-panel" role="alert">
          <h2>
            {[401, 403].includes(w.errorStatus)
              ? 'Your schedule is not accessible'
              : 'Your schedule is unavailable'}
          </h2>
          <p>
            {[401, 403].includes(w.errorStatus)
              ? 'Check your university access and assigned schedule.'
              : 'We cannot reach your schedule. Check your connection and try again.'}
          </p>
          <Button onClick={w.retry}>Try again</Button>
        </section>
      ) : w.loading ? (
        <div aria-busy="true">
          <WakingNotice show={w.status === 'waking'} pending={w.status === 'loading_initial'} />
          <ClassSyncSkeleton layout="timetable" label="Loading your schedule" />
        </div>
      ) : !w.data || w.data.status === 'not-published' ? (
        <section className="student-panel">
          <h2>No schedule available yet</h2>
          <p>Your schedule has not been shared for this term.</p>
          <Button onClick={w.retry}>Check again</Button>
        </section>
      ) : (
        <>
          {w.notice && <p role="status">{w.notice}</p>}
          {view === 'month' && (
            <nav className="student-month-grid" aria-label="Month dates">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
                <span className="student-month-label" key={day}>
                  {day}
                </span>
              ))}
              {Array.from(
                { length: (new Date(monthStart + 'T00:00:00Z').getUTCDay() + 6) % 7 },
                (_, index) => (
                  <span key={`blank-${index}`} aria-hidden="true" />
                ),
              )}
              {Array.from({ length: monthCount }, (_, index) => addDays(monthStart, index)).map(
                (day) => {
                  const count = records.filter((item) => item.date === day).length;
                  return (
                    <button
                      key={day}
                      aria-label={`${calendarDateLabel(day)}, ${count} classes`}
                      aria-pressed={day === w.date}
                      onClick={() => w.change({ date: day })}
                    >
                      <time dateTime={day}>{Number(day.slice(-2))}</time>
                      {count > 0 && <span className="student-month-dot" aria-hidden="true" />}
                    </button>
                  );
                },
              )}
            </nav>
          )}
          {view === 'week' && (
            <>
              <WeekGrid
                label="Weekly schedule"
                entries={weekRecords(records, w.date).map((item) =>
                  occurrenceEntry(item, item.teacher.name, () => setSelected(item)),
                )}
                dayLabels={weekDayLabels(monday)}
                clock={clockLabel12}
              />
              {!week.length && <EmptyStateCard icon={CalendarX} title="No classes this week" />}
            </>
          )}
          <section className="student-panel student-calendar-agenda">
            <h2>
              {calendarDateLabel(w.date)}{' '}
              <span className="muted">
                · {agenda.length} {agenda.length === 1 ? 'class' : 'classes'}
              </span>
            </h2>
            {agenda.length ? agenda.map((item) => event(item)) : <EmptyStateCard icon={CalendarX} title="No classes on this day" />}
          </section>
        </>
      )}
      {counted && w.data?.status !== 'not-published' && week.length > 0 && (
        <section className="student-print" aria-hidden="true">
          <p className="student-print__title">Class schedule</p>
          <p>
            {termLabel(w.data?.calendar)} · Week of {calendarDateLabel(monday)}
          </p>
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Subject</th>
                <th>Section</th>
                <th>Days</th>
                <th>Time</th>
                <th>Room</th>
                <th>Instructor</th>
              </tr>
            </thead>
            <tbody>
              {printRows(week).map((row) => (
                <tr key={row.key}>
                  <td>{row.item.subject.code}</td>
                  <td>{row.item.subject.name}</td>
                  <td>{row.item.section.name}</td>
                  <td>{row.days.join(', ')}</td>
                  <td>{timeRange(row.item.starts_at, row.item.ends_at)}</td>
                  <td>{row.item.room.name}</td>
                  <td>{row.item.teacher.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {current && !w.error && w.data && (
        <ClassSessionDetails
          session={current}
          role="student"
          sample={sample}
          presentation={w.context.mode === 'presentation'}
          published={w.context.mode === 'published'}
          onClose={() => setSelected(null)}
        />
      )}
      {actionToaster}
    </section>
  );
}
