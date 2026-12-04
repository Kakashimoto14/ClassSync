import { useEffect, useState } from 'react';

/** Quiet note only for a load that has lasted a moment, so a fast load never flashes it. */
const QUIET_AFTER_MS = 1500;

/**
 * Shown with a skeleton on a slow first load. "Waking" is claimed only when the server itself is
 * asleep; otherwise a quiet note says campus data is still loading, and cached views stay shown.
 */
export function WakingNotice({ show, pending = false }: { show: boolean; pending?: boolean }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!pending) return setLate(false);
    const timer = window.setTimeout(() => setLate(true), QUIET_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [pending]);
  if (show)
    return (
      <p role="status" className="muted">
        Waking campus server… The first load can take up to a minute.
      </p>
    );
  return pending && late ? (
    <p role="status" className="muted waking-notice--quiet">
      Loading campus data…
    </p>
  ) : null;
}
