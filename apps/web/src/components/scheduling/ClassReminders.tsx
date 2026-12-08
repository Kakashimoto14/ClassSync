import { useState } from 'react';
import { BellOff, BellRing, CalendarClock, MapPin } from 'lucide-react';
import { useScheduleWorkspace } from '../../lib/use-schedule-workspace';
import { studentOccurrence } from '../../lib/student-presentation';
import {
  soonestWithin,
  upcomingReminders,
  useClassReminderAlerts,
  useNow,
  minutesLabel,
  REMINDER_LEAD_MINUTES,
} from '../../lib/class-reminders';
import { schedulingSandboxEnabled } from '../../lib/scheduling-api';
import { roomBadge } from '../../lib/teacher-load';
import { ClassSessionDetails } from './ClassSessionDetails';
import { EmptyStateCard } from '../ui/EmptyStateCard';
import { ClassSyncSkeleton } from '../loading/ClassSyncLoading';
import type { CalendarOccurrence } from '../../lib/calendar-model';
import './class-reminders.css';

type Role = 'student' | 'teacher';

/** The signed-in person's loaded timetable, held in memory only. */
function useReminderSchedule(role: Role) {
  const w = useScheduleWorkspace(role, true);
  const ready = !!w.data && w.data.status !== 'not-published';
  const records: CalendarOccurrence[] | null = ready
    ? role === 'student'
      ? w.records.map(studentOccurrence)
      : w.records
    : null;
  return { w, records };
}

const place = (room: CalendarOccurrence['room']) => roomBadge(room);

/** A quiet pill on Home when a class starts within 30 minutes. Renders nothing otherwise. */
export function ReminderBanner({ role }: { role: Role }) {
  const { records } = useReminderSchedule(role);
  const now = useNow();
  useClassReminderAlerts(records);
  const soon = records ? soonestWithin(records, now) : undefined;
  if (!soon) return null;
  return (
    <p className="reminder-banner" role="status">
      <BellRing size={16} aria-hidden="true" />
      <span>
        Next class in <span data-numeric="">{minutesLabel(soon.minutes)}</span> ·{' '}
        {soon.item.subject.name} · {soon.item.room.name}
      </span>
    </p>
  );
}

/** Today and tomorrow, earliest first. Each row opens the same class detail as the schedule. */
export function UpcomingRemindersCard({ role }: { role: Role }) {
  const { w, records } = useReminderSchedule(role);
  const now = useNow();
  const [selected, setSelected] = useState<CalendarOccurrence | null>(null);
  const reminders = records ? upcomingReminders(records, now) : [];
  const current = selected ? records?.find((item) => item.id === selected.id) : undefined;
  return (
    <section className="reminder-card" aria-labelledby="upcoming-reminders-heading">
      <h2 id="upcoming-reminders-heading">
        <CalendarClock size={18} aria-hidden="true" /> Upcoming classes
      </h2>
      {w.loading && !w.data ? (
        <ClassSyncSkeleton rows={2} label="Loading upcoming classes" />
      ) : w.error ? (
        <EmptyStateCard icon={CalendarClock} title="Upcoming classes unavailable" detail="Try again from the schedule page." />
      ) : !reminders.length ? (
        <EmptyStateCard icon={CalendarClock} title="Nothing left today or tomorrow" detail="Your next classes appear here." />
      ) : (
        <ul className="reminder-list">
          {reminders.map((entry) => (
            <li key={entry.item.id}>
              <button type="button" className="reminder-row" onClick={() => setSelected(entry.item)}>
                <span className={`reminder-badge${entry.urgent ? ' is-soon' : ''}`} data-numeric="">
                  {role === 'teacher' ? entry.label.replace(/^Starting in /, 'In ') : entry.label}
                </span>
                <strong>{entry.item.subject.name}</strong>
                <span className="reminder-place">
                  <MapPin size={14} aria-hidden="true" />
                  {place(entry.item.room)}
                </span>
                <small>
                  {role === 'student' ? entry.item.teacher.name : entry.item.section.name}
                  {role === 'student' ? ` · ${entry.item.section.name}` : ''}
                </small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {current && w.data && (
        <ClassSessionDetails
          session={current}
          role={role}
          sample={schedulingSandboxEnabled || w.context.mode !== 'published'}
          published={w.context.mode === 'published' && w.data.status !== 'not-published'}
          period={w.context.period}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}

/** Opt-in browser alerts 15 minutes before class, honest about when they can work. */
export function ReminderAlertsToggle({ role }: { role: Role }) {
  const { records } = useReminderSchedule(role);
  const alerts = useClassReminderAlerts(records);
  const note =
    alerts.support === 'unsupported'
      ? 'This browser does not support alerts. The in-app reminder still shows.'
      : alerts.support === 'denied'
        ? 'Alerts are blocked for this site. Allow them in your browser settings to turn this on.'
        : role === 'teacher'
          ? 'In-browser alert while ClassSync is open.'
          : 'Works only while ClassSync is open in this tab. Nothing is sent from a server.';
  const blocked = alerts.support === 'unsupported' || alerts.support === 'denied';
  const permission = {
    granted: 'Allowed',
    default: 'Not asked yet. Turning this on asks your browser.',
    denied: 'Blocked',
    unsupported: 'Not supported',
  }[alerts.support];
  return (
    <div className="reminder-toggle">
      <span className="reminder-toggle__icon" aria-hidden="true">
        {alerts.enabled ? <BellRing size={18} /> : <BellOff size={18} />}
      </span>
      <div>
        <span id={`reminder-alerts-label-${role}`} className="reminder-toggle__title">
          Class reminder alerts ({REMINDER_LEAD_MINUTES} min before)
        </span>
        <p id={`reminder-alerts-note-${role}`}>
          {note} <span className="reminder-toggle__permission">Browser permission: {permission}</span>
        </p>
      </div>
      <button
        type="button"
        role="switch"
        className="pill-switch"
        aria-checked={alerts.enabled}
        aria-labelledby={`reminder-alerts-label-${role}`}
        aria-describedby={`reminder-alerts-note-${role}`}
        disabled={blocked}
        onClick={() => (alerts.enabled ? alerts.turnOff() : void alerts.turnOn())}
      >
        <span className="pill-switch__thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
