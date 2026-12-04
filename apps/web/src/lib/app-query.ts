import { useContext, useEffect, useState } from 'react';
import {
  QueryClient,
  QueryClientContext,
  useQuery,
  type QueryKey,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { useUniversitySession } from '../auth/university-session-context';
import { readPreviewSessionState } from '../auth/preview-session';

/** The application client, or a private one when a component renders without a provider. */
export function useAppQueryClient() {
  const provided = useContext(QueryClientContext);
  const [own] = useState(() => (provided ? undefined : new QueryClient()));
  return provided ?? own!;
}

/**
 * Shared read defaults. Cached data lives in memory only and is cleared when the session
 * changes. The transport already retries cold starts, so queries do not retry again.
 */
export function useAppQuery<T>(options: UseQueryOptions<T, Error, T, QueryKey>) {
  return useQuery<T, Error, T, QueryKey>(
    {
      retry: false,
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      // Offline reads must fail visibly instead of pausing behind a skeleton.
      networkMode: 'always',
      refetchOnReconnect: 'always',
      ...options,
    },
    useAppQueryClient(),
  );
}

/** First element of every identity-scoped query key, so one account never reads another's. */
export function useAuthorityKey() {
  const { state } = useUniversitySession();
  if (state.status !== 'authorized')
    return `preview:${readPreviewSessionState()?.startedAt ?? 0}`;
  return membershipKey(state.membership);
}

export const membershipKey = (member: {
  uid: string;
  tenant_id: string;
  role: string;
  membership_revision: number | string;
}) => [member.uid, member.tenant_id, member.role, member.membership_revision].join(':');

export const isDenied = (error: unknown) =>
  [401, 403].includes((error as { status?: number } | null)?.status ?? 0);

/** A load must last this long before the server is asked whether it is awake. */
export const WAKING_AFTER_MS = 1500;
/** The health probe counts as stalled after this long. */
export const PING_STALL_MS = 3000;
const REPROBE_MS = 4000;

let probing: Promise<boolean> | undefined;

/**
 * True only when the Gateway itself looks asleep or down: its constant health route stalls or
 * answers 502/503/504. A fast answer means slow reads are the database waking, not the server.
 * One probe at a time is shared by every screen.
 */
export function serverLooksAsleep(): Promise<boolean> {
  probing ??= (async () => {
    const controller = new AbortController();
    const stall = window.setTimeout(() => controller.abort(), PING_STALL_MS);
    try {
      const { identityEndpoint } = await import('../auth/university-session-driver');
      const response = await fetch(identityEndpoint('/health/ping'), {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      return [502, 503, 504].includes(response.status);
    } catch {
      // A stall or a refused connection while online is a cold start; offline is not.
      return navigator.onLine;
    } finally {
      window.clearTimeout(stall);
      probing = undefined;
    }
  })();
  return probing;
}

/** True once `active` has stayed true long enough and the server really looks asleep. */
export function useSlow(active: boolean) {
  const [asleep, setAsleep] = useState(false);
  useEffect(() => {
    if (!active) return setAsleep(false);
    let live = true;
    const check = () =>
      void serverLooksAsleep().then((value) => {
        if (live) setAsleep(value);
      });
    const first = window.setTimeout(() => {
      check();
    }, WAKING_AFTER_MS);
    const repeat = window.setInterval(check, WAKING_AFTER_MS + REPROBE_MS);
    return () => {
      live = false;
      window.clearTimeout(first);
      window.clearInterval(repeat);
    };
  }, [active]);
  return active && asleep;
}

/** When this browser last changed academic or publication data; older cached lists are stale. */
let writtenAt = 0;
export const markAcademicWrite = () => {
  writtenAt = Date.now();
  // Reads kept for a reload are older than this write now.
  try {
    sessionStorage.removeItem('classsync.rq');
  } catch {
    // Storage can be blocked; there is then nothing kept.
  }
};
export const academicWrittenAt = () => writtenAt;

export const PERIODS_STALE_MS = 5 * 60_000;

/** Five minutes of freshness, cut short by any later write from this browser. */
export const periodsStaleTime = (query: { state: { dataUpdatedAt: number } }) =>
  query.state.dataUpdatedAt <= writtenAt ? 0 : PERIODS_STALE_MS;
