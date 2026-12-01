// Inline paths keep these icons inside the lazy landing chunk instead of the shared vendor chunk.
const paths = {
  pause: 'M9 5v14M15 5v14',
  play: 'M7 5l12 7-12 7z',
  check: 'M5 12.5l4.5 4.5L19 7',
  alert: 'M12 4l9 16H3zM12 10v4M12 17.5v.01',
  shield: 'M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6zM8.8 12l2.3 2.3 4.3-4.4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c1.4-3.4 4.2-5 7.5-5s6.1 1.6 7.5 5',
} as const;

export function LandingIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className="lp-icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={paths[name]} />
    </svg>
  );
}
