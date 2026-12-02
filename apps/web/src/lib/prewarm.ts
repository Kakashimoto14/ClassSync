import { identityEndpoint } from '../auth/university-session-driver';
import { appMode } from '../config/runtime-config';

// One silent wake-up per browser session. The route it calls answers a constant and never
// reaches the database, so a visitor who only reads the overview costs no database compute.
const WARMED = 'classsync.prewarm';

/** Fire-and-forget: never blocks rendering, never surfaces an error, never repeats in a session. */
export function prewarmApi() {
  try {
    // The presentation build is a read-only sample with no server to wake.
    if (appMode === 'presentation' || sessionStorage.getItem(WARMED)) return;
    const url = identityEndpoint('/health/ping');
    sessionStorage.setItem(WARMED, '1');
    const send = () =>
      void fetch(url, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      }).catch(() => undefined);
    // Idle time keeps the first paint and the first interaction ahead of the wake-up.
    if (window.requestIdleCallback) window.requestIdleCallback(send, { timeout: 2000 });
    else window.setTimeout(send, 300);
  } catch {
    // Storage blocked or an invalid API base: the server simply wakes on first real use.
  }
}
