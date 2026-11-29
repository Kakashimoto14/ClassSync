import { useEffect, useId, useState } from 'react';
import { Button } from '../ui/Button';
import type { CalendarRange } from '../../lib/calendar-ics';
import type { CalendarOccurrence } from '../../lib/calendar-model';
import type { UserRole } from '../../types/ui';

export function ExportIcsButton({
  records,
  role,
  view,
  date,
  disabledReason,
}: {
  records: readonly CalendarOccurrence[];
  role: UserRole;
  view: CalendarRange;
  date: string;
  /** Keeps the action visible, disabled and explained, while there is nothing to export. */
  disabledReason?: string;
}) {
  const reason = useId();
  const [message, setMessage] = useState('');
  useEffect(() => setMessage(''), [view, date]);
  async function save() {
    try {
      const { exportSchedule } = await import('../../lib/calendar-ics');
      const count = exportSchedule(records, role, view, date);
      setMessage(
        count
          ? `Calendar file prepared with ${count} ${count === 1 ? 'class' : 'classes'}.`
          : `No classes in this ${view} to export.`,
      );
    } catch {
      setMessage('The calendar file could not be prepared. Try again.');
    }
  }
  return (
    <div className="draft-actions">
      <Button
        variant="secondary"
        disabled={!!disabledReason}
        aria-describedby={disabledReason ? reason : undefined}
        onClick={() => void save()}
      >
        Export .ics ({view})
      </Button>
      {disabledReason && (
        <span id={reason} className="muted">
          {disabledReason}
        </span>
      )}
      <span aria-live="polite">{message}</span>
    </div>
  );
}
