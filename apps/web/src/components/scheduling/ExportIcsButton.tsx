import { useId } from 'react';
import { Button } from '../ui/Button';
import { useToast, type ToastMessage } from '../workspace/Toast';
import type { CalendarRange } from '../../lib/calendar-ics';
import type { CalendarOccurrence } from '../../lib/calendar-model';
import type { UserRole } from '../../types/ui';

/**
 * Downloads the classes of one day or week as a calendar file. It renders only its button:
 * the result is a fixed toast (a polite status region), so an action row around it keeps its
 * alignment on every screen width.
 */
export function ExportIcsButton({
  records,
  role,
  view,
  date,
  disabledReason,
  label,
  onResult,
}: {
  records: readonly CalendarOccurrence[];
  role: UserRole;
  view: CalendarRange;
  date: string;
  /** Keeps the action visible, disabled and explained, while there is nothing to export. */
  disabledReason?: string;
  /** Visible text; defaults to `Export .ics (day|week)`. */
  label?: string;
  /** A page toast to share, so several actions keep one status region. */
  onResult?: (message: ToastMessage) => void;
}) {
  const reason = useId();
  const [ownToast, toaster] = useToast(5000);
  const toast = onResult ?? ownToast;
  async function save() {
    try {
      const { exportSchedule } = await import('../../lib/calendar-ics');
      const count = exportSchedule(records, role, view, date);
      toast(
        count
          ? {
              title: 'Calendar file ready',
              detail: `${count} ${count === 1 ? 'class' : 'classes'} this ${view}. Open the downloaded .ics file to add them to your calendar.`,
            }
          : { title: `No classes this ${view}`, detail: 'There was nothing to export.', tone: 'info' },
      );
    } catch {
      toast({ title: 'Calendar file not prepared', detail: 'Try again.', tone: 'error' });
    }
  }
  return (
    <>
      <Button
        variant="secondary"
        disabled={!!disabledReason}
        title={disabledReason}
        aria-describedby={disabledReason ? reason : undefined}
        onClick={() => void save()}
      >
        {label ?? `Export .ics (${view})`}
      </Button>
      {disabledReason && (
        <span id={reason} className="visually-hidden">
          {disabledReason}
        </span>
      )}
      {!onResult && toaster}
    </>
  );
}
