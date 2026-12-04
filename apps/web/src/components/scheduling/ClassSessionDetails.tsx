import { timeRange } from '../../lib/student-presentation';
import { facultyDisplayName } from '../../lib/presentation-sample';
import { sessionRoomPath, teacherClassPath } from '../../lib/session-room';
import { Link, useSearchParams } from 'react-router-dom';
import { ScheduleDetailDialog } from './ScheduleDetailDialog';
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
  const time =
    role === 'student'
      ? timeRange(session.starts_at, session.ends_at)
      : `${manilaTime(session.starts_at)}–${manilaTime(session.ends_at)}`;
  const room = [session.room.name, session.room.building, session.room.floor]
    .filter(Boolean)
    .join(' · ');
  const roomLink = roomPath && (
    <Link className={`button${canRequest ? ' button--secondary' : ''}`} to={roomPath}>
      Open Room Details
    </Link>
  );
  return (
    <ScheduleDetailDialog
      title={session.subject.name}
      code={session.subject.code}
      status={
        <span className="session-source">
          {sample && !presentation ? 'Sample · ' : ''}
          {presentation ? 'Read-only presentation' : published ? 'Published' : 'Unpublished review'}
        </span>
      }
      day={calendarDateLabel(session.date)}
      time={time}
      facts={[
        { label: 'Classroom', value: room },
        { label: 'Professor', value: facultyDisplayName(session.teacher.name) },
        { label: 'Section', value: session.section.name },
        {
          label: 'Duration',
          value: `${duration} minutes${role !== 'student' ? ' · Asia/Manila' : ''}`,
          numeric: true,
        },
      ]}
      notes={
        <>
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
          {teacherEmail && (
            <p>
              Instructor contact: <EmailLink address={teacherEmail} />
            </p>
          )}
        </>
      }
      onClose={onClose}
      secondary={
        canRequest && (
          <>
            <Link
              className="button button--secondary"
              to={teacherClassPath('issue', periodId, session)}
            >
              Report room issue
            </Link>
            {roomLink}
          </>
        )
      }
      primary={
        canRequest ? (
          <Link className="button" to={teacherClassPath('room-change', periodId, session)}>
            Request room change
          </Link>
        ) : (
          roomLink
        )
      }
    />
  );
}
