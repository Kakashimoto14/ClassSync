/**
 * One surface for "tell me about this class", for every role.
 *
 * A centered card on desktop and a bottom sheet on a phone. The body scrolls on its own, the
 * action footer stays in view, and Escape or a tap outside closes it. Only the single primary
 * action is solid Soft Rouge; everything else is quiet. Lazy Administrator, Teacher and Student
 * pages only.
 */
import type { ReactNode } from 'react';
import { CalendarDays, Clock3 } from 'lucide-react';
import { Button } from '../ui/Button';
import { DialogSurface } from '../ui/DialogSurface';
import './schedule-detail-dialog.css';

export interface DetailFact {
  label: string;
  value: ReactNode;
  /** Times and counts use the tabular monospace face. */
  numeric?: boolean;
}

export function ScheduleDetailDialog({
  title,
  code,
  day,
  time,
  status,
  facts,
  notes,
  children,
  primary,
  secondary,
  closeLabel = 'Close',
  busy = false,
  onClose,
}: {
  title: string;
  /** Subject code, shown as a small chip above the details. */
  code?: string;
  /** `Wednesday` or `Wednesday, December 3`. */
  day: string;
  /** 12-hour range, e.g. `11:30 AM – 1:00 PM`. */
  time: string;
  /** One quiet status chip: `Published`, `Draft`, `Unpublished review`. */
  status?: ReactNode;
  facts: DetailFact[];
  notes?: ReactNode;
  /** Extra body below the facts, for example an editor. */
  children?: ReactNode;
  /** The single solid action. */
  primary?: ReactNode;
  /** Quiet actions beside it. */
  secondary?: ReactNode;
  closeLabel?: string;
  busy?: boolean;
  onClose: () => void;
}) {
  return (
    <DialogSurface variant="sheet" title={title} onClose={onClose} className="schedule-detail-overlay">
      <div className="schedule-detail" aria-busy={busy}>
        <div className="schedule-detail__body">
          {(code || status) && (
            <p className="schedule-detail__meta">
              {code && <span className="schedule-detail__code">{code}</span>}
              {status && <span className="schedule-detail__status">{status}</span>}
            </p>
          )}
          <p className="schedule-detail__when" data-numeric>
            <span>
              <CalendarDays size={16} aria-hidden="true" />
              {day}
            </span>
            <span className="schedule-detail__time">
              <Clock3 size={16} aria-hidden="true" />
              {time}
            </span>
          </p>
          <dl className="schedule-detail__facts">
            {facts.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd data-numeric={fact.numeric || undefined}>{fact.value}</dd>
              </div>
            ))}
          </dl>
          {notes}
          {children}
        </div>
        <footer className="schedule-detail__footer">
          <Button type="button" variant="ghost" onClick={onClose}>
            {closeLabel}
          </Button>
          {secondary}
          {primary}
        </footer>
      </div>
    </DialogSurface>
  );
}
