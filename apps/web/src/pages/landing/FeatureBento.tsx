import { useState } from 'react';

const roles = {
  Administrator: 'Builds, validates and publishes timetables for the college.',
  Teacher: 'Sees assigned classes and sends room change requests.',
  Student: 'Sees published classes and finds rooms.',
} as const;

export function FeatureBento() {
  const [role, setRole] = useState<keyof typeof roles>('Administrator');
  const [online, setOnline] = useState(true);
  return (
    <div className="lp-bento">
      <article className="lp-card lp-card--blush" data-reveal="">
        <h3>Zero-Conflict Scheduling</h3>
        <p>Rooms, teachers and sections are checked for overlaps before a timetable is published.</p>
        <div
          className="lp-visual lp-timeline"
          role="img"
          aria-label="Illustration: an overlapping class moves into a free time slot."
        >
          <span className="lp-timeline__lane" />
          <span className="lp-timeline__lane" />
          <span className="lp-timeline__block lp-timeline__block--fixed">9:00 · BSIT-3A</span>
          <span className="lp-timeline__block lp-timeline__block--moving">BSIT-2A</span>
        </div>
      </article>

      <article className="lp-card lp-card--cream" data-reveal="">
        <h3>Role-Based Access &amp; Security</h3>
        <p>Firebase sign-in proves who you are. The server then checks your current campus role.</p>
        <div className="lp-visual">
          <div className="lp-chips" role="group" aria-label="See what each role can access">
            {(Object.keys(roles) as (keyof typeof roles)[]).map((name) => (
              <button
                key={name}
                type="button"
                className="lp-chip"
                aria-pressed={role === name}
                onClick={() => setRole(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <p className="lp-visual__text" role="status">
            {roles[role]}
          </p>
        </div>
      </article>

      <article className="lp-card lp-card--stone" data-reveal="">
        <h3>Installable PWA</h3>
        <p>
          Add ClassSync to a phone or desktop. Schedules need a connection and are not stored on the
          device.
        </p>
        <div className="lp-visual">
          <button
            type="button"
            className="lp-connection"
            aria-pressed={!online}
            onClick={() => setOnline(!online)}
          >
            <span className="lp-connection__switch" aria-hidden="true" />
            Simulate going offline
          </button>
          <p className="lp-visual__text" role="status">
            <span className={online ? 'lp-pill lp-pill--ok' : 'lp-pill lp-pill--warn'}>
              {online ? 'Online' : 'Offline'}
            </span>{' '}
            {online
              ? 'Current published schedule is shown.'
              : 'A clear “You are offline” page asks you to reconnect.'}
          </p>
        </div>
      </article>
    </div>
  );
}
