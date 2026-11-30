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

export const WAKING_AFTER_MS = 4000;

/** True once `active` has stayed true long enough to look like a cold start. */
export function useSlow(active: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), WAKING_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [active]);
  return active && slow;
}

/** When this browser last changed academic or publication data; older cached lists are stale. */
let writtenAt = 0;
export const markAcademicWrite = () => {
  writtenAt = Date.now();
};
export const academicWrittenAt = () => writtenAt;

export const PERIODS_STALE_MS = 5 * 60_000;

/** Five minutes of freshness, cut short by any later write from this browser. */
export const periodsStaleTime = (query: { state: { dataUpdatedAt: number } }) =>
  query.state.dataUpdatedAt <= writtenAt ? 0 : PERIODS_STALE_MS;
