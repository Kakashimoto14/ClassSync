import './brand-type';
import { useMotionPreference } from './motion-preference';
import './entrance-showcase.css';

const days = ['Mon', 'Tue', 'Wed'];
const times = ['07:30', '09:00', '10:30', '13:00'];

// Illustration only: deliberately separate from academic records and solver state.
const sessions = [
  { day: 0, time: 0, code: 'ITADBMS', room: 'Lab 2', tone: 'lab' },
  { day: 2, time: 0, code: 'ITIASE1', room: 'Rm 105', tone: 'lecture' },
  { day: 1, time: 1, code: 'ITHUMCI', room: 'Rm 103', tone: 'rose' },
  { day: 0, time: 2, code: 'ITELECT', room: 'Lab 1', tone: 'rose' },
  { day: 2, time: 2, code: 'ITADBMS', room: 'Lab 2', tone: 'lab' },
  { day: 1, time: 3, code: 'APPSDEV', room: 'Lab 3', tone: 'lecture' },
] as const;

export function EntranceShowcase() {
  // Nothing here loops: the panel sits beside a form, so it moves once and rests.
  const { still } = useMotionPreference();
  return (
    <aside
      className="entrance-showcase"
      aria-label="ClassSync campus services"
      data-motion={still ? 'paused' : 'running'}
    >
      <div className="entrance-showcase__inner">
        <p className="entrance-showcase__school">Colegio de Montalban</p>
        {/* Decorative copy, not a heading: the form's h1 is the page's only heading. */}
        <p className="entrance-showcase__headline">
          Your classes, rooms, and schedule changes, <em>in sync.</em>
        </p>
        <figure className="entrance-week">
          <div className="entrance-week__grid" aria-hidden="true">
            {days.map((day, index) => (
              <span className="entrance-week__day" key={day} style={{ gridColumn: index + 2 }}>
                {day}
              </span>
            ))}
            {times.map((time, index) => (
              <span className="entrance-week__time" key={time} style={{ gridRow: index + 2 }}>
                {time}
              </span>
            ))}
            {sessions.map((session) => (
              <span
                className={`entrance-week__slot entrance-week__slot--${session.tone}`}
                key={`${session.day}-${session.time}`}
                style={{ gridColumn: session.day + 2, gridRow: session.time + 2 }}
              >
                {session.code} <span className="entrance-week__dot">•</span>{' '}
                <span className="entrance-week__room">{session.room}</span>
              </span>
            ))}
            <span className="entrance-week__sync">
              <span />
            </span>
          </div>
          <ul className="entrance-week__status">
            <li className="entrance-week__verified">
              <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M5 12.5l4.5 4.5L19 7" />
              </svg>
              0 Conflicts Verified
            </li>
            <li>Firebase Auth • RBAC Protected</li>
          </ul>
          <figcaption>Illustrative schedule preview</figcaption>
        </figure>
      </div>
    </aside>
  );
}
