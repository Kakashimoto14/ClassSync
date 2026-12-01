// A campus week drawn as a coordinate grid. Pulses travel along its lines, like a check passing
// over each day and time slot. Decorative: it shows no real timetable.
// Monday to Friday: the Saturday column sits under the motion button.
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const times = ['07:30', '09:00', '10:30', '12:00', '13:30', '15:00', '16:30'];
const eighth = (step: number) => `${step * 12.5}%`;
const crossings = [
  [2, 2],
  [6, 3],
  [1, 5],
  [7, 1],
  [5, 6],
];

export function TimetableBackdrop() {
  return (
    <svg className="lp-grid" width="100%" height="100%" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="lp-pulse-x" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#991b2e" stopOpacity="0" />
          <stop offset="0.8" stopColor="#991b2e" stopOpacity="0.85" />
          <stop offset="1" stopColor="#d9786a" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="lp-pulse-y" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#991b2e" stopOpacity="0" />
          <stop offset="0.8" stopColor="#991b2e" stopOpacity="0.8" />
          <stop offset="1" stopColor="#d9786a" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g className="lp-grid__lines">
        {[1, 2, 3, 4, 5, 6, 7].map((step) => (
          <line key={`v${step}`} x1={eighth(step)} x2={eighth(step)} y1="0" y2="100%" />
        ))}
        {[1, 2, 3, 4, 5, 6, 7].map((step) => (
          <line key={`h${step}`} x1="0" x2="100%" y1={eighth(step)} y2={eighth(step)} />
        ))}
      </g>
      <g className="lp-grid__labels">
        {days.map((day, index) => (
          <text key={day} x={`${(index + 1) * 12.5 + 6.25}%`} y="22" textAnchor="middle">
            {day}
          </text>
        ))}
        {times.map((time, index) => (
          <text key={time} x="16" y={eighth(index + 1)} dy="-6">
            {time}
          </text>
        ))}
      </g>
      {[2, 5].map((row, index) => (
        <svg key={`x${row}`} x="0" y={eighth(row)} overflow="visible">
          <rect
            className={`lp-pulse lp-pulse--x${index + 1}`}
            x="-220"
            y="-1"
            width="220"
            height="2"
            fill="url(#lp-pulse-x)"
          />
        </svg>
      ))}
      {[1, 7].map((column, index) => (
        <svg key={`y${column}`} x={eighth(column)} y="0" overflow="visible">
          <rect
            className={`lp-pulse lp-pulse--y${index + 1}`}
            x="-1"
            y="-180"
            width="2"
            height="180"
            fill="url(#lp-pulse-y)"
          />
        </svg>
      ))}
      {crossings.map(([column, row], index) => (
        <circle
          key={`${column}-${row}`}
          className={`lp-node lp-node--${index + 1}`}
          cx={eighth(column)}
          cy={eighth(row)}
          r="3.5"
        />
      ))}
    </svg>
  );
}
