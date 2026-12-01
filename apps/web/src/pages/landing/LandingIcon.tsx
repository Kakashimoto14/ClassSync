// Inline paths keep these icons inside the lazy landing chunk instead of the shared vendor chunk.
const paths = {
  pause: 'M9 5v14M15 5v14',
  play: 'M7 5l12 7-12 7z',
  check: 'M5 12.5l4.5 4.5L19 7',
  alert: 'M12 4l9 16H3zM12 10v4M12 17.5v.01',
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
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={paths[name]} />
    </svg>
  );
}
