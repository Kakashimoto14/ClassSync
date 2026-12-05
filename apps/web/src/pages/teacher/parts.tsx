// Shared Teacher workspace pieces. Lazy Teacher chunks only; nothing here joins the main entry.
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronRight, MapPin, Printer, RefreshCw, type LucideIcon } from 'lucide-react';
import { ClassSyncSkeleton } from '../../components/loading/ClassSyncLoading';
import { WakingNotice } from '../../components/loading/WakingNotice';
import { EmptyStateCard } from '../../components/ui/EmptyStateCard';
import { useContext, type ReactNode } from 'react';
import { NestedPageHeading } from '../../components/layout/page-heading-context';
import { manilaTime, calendarDateLabel, type CalendarOccurrence } from '../../lib/calendar-model';
import { facultyDisplayName } from '../../lib/presentation-sample';
import { hoursLabel, roomBadge, sectionsLabel, teacherPeriodLabel, type WeekLoad } from '../../lib/teacher-load';
import { schedulingSandboxEnabled } from '../../lib/scheduling-api';
import type { WorkspacePeriod } from '../../lib/workspace-context';
import './teacher-redesign.css';

export function TeacherHeader({
  title,
  eyebrow,
  summary,
  children,
}: {
  title: string;
  eyebrow?: ReactNode;
  summary?: ReactNode;
  children?: ReactNode;
}) {
  const Heading = useContext(NestedPageHeading) ? 'h2' : 'h1';
  return (
    <header className="tw-head">
      <div className="tw-head__title">
        <Heading>{title}</Heading>
        {eyebrow && <p className="tw-head__sub">{eyebrow}</p>}
        {summary}
      </div>
      {children && <div className="tw-head__tools">{children}</div>}
    </header>
  );
}

export function PeriodSelect({
  periods,
  value,
  onChange,
}: {
  periods: WorkspacePeriod[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label className="tw-field tw-field--period">
      <span className="tw-field__label">Academic period</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {!value && <option value="">Choose a period</option>}
        {periods.map((period) => (
          <option key={period.id} value={period.id}>
            {teacherPeriodLabel(period)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Sample and presentation builds only: choose which sample teacher to view. */
export function SampleTeacher({
  w,
}: {
  w: {
    data: { teachers: Array<{ id: string; name: string }> } | null;
    context: { mode: string; identity: string };
    change: (patch: { identity: string }) => void;
  };
}) {
  if (!w.data || (!schedulingSandboxEnabled && w.context.mode !== 'presentation')) return null;
  return (
    <label className="tw-field">
      <span className="tw-field__label">Mock teacher</span>
      <select value={w.context.identity} onChange={(event) => w.change({ identity: event.target.value })}>
        {w.data.teachers.map((teacher) => (
          <option key={teacher.id} value={teacher.id}>
            {teacher.name}
          </option>
        ))}
      </select>
    </label>
  );
}

type GateWorkspace = {
  loading: boolean;
  error: string;
  errorStatus: number;
  status: string;
  data: { status: string } | null;
  notice: string;
  retry: () => void;
};

/** The shared loading, error and not-published states; renders `children` once a timetable is ready. */
export function LoadGate({ w, children }: { w: GateWorkspace; children: ReactNode }) {
  const ready = !!w.data && w.data.status !== 'not-published' && !w.error;
  return (
    <>
      {w.notice && (
        <p role="status" className="tw-notice">
          {w.notice}
        </p>
      )}
      {w.error && (
        <div role="alert" className="tw-card">
          <h2>Couldn&apos;t load your timetable.</h2>
          <p>
            {w.errorStatus === 403 || w.errorStatus === 401
              ? 'Your current account cannot access this timetable. Check your university membership or assigned schedule.'
              : w.errorStatus === 404
                ? 'No published timetable was found for this period.'
                : 'The timetable service is unavailable. Check the connection, then retry.'}
          </p>
          <button type="button" className="button button--secondary" onClick={w.retry}>
            Retry
          </button>
        </div>
      )}
      <WakingNotice show={w.status === 'waking'} pending={w.status === 'loading_initial'} />
      {w.loading && !w.data && <ClassSyncSkeleton layout="timetable" label="Loading your timetable" />}
      {!w.loading && !w.error && !ready && (
        <div className="tw-card">
          <EmptyStateCard
            icon={CalendarDays}
            title="No timetable published yet"
            detail="Choose another academic period above. Missing records are never replaced by invented classes."
          />
        </div>
      )}
      {ready && children}
    </>
  );
}

export function RefreshButton({ onClick, busy }: { onClick: () => void; busy?: boolean }) {
  return (
    <button type="button" className="tw-icon-button" onClick={onClick} aria-label="Refresh" disabled={busy}>
      <RefreshCw size={16} aria-hidden="true" className={busy ? 'tw-spin' : undefined} />
    </button>
  );
}

export function RoomPill({ room }: { room: CalendarOccurrence['room'] }) {
  return (
    <span className="tw-pill tw-pill--room">
      <MapPin size={14} aria-hidden="true" />
      {roomBadge(room)}
    </span>
  );
}

const lineState = { now: 'Now', next: 'Next', done: 'Done' } as const;

export function ClassLine({
  item,
  onOpen,
  day,
  state,
}: {
  item: CalendarOccurrence;
  onOpen: () => void;
  day?: boolean;
  /** Timeline position: the ongoing or next class is highlighted, finished ones are quiet. */
  state?: keyof typeof lineState;
}) {
  return (
    <li data-state={state}>
      <button type="button" className="tw-class-row" onClick={onOpen}>
        <span className="tw-class-row__time" data-numeric>
          {day && <small>{calendarDateLabel(item.date)}</small>}
          {manilaTime(item.starts_at)}
          <small>{manilaTime(item.ends_at)}</small>
        </span>
        <span className="tw-class-row__copy">
          <strong>{item.subject.name}</strong>
          <span className="tw-class-row__meta">
            <span className="tw-pill">{item.section.name}</span>
            <RoomPill room={item.room} />
          </span>
          {item.changed && <small className="tw-changed">Schedule changed</small>}
        </span>
        {state && <span className={`tw-line-state tw-line-state--${state}`}>{lineState[state]}</span>}
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </li>
  );
}

export function Kpi({
  icon: Icon,
  label,
  value,
  hint,
  to,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  to?: string;
}) {
  const body = (
    <>
      <span className="tw-kpi__badge" aria-hidden="true">
        <Icon size={18} />
      </span>
      <span className="tw-kpi__copy">
        <span className="tw-kpi__label">{label}</span>
        <strong className="tw-kpi__value" data-numeric>
          {value}
        </strong>
        {hint && <span className="tw-kpi__hint">{hint}</span>}
      </span>
      {to && <ChevronRight className="tw-kpi__go" size={16} aria-hidden="true" />}
    </>
  );
  return to ? (
    <Link className="tw-kpi tw-kpi--link" to={to}>
      {body}
    </Link>
  ) : (
    <div className="tw-kpi">{body}</div>
  );
}

export function SubjectLoadList({ load }: { load: WeekLoad }) {
  return (
    <ul className="tw-load-list">
      {load.subjects.map((subject) => (
        <li key={subject.code + subject.name}>
          <span className="tw-load-list__copy">
            <strong>{subject.name}</strong>
            <span>
              {subject.code && <span className="tw-code">{subject.code}</span>}
              {sectionsLabel(subject.sections)}
            </span>
          </span>
          <span className="tw-load-list__hours" data-numeric>
            {hoursLabel(subject.minutes)}
            <small>/wk</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function PrintLoadButton() {
  return (
    <button
      type="button"
      className="button button--secondary tw-action"
      aria-label="Print load"
      title="Print load"
      onClick={() => window.print()}
    >
      <Printer size={16} aria-hidden="true" />
      <span className="tw-btn-text">Print load</span>
    </button>
  );
}

/** Shown only when printing: the week's classes and the subject/section load as plain tables. */
export function PrintableLoad({
  load,
  teacher,
  period,
}: {
  load: WeekLoad;
  teacher: string;
  period: string;
}) {
  const rows = [...load.records].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  return (
    <section className="tw-print" aria-hidden="true">
      <p className="tw-print__title">Teaching load</p>
      <p>
        {teacher ? `${facultyDisplayName(teacher)} · ` : ''}
        {period} · Week of {calendarDateLabel(load.weekStart)}
      </p>
      <h2>Weekly schedule</h2>
      <table>
        <thead>
          <tr>
            <th>Day</th>
            <th>Time</th>
            <th>Subject</th>
            <th>Section</th>
            <th>Room</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.id}>
              <td>{calendarDateLabel(item.date)}</td>
              <td>
                {manilaTime(item.starts_at)}–{manilaTime(item.ends_at)}
              </td>
              <td>
                {item.subject.code} {item.subject.name}
              </td>
              <td>{item.section.name}</td>
              <td>{roomBadge(item.room)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Subjects and sections</h2>
      <table>
        <thead>
          <tr>
            <th>Subject</th>
            <th>Sections</th>
            <th>Hours per week</th>
          </tr>
        </thead>
        <tbody>
          {load.subjects.map((subject) => (
            <tr key={subject.code + subject.name}>
              <td>
                {subject.code} {subject.name}
              </td>
              <td>{sectionsLabel(subject.sections)}</td>
              <td>{hoursLabel(subject.minutes)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" colSpan={2}>
              Total
            </th>
            <th>{hoursLabel(load.minutes)}</th>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
