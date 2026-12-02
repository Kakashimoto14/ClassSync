import type { ReactNode } from 'react';
import { AlertTriangle, CalendarClock, UserRoundX, WifiOff } from 'lucide-react';
import { describeFailure } from '../../lib/failure';
import { registrarEmail } from '../../lib/env';
import { EmailLink } from '../ui/CopyValue';
import { Button } from '../ui/Button';
import './workspace.css';

export type ScheduleState =
  | { kind: 'unpublished' }
  | { kind: 'not-assigned'; terms: string[] }
  | { kind: 'error'; status: number; message: string };

/**
 * One calm, bounded card for "no schedule to show". It says which of three different
 * situations it is: nothing published for the term, published but this student is not on it,
 * or the request itself failed. A failure is never worded as an empty schedule.
 */
export function ScheduleStatePanel({
  state,
  studentNumber,
  term,
  onRetry,
  actions,
}: {
  state: ScheduleState;
  studentNumber?: string;
  /** The term being checked, as the student would name it. */
  term?: string;
  onRetry: () => void;
  actions?: ReactNode;
}) {
  const checked = (
    <dl className="ws-facts schedule-state__facts">
      {studentNumber && (
        <div>
          <dt>Student number</dt>
          <dd className="ws-code">{studentNumber}</dd>
        </div>
      )}
      <div>
        <dt>Term checked</dt>
        <dd>{term || 'No published term found'}</dd>
      </div>
    </dl>
  );

  if (state.kind === 'error') {
    const failure = describeFailure({ message: state.message, status: state.status || undefined });
    const offline = failure.title === 'You are offline';
    const denied = state.status === 401 || state.status === 403;
    const Icon = offline ? WifiOff : AlertTriangle;
    return (
      <section className="schedule-state schedule-state--error" role="alert" aria-labelledby="schedule-state-title">
        <Icon size={28} aria-hidden="true" />
        <h2 id="schedule-state-title">
          {denied ? 'Your schedule is not accessible' : 'We couldn’t load your timetable'}
        </h2>
        <p>{failure.message}</p>
        <p className="schedule-state__hint">
          {offline
            ? 'Nothing was lost. Reconnect and try again.'
            : denied
              ? 'Your sign-in may have expired, or your account is not linked to a student record yet. Sign in again or ask the Registrar.'
              : 'Your timetable has not changed. This is usually temporary.'}
        </p>
        <p className="schedule-state__status">
          {state.status ? `Status ${state.status}` : 'No response from the service'}
        </p>
        <div className="schedule-state__actions">
          <Button onClick={onRetry}>Retry</Button>
          {actions}
        </div>
      </section>
    );
  }
  if (state.kind === 'not-assigned')
    return (
      <section className="schedule-state" aria-labelledby="schedule-state-title">
        <UserRoundX size={28} aria-hidden="true" />
        <h2 id="schedule-state-title">You’re not on a published timetable yet</h2>
        <p>
          A timetable is published for {state.terms.join(' and ')}, but it does not include your
          student number. This usually means you were added to a section after it was published.
          The Registrar or an Administrator needs to publish it again.
        </p>
        {checked}
        <p className="schedule-state__contact">
          {registrarEmail ? (
            <>
              Registrar: <EmailLink address={registrarEmail} />
            </>
          ) : (
            'Ask the Registrar’s office to check your section and enrollment.'
          )}
        </p>
        <div className="schedule-state__actions">
          <Button variant="secondary" onClick={onRetry}>
            Refresh
          </Button>
          {actions}
        </div>
      </section>
    );
  return (
    <section className="schedule-state" aria-labelledby="schedule-state-title">
      <CalendarClock size={28} aria-hidden="true" />
      <h2 id="schedule-state-title">No timetable is published for this term yet</h2>
      <p>
        Your Registrar or Administrator hasn’t published a timetable for this term. Your classes
        will appear here automatically once it is.
      </p>
      {checked}
      <div className="schedule-state__actions">
        <Button variant="secondary" onClick={onRetry}>
          Refresh
        </Button>
        {actions}
      </div>
    </section>
  );
}
