import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listCalendarSamples, loadSampleCalendar } from './sample-calendar-api';
import { addDays, manilaToday, type CalendarData } from './calendar-model';
import {
  presentationEnabled,
  presentationOnlyBuild,
  presentationCalendar,
  presentationData,
  presentationVersion,
} from './presentation-sample';
import { schedulingSandboxEnabled } from './scheduling-api';
import { subscribeTimetable, timetableRequest } from './publication-api';
import {
  defaultPeriod,
  readWorkspace,
  rememberWorkspace,
  type WorkspaceContext,
  type WorkspacePeriod,
} from './workspace-context';
import type { UserRole } from '../types/ui';
import { appMode } from '../config/runtime-config';
import { studentTimetableRequest } from './student-timetable-api';
import { institutionalRequest } from './institutional-api';
import { isDenied, useAppQuery, useAppQueryClient, useAuthorityKey, useSlow } from './app-query';
import { viewState } from './view-state';
import { periodsStaleTime } from './app-query';

type Listing = {
  periods: WorkspacePeriod[];
  drafts: Array<{ id: string; title: string; period_id?: string }>;
  /** Student only: published terms whose timetable does not include this student. */
  unassigned?: UnassignedTerm[];
};
export type UnassignedTerm = { id: string; academic_year: string | null; semester: string | null };

function readTimetable<T>(path: string, role: UserRole, signal?: AbortSignal) {
  return appMode === 'institutional'
    ? role === 'student'
      ? studentTimetableRequest<T>(path, signal)
      : institutionalRequest<T>(`timetables/${path}`, { signal, role })
    : timetableRequest<T>(path, undefined, signal);
}

const sourcePrefix = () => (schedulingSandboxEnabled ? 'sandbox/' : '');

/** The one published term list per identity: schedules, rooms, alerts and audit share it. */
export const publishedListQuery = (authority: string, role: UserRole) => ({
  queryKey: ['timetable', authority, 'list', 'published', sourcePrefix(), role],
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Listing> => {
    const value = await readTimetable<{ periods: WorkspacePeriod[]; unassigned?: UnassignedTerm[] }>(
      sourcePrefix() + 'periods',
      role,
      signal,
    );
    return { periods: value.periods, drafts: [], unassigned: value.unassigned ?? [] };
  },
});

export function timetableRange(date: string, dashboard: boolean) {
  const month = date.slice(0, 7);
  const first = month + '-01';
  const last = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) + (dashboard ? 1 : 0), 0),
  )
    .toISOString()
    .slice(0, 10);
  const start = dashboard
    ? addDays(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7))
    : addDays(first, -((new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7));
  // The API permits at most 63 inclusive days. Start with the complete displayed
  // week and look ahead without exceeding that contract at month boundaries.
  const end = dashboard
    ? addDays(start, 62)
    : addDays(last, (7 - new Date(last + 'T00:00:00Z').getUTCDay()) % 7);
  return { start, end };
}

export const calendarSearch = (role: UserRole, identity: string, start: string, end: string) =>
  new URLSearchParams({
    start,
    end,
    role,
    section: role === 'student' ? identity : '',
    teacher: role === 'teacher' ? identity : '',
  }).toString();

export const calendarKeyFor = (
  authority: string,
  mode: string,
  role: UserRole,
  id: string,
  search: string,
) => ['timetable', authority, 'calendar', mode, sourcePrefix(), role, id, search];

export const readTimetableCalendar = (
  role: UserRole,
  period: string,
  search: string,
  signal?: AbortSignal,
) =>
  readTimetable<CalendarData>(
    `${sourcePrefix()}calendar/${encodeURIComponent(period)}?${search}`,
    role,
    signal,
  );

export function useScheduleWorkspace(role: UserRole, dashboard = false) {
  const [params, setParams] = useSearchParams();
  const [context, setContext] = useState<WorkspaceContext>(() => {
    const saved = readWorkspace(role);
    const requestedDate = params.get('date');
    // Reviewed build configuration selects this source, never an API-error fallback.
    if (presentationOnlyBuild)
      return {
        ...saved,
        date:
          requestedDate &&
          /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) &&
          Number.isFinite(Date.parse(requestedDate))
            ? requestedDate
            : saved.date,
        mode: 'presentation',
        period: presentationVersion,
        draft: '',
        identity: saved.mode === 'presentation' ? saved.identity : '',
      };
    return {
      ...saved,
      period: params.get('period') ?? saved.period,
      date:
        requestedDate &&
        /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) &&
        Number.isFinite(Date.parse(requestedDate))
          ? requestedDate
          : saved.date,
      mode:
        presentationEnabled && saved.mode === 'presentation'
          ? 'presentation'
          : !schedulingSandboxEnabled
            ? 'published'
            : params.get('review')
              ? 'review'
              : params.get('mode') === 'published'
                ? 'published'
                : saved.mode,
      draft: params.get('review') ?? saved.draft,
    };
  });
  const initialDate = useRef(context.date);
  const client = useAppQueryClient();
  const authority = useAuthorityKey();
  const [notice, setNotice] = useState('');
  const [connected, setConnected] = useState(true);
  const previous = useRef<{ scope: string; version: string | null; hash: string }>(null);
  const prefix = sourcePrefix();
  const date = dashboard ? manilaToday() : context.date;
  const { start, end } = timetableRange(date, dashboard);
  const { identity, mode } = context;
  const query = calendarSearch(role, identity, start, end);
  const live = appMode === 'institutional' && mode === 'published';
  // Administrators change these records, so their screens revalidate on every visit.
  const staleTime = role === 'administrator' ? 0 : 30_000;
  // A failed first load keeps its error and Retry on screen rather than flashing a skeleton.
  const poll = (data: unknown) => (live && data !== undefined ? 30_000 : false);
  const listing = useAppQuery<Listing>({
    queryKey: ['timetable', authority, 'list', mode, prefix, role],
    // Live terms are shared and polled below, so revisiting a tab does not read them again.
    staleTime: live ? periodsStaleTime : staleTime,
    refetchInterval: (q) => poll(q.state.data),
    queryFn: async ({ signal }) => {
      if (mode === 'presentation' && presentationEnabled) {
        const sample = await presentationData();
        return {
          periods: [
            {
              id: presentationVersion,
              title: 'Read-only presentation',
              calendar: sample.calendar.calendar,
            },
          ],
          drafts: [],
        };
      }
      if (mode === 'review' && schedulingSandboxEnabled)
        return { periods: [], drafts: await listCalendarSamples() };
      return publishedListQuery(authority, role).queryFn({ signal });
    },
  });
  const listed = listing.data;
  const periods = listed?.periods ?? [];
  const drafts: Listing['drafts'] = listed?.drafts ?? [];
  // Resolved during render: a settled term list never leaves one frame with no term selected.
  let { period, draft } = context;
  if (listed) {
    if (mode === 'presentation') period = presentationVersion;
    else if (mode === 'review') {
      const selected = draft
        ? drafts.find((d) => d.id === draft)
        : (drafts.find((d) => d.period_id === period) ?? drafts[0]);
      draft = selected?.id ?? draft;
      period = selected?.period_id ?? period;
    } else period = defaultPeriod(listed.periods, period);
  }
  useEffect(() => {
    setContext((c) => (c.period === period && c.draft === draft ? c : { ...c, period, draft }));
  }, [period, draft]);
  const enabled =
    mode === 'review'
      ? !!draft && drafts.some((d) => d.id === draft)
      : !!period && (!live || periods.some((item) => item.id === period));
  const calendarKey = calendarKeyFor(
    authority,
    mode,
    role,
    mode === 'review' ? draft : period,
    query,
  );
  const calendar = useAppQuery<CalendarData>({
    queryKey: calendarKey,
    enabled,
    staleTime,
    refetchInterval: (q) => poll(q.state.data),
    // Sample modes hold the previous answer (still marked loading) while identity or dates change.
    placeholderData: (held, from) =>
      appMode !== 'institutional' && from?.queryKey[3] === mode && from.queryKey[6] === calendarKey[6]
        ? held
        : undefined,
    queryFn: async ({ signal }) => {
      const value = await (mode === 'presentation' && presentationEnabled
        ? presentationCalendar(role, identity, start, end)
        : mode === 'review' && schedulingSandboxEnabled
          ? loadSampleCalendar(draft, query, signal)
          : readTimetableCalendar(role, period, query, signal));
      // A late, older publication never replaces a newer one.
      const held = client.getQueryData<CalendarData>(calendarKey);
      return held && (value.sequence ?? 0) < (held.sequence ?? 0) ? held : value;
    },
  });
  function change(patch: Partial<WorkspaceContext>) {
    if (presentationOnlyBuild)
      patch = { ...patch, mode: 'presentation', period: presentationVersion, draft: '' };
    if (patch.draft)
      patch = {
        ...patch,
        period: drafts.find((d) => d.id === patch.draft)?.period_id ?? context.period,
      };
    setContext((c) => ({ ...c, ...patch }));
    const next = new URLSearchParams(params);
    if (patch.date !== undefined) next.set('date', patch.date);
    if (patch.period !== undefined) next.set('period', patch.period);
    if (patch.mode !== undefined) {
      next.set('mode', patch.mode);
      if (patch.mode !== 'review') next.delete('review');
    }
    if (patch.draft) {
      next.set('review', patch.draft);
      next.set('mode', 'review');
    } else if (patch.draft === '') next.delete('review');
    if (
      patch.period !== undefined ||
      patch.mode !== undefined ||
      patch.draft !== undefined ||
      patch.date !== undefined
    )
      setParams(next, { replace: patch.date === undefined });
    setNotice('');
  }
  useEffect(() => {
    const requestedDate = params.get('date');
    const nextDate =
      requestedDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) &&
      Number.isFinite(Date.parse(requestedDate))
        ? requestedDate
        : initialDate.current;
    setContext((current) => (current.date === nextDate ? current : { ...current, date: nextDate }));
  }, [params]);
  useEffect(() => {
    rememberWorkspace(role, context);
  }, [context, role]);
  const refetchList = listing.refetch;
  const refetchCalendar = calendar.refetch;
  const retry = useCallback(() => {
    void refetchList();
    if (enabled) void refetchCalendar();
  }, [enabled, refetchList, refetchCalendar]);
  const reload = useRef(retry);
  reload.current = retry;
  useEffect(() => {
    if (appMode === 'institutional' || mode !== 'published' || !period) return;
    return subscribeTimetable(
      `${prefix}events/${encodeURIComponent(period)}?${query}`,
      () => reload.current(),
      setConnected,
    );
  }, [mode, period, prefix, query]);

  const failures = [listing.error, enabled ? calendar.error : null];
  const denial = failures.find(isDenied);
  // A failed background refresh keeps the shown university timetable; a denial removes it.
  const blocking =
    denial ??
    (live
      ? ((listed ? null : listing.error) ?? (enabled && !calendar.data ? calendar.error : null))
      : failures.find(Boolean));
  const missingSample =
    mode === 'review' && !!listed && !!draft && !drafts.some((d) => d.id === draft);
  const error =
    blocking?.message ??
    (missingSample ? 'That saved synthetic timetable is unavailable. Choose another sample.' : '');
  const errorStatus = blocking
    ? ((blocking as Error & { status?: number }).status ?? 0)
    : missingSample
      ? 404
      : 0;
  const data = !error && enabled ? (calendar.data ?? null) : null;
  const loading =
    !error &&
    ((!data && listing.isPending) ||
      (enabled && (calendar.isPending || calendar.isPlaceholderData)));

  const scope = [mode, period, draft, role, identity, start, end].join(':');
  useEffect(() => {
    if (!data) {
      if (error) previous.current = null;
      return;
    }
    const hash = JSON.stringify(data.occurrences.map((o) => ({ ...o, version: undefined })));
    const last = previous.current;
    if (last?.scope === scope && last.version && data.version !== last.version && hash !== last.hash)
      setNotice('Your schedule has been updated.');
    previous.current = { scope, version: data.version, hash };
    if ((schedulingSandboxEnabled || mode === 'presentation') && role !== 'administrator') {
      const choices = role === 'teacher' ? data.teachers : data.sections;
      if (!choices.some((c) => c.id === identity) && choices.length) {
        const choice =
          role === 'student'
            ? (choices.find((c) => c.id === 'syn-bsit-3-A') ?? choices[0])
            : choices[0];
        setContext((c) => ({ ...c, identity: choice.id }));
      }
    }
  }, [data, error, scope, mode, role, identity]);
  const slow = useSlow(loading);
  const status = viewState({
    failed: !!error,
    settled: !loading,
    empty: !data || data.status === 'not-published' || !data.occurrences?.length,
    fetching: listing.isFetching || calendar.isFetching,
    slow,
  });
  const records =
    data?.occurrences.filter(
      (o) =>
        (!schedulingSandboxEnabled && mode !== 'presentation') ||
        role === 'administrator' ||
        (role === 'teacher' ? o.teacher.id === identity : o.section.id === identity),
    ) ?? [];
  return {
    context,
    change,
    periods,
    unassigned: listed?.unassigned ?? [],
    drafts,
    data,
    records,
    status,
    loading,
    error,
    errorStatus,
    notice,
    connected: connected && !(live && !!data && failures.some(Boolean)),
    date,
    retry,
  };
}
