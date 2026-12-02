import { timeRange } from '../../lib/student-presentation';
import { facultyDisplayName } from '../../lib/presentation-sample';
import { sessionRoomPath, teacherClassPath } from '../../lib/session-room';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, Clock3, MapPin } from 'lucide-react';
import { SlideOverDrawer } from '../workspace/SlideOverDrawer';
import { EmailLink } from '../ui/CopyValue';
import { calendarDateLabel, manilaTime, type CalendarOccurrence } from '../../lib/calendar-model';
import type { UserRole } from '../../types/ui';

export function ClassSessionDetails({
  session,
  role,
  sample,
  published,
  presentation = false,
  onClose,
  period,
}: {
  session: CalendarOccurrence;
  role: UserRole;
  sample: boolean;
  published: boolean;
  presentation?: boolean;
  onClose: () => void;
  period?: string;
}) {
  const [params] = useSearchParams();
  const roomPath =
    role === 'student'
      ? `/student/rooms/detail?${new URLSearchParams({ id: session.room.id, date: session.date, schedule: '1', ...(params.get('period') ? { period: params.get('period')! } : {}) })}`
      : sessionRoomPath(role, session.room.id, {
          period: period ?? params.get('period') ?? '',
          date: session.date,
        });
  const duration = (Date.parse(session.ends_at) - Date.parse(session.starts_at)) / 60000;
  const teacherEmail = (session.teacher as { email?: string }).email;
  const periodId = period || params.get('period') || '';
  const canRequest = role === 'teacher' && !sample && published && !!periodId;
  return (
    <SlideOverDrawer
      title={session.subject.name}
      eyebrow={session.subject.code}
      cancelLabel="Close"
      onClose={onClose}
      primary={
        canRequest ? (
          <Link className="button" to={teacherClassPath('room-change', periodId, session)}>
            Request room change
          </Link>
        ) : roomPath ? (
          <Link className="button" to={roomPath}>
            Open Room Details
          </Link>
        ) : undefined
      }
    >
      <div className="class-session-body">
        <div className="class-session-meta">
          <span className="session-source">
            {sample && !presentation ? 'Sample · ' : ''}
            {presentation
              ? 'Read-only presentation'
              : published
                ? 'Published'
                : 'Unpublished review'}
          </span>
        </div>
        <section className="class-session-section" aria-label="Class time">
          <h3>
            <CalendarDays size={18} aria-hidden="true" />
            {calendarDateLabel(session.date)}
          </h3>
          <p className="class-session-time">
            <Clock3 size={20} aria-hidden="true" />
            {role === 'student'
              ? timeRange(session.starts_at, session.ends_at)
              : `${manilaTime(session.starts_at)}–${manilaTime(session.ends_at)}`}
          </p>
          <p className="muted">
            {duration} minutes{role !== 'student' ? ' · Asia/Manila' : ''}
          </p>
        </section>
        <section className="class-session-section" aria-label="Classroom">
          <h3>
            <MapPin size={18} aria-hidden="true" />
            Classroom
          </h3>
          <p className="class-session-room">{session.room.name}</p>
          <p>
            {session.room.building}
            {session.room.floor ? ` · ${session.room.floor}` : ''}
          </p>
        </section>
        <dl className="class-session-facts">
          <div>
            <dt>Professor</dt>
            <dd>{facultyDisplayName(session.teacher.name)}</dd>
          </div>
          <div>
            <dt>Section</dt>
            <dd>{session.section.name}</dd>
          </div>
        </dl>
        {session.changed && (
          <p className="session-change">Schedule changed · Check the time and location above.</p>
        )}
        {sample && (
          <p className="class-session-note">
            Demonstration data.{' '}
            {session.room.id.startsWith('synthetic-')
              ? 'This sample room is not a verified CdM facility. '
              : ''}
            Room capacity and equipment are unverified.
          </p>
        )}
      </div>
      {(canRequest || teacherEmail) && (
        <div className="class-session-actions">
          {canRequest && (
            <>
              <Link
                className="button button--secondary"
                to={teacherClassPath('issue', periodId, session)}
              >
                Report room issue
              </Link>
              {roomPath && (
                <Link className="button button--secondary" to={roomPath}>
                  Open Room Details
                </Link>
              )}
            </>
          )}
          {teacherEmail && (
            <p>
              Instructor contact: <EmailLink address={teacherEmail} />
            </p>
          )}
        </div>
      )}
    </SlideOverDrawer>
  );
}
