import { useState, type PointerEvent } from 'react';
import * as m from 'motion/react-m';
import { LandingIcon } from './LandingIcon';
import { useCycle, useSpringy, useStill } from './motion-kit';

const roles = {
  Administrator: 'Builds, validates and publishes timetables for the college.',
  Teacher: 'Sees assigned classes and sends room change requests.',
  Student: 'Sees published classes and finds rooms.',
} as const;

export const BENTO_MS = 2800;

// The glow follows a mouse or pen; touch screens never show it.
function track(event: PointerEvent<HTMLElement>) {
  if (event.pointerType === 'touch') return;
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty('--lp-x', `${event.clientX - box.left}px`);
  event.currentTarget.style.setProperty('--lp-y', `${event.clientY - box.top}px`);
}

/** A clashing class moves to a free room. Each class has its own cell, so text never overlaps. */
function ClashVisual() {
  const still = useStill();
  const spring = useSpringy();
  const phase = useCycle(2, BENTO_MS);
  const clash = !still && phase === 0;
  const moving = (
    <m.span
      layoutId="lp-bento-class"
      className={clash ? 'lp-chipclass lp-chipclass--clash' : 'lp-chipclass lp-chipclass--ok'}
      transition={spring}
    >
      <LandingIcon name={clash ? 'alert' : 'check'} />
      BSIT-2A
    </m.span>
  );
  return (
    <div
      className="lp-visual lp-matrix"
      role="img"
      aria-label="Illustration: a clashing class moves into a free room."
    >
      <span />
      <span className="lp-matrix__time">09:00</span>
      <span className="lp-matrix__time">10:30</span>

      <span className="lp-matrix__room">SCI-218</span>
      <span className="lp-matrix__cell lp-matrix__cell--stack">
        <span className="lp-chipclass">BSIT-3A</span>
        {clash && moving}
      </span>
      <span className="lp-matrix__cell">
        <span className="lp-chipclass">BSIT-1B</span>
      </span>

      <span className="lp-matrix__room">MB-204</span>
      <span className="lp-matrix__cell">{!clash && moving}</span>
      <span className="lp-matrix__cell" />

      <span className="lp-matrix__verdict" data-clash={clash || undefined}>
        {clash ? 'Same room, same time' : 'Each class has its own room'}
      </span>
    </div>
  );
}

function RoleVisual() {
  const spring = useSpringy();
  const [role, setRole] = useState<keyof typeof roles>('Administrator');
  return (
    <div className="lp-visual">
      <ol className="lp-checks">
        <li>
          <LandingIcon name="user" />
          <span>
            <strong>Firebase Auth</strong> confirms who you are
          </span>
        </li>
        <li>
          <LandingIcon name="shield" />
          <span>
            <strong>Server role check</strong> decides what opens
          </span>
        </li>
      </ol>
      <div className="lp-segments" role="group" aria-label="See what each role can access">
        {(Object.keys(roles) as (keyof typeof roles)[]).map((name) => (
          <button key={name} type="button" aria-pressed={role === name} onClick={() => setRole(name)}>
            {role === name && (
              <m.span
                layoutId="lp-role-indicator"
                className="lp-segments__pill"
                transition={spring}
                aria-hidden="true"
              />
            )}
            <span>{name}</span>
          </button>
        ))}
      </div>
      <p className="lp-visual__text" role="status">
        {roles[role]}
      </p>
    </div>
  );
}

function DeviceVisual() {
  const [online, setOnline] = useState(true);
  return (
    <div className="lp-visual">
      <div className="lp-device" data-online={online} aria-hidden="true">
        <span className="lp-device__bar">
          <i /> ClassSync
        </span>
        {online ? (
          <>
            <span className="lp-device__row">
              <b>09:00</b> Network Fundamentals
            </span>
            <span className="lp-device__row">
              <b>10:30</b> Data Structures
            </span>
          </>
        ) : (
          <span className="lp-device__offline">
            <LandingIcon name="alert" /> You are offline
          </span>
        )}
      </div>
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
  );
}

export function FeatureBento() {
  return (
    <div className="lp-bento">
      <article className="lp-card" onPointerMove={track}>
        <h3>Zero-Conflict Scheduling</h3>
        <p>Rooms, teachers and sections are checked for overlaps before a timetable is published.</p>
        <ClashVisual />
      </article>
      <article className="lp-card" onPointerMove={track}>
        <h3>Role-Based Access &amp; Security</h3>
        <p>Firebase sign-in proves who you are. The server then checks your current campus role.</p>
        <RoleVisual />
      </article>
      <article className="lp-card" onPointerMove={track}>
        <h3>Installable PWA</h3>
        <p>
          Add ClassSync to a phone or desktop. Schedules need a connection and are not stored on the
          device.
        </p>
        <DeviceVisual />
      </article>
    </div>
  );
}
