import { useId, type ReactNode } from 'react';
import { MapPin } from 'lucide-react';
import './up-next-hero.css';

export interface UpNextClass {
  /** For example `10:00–11:30 AM`. */
  time: string;
  date: string;
  code?: string;
  title: string;
  room: string;
  /** Building and floor. */
  place?: string;
  /** Section and instructor line. */
  context: string;
  /** Countdown, for example `In 18 min`. */
  countdown?: string;
  changed?: boolean;
  onOpen: () => void;
}

/**
 * The one thing to do next: when, where and which class, on a single surface. Callers pass
 * the actions and give exactly one of them the solid button style.
 */
export function UpNextHero({
  label,
  status,
  next,
  emptyTitle,
  emptyDetail,
  actions,
}: {
  /** Accessible name of the card; the visible status heading by default. */
  label?: string;
  status: string;
  next?: UpNextClass;
  emptyTitle?: string;
  emptyDetail?: string;
  actions?: ReactNode;
}) {
  const statusId = useId();
  return (
    <article
      className={`up-next${next ? '' : ' up-next--empty'}`}
      aria-label={label}
      aria-labelledby={label ? undefined : statusId}
    >
      <div className="up-next__when">
        <h2 id={statusId} className="up-next__status">
          {status}
        </h2>
        {next && (
          <>
            <p className="up-next__time" data-numeric="">
              {next.time}
            </p>
            <p className="up-next__date">{next.date}</p>
            {next.countdown && (
              <p className="up-next__countdown" data-numeric="">
                {next.countdown}
              </p>
            )}
          </>
        )}
      </div>
      <div className="up-next__what">
        {next ? (
          <>
            {next.code && <p className="up-next__code">{next.code}</p>}
            <h3>
              <button type="button" onClick={next.onOpen}>
                {next.title}
              </button>
            </h3>
            <p className="up-next__room">
              <MapPin size={16} aria-hidden="true" />
              <strong className="code">{next.room}</strong>
              {next.place && <span>{next.place}</span>}
            </p>
            <p className="up-next__context">{next.context}</p>
            {next.changed && <p className="up-next__changed">Schedule changed</p>}
          </>
        ) : (
          <>
            <h3>{emptyTitle}</h3>
            <p className="up-next__context">{emptyDetail}</p>
          </>
        )}
        {actions && <div className="up-next__actions">{actions}</div>}
      </div>
    </article>
  );
}
