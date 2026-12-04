/**
 * Warms the sibling tabs (their code and their first reads) into the shared cache. Loaded on idle
 * or on navigation intent, never as part of the main entry. Failures stay silent: the page that
 * is actually opened reports its own errors.
 */
import type { QueryClient } from '@tanstack/react-query';
import { membershipKey } from './app-query';
import { draftsQuery, periodsQuery } from './admin-queries';
import { announcementsQuery, issueUpdatesQuery, requestDecisionsQuery } from './facility-issues';
import { publishedRoomsQuery } from './use-published-room-directory';
import {
  calendarKeyFor,
  calendarSearch,
  publishedListQuery,
  readTimetableCalendar,
  timetableRange,
} from './use-schedule-workspace';
import { defaultPeriod, readWorkspace } from './workspace-context';
import { manilaToday } from './calendar-model';
import { PERIODS_STALE_MS } from './app-query';
import type { UserRole } from '../types/ui';

type Member = Parameters<typeof membershipKey>[0] & { role: UserRole };

async function timetable(
  client: QueryClient,
  authority: string,
  role: UserRole,
  dashboard: boolean,
  rooms = false,
) {
  const listed = await client.fetchQuery({
    ...publishedListQuery(authority, role),
    staleTime: PERIODS_STALE_MS,
  });
  const saved = readWorkspace(role);
  const period = defaultPeriod(listed.periods, saved.period);
  if (!period) return;
  const { start, end } = timetableRange(dashboard ? manilaToday() : saved.date, dashboard);
  const search = calendarSearch(role, saved.identity, start, end);
  const calendar = await client.fetchQuery({
    queryKey: calendarKeyFor(authority, 'published', role, period, search),
    queryFn: ({ signal }) => readTimetableCalendar(role, period, search, signal),
    staleTime: 30_000,
  });
  if (rooms && calendar.version)
    await client.prefetchQuery(publishedRoomsQuery(authority, role, period, calendar.version));
}

function tasks(
  client: QueryClient,
  authority: string,
  role: UserRole,
  tab: string,
  intent: boolean,
): Promise<unknown>[] {
  const week = (dashboard: boolean, rooms = false) =>
    timetable(client, authority, role, dashboard, rooms);
  if (role === 'administrator') {
    const periods = () => client.prefetchQuery(periodsQuery(authority));
    // Drafts are read only when the Administrator aims at a page that shows them; the idle
    // warm-up of every sibling tab never costs a draft read.
    const drafts = () => (intent ? client.prefetchQuery(draftsQuery(authority)) : Promise.resolve());
    if (tab === 'conflicts') return [import('../pages/ConflictCenterPage'), drafts()];
    if (tab === 'ai-scheduling')
      return [import('../pages/AcademicGenerationPage'), periods(), drafts()];
    if (tab === 'notifications') return [import('../pages/ConnectedUpdatesPage'), week(true)];
    if (tab === 'drafts') return [import('../pages/SchedulingDraftPages'), drafts()];
    if (tab === 'calendar') return [import('../pages/StructuredCalendarPage'), week(false)];
    return [import('../pages/AcademicManagementPage'), periods()];
  }
  const alerts = () => client.prefetchQuery(announcementsQuery(authority, role));
  if (tab === 'rooms' || tab === 'find-room')
    return [
      role === 'student' ? import('../pages/StudentRooms') : import('../pages/ConnectedRoomsPage'),
      week(false, true),
    ];
  if (tab === 'notifications')
    return role === 'student'
      ? [import('../pages/StudentHome'), week(true), alerts()]
      : [
          import('../pages/ConnectedUpdatesPage'),
          week(true),
          alerts(),
          client.prefetchQuery(requestDecisionsQuery(authority)),
          client.prefetchQuery(issueUpdatesQuery(authority)),
        ];
  if (tab === 'schedule') return [import('../pages/StructuredCalendarPage'), week(false)];
  if (tab === 'dashboard')
    return [
      role === 'student'
        ? import('../pages/StudentHome')
        : import('../pages/StructuredCalendarPage'),
      week(true),
    ];
  return [];
}

const SIBLINGS: Record<UserRole, string[]> = {
  student: ['dashboard', 'schedule', 'rooms', 'notifications'],
  teacher: ['dashboard', 'schedule', 'find-room', 'notifications'],
  administrator: ['dashboard', 'ai-scheduling', 'conflicts', 'notifications'],
};

/** `path` is the destination being aimed at; without it, every sibling tab is warmed. */
export async function prefetchTabs(client: QueryClient, member: Member, path?: string) {
  const authority = membershipKey(member);
  const tabs = path
    ? [path.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '']
    : SIBLINGS[member.role];
  await Promise.allSettled(tabs.flatMap((tab) => tasks(client, authority, member.role, tab, !!path)));
}
