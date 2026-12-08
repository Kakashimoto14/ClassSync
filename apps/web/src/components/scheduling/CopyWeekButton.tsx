import { Copy } from 'lucide-react';
import { useToast, type ToastMessage } from '../workspace/Toast';
import type { CalendarOccurrence } from '../../lib/calendar-model';

/** Copies the week's classes as plain text; the result is a toast, so action rows stay aligned. */
export function CopyWeekButton({
  records,
  date,
  disabledReason,
  onResult,
}: {
  records: readonly CalendarOccurrence[];
  date: string;
  disabledReason?: string;
  /** A page toast to share, so several actions keep one status region. */
  onResult?: (message: ToastMessage) => void;
}) {
  const [ownToast, toaster] = useToast(5000);
  const toast = onResult ?? ownToast;
  async function copy() {
    try {
      const { weekText } = await import('../../lib/schedule-text');
      const { text, count } = weekText(records, date);
      if (!count) {
        toast({ title: 'No classes this week', detail: 'There was nothing to copy.', tone: 'info' });
        return;
      }
      await navigator.clipboard.writeText(text);
      toast({ title: 'Week copied', detail: `${count} ${count === 1 ? 'class' : 'classes'} copied as text.` });
    } catch {
      toast({ title: 'Not copied', detail: 'Your browser blocked the clipboard. Try Print instead.', tone: 'error' });
    }
  }
  return (
    <>
      <button
        type="button"
        className="button button--secondary"
        disabled={!!disabledReason}
        title={disabledReason ?? 'Copy this week as text'}
        aria-label="Copy week"
        onClick={() => void copy()}
      >
        <Copy size={16} aria-hidden="true" />
        <span className="student-btn-text">Copy week</span>
      </button>
      {!onResult && toaster}
    </>
  );
}
