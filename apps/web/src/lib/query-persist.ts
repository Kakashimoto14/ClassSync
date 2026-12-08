/**
 * Keeps the signed-in user's last confirmed reads in sessionStorage, so a reload paints from them
 * at once and revalidates behind. Loaded lazily; nothing here runs before sign-in is confirmed.
 *
 * Safety: entries are restored only for the same verified membership (user, tenant, role,
 * revision); they live in this tab only, expire after 15 minutes, are never written after a local
 * write until a newer confirmed read exists, and are removed on sign-out.
 */
import { dehydrate, hydrate, type Query, type QueryClient } from '@tanstack/react-query';
import { academicWrittenAt } from './app-query';

export const PERSIST_KEY = 'classsync.rq';
const MAX_AGE_MS = 15 * 60_000;
const MAX_QUERY_CHARS = 400_000;
const MAX_TOTAL_CHARS = 1_800_000;
const SAVE_DELAY_MS = 800;

let unsubscribe: (() => void) | undefined;
let timer: number | undefined;

/** Remove everything kept for this tab (sign-out, a write, or an unreadable copy). */
export function forget() {
  unsubscribe?.();
  unsubscribe = undefined;
  window.clearTimeout(timer);
  try {
    sessionStorage.removeItem(PERSIST_KEY);
  } catch {
    // Storage can be blocked; there is then nothing kept.
  }
}

/** Cross-tab sign-out notice in localStorage: `<reason>:<timestamp>`, never personal data. */
export const SIGN_OUT_SIGNAL = 'classsync.signed-out';

// Per-person data kept for this tab while signed in.
const SIGNED_IN_KEYS = [
  /^classsync\.rq$/,
  /^classsync\.active-period$/,
  /^classsync\.class-reminder-alerts$/,
  /^classsync\.workspace\./,
  /^classsync\.prewarm$/,
];
// Account flows that may hold an email address; ended only by an explicit sign-out.
const ACCOUNT_KEYS = [
  /^classsync\.onboarding\./,
  /^classsync\.verification-delivery:/,
  /^classsync\.cooldown\./,
];
// Shared by the tabs of this browser.
const DEVICE_KEYS = [/^classsync\.alerts-read\./];

function drop(storage: Storage, patterns: RegExp[]) {
  for (let index = storage.length - 1; index >= 0; index -= 1) {
    const key = storage.key(index);
    if (key && patterns.some((pattern) => pattern.test(key))) storage.removeItem(key);
  }
}

/**
 * Clear this browser's ClassSync state for the signed-out person. Any sign-out (including
 * one noticed from another tab) drops signed-in data; an explicit sign-out or inactivity
 * timeout also drops account-flow keys and tells the other tabs to sign out.
 * Kept: device preferences (sidebar, motion) and the one-shot after-sign-out destination.
 */
export function forgetSignedIn(explicit = false) {
  forget();
  try {
    drop(sessionStorage, explicit ? [...SIGNED_IN_KEYS, ...ACCOUNT_KEYS] : SIGNED_IN_KEYS);
    drop(localStorage, DEVICE_KEYS);
    if (explicit) {
      const previous = Number(localStorage.getItem(SIGN_OUT_SIGNAL)?.split(':').pop());
      // A tab that is signing out because another tab asked must not echo the signal back.
      if (!(Date.now() - previous < 2000))
        localStorage.setItem(SIGN_OUT_SIGNAL, `manual:${Date.now()}`);
    }
  } catch {
    // Storage can be blocked; there is then nothing kept.
  }
}

function save(client: QueryClient, authority: string) {
  const size = (query: Query) => JSON.stringify(query.state.data ?? null).length;
  let total = 0;
  try {
    const state = dehydrate(client, {
      shouldDehydrateQuery: (query) => {
        // Only confirmed reads of this identity, newer than this browser's latest write.
        if (query.state.status !== 'success' || query.state.dataUpdatedAt <= academicWrittenAt())
          return false;
        if (!JSON.stringify(query.queryKey).includes(authority)) return false;
        const chars = size(query);
        if (chars > MAX_QUERY_CHARS || total + chars > MAX_TOTAL_CHARS) return false;
        total += chars;
        return true;
      },
    });
    sessionStorage.setItem(
      PERSIST_KEY,
      JSON.stringify({ authority, savedAt: Date.now(), state }),
    );
  } catch {
    // Storage full or blocked: skip silently; the next confirmed read tries again.
    forget();
  }
}

/** Hydrate this membership's saved reads, then keep saving new ones. */
export function restore(client: QueryClient, authority: string) {
  try {
    const raw = sessionStorage.getItem(PERSIST_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { authority?: string; savedAt?: number; state?: unknown };
      if (
        saved.authority === authority &&
        typeof saved.savedAt === 'number' &&
        Date.now() - saved.savedAt < MAX_AGE_MS &&
        saved.state
      )
        hydrate(client, saved.state);
      else sessionStorage.removeItem(PERSIST_KEY);
    }
  } catch {
    forget();
  }
  unsubscribe?.();
  unsubscribe = client.getQueryCache().subscribe(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => save(client, authority), SAVE_DELAY_MS);
  });
}
