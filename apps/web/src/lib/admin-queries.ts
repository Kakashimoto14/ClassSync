/** Shared Administrator reads: one key per fact, so every page and prefetch reuses one cache. */
import type { QueryClient } from '@tanstack/react-query';
import { listAcademicPeriods, loadCurriculumCatalog } from './academic-api';
import { listSchedulingDrafts } from './scheduling-api';
import { academicWrittenAt, markAcademicWrite, periodsStaleTime } from './app-query';
import { pickPeriod } from './active-period';
import { periodLabel } from './workspace-context';

type PeriodList = Awaited<ReturnType<typeof listAcademicPeriods>>;

export const periodsKey = (authority: string) => ['admin', authority, 'periods'];
export const periodsQuery = (authority: string) => ({
  queryKey: periodsKey(authority),
  // Archived periods are cached too; each screen narrows the one list for itself.
  queryFn: () => listAcademicPeriods(true),
  staleTime: periodsStaleTime,
  gcTime: 30 * 60_000,
  retry: false,
  networkMode: 'always' as const,
});

export function selectablePeriods(list: PeriodList, includeArchived = false): PeriodList {
  // A response without a list is passed through, never turned into "no periods".
  if (includeArchived || !list?.periods) return list;
  return { ...list, periods: list.periods.filter((period) => !period.archived_at) };
}

type PeriodRow = NonNullable<PeriodList['periods']>[number];

/**
 * The period every Administrator screen starts on: the Active Academic Period when it is
 * offered, else the newest open period that has been published, else the first open one.
 */
export function defaultAdminPeriod(periods: PeriodRow[]): string {
  const open = periods.filter((period) => !period.archived_at);
  const pool = open.length ? open : periods;
  return pickPeriod(
    pool.map((period) => period.id),
    '',
    (pool.find((period) => (period.revision ?? 0) > 0) ?? pool[0])?.id ?? '',
  );
}

/** One picker entry per period: no repeats, and cloned terms with equal labels stay tellable apart. */
export function periodChoices(periods: PeriodRow[]): { value: string; label: string }[] {
  const unique = periods.filter((period, index) => periods.findIndex((p) => p.id === period.id) === index);
  const count = (text: (period: PeriodRow) => string, period: PeriodRow) =>
    unique.filter((other) => text(other) === text(period)).length;
  const byLabel = (period: PeriodRow) => periodLabel(period);
  const byTitle = (period: PeriodRow) => `${periodLabel(period)} · ${period.title}`;
  return unique.map((period) => {
    let label = byLabel(period);
    if (count(byLabel, period) > 1) label = byTitle(period);
    if (count(byTitle, period) > 1 && count(byLabel, period) > 1) label = `${label} · ${period.id.slice(-4)}`;
    return { value: period.id, label: `${label}${period.archived_at ? ' (Archived)' : ''}` };
  });
}

/** `expected` names a period that must be listed; a cached list without it is read again once. */
export async function fetchPeriods(
  client: QueryClient,
  authority: string,
  includeArchived = false,
  expected = '',
): Promise<PeriodList> {
  const cached = !!client.getQueryData(periodsKey(authority));
  let list = await client.fetchQuery(periodsQuery(authority));
  if (cached && expected && list.periods && !list.periods.some((item) => item.id === expected)) {
    markAcademicWrite();
    list = await client.fetchQuery(periodsQuery(authority));
  }
  return selectablePeriods(list, includeArchived);
}

/** Drafts are shared by many mounts; a burst of them reads the list once, not once each. */
export const DRAFTS_STALE_MS = 20_000;

/**
 * Show what is cached at once. It stays fresh for a short burst, but never across a draft save,
 * generation or revision made in this browser (`markAcademicWrite`).
 */
export const draftsQuery = (authority: string) => ({
  queryKey: ['admin', authority, 'drafts'],
  queryFn: async () => {
    const result = await listSchedulingDrafts(0, 'academic');
    if (!result?.drafts) throw new Error('Saved drafts are unavailable.');
    return result;
  },
  staleTime: (query: { state: { dataUpdatedAt: number } }) =>
    query.state.dataUpdatedAt <= academicWrittenAt() ? 0 : DRAFTS_STALE_MS,
});

/** The curriculum catalog is static reference data (about 85 KB). */
export const curriculumQuery = (authority: string) => ({
  queryKey: ['admin', authority, 'curriculum-catalog'],
  queryFn: () => loadCurriculumCatalog(),
  staleTime: 30 * 60_000,
  gcTime: 30 * 60_000,
});
