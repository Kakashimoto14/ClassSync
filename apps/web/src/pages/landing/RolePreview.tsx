import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { LandingIcon } from './LandingIcon';

// Every record below is an illustration. Nothing here reads or writes ClassSync data.

const tabs = [
  {
    id: 'admin',
    label: 'Administrator',
    summary: 'Build, check and publish the timetable.',
    abilities: [
      'Set up terms, rooms, subjects and sections',
      'Generate a timetable and review conflicts',
      'Publish only after validation passes',
    ],
  },
  {
    id: 'teacher',
    label: 'Teacher',
    summary: 'See the teaching day and ask for changes.',
    abilities: [
      'View your assigned classes and rooms',
      'Request a room change for a class',
      'Report a problem with a room',
    ],
  },
  {
    id: 'student',
    label: 'Student',
    summary: 'Know what is next and where to go.',
    abilities: [
      'See your next class and weekly timetable',
      'Find rooms by building',
      'Export your schedule to a calendar app',
    ],
  },
] as const;

type TabId = (typeof tabs)[number]['id'];

export const ANALYSIS_MS = 1400;

function ConflictDemo() {
  const [step, setStep] = useState<'conflict' | 'analyzing' | 'resolved'>('conflict');
  useEffect(() => {
    if (step !== 'analyzing') return;
    const timer = window.setTimeout(() => setStep('resolved'), ANALYSIS_MS);
    return () => window.clearTimeout(timer);
  }, [step]);
  const resolved = step === 'resolved';

  return (
    <div className="lp-mock">
      <div className="lp-mock__head">
        <h4>Conflict Center</h4>
        <span className={resolved ? 'lp-pill lp-pill--ok' : 'lp-pill lp-pill--bad'}>
          <LandingIcon name={resolved ? 'check' : 'alert'} />
          {resolved ? '0 conflicts' : '1 conflict'}
        </span>
      </div>
      <p className="lp-mock__meta">Monday · 9:00 – 10:30 AM</p>
      <ul className="lp-rows">
        <li className="lp-row lp-row--bad" data-resolved={resolved || undefined}>
          <span>
            <strong>BSIT-3A</strong> Network Fundamentals
          </span>
          <span className="lp-room">SCI-218</span>
        </li>
        <li
          className={resolved ? 'lp-row lp-row--ok lp-row--moved' : 'lp-row lp-row--bad'}
        >
          <span>
            <strong>BSIT-2A</strong> Data Structures
          </span>
          <span className="lp-room">{resolved ? 'MB-204' : 'SCI-218'}</span>
        </li>
      </ul>
      <p className="lp-status" role="status">
        {step === 'conflict' && 'SCI-218 is booked for two sections at the same time.'}
        {step === 'analyzing' && 'Analyzing room capacities…'}
        {resolved && 'Reassigned to MB-204 • 0 conflicts'}
      </p>
      {step === 'analyzing' && (
        <div className="lp-progress" aria-hidden="true">
          <span />
        </div>
      )}
      {/* One button throughout, so keyboard focus stays put while its label changes. */}
      <button
        type="button"
        className={resolved ? 'lp-btn lp-btn--ghost' : 'lp-btn lp-btn--ink'}
        aria-disabled={step === 'analyzing' || undefined}
        onClick={() => {
          if (step === 'analyzing') return;
          setStep(resolved ? 'conflict' : 'analyzing');
        }}
      >
        {step === 'conflict' && 'Resolve with AI Advisor'}
        {step === 'analyzing' && 'Analyzing…'}
        {resolved && 'Reset sample'}
      </button>
      <p className="lp-mock__note">
        In ClassSync, an administrator reviews each suggested move and the validator checks it again.
      </p>
    </div>
  );
}

function TeachingDayDemo() {
  const [sent, setSent] = useState(false);
  return (
    <div className="lp-mock">
      <div className="lp-mock__head">
        <h4>Teaching Day</h4>
        <span className="lp-pill">3 classes</span>
      </div>
      <p className="lp-mock__meta">Monday</p>
      <ul className="lp-rows">
        <li className="lp-row">
          <span>
            <strong>7:30</strong> Programming 1 · BSIT-1B
          </span>
          <span className="lp-room">ITB-LAB1</span>
        </li>
        <li className="lp-row">
          <span>
            <strong>9:00</strong> Network Fundamentals · BSIT-3A
          </span>
          <span className="lp-room">SCI-218</span>
        </li>
        <li className="lp-row lp-row--next">
          <span>
            <strong>1:00</strong> Systems Analysis · BSIT-3B
          </span>
          <span className="lp-room">MB-107</span>
        </li>
      </ul>
      <p className="lp-status" role="status">
        {sent
          ? 'Sample request submitted. An administrator reviews it before the timetable changes.'
          : 'Need a different room for your 1:00 class?'}
      </p>
      <button
        type="button"
        className={sent ? 'lp-btn lp-btn--ghost' : 'lp-btn lp-btn--ink'}
        onClick={() => setSent(!sent)}
      >
        {sent ? 'Undo sample request' : 'Submit Room Change Request'}
      </button>
    </div>
  );
}

const buildings = ['All buildings', 'Science', 'Main'] as const;
const rooms = [
  { code: 'SCI-214', building: 'Science', free: true, note: 'Free until 1:00 PM' },
  { code: 'SCI-218', building: 'Science', free: false, note: 'In class until 10:30 AM' },
  { code: 'MB-107', building: 'Main', free: true, note: 'Free until 1:00 PM' },
  { code: 'MB-204', building: 'Main', free: true, note: 'Free for the rest of the day' },
];

function StudentDemo() {
  const [building, setBuilding] = useState<(typeof buildings)[number]>('All buildings');
  const shown = rooms.filter((room) => building === 'All buildings' || room.building === building);
  const free = shown.filter((room) => room.free).length;
  return (
    <div className="lp-mock">
      <div className="lp-next">
        <p className="lp-mock__meta">Next class · 10:30 AM</p>
        <h4>Data Structures</h4>
        <p>MB-204 · Main building</p>
      </div>
      <div className="lp-chips" role="group" aria-label="Filter rooms by building">
        {buildings.map((name) => (
          <button
            key={name}
            type="button"
            className="lp-chip"
            aria-pressed={building === name}
            onClick={() => setBuilding(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="lp-status" role="status">
        {free} of {shown.length} rooms available
      </p>
      <ul className="lp-rows">
        {shown.map((room) => (
          <li key={room.code} className={room.free ? 'lp-row lp-row--ok' : 'lp-row'}>
            <span>
              <strong>{room.code}</strong> {room.note}
            </span>
            <span className="lp-room">{room.free ? 'Available' : 'In use'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const demos = { admin: ConflictDemo, teacher: TeachingDayDemo, student: StudentDemo };

export function RolePreview() {
  const [active, setActive] = useState<TabId>('admin');
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const index = tabs.findIndex((tab) => tab.id === active);

  function move(event: KeyboardEvent) {
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (index + tabs.length - 1) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? tabs.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    setActive(tabs[next].id);
    buttons.current[next]?.focus();
  }

  return (
    <div className="lp-frame">
      <div className="lp-frame__bar">
        <span className="lp-frame__dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <p>Interactive preview — no sign-in required</p>
      </div>
      <div
        className="lp-tabs"
        role="tablist"
        aria-label="Choose a role to preview"
        style={{ '--lp-tab': index } as CSSProperties}
      >
        <span className="lp-tabs__pill" aria-hidden="true" />
        {tabs.map((tab, position) => (
          <button
            key={tab.id}
            ref={(node) => {
              buttons.current[position] = node;
            }}
            type="button"
            role="tab"
            id={`lp-tab-${tab.id}`}
            aria-selected={active === tab.id}
            aria-controls={`lp-panel-${tab.id}`}
            tabIndex={active === tab.id ? 0 : -1}
            onClick={() => setActive(tab.id)}
            onKeyDown={move}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => {
        const Demo = demos[tab.id];
        // Panels stay mounted so a sample keeps its state while another role is open.
        return (
          <div
            key={tab.id}
            className="lp-panel"
            role="tabpanel"
            id={`lp-panel-${tab.id}`}
            aria-labelledby={`lp-tab-${tab.id}`}
            hidden={active !== tab.id}
          >
            <div className="lp-panel__about">
              <h3>{tab.summary}</h3>
              <ul>
                {tab.abilities.map((ability) => (
                  <li key={ability}>
                    <LandingIcon name="check" />
                    {ability}
                  </li>
                ))}
              </ul>
            </div>
            <Demo />
          </div>
        );
      })}
    </div>
  );
}
