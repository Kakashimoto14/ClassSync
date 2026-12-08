/** Cross-tab sign-out notice in localStorage: `<reason>:<timestamp>`, never personal data. */
export const SIGN_OUT_SIGNAL = 'classsync.signed-out';

/** Two minutes of warning before an inactivity sign-out. */
export const WARNING_MS = 2 * 60_000;

/** Minutes of inactivity before sign-out: `VITE_IDLE_TIMEOUT_MINUTES`, 5 to 240, default 30. */
export function idleTimeoutMs(value: unknown = import.meta.env.VITE_IDLE_TIMEOUT_MINUTES) {
  const minutes = Number(value);
  return (Number.isFinite(minutes) && minutes >= 5 && minutes <= 240 ? minutes : 30) * 60_000;
}
